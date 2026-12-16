import { createHash, randomUUID } from "node:crypto";
import { and, eq, isNull, lte } from "drizzle-orm";
import { z } from "zod";
import { bon, H5_BIN_MAX_BYTES, unpack } from "@xyzw/protocol";
import type { Db } from "../../db/client.js";
import { bins } from "../../db/schema/workbench.js";
import { scannedRoles } from "../../db/schema/game.js";
import { roles, type Role } from "../../db/schema/roles.js";
import { conflict } from "../../plugins/errorHandler.js";
import { iso } from "../../plugins/auth.js";
import { digest, sealBytes, unsealBytes } from "../auth/crypto.js";
import {
  directIdentifier as identifier,
  gameRoleId,
  readLoginRoleId,
  type DirectRole,
} from "./direct.js";

export const fileIdentity = z.object({
  platform: z.literal("hortor"),
  serverId: z.int().positive().max(1e9),
  roleId: gameRoleId.optional(),
  info: z.object({ uid: identifier.optional() }).optional(),
});

export function accountDigest(key: string, owner: string, uid: unknown) {
  const parsed = identifier.safeParse(uid);
  return parsed.success
    ? digest(key, "h5-account:" + owner + ":" + parsed.data)
    : null;
}

export function binMetadata(key: string, owner: string, bytes: Uint8Array) {
  let body: Uint8Array | undefined;
  try {
    body = unpack(bytes, 8 * 1024 * 1024);
    const parsed = fileIdentity.safeParse(bon.decode(body));
    if (parsed.success) {
      const { serverId, roleId, info } = parsed.data;
      return {
        fileServerId: serverId,
        declaredRoleId: roleId ?? null,
        fileAccount: accountDigest(key, owner, info?.uid),
      };
    }
  } catch {
    /* An opaque BIN may still be archived. */
  } finally {
    body?.fill(0);
  }
  return { fileServerId: null, declaredRoleId: null, fileAccount: null };
}

export function recordScanIdentity(
  db: Db,
  role: Role,
  selected: DirectRole,
  account: string | null,
) {
  const values = {
    gameRoleId: selected.id,
    serverId: selected.serverId,
    accountDigest: account,
  };
  db.insert(scannedRoles)
    .values({ roleId: role.id, ...values })
    .onConflictDoUpdate({ target: scannedRoles.roleId, set: values })
    .run();
}

// Only compare identity metadata from files the current user already owns.
// Neither the displayed server label nor the filename identifies a role.
export function matchingRoleFiles(
  db: Db,
  key: string,
  owner: string,
  account: {
    combUser: Record<string, unknown>;
    roles: Map<string, DirectRole>;
  },
) {
  const matches = new Map<string, string | null>();
  const unlinked = and(eq(bins.userId, owner), isNull(bins.roleId));
  const files = db
    .select({ id: bins.id, size: bins.sizeBytes })
    .from(bins)
    .where(and(unlinked, lte(bins.sizeBytes, H5_BIN_MAX_BYTES)))
    .limit(101)
    .all();
  // Never select from a partial set. Bound synchronous work per QR import.
  if (
    files.length > 100 ||
    files.reduce((n, f) => n + f.size, 0) > H5_BIN_MAX_BYTES
  )
    return matches;
  const uid = identifier.safeParse(account.combUser.uid);
  const candidates = [...account.roles.values()];
  let remaining = 8 * 1024 * 1024;
  for (const file of files) {
    const row = db
      .select({
        encrypted: bins.encrypted,
        scanGameRoleId: bins.scanGameRoleId,
      })
      .from(bins)
      .where(and(unlinked, eq(bins.id, file.id)))
      .get();
    if (!row) continue;
    let raw: Buffer | undefined;
    let body: Uint8Array | undefined;
    try {
      raw = unsealBytes(key, "bin:" + owner + ":" + file.id, row.encrypted);
      body = unpack(raw, 8 * 1024 * 1024);
      remaining -= body.length;
      if (remaining < 0) {
        matches.clear();
        return matches;
      }
      const parsed = fileIdentity.safeParse(bon.decode(body));
      if (!parsed.success) continue;
      const { roleId: declaredId, serverId, info } = parsed.data;
      if (declaredId && row.scanGameRoleId && declaredId !== row.scanGameRoleId)
        continue;
      const roleId = row.scanGameRoleId ?? declaredId;
      if (info?.uid && uid.success && info.uid !== uid.data) continue;
      if (!roleId && (!uid.success || uid.data !== info?.uid)) continue;
      const found = candidates.filter(
        (r) => r.serverId === serverId && (!roleId || r.id === roleId),
      );
      if (found.length !== 1) continue;
      const id = found[0]!.id;
      matches.set(id, matches.has(id) ? null : file.id);
    } catch {
      // Unrelated uploads may not be game files.
    } finally {
      body?.fill(0);
      raw?.fill(0);
    }
  }
  return matches;
}

export function sameImportedRole(
  db: Db,
  key: string,
  owner: string,
  input: Pick<Role, "name" | "server">,
  selected: DirectRole,
  account: string | null,
) {
  const known = db
    .select({ role: roles, account: scannedRoles.accountDigest })
    .from(roles)
    .innerJoin(scannedRoles, eq(scannedRoles.roleId, roles.id))
    .where(
      and(
        eq(roles.userId, owner),
        isNull(roles.deletedAt),
        eq(scannedRoles.gameRoleId, selected.id),
        eq(scannedRoles.serverId, selected.serverId),
      ),
    )
    .limit(2)
    .all();
  if (known.length > 1) throw conflict();
  const match = known[0];
  if (match) {
    if (match.account && match.account !== account) throw conflict();
    return match.role;
  }
  const profiled = db
    .select()
    .from(roles)
    .where(
      and(
        eq(roles.userId, owner),
        isNull(roles.deletedAt),
        eq(roles.gameRoleId, selected.id),
      ),
    )
    .limit(2)
    .all();
  if (profiled.length > 1) throw conflict();
  const row =
    profiled[0] ??
    db
      .select()
      .from(roles)
      .where(
        and(
          eq(roles.userId, owner),
          isNull(roles.deletedAt),
          eq(roles.name, input.name),
          eq(roles.server, input.server),
        ),
      )
      .get();
  if (!row) return;
  const scan = db
    .select()
    .from(scannedRoles)
    .where(eq(scannedRoles.roleId, row.id))
    .get();
  if (scan) return;
  const stored = storedGameRoleId(key, row);
  if (row.gameRoleId === selected.id && stored && stored !== selected.id)
    throw conflict();
  return (row.gameRoleId ?? stored) === selected.id ? row : undefined;
}

export function storedGameRoleId(key: string, row: Role) {
  const saved = unsealBytes(
    key,
    "role:" + row.userId + ":" + row.id,
    Buffer.from(row.encrypted, "base64"),
  );
  try {
    return readLoginRoleId(JSON.parse(saved.toString("utf8")));
  } catch {
    // A manually entered role may have no structured identity.
  } finally {
    saved.fill(0);
  }
}

export function linkRoleFile(
  db: Db,
  role: Role,
  fileId: string | null | undefined,
) {
  if (!fileId) return false;
  const result = db
    .update(bins)
    .set({ roleId: role.id })
    .where(
      and(
        eq(bins.id, fileId),
        eq(bins.userId, role.userId),
        isNull(bins.roleId),
      ),
    )
    .run();
  return result.changes === 1;
}

export function saveScannedBin(
  db: Db,
  key: string,
  role: Role,
  gameRoleId: string,
  bytes: Buffer,
) {
  const id = randomUUID();
  db.insert(bins)
    .values({
      id,
      userId: role.userId,
      roleId: role.id,
      filename: `微信扫码-${role.server}-${id}.bin`,
      sizeBytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      uploadedAt: iso(),
      encrypted: sealBytes(key, "bin:" + role.userId + ":" + id, bytes),
      scanGameRoleId: gameRoleId,
      ...binMetadata(key, role.userId, bytes),
    })
    .run();
}

import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { and, eq, isNull } from "drizzle-orm";
import type { GameProtocolAdapter } from "@xyzw/shared";
import { automationReadNames, type CommandName } from "@xyzw/protocol";
import type { Db } from "../../db/client.js";
import { auditLogs } from "../../db/schema/auth.js";
import { bindings } from "../../db/schema/game.js";
import { roles, type Role } from "../../db/schema/roles.js";
import { iso } from "../../plugins/auth.js";
import { conflict } from "../../plugins/errorHandler.js";
import { seal } from "../auth/crypto.js";
import { invalidateAutomation } from "../roles/automationApproval.js";
import {
  checkProfileServer,
  readLoginRoleId,
  readProfileRoleId,
  roleLoginToken,
} from "./direct.js";
import { hasDirectLogin, openScanSource, scanSource } from "./roleFiles.js";
import type { WechatTransport } from "./transport.js";

// No name matching or inference from an empty payload. A new command must be
// reviewed before it can be repeated on a freshly authenticated connection.
export const renewableReads = new Set<CommandName>([
  ...automationReadNames,
  "presetteam_getinfo",
  "role_gettargetteam",
  "friend_list",
  "arena_getbattlerecord",
  "arena_getarearank",
  "rank_getserverrank",
  "legion_getarearank",
  "legion_getbattlefieldid",
  "legion_getbattlefield",
  "legionwar_getdetails",
  "legion_getpayloadtask",
  "club_getattackrecord",
  "club_getgrouprank",
  "club_getrolerank",
  "club_getdrawrecord",
  "evotower_getinfo",
]);

export function directRenewal(
  db: Db,
  key: string,
  adapter: GameProtocolAdapter,
  transport: WechatTransport,
) {
  // The scheduler owns the single-flight reservation. Also throttle sequential
  // attempts when the platform grant itself has expired. Never cache secrets.
  const nextAttempt = new Map<string, number>();
  return async (role: Role, check: () => void) => {
    const { id, userId } = role;
    const source = scanSource(db, role);
    if (!source || !hasDirectLogin(key, role, source)) return;
    const now = Date.now();
    for (const [roleId, until] of nextAttempt) {
      if (until > now) break;
      nextAttempt.delete(roleId);
    }
    if (nextAttempt.has(id)) return;
    nextAttempt.set(id, now + 60_000);
    const filter = and(
      eq(roles.userId, userId),
      eq(roles.id, id),
      isNull(roles.deletedAt),
      eq(roles.gameRoleId, source.gameRoleId),
      eq(roles.server, role.server),
      eq(roles.encrypted, role.encrypted),
    );
    function validate() {
      check();
      if (
        !db.select({ id: roles.id }).from(roles).where(filter).get() ||
        db
          .select({ id: bindings.roleId })
          .from(bindings)
          .where(eq(bindings.roleId, id))
          .get() ||
        !isDeepStrictEqual(source, scanSource(db, role))
      )
        throw conflict();
    }
    function audit(status: number) {
      db.insert(auditLogs)
        .values({
          id: randomUUID(),
          userId,
          action: "game.direct-login.renew",
          status,
          createdAt: iso(),
        })
        .run();
    }
    try {
      validate();
      const bytes = openScanSource(db, key, role, source);
      let login: string;
      try {
        login = await roleLoginToken(transport, bytes, source.serverId);
      } finally {
        bytes.fill(0);
      }
      validate();
      const returned = readLoginRoleId(JSON.parse(login));
      if (returned && returned !== source.gameRoleId) throw conflict();
      // Use the reserved connection so a kick or pause stops this same job.
      await adapter.connect(id, login);
      validate();
      const current = await adapter.sendCommand(id, {
        command: "role_getroleinfo",
        timeoutMs: 5000,
      });
      if (
        !current.ok ||
        current.command !== "role_getroleinfo" ||
        readProfileRoleId(current.data) !== source.gameRoleId
      )
        throw conflict();
      checkProfileServer(current.data, source.serverId, true);
      const encrypted = seal(key, "role:" + userId + ":" + id, login);
      db.transaction(
        () => {
          validate();
          if (
            db.update(roles).set({ encrypted }).where(filter).run().changes !==
            1
          )
            throw conflict();
          invalidateAutomation(db, role);
          audit(200);
        },
        { behavior: "immediate" },
      );
      return { role: { ...role, encrypted }, profile: current.data };
    } catch {
      // Upstream messages may include platform grants. Expose only the same
      // expired-credential category as a role without a renewable scan.
      audit(502);
      check();
      return;
    }
  };
}
export type DirectRenewal = ReturnType<typeof directRenewal>;

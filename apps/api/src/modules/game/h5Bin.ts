import { and, eq, isNull } from "drizzle-orm";
import type { H5Identity, H5IdentityQuery } from "@xyzw/contracts";
import { bon, H5_BIN_MAX_BYTES, prepareH5Bin, unpack } from "@xyzw/protocol";
import { scannedRoles } from "../../db/schema/game.js";
import {
  accountDigest,
  fileIdentity,
  storedGameRoleId,
} from "../wechat/roleFiles.js";
import type { Db } from "../../db/client.js";
import type { Role } from "../../db/schema/roles.js";
import { bins } from "../../db/schema/workbench.js";
import { ApiError, missing } from "../../plugins/errorHandler.js";
import { unsealBytes } from "../auth/crypto.js";

function linked(role: Role, id?: string) {
  return and(
    eq(bins.userId, role.userId),
    eq(bins.roleId, role.id),
    id === undefined ? undefined : eq(bins.id, id),
  );
}

export function selectH5Bin(db: Db, role: Role, id?: string) {
  const files = db
    .select({ id: bins.id })
    .from(bins)
    .where(linked(role, id))
    .limit(2)
    .all();
  if (id && !files.length) throw missing();
  return files.length === 1 ? files[0]?.id : undefined;
}

function openFile(
  db: Db,
  key: string,
  role: Role,
  id: string,
  includeUnlinked = false,
) {
  const filter = includeUnlinked
    ? and(eq(bins.userId, role.userId), eq(bins.id, id), isNull(bins.roleId))
    : linked(role, id);
  const file = db
    .select({ size: bins.sizeBytes })
    .from(bins)
    .where(filter)
    .get();
  if (!file) throw missing();
  if (file.size > H5_BIN_MAX_BYTES)
    throw new ApiError(413, "VALIDATION_ERROR", "启动文件超过协议上限");
  const row = db
    .select({ encrypted: bins.encrypted, scanGameRoleId: bins.scanGameRoleId })
    .from(bins)
    .where(filter)
    .get();
  if (!row) throw missing();
  return {
    bytes: unsealBytes(key, "bin:" + role.userId + ":" + id, row.encrypted),
    scanGameRoleId: row.scanGameRoleId,
  };
}

function expectedIdentity(db: Db, key: string, role: Role) {
  const scan = db
    .select()
    .from(scannedRoles)
    .where(eq(scannedRoles.roleId, role.id))
    .get();
  return {
    gameRoleId: scan?.gameRoleId ?? storedGameRoleId(key, role),
    serverId: scan?.serverId,
    account: scan?.accountDigest,
  };
}

export function compareMetadata(
  server: string,
  expected: ReturnType<typeof expectedIdentity>,
  fileServerId: number | null,
  declaredId: string | null,
  fileAccount: string | null,
  scanGameRoleId?: string | null,
): H5Identity["state"] {
  if (!fileServerId) return "unverified";
  const { gameRoleId, serverId, account } = expected;
  const fileRoleId = scanGameRoleId ?? declaredId;
  const displayServer = (fileServerId % 1_000_000) - 27 + "服";
  if (
    (serverId !== undefined && serverId !== fileServerId) ||
    (/^\d+服$/.test(server) && server !== displayServer) ||
    (declaredId && scanGameRoleId && declaredId !== scanGameRoleId) ||
    (fileRoleId && gameRoleId && fileRoleId !== gameRoleId) ||
    (account && fileAccount && account !== fileAccount)
  ) {
    return "mismatch";
  } else if (
    gameRoleId &&
    (scanGameRoleId
      ? serverId === fileServerId && gameRoleId === scanGameRoleId
      : declaredId === gameRoleId ||
        (serverId === fileServerId && account && account === fileAccount))
  ) {
    return "matched";
  }
  return "unverified";
}

function compareIdentity(
  key: string,
  role: Role,
  expected: ReturnType<typeof expectedIdentity>,
  bytes: Uint8Array,
  scanGameRoleId?: string | null,
): H5Identity {
  const { gameRoleId, serverId } = expected;
  const result: H5Identity = { state: "unverified", gameRoleId, serverId };
  let body: Uint8Array | undefined;
  try {
    body = unpack(bytes, 8 * 1024 * 1024);
    const parsed = fileIdentity.safeParse(bon.decode(body));
    if (!parsed.success) return result;
    const file = parsed.data;
    result.fileRoleId = scanGameRoleId ?? file.roleId;
    result.fileServerId = file.serverId;
    const fileAccount = accountDigest(key, role.userId, file.info?.uid);
    result.state = compareMetadata(
      role.server,
      expected,
      file.serverId,
      file.roleId ?? null,
      fileAccount,
      scanGameRoleId,
    );
    return result;
  } catch {
    return result;
  } finally {
    body?.fill(0);
  }
}

export function h5Identity(
  db: Db,
  key: string,
  role: Role,
  query: H5IdentityQuery = {},
): H5Identity {
  const binId = query.candidateId ?? selectH5Bin(db, role, query.binId);
  const expected = expectedIdentity(db, key, role);
  if (!binId)
    return {
      state: "missing",
      gameRoleId: expected.gameRoleId,
      serverId: expected.serverId,
    };
  const { bytes, scanGameRoleId } = openFile(
    db,
    key,
    role,
    binId,
    !!query.candidateId,
  );
  try {
    return {
      ...compareIdentity(key, role, expected, bytes, scanGameRoleId),
      binId,
    };
  } finally {
    bytes.fill(0);
  }
}

export function verifyH5File(
  db: Db,
  key: string,
  role: Role,
  source: string | Buffer,
) {
  const expected = expectedIdentity(db, key, role);
  if (typeof source !== "string") {
    verifyIdentity(key, role, expected, source);
    return;
  }
  if (!expected.gameRoleId) {
    const file = db
      .select({ scanGameRoleId: bins.scanGameRoleId })
      .from(bins)
      .where(linked(role, source))
      .get();
    if (!file?.scanGameRoleId) return;
    throw new ApiError(409, "CONFLICT", "请重新扫码确认启动文件对应的角色。");
  }
  const { bytes, scanGameRoleId } = openFile(db, key, role, source);
  try {
    verifyIdentity(key, role, expected, bytes, scanGameRoleId);
  } finally {
    bytes.fill(0);
  }
}

function verifyIdentity(
  key: string,
  role: Role,
  expected: ReturnType<typeof expectedIdentity>,
  bytes: Buffer,
  scanGameRoleId?: string | null,
) {
  if (!expected.gameRoleId && !scanGameRoleId) return;
  const identity = compareIdentity(key, role, expected, bytes, scanGameRoleId);
  if (identity.state !== "matched")
    throw new ApiError(
      409,
      "CONFLICT",
      identity.state === "mismatch"
        ? "启动文件与所选游戏角色不一致。"
        : "无法确认启动文件对应的游戏角色，请核对角色 ID 和同区分号。",
    );
}

export function readH5Bin(db: Db, key: string, role: Role, id: string) {
  const { bytes, scanGameRoleId } = openFile(db, key, role, id);
  try {
    verifyIdentity(
      key,
      role,
      expectedIdentity(db, key, role),
      bytes,
      scanGameRoleId,
    );
    return prepareH5Bin(bytes);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, "VALIDATION_ERROR", "无法解析该角色的启动文件");
  } finally {
    bytes.fill(0);
  }
}

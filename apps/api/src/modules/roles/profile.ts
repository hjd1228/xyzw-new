import { scannedRoles } from "../../db/schema/game.js";
import { ApiError } from "../../plugins/errorHandler.js";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../../db/client.js";
import { saveDailySnapshot } from "../task-control/dailyStatus.js";
import { roles, type Role } from "../../db/schema/roles.js";
import {
  checkProfileServer,
  readProfileRoleId,
  rolePower,
} from "../wechat/direct.js";
import { storedGameRoleId } from "../wechat/roleFiles.js";
import { readAvatarUrl } from "./avatar.js";

export function saveRoleProfile(
  db: Db,
  role: Role,
  data: unknown,
  options: { skipDailySnapshot?: boolean } = {},
) {
  const mismatch = () =>
    new ApiError(502, "PROTOCOL_ERROR", "游戏角色身份不一致，已停止本次操作");
  let id: string | undefined;
  try {
    id = readProfileRoleId(data);
  } catch {
    throw mismatch();
  }
  const avatarUrl = readAvatarUrl(data);
  const profile = z
    .object({
      role: z.object({ power: rolePower }).optional(),
      power: rolePower,
    })
    .safeParse(data).data;
  const power = profile?.role?.power ?? profile?.power;
  const filter = and(
    isNull(roles.deletedAt),
    eq(roles.userId, role.userId),
    eq(roles.id, role.id),
    eq(roles.encrypted, role.encrypted),
    eq(roles.server, role.server),
  );
  // A role without a known id can learn it on the first read. Re-query the
  // binding because the same connection can serve several reads in one run.
  const known = db
    .select({
      gameRoleId: roles.gameRoleId,
      scannedGameRoleId: scannedRoles.gameRoleId,
      scannedServerId: scannedRoles.serverId,
    })
    .from(roles)
    .leftJoin(scannedRoles, eq(scannedRoles.roleId, roles.id))
    .where(filter)
    .get();
  if (
    !known ||
    (id && known.gameRoleId && known.gameRoleId !== id) ||
    (id && known.scannedGameRoleId && known.scannedGameRoleId !== id)
  )
    throw mismatch();
  if (known.scannedServerId !== null) {
    try {
      const verifiedRoleId = Boolean(
        id && (!known.scannedGameRoleId || known.scannedGameRoleId === id),
      );
      checkProfileServer(data, known.scannedServerId, verifiedRoleId);
    } catch {
      throw mismatch();
    }
  }
  if (id || avatarUrl || power !== undefined)
    db.update(roles)
      .set({ gameRoleId: id, avatarUrl: avatarUrl ?? undefined, power })
      .where(filter)
      .run();
  if (!options.skipDailySnapshot) saveDailySnapshot(db, role.id, data, filter);
}

export function displayGameRoleId(
  key: string,
  role: Role,
  scannedId: string | null,
) {
  if (scannedId) return scannedId;
  if (role.gameRoleId) return role.gameRoleId;
  try {
    return storedGameRoleId(key, role) ?? null;
  } catch {
    // An unreadable legacy credential must not block the owner's other roles.
    return null;
  }
}

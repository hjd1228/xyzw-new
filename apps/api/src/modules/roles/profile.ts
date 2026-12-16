import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../../db/client.js";
import { saveDailySnapshot } from "../task-control/dailyStatus.js";
import { roles, type Role } from "../../db/schema/roles.js";
import { gameRoleId, readLoginRoleId, rolePower } from "../wechat/direct.js";
import { storedGameRoleId } from "../wechat/roleFiles.js";
import { readAvatarUrl } from "./avatar.js";

const nestedId = z.object({ role: z.object({ id: gameRoleId }) });

export function saveRoleProfile(db: Db, role: Role, data: unknown) {
  let id: string | undefined;
  try {
    id = readLoginRoleId(data) ?? nestedId.safeParse(data).data?.role.id;
  } catch {
    // Conflicting identity fields must not replace a known profile.
    return;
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
  if (id || avatarUrl || power !== undefined)
    db.update(roles)
      .set({ gameRoleId: id, avatarUrl: avatarUrl ?? undefined, power })
      .where(filter)
      .run();
  saveDailySnapshot(db, role.id, data, filter);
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

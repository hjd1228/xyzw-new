import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { scannedRoles } from "../../db/schema/game.js";
import { roles } from "../../db/schema/roles.js";
import type { VerifiedH5Identity } from "../../modules/game/h5Bin.js";

// Share the H5/direct-scan lock with tasks and workbench sessions. Editable
// role name/server and a standalone profile role ID are not identities.
export function verifiedSessionIdentity(db: Db, id: string) {
  return db.select({ owner: roles.userId, identity: scannedRoles })
    .from(roles).innerJoin(scannedRoles, eq(scannedRoles.roleId, roles.id))
    .where(eq(roles.id, id)).get();
}

export function verifiedAliasBusy(db: Db, owner: string, identity: VerifiedH5Identity, occupied: (id: string) => boolean) {
  return db.select({ id: roles.id })
    .from(roles).innerJoin(scannedRoles, eq(scannedRoles.roleId, roles.id))
    .where(and(eq(roles.userId, owner), eq(scannedRoles.gameRoleId, identity.gameRoleId),
      eq(scannedRoles.serverId, identity.serverId)))
    .all().some(({ id }) => occupied(id));
}

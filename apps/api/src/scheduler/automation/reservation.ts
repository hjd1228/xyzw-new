import { and, eq, ne } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { dailyActions } from "../../db/schema/game.js";
import { gameDate } from "../../modules/game/actions.js";

export function attempted(db: Db, roleId: string, key: string, day: string) {
  return !!db
    .select({ key: dailyActions.key })
    .from(dailyActions)
    .where(
      and(
        eq(dailyActions.roleId, roleId),
        eq(dailyActions.key, key),
        eq(dailyActions.day, day),
      ),
    )
    .get();
}
export function reserveOnce(db: Db, roleId: string, key: string, day: string) {
  if (day !== gameDate()) return false;
  return (
    db
      .insert(dailyActions)
      .values({ roleId, key, day })
      .onConflictDoUpdate({
        target: [dailyActions.roleId, dailyActions.key],
        set: { day },
        setWhere: ne(dailyActions.day, day),
      })
      .run().changes === 1
  );
}

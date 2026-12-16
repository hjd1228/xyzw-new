import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { and, eq, type SQL } from "drizzle-orm";
import type { DailyDefinitions } from "./dailyDefinitions.js";
import { DailyStatusSchema } from "@xyzw/contracts";
import type { Db } from "../../db/client.js";
import { roles } from "../../db/schema/roles.js";
import { dailySnapshots, dailyOutcomes } from "../../db/schema/game.js";
import { ApiError } from "../../plugins/errorHandler.js";
import { iso } from "../../plugins/auth.js";
import { shanghaiDay } from "../game/reports.js";

const snapshot = z.object({
  role: z.object({
    dailyTask: z.object({
      dailyTime: z.int().positive().max(253402300799),
      complete: z
        .record(z.string().regex(/^[1-9]\d{0,4}$/), z.int().min(-1))
        .refine((v) => Object.keys(v).length <= 256),
    }),
  }),
});
// Completion condition numbers are independent of reward IDs. Never infer success from a reservation.
const conditions = [
  [1, "daily.loginOnce", 1],
  [2, "daily.shareOnce", 1],
  [3, "daily.friendGold", 3],
  [4, "daily.recruitEnable", 2],
  [5, "daily.claimHangup5", 5],
  [6, "daily.goldTouch", 3],
  [7, "daily.openBoxes3", 3],
  [12, "daily.blackMarket", 1],
  [13, "daily.arena", 1],
  [14, "daily.collectAnyJar", 1],
] as const;
export function progressToday(data: unknown, now = Date.now()) {
  const state = snapshot.safeParse(data).data?.role.dailyTask;
  if (!state || shanghaiDay(state.dailyTime * 1000) !== shanghaiDay(now))
    return;
  return state.complete;
}
export function saveDailySnapshot(
  db: Db,
  roleId: string,
  data: unknown,
  filter: SQL | undefined,
) {
  const now = Date.now(),
    progress = progressToday(data, now);
  if (
    !progress ||
    !filter ||
    !db.select({ id: roles.id }).from(roles).where(filter).get()
  )
    return;
  const update = { progress, updatedAt: iso(now), verification: null };
  db.insert(dailySnapshots)
    .values({ roleId, day: shanghaiDay(now), ...update })
    .onConflictDoUpdate({
      target: [dailySnapshots.roleId, dailySnapshots.day],
      set: update,
    })
    .run();
}
export function verifyDailySnapshot(
  db: Db,
  roleId: string,
  day: string,
  progress: Record<string, number>,
  definitions: DailyDefinitions,
) {
  const match = and(
    eq(dailySnapshots.roleId, roleId),
    eq(dailySnapshots.day, day),
  );
  const snapshot = db.select().from(dailySnapshots).where(match).get();
  if (
    day !== shanghaiDay() ||
    !snapshot ||
    !isDeepStrictEqual(snapshot.progress, progress)
  )
    throw new ApiError(409, "CONFLICT", "角色或进度已变化，请重新读取");
  if (!definitions) return;
  const rewards: Record<string, number> = {};
  for (const [condition, , target] of conditions) {
    const row = definitions.rows.get(condition);
    if (row?.completeValue === target) rewards[condition] = row.id;
  }
  db.update(dailySnapshots)
    .set({ verification: { version: definitions.version, rewards } })
    .where(and(match, eq(dailySnapshots.updatedAt, snapshot.updatedAt)))
    .run();
}
export function recordDailyOutcome(
  db: Db,
  roleId: string,
  day: string,
  key: string,
  status: (typeof dailyOutcomes.$inferInsert)["status"],
  detail: string,
) {
  if (!conditions.some(([, k]) => k === key) || day !== shanghaiDay()) return;
  if (
    !db
      .select({ id: dailySnapshots.roleId })
      .from(dailySnapshots)
      .where(
        and(eq(dailySnapshots.roleId, roleId), eq(dailySnapshots.day, day)),
      )
      .get()
  )
    return;
  const update = { status, detail, updatedAt: iso() };
  db.insert(dailyOutcomes)
    .values({ roleId, day, key, ...update })
    .onConflictDoUpdate({
      target: [dailyOutcomes.roleId, dailyOutcomes.day, dailyOutcomes.key],
      set: update,
    })
    .run();
}
export function dailyStatus(db: Db, id: string, date: string) {
  const outcomes = new Map(
    db
      .select()
      .from(dailyOutcomes)
      .where(and(eq(dailyOutcomes.roleId, id), eq(dailyOutcomes.day, date)))
      .all()
      .map((r) => [r.key, r]),
  );
  const row = db
    .select()
    .from(dailySnapshots)
    .where(and(eq(dailySnapshots.roleId, id), eq(dailySnapshots.day, date)))
    .get();
  const items = row
    ? conditions.map(([condition, key, target]) => {
        const value = row.progress[condition];
        const rewardId = row.verification?.rewards[condition] ?? null;
        const claimed = value === -1;
        const done = claimed || (value !== undefined && value >= target);
        const outcome = outcomes.get(key);
        const hasOutcome = !done && outcome && outcome.status !== "pending";
        const progress = claimed ? null : (value ?? null);
        const claimState = claimed
          ? "claimed"
          : value === undefined
            ? "unknown"
            : !done
              ? "incomplete"
              : rewardId === null
                ? "reached"
                : "claimable";
        const detail = claimed
          ? "已领奖"
          : value === undefined
            ? "进度未知"
            : `${value}/${target}`;
        return {
          key,
          condition,
          rewardId,
          progress,
          target,
          claimState,
          status: done ? "done" : hasOutcome ? outcome.status : "pending",
          updatedAt: hasOutcome ? outcome.updatedAt : row.updatedAt,
          detail: hasOutcome ? `${detail} · ${outcome.detail}` : detail,
        };
      })
    : [];
  return DailyStatusSchema.parse({
    roleId: id,
    date,
    sampledAt: row?.updatedAt ?? null,
    configVersion: row?.verification?.version ?? null,
    items,
  });
}

import { and, eq, gte, isNotNull, lt, sql } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { operations } from "../../db/schema/game.js";
import { rewardClaims } from "../../db/schema/rewardClaim.js";
import { gameDate } from "../../modules/game/actions.js";
import { attempted } from "../automation/reservation.js";

type Kind = typeof rewardClaims.$inferSelect.kind;
export type RewardState = { timer: number; count?: number; stamp?: number };
const oldKeys = { gongfa: "daily.claimGongfa", hangup: "daily.claimHangup5" } as const;
const commands = { gongfa: "legacy_claimhangup", hangup: "system_claimhangupreward" } as const;

export function rewardCheckpoint(db: Db, roleId: string, kind: Kind, day: string, fill = false) {
  const where = and(eq(rewardClaims.roleId, roleId), eq(rewardClaims.kind, kind));
  const row = () => db.select().from(rewardClaims).where(where).get();
  const check = () => { if (gameDate() !== day) throw new Error("Reward claim day changed"); };

  function legacyIsSafe(state: RewardState) {
    if (!attempted(db, roleId, oldKeys[kind], day)) return true;
    const midnight = Date.parse(day.replaceAll("/", "-") + "T00:00:00+08:00");
    const from = new Date(midnight).toISOString(), until = new Date(midnight + 86400000).toISOString();
    const receipts = db.select({ at: operations.createdAt, receipt: operations.receipt })
      .from(operations).where(and(eq(operations.roleId, roleId), eq(operations.action, "daily-tasks"),
        gte(operations.createdAt, from), lt(operations.createdAt, until), isNotNull(operations.runId),
        sql`json_extract(${operations.receipt}, '$.command') = ${commands[kind]}`,
      )).orderBy(operations.createdAt).all();
    if (!receipts.length || receipts.some(({ receipt }) => receipt.status !== "responded" || !receipt.rewards?.some(
      reward => Number(reward.quantity) > 0 && (kind === "hangup" || reward.itemId === 37007),
    ))) return false;
    const last = Math.floor(Date.parse(receipts.at(-1)!.at) / 1000) * 1000;
    // Old markers have no baseline. Require both a reward receipt and a fresh
    // timer at or after the receipt before allowing a different claim.
    return state.timer >= last && (kind === "gongfa" || (state.count ?? 0) >= receipts.length);
  }

  function reconcile(state: RewardState) {
    check();
    const previous = row();
    if (!previous) return legacyIsSafe(state);
    if (previous.confirmedTimer !== null) return true;
    if (kind === "gongfa") {
      if (state.timer <= previous.beforeTimer) return false;
    } else {
      if (state.timer <= previous.beforeTimer) return false;
      if (previous.stamp !== null && state.stamp === undefined) return false;
      // Within a known daily cycle the count must increase or stay completed.
      // Across a reset (or without a prior daily count) only the timer is comparable.
      if (previous.stamp !== null && state.stamp === previous.stamp) {
        if (state.count === undefined || previous.beforeCount === null ||
            (previous.beforeCount < 5 ? state.count <= previous.beforeCount : state.count < 5)) return false;
      } else if (previous.stamp !== null && (previous.day === day || state.stamp! <= previous.stamp)) return false;
    }
    db.update(rewardClaims).set({ confirmedTimer: state.timer }).where(and(where,
      eq(rewardClaims.beforeTimer, previous.beforeTimer))).run();
    return true;
  }

  function begin(state: RewardState) {
    check();
    return db.transaction(() => {
      const previous = row();
      if (previous ? previous.confirmedTimer === null || state.timer <= previous.beforeTimer ||
          state.timer < previous.confirmedTimer : !legacyIsSafe(state)) return false;
      if (fill && previous && previous.stamp === state.stamp && previous.beforeCount !== null &&
          state.count !== undefined && state.count <= previous.beforeCount) return false;
      const attempt = { day, beforeTimer: state.timer, beforeCount: state.count ?? null,
        stamp: state.stamp ?? null, confirmedTimer: null };
      db.insert(rewardClaims).values({ roleId, kind, ...attempt }).onConflictDoUpdate({
        target: [rewardClaims.roleId, rewardClaims.kind], set: attempt,
      }).run();
      return true;
    }, { behavior: "immediate" });
  }

  function confirm(before: RewardState, after: number) {
    check();
    db.update(rewardClaims).set({ confirmedTimer: after }).where(and(where,
      eq(rewardClaims.beforeTimer, before.timer))).run();
  }
  return { reconcile, begin, confirm };
}

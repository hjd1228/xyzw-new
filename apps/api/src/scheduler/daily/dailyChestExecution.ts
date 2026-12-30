import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { dailyChestSteps } from "../../db/schema/chest.js";
import { attempted, reserveOnce } from "../automation/reservation.js";
import { gameDate } from "../../modules/game/actions.js";
import { iso } from "../../plugins/auth.js";

export type ChestSnapshot = { diamond: number; wood: number; remaining: number };
export type ChestExecution = ReturnType<typeof chestExecution>;

// Only at the single scheduler's startup: no previous sender is still live.
// Keep the reservation so a fresh snapshot must prove the write took effect.
export function recoverInterruptedChestSteps(db: Db) {
  db.update(dailyChestSteps).set({ status: "unknown", updatedAt: iso() })
    .where(eq(dailyChestSteps.status, "in_flight")).run();
}

export function chestExecution(db: Db, roleId: string, day: string) {
  const where = and(eq(dailyChestSteps.roleId, roleId), eq(dailyChestSteps.day, day));
  const rows = () => db.select().from(dailyChestSteps).where(where).all();
  const checkDay = () => { if (gameDate() !== day) throw new Error("Chest day changed"); };
  const currentStep = (step: string) => and(where, eq(dailyChestSteps.step, step));
  function finish(step: string, status: "unknown" | "confirmed" | "rejected") {
    checkDay();
    db.update(dailyChestSteps).set({ status, updatedAt: iso() }).where(currentStep(step)).run();
  }

  // Historical whole-day attempts lack a step ledger. Only one exactly
  // associated, proven non-consuming refusal is safe to convert. All other
  // history stays unresolved; never delete its original reservation.
  function legacyRejection(before: ChestSnapshot) {
    const date = day.replaceAll("/", "-");
    const start = new Date(date + "T00:00:00+08:00").toISOString();
    const end = new Date(Date.parse(start) + 86400000).toISOString();
    const writes = db.$client.prepare(`SELECT o.receipt, o.run_id, o.action, r.status
      FROM operation_logs o LEFT JOIN task_runs r ON r.id=o.run_id AND r.role_id=o.role_id
      WHERE o.role_id=? AND o.created_at>=? AND o.created_at<?
      AND json_extract(o.receipt,'$.command')='item_openbox' LIMIT 2`).all(roleId, start, end) as {
      receipt: string; run_id: string | null; action: string; status: string | null;
    }[];
    if (writes.length !== 1) return false;
    const write = writes[0]!;
    if (!write.run_id || write.action !== "daily-tasks" || write.status !== "failed") return false;
    const receipt = JSON.parse(write.receipt) as Record<string, unknown>;
    if (receipt.requestedResource !== "diamond-chest" || receipt.requestedCount !== 1 ||
        receipt.status !== "unconfirmed" || receipt.rewards !== null || receipt.costs !== null) return false;
    const proof = db.$client.prepare(`SELECT message FROM task_logs WHERE run_id=? ORDER BY position`).all(write.run_id) as { message: string }[];
    if (!proof.some(row => row.message.startsWith(
      "daily.openBoxes3 · 游戏拒绝本次宝箱数量（400122），已核对库存和进度未变"))) return false;
    db.insert(dailyChestSteps).values({ roleId, day, step: "diamond.1", itemId: 2005,
      number: 1, status: "rejected", beforeDiamond: before.diamond,
      beforeWood: before.wood, beforeRemaining: before.remaining, updatedAt: iso(),
    }).onConflictDoNothing().run();
    return true;
  }

  function inspect(before: ChestSnapshot) {
    checkDay();
    return db.transaction(() => {
      let steps = rows();
      if (!steps.length && attempted(db, roleId, "daily.openBoxes3", day)) {
        if (!legacyRejection(before)) return {
          blocked: "旧开箱尝试结果待核验，未重发任何动作", diamondOpened: 0,
          woodenBatches: 0, diamondRejected: false,
        };
        steps = rows();
      }
      for (const step of steps) {
        if (step.status === "in_flight") return {
          blocked: "开箱在途结果待核验，未重发任何动作",
          diamondOpened: 0, woodenBatches: 0, diamondRejected: false,
        };
        if (step.status !== "unknown") continue;
        const diamond = step.itemId === 2005;
        const difference = diamond ? step.beforeDiamond - before.diamond : step.beforeWood - before.wood;
        const otherUnchanged = diamond ? step.beforeWood === before.wood : step.beforeDiamond === before.diamond;
        // Account conservatively for a previously sent step whose exact
        // resource delta and target progress are now confirmed. Do not replay it.
        if (difference === step.number && otherUnchanged && before.remaining < step.beforeRemaining)
          finish(step.step, "confirmed");
        else return { blocked: "开箱在途或未知结果待核验，未重发任何动作",
          diamondOpened: 0, woodenBatches: 0, diamondRejected: false };
      }
      steps = rows();
      return {
        blocked: undefined,
        diamondOpened: steps.filter(s => s.itemId === 2005 && s.status === "confirmed").length,
        woodenBatches: steps.filter(s => s.itemId === 2001).length,
        diamondRejected: steps.some(s => s.itemId === 2005 && s.status === "rejected"),
      };
    }, { behavior: "immediate" });
  }

  function begin(diamond: boolean, before: ChestSnapshot) {
    checkDay();
    return db.transaction(() => {
      const steps = rows();
      if (steps.some(s => s.status === "in_flight" || s.status === "unknown")) return undefined;
      if (diamond && steps.some(s => s.itemId === 2005 && s.status === "rejected")) return undefined;
      const used = steps.filter(s => s.itemId === (diamond ? 2005 : 2001)).length;
      if (used >= (diamond ? 3 : 1)) return undefined;
      const step = diamond ? "diamond." + (used + 1) : "wood.1";
      // Keep the old overall marker as evidence, while the step key is the
      // authoritative reservation for resumable bounded work.
      reserveOnce(db, roleId, "daily.openBoxes3", day);
      const inserted = db.insert(dailyChestSteps).values({ roleId, day, step,
        itemId: diamond ? 2005 : 2001, number: diamond ? 1 : 10, status: "in_flight",
        beforeDiamond: before.diamond, beforeWood: before.wood,
        beforeRemaining: before.remaining, updatedAt: iso(),
      }).onConflictDoNothing().run().changes;
      return inserted ? step : undefined;
    }, { behavior: "immediate" });
  }
  return { inspect, begin, finish };
}

import { z } from "zod";
import { gameDate, type Send } from "../../modules/game/actions.js";
import { itemIds, readAssets } from "../../modules/game/resources.js";
import type { ResourceKey } from "@xyzw/contracts";
import { progressToday } from "../../modules/task-control/dailyStatus.js";
import { defaultPaceWait, RESOURCE_CONSUME_PACE_MS, type PaceWait } from "../../modules/game/battles.js";
import type { Settings } from "../shops.js";
import { GameFailure } from "../gameFailure.js";
import { ChestDenied } from "../dailyChests.js";
import type { ChestExecution } from "./dailyChestExecution.js";

export class PriorityChestIncomplete extends Error {}
const amount = z.union([
  z.int().nonnegative(),
  z.string().regex(/^\d{1,16}$/).transform(Number).pipe(z.int().nonnegative()),
]);
const entry = z.object({
  itemId: amount.optional(), id: amount.optional(),
  num: amount.optional(), count: amount.optional(), quantity: amount.optional(),
});
const bagSchema = z.union([z.array(entry).max(65536), z.record(z.string(), z.union([amount, entry]))]);

function checkPolicyBag(bag: unknown, keys: readonly ResourceKey[]) {
  const items = bagSchema.parse(bag);
  const required = new Set(keys.map(key => itemIds[key]));
  const seen = new Set<number>();
  for (const [key, value] of Object.entries(items)) {
    const mapId = !Array.isArray(items) && /^\d+$/.test(key) ? Number(key) : undefined;
    const ids = typeof value === "number" ? [mapId] : [mapId, value.itemId, value.id];
    const present = ids.filter((id): id is number => id !== undefined);
    if (!present.some(id => required.has(id))) continue;
    const id = present[0]!;
    if (present.some(other => other !== id) || seen.has(id))
      throw new Error("Conflicting daily item identity");
    seen.add(id);
    if (typeof value !== "number") {
      const quantities = [value.num, value.count, value.quantity].filter(n => n !== undefined);
      if (new Set(quantities).size !== 1) throw new Error("Conflicting daily item quantity");
    }
  }
}

// In a validated inventory bag, omitted zero-stock entries use the same
// zero semantics as readAssets. Compare every supplied bag; never normalize
// a missing bag or conflicting quantities into permission to spend.
export function readDailyPolicyBalances(data: unknown, keys: readonly ResourceKey[]) {
  readAssets(data);
  const role = z.object({ role: z.record(z.string(), z.unknown()) }).parse(data).role;
  const nested = z.object({ items: z.unknown() }).safeParse(role.bag).data?.items;
  const bags = [role.items, role.itemList, role.inventory, nested].filter(b => b !== undefined);
  const snapshots = bags.map(items => {
    checkPolicyBag(items, keys);
    return readAssets({ role: {
      ...role, items, itemList: undefined, inventory: undefined, bag: undefined,
    } });
  });
  return keys.map(key => {
    const values = snapshots.map(snapshot => snapshot[key]);
    const value = values[0];
    if (typeof value !== "number" || values.some(v => v !== value))
      throw new Error("Missing or conflicting daily inventory");
    return { key, value };
  });
}
const ack = z.object({ success: z.literal(true).optional() });

export async function openPriorityDailyChests(
  send: Send, settings: Settings, day: string, enabled: () => boolean,
  reserve: () => boolean, log: (message: string, level?: "warn") => void,
  wait: PaceWait = defaultPaceWait, execution?: ChestExecution,
): Promise<"opened" | "attempted" | { skipReason: string }> {
  const check = () => {
    if (gameDate() !== day || !settings()["daily.openBoxes3"] || !enabled())
      throw new Error("Chest plan changed");
  };
  const read = async () => {
    const data = await send("role_getroleinfo");
    check();
    const progress = progressToday(data);
    if (!progress) throw new Error("Missing chest progress");
    const done = progress[7] ?? 0;
    const balances = readDailyPolicyBalances(data, ["diamond-chest", "wooden-chest"]);
    return { diamond: balances[0]!.value, wood: balances[1]!.value,
      remaining: done === -1 ? 0 : Math.max(0, 3 - done) };
  };
  let before = await read(), diamondOpened = 0, woodenBatches = 0, reserved = false;
  let diamondRejected = false;
  if (execution && before.remaining) {
    const state = execution.inspect(before);
    if (state.blocked) throw new PriorityChestIncomplete(state.blocked);
    diamondOpened = state.diamondOpened;
    woodenBatches = state.woodenBatches;
    diamondRejected = state.diamondRejected;
  }
  if (!before.remaining) {
    const skipReason = "开箱日常目标已完成，不重复消费";
    log(skipReason);
    return { skipReason };
  }
  while (before.remaining) {
    check();
    const diamond = !diamondRejected && before.diamond > 0 && diamondOpened < 3;
    if (!diamond && (before.wood < 10 || woodenBatches)) {
      const message = woodenBatches || diamondOpened >= 3
        ? "本日开箱预算已达上限，官方目标仍未完成"
        : diamondRejected
          ? "钻石箱单开已被明确拒绝，木箱不足10个或已尝试，日常目标未完成"
          : "钻石箱不足，木箱不足10个或本轮已开过一批，日常目标未完成";
      // Unmet work is incomplete even if no mutation has been attempted.
      // Do not reserve a step; a later run may continue after stock arrives.
      throw new PriorityChestIncomplete(message);
    }
    let step: string | undefined;
    if (execution) {
      step = execution.begin(diamond, before);
      if (!step) throw new PriorityChestIncomplete("开箱预算或执行状态受限，结果待核验");
    } else if (!reserved) {
      if (!reserve()) return "attempted";
      reserved = true;
    }
    const itemId = diamond ? 2005 : 2001, number = diamond ? 1 : 10;
    log(diamond ? "钻石箱优先：单开1个" : "钻石箱不足：木箱10连开兜底");
    try {
      ack.parse(await send("item_openbox", { itemId, number }));
    } catch (error) {
      if (!(error instanceof GameFailure && error.rejected &&
          ["游戏服务拒绝请求（错误码 400122）", "游戏服务拒绝请求（宝箱数量不符合要求，错误码 400122）"].includes(error.message))) {
        if (step) execution!.finish(step, "unknown");
        throw error;
      }
      let rejected;
      try {
        rejected = await read();
        if (rejected.diamond !== before.diamond || rejected.wood !== before.wood ||
            rejected.remaining !== before.remaining) throw new Error("Chest rejection did not match inventory or progress");
      } catch (readError) {
        if (step) execution!.finish(step, "unknown");
        throw readError;
      }
      if (step) execution!.finish(step, "rejected");
      if (diamond) {
        // A confirmed refusal is not an uncertain mutation. Keep the same
        // reserved execution chain, disable diamonds for this run, and allow
        // only the already-budgeted one wooden batch. Never replay the claim.
        diamondRejected = true;
        before = rejected;
        log("钻石箱单开被明确拒绝且库存/进度未变，转木箱10连开一次，不再尝试钻石箱", "warn");
        continue;
      }
      throw new ChestDenied();
    }
    let after;
    try {
      after = await read();
      if ((diamond ? before.diamond - after.diamond : before.wood - after.wood) !== number)
        throw new Error("Chest inventory not confirmed");
      if (after.remaining >= before.remaining) throw new Error("Chest daily progress not confirmed");
      if (step) execution!.finish(step, "confirmed");
    } catch (error) {
      if (step) execution!.finish(step, "unknown");
      throw error;
    }
    if (diamond) diamondOpened++; else woodenBatches++;
    before = after;
    if (before.remaining) {
      await wait(RESOURCE_CONSUME_PACE_MS);
      // Voluntary waits allow other sources to finish the goal or change
      // inventory. Never spend the next batch from the pre-wait snapshot.
      before = await read();
    }
  }
  log("日常开箱已确认：钻石箱 " + diamondOpened + " 个，木箱 " + woodenBatches * 10 + " 个，目标已达成");
  return "opened";
}

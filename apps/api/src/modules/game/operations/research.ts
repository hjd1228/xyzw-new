import { z } from "zod";
import type { GameOperation } from "@xyzw/contracts";
import {
  operationLegion,
  researchOf,
  type RoleOperationRequest,
} from "@xyzw/protocol";
import { eligible, requireState, type Inspection } from "./inspection.js";
import { natural, one, positive, rows } from "./rules.js";

export const research = z.object({
  ID: positive,
  work: positive.max(6),
  researchMaxLevel: positive.max(100),
  researchType: z.literal([0, 1]),
});
const price = z.object({
  ID: positive,
  researchID: positive,
  researchLv: natural.max(100),
  researchCost: natural,
  researchCoinCost: natural,
});
const constants = z.object({
  legionCoin: z.literal(1014),
  researchResetCost: positive,
});
type Action = Extract<
  GameOperation,
  { kind: "research.reset" | "research.upgrade" }
>;
export function researchOperation(
  ctx: Inspection,
  op: Action,
): RoleOperationRequest {
  const info = rows(ctx.rules.ResearchConf, research, "ID", 256);
  const current = researchOf(ctx.actor);
  const config = constants.parse(ctx.rules.ConstantConf);
  ctx.pin(operationLegion(ctx.actor));
  if (op.kind === "research.reset") {
    // The profession number is not the hundreds digit of a research ID.
    const selected = info.filter((r) => r.work === op.type);
    requireState(selected.length > 0 && selected.length <= 32);
    const known = new Set(info.map((r) => String(r.ID)));
    requireState(Object.keys(current).every((id) => known.has(id)));
    ctx.pin(
      info
        .filter((r) => r.work !== op.type)
        .map((r) => [r.ID, current[r.ID] ?? 0]),
    );
    let changed = false;
    for (const row of selected) {
      const now = current[row.ID] ?? 0;
      requireState(now <= row.researchMaxLevel);
      changed ||= now > 0;
      ctx.change("research." + row.ID, "科技 " + row.ID, now, 0);
    }
    if (!ctx.after) {
      eligible(changed, "所选职业没有可以重置的科技");
      ctx.cost("diamond", null, config.researchResetCost, true);
    }
    return {
      command: "legion_resetresearch",
      payload: { type: op.type, advanced: false },
    };
  }
  const row = one(info.filter((r) => r.ID === op.researchId));
  ctx.pin(
    info.filter((r) => r.ID !== row.ID).map((r) => [r.ID, current[r.ID] ?? 0]),
  );
  const start = current[row.ID] ?? 0;
  const isMax = op.mode === "max";
  const target = isMax ? row.researchMaxLevel : start + 1;
  if (!ctx.after) {
    eligible(start < row.researchMaxLevel, "当前科技已满级");
    const prices = rows(
      ctx.rules.LegionResearchConf,
      price,
      "ID",
      10000,
    ).filter((r) => r.researchID === row.ID);
    let gold = 0,
      coins = 0;
    for (let level = start + 1; level <= target; level++) {
      const cost = one(prices.filter((r) => r.researchLv === level));
      gold += cost.researchCoinCost;
      coins += cost.researchCost;
    }
    requireState(gold > 0 || coins > 0);
    ctx.cost("gold", null, gold);
    ctx.cost("item", config.legionCoin, coins);
  }
  ctx.change("research." + row.ID, "科技 " + row.ID, start, target);
  return { command: "legion_research", payload: { researchId: row.ID, isMax } };
}

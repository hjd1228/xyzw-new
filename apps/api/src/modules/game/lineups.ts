import { z } from "zod";
import { parseLineupSlots } from "@xyzw/protocol";
import {
  TeamsSchema,
  TeamSnapshotSchema,
  type TeamSnapshot,
  type LineupStep,
} from "@xyzw/contracts";
import { ApiError } from "../../plugins/errorHandler.js";
import type { Send } from "./actions.js";

const conflict = (message: string) => new ApiError(409, "CONFLICT", message);
export function teams(data: unknown) {
  return TeamsSchema.parse(parseLineupSlots(data));
}
export function same(a: TeamSnapshot, b: TeamSnapshot) {
  return (
    a.teamId === b.teamId &&
    a.heroes.length === b.heroes.length &&
    a.heroes.every((hero) =>
      b.heroes.some(
        (other) =>
          hero.position === other.position && hero.heroId === other.heroId,
      ),
    )
  );
}
type PlacementStep = Extract<
  LineupStep,
  { operation: "switch_team" | "deploy_hero" | "remove_hero" }
>;
export function planPlacement(
  active: number,
  slot: TeamSnapshot,
  target: TeamSnapshot,
) {
  const steps: Array<{ step: PlacementStep; after: TeamSnapshot }> = [];
  let heroes = [...slot.heroes];
  function add(step: PlacementStep) {
    const after = TeamSnapshotSchema.parse({ teamId: target.teamId, heroes });
    steps.push({ step, after });
  }
  if (active !== target.teamId)
    add({ operation: "switch_team", teamId: target.teamId });
  // The game swaps two occupied positions and replaces an occupant when
  // deploying a benched hero. Simulate exactly the same steps for the preview.
  for (const hero of target.heroes) {
    const at = heroes.find((h) => h.position === hero.position);
    if (at?.heroId === hero.heroId) continue;
    const previous = heroes.find((h) => h.heroId === hero.heroId);
    heroes = heroes.filter((h) => h !== at && h !== previous);
    if (previous && at)
      heroes.push({ position: previous.position, heroId: at.heroId });
    heroes.push(hero);
    add({
      operation: "deploy_hero",
      heroId: hero.heroId,
      position: hero.position,
    });
  }
  for (const extra of heroes.filter(
    (h) => !target.heroes.some((t) => t.position === h.position),
  )) {
    heroes = heroes.filter((h) => h.position !== extra.position);
    add({
      operation: "remove_hero",
      heroId: extra.heroId,
      position: extra.position,
    });
  }
  return steps;
}
export type ApplyProgress = {
  plan: (steps: LineupStep[]) => void;
  begin: () => void;
  confirm: () => void;
};

export async function applyLineup(
  send: Send,
  saved: TeamSnapshot,
  expected?: TeamSnapshot,
  expectedActive?: number,
  progress?: ApplyProgress,
) {
  const target = TeamSnapshotSchema.parse(saved);
  if (!target.heroes.length) throw conflict("阵容快照为空，不能应用");
  const read = async () => {
    const state = teams(await send("presetteam_getinfo"));
    const slot = state.items.find((s) => s.teamId === target.teamId);
    if (!slot) throw conflict("游戏未返回目标卡槽，请重新同步");
    return { state, slot };
  };
  let { state, slot } = await read();
  if (
    (expectedActive !== undefined && state.active !== expectedActive) ||
    !same(slot, expected ?? target)
  )
    throw conflict("卡槽或站位与预览不符，请重新确认");
  if (!same(slot, target)) {
    const { role } = z
      .object({
        role: z.object({ heroes: z.record(z.string(), z.object({})) }),
      })
      .parse(await send("role_getroleinfo"));
    if (target.heroes.some((h) => !Object.hasOwn(role.heroes, h.heroId)))
      throw conflict("未能确认拥有全部目标武将，已停止换阵");
    const refreshed = await read();
    if (!same(refreshed.slot, slot) || refreshed.state.active !== state.active)
      throw conflict("换阵前卡槽或站位已变化，请重新预览");
  }
  const plan = planPlacement(state.active, slot, target);
  progress?.plan(plan.map(({ step }) => step));
  for (const { step, after } of plan) {
    progress?.begin();
    switch (step.operation) {
      case "switch_team":
        await send("presetteam_saveteam", { teamId: step.teamId });
        break;
      case "deploy_hero":
        await send("hero_gointobattle", {
          heroId: step.heroId,
          slot: step.position,
        });
        break;
      case "remove_hero":
        await send("hero_gobackbattle", { slot: step.position });
        break;
    }
    const checked = await read();
    if (checked.state.active !== target.teamId || !same(checked.slot, after))
      throw conflict("未确认卡槽或武将站位，已停止后续调整，请重新同步");
    progress?.confirm();
    state = checked.state;
    slot = checked.slot;
  }
  if (!same(slot, target)) throw conflict("最终站位与快照不一致，请重新同步");
  return state;
}

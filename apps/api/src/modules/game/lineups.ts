import { z } from "zod";
import { parseLineupSlots } from "@xyzw/protocol";
import {
  TeamsSchema,
  TeamSnapshotSchema,
  type TeamSnapshot,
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
export async function applyLineup(
  send: Send,
  saved: TeamSnapshot,
  expected?: TeamSnapshot,
  expectedActive?: number,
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
  if (state.active !== target.teamId) {
    await send("presetteam_saveteam", { teamId: target.teamId });
    const activated = await read();
    if (activated.state.active !== target.teamId || !same(activated.slot, slot))
      throw conflict("未确认卡槽切换结果，请重新同步");
    state = activated.state;
  }
  if (same(slot, target)) return state;
  const verify = async (next: TeamSnapshot["heroes"]) => {
    const check = await read();
    if (
      check.state.active !== target.teamId ||
      !same(check.slot, { teamId: target.teamId, heroes: next })
    )
      throw conflict("未确认武将站位，已停止后续调整，请重新同步");
    state = check.state;
    slot = check.slot;
  };
  // A move can replace the occupant or swap two heroes. Accept only the exact resulting positions.
  for (const hero of target.heroes) {
    const at = slot.heroes.find((h) => h.position === hero.position);
    if (at?.heroId === hero.heroId) continue;
    const previous = slot.heroes.find((h) => h.heroId === hero.heroId);
    const next = slot.heroes.filter((h) => h !== at && h !== previous);
    if (previous && at)
      next.push({ position: previous.position, heroId: at.heroId });
    next.push(hero);
    await send("hero_gointobattle", {
      heroId: hero.heroId,
      slot: hero.position,
    });
    await verify(next);
  }
  for (const extra of slot.heroes.filter(
    (h) => !target.heroes.some((t) => t.position === h.position),
  )) {
    await send("hero_gobackbattle", { slot: extra.position });
    await verify(slot.heroes.filter((h) => h.position !== extra.position));
  }
  if (!same(slot, target)) throw conflict("最终站位与快照不一致，请重新同步");
  return state;
}

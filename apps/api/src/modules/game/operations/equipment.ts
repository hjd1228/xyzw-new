import type { GameOperation } from "@xyzw/contracts";
import {
  artifactOf,
  crystalOf,
  operationHero,
  pearlOf,
  equipmentOf,
  requireUniqueEquipment,
  enchantLinks,
  type RoleOperationRequest,
} from "@xyzw/protocol";
import {
  eligible,
  requireState,
  unoccupied,
  type Inspection,
} from "./inspection.js";

type Action = Extract<
  GameOperation,
  {
    kind:
      | "artifact.unload"
      | "crystal.switch"
      | "pearl.unloadSkill"
      | "pearl.replaceSkill"
      | "pearl.exchangeSkill"
      | "equipment.switchQuench"
      | "equipment.enchant"
      | "equipment.cancelEnchant";
  }
>;
export function equipmentOperation(
  ctx: Inspection,
  op: Action,
): RoleOperationRequest {
  const { actor, after } = ctx;
  if ("pearlId" in op) {
    const { pearlId } = op;
    const current = pearlOf(actor, pearlId);
    ctx.pin(pearlId, current.artifactId);
    if (op.kind === "pearl.exchangeSkill") {
      const next = pearlOf(actor, op.targetPearlId);
      ctx.pin(op.targetPearlId, next.artifactId);
      if (!after)
        eligible(next.skillId !== current.skillId, "两颗鱼珠的技能相同");
      ctx.change("pearl.first", "原鱼珠技能", current.skillId, next.skillId);
      ctx.change("pearl.second", "目标鱼珠技能", next.skillId, current.skillId);
      return {
        command: "pearl_exchangeskill",
        payload: { pearlId1: pearlId, pearlId2: op.targetPearlId },
      };
    }
    if (op.kind === "pearl.replaceSkill") {
      if (!after)
        eligible(current.skillId !== op.skillId, "当前鱼珠已装备该技能");
      ctx.change("pearl.skill", "鱼珠技能", current.skillId, op.skillId);
      ctx.cost("pearl_skill", op.skillId, 1);
      return {
        command: "pearl_replaceskill",
        payload: { pearlId, skillId: op.skillId },
      };
    }
    if (!after) eligible(current.skillId > 0, "鱼珠没有已装配的技能");
    ctx.change("pearl.skill", "鱼珠技能", current.skillId, 0);
    return { command: "pearl_unloadskill", payload: { pearlId } };
  }
  const { heroId } = op;
  const h = operationHero(actor, heroId);
  if (op.kind === "artifact.unload") {
    const current = artifactOf(h);
    if (!after) {
      eligible(current.artifactId > 0, "该武将没有已装配的鱼灵");
      if (current.pearlId)
        requireState(
          pearlOf(actor, current.pearlId).artifactId === current.artifactId,
        );
    } else {
      const pinned = ctx.previous?.changes.find(
        (row) => row.key === "hero.pearl",
      );
      if (pinned && Number(pinned.before) > 0) {
        const original = pearlOf(actor, Number(pinned.before));
        requireState(
          original.artifactId === (current.artifactId || 0),
          "原鱼珠与当前鱼灵的关联关系无法核实",
        );
      }
    }
    ctx.change("hero.artifact", "鱼灵实例", current.artifactId, 0);
    if (
      current.pearlId !== null ||
      ctx.previous?.changes.some((r) => r.key === "hero.pearl")
    )
      ctx.change("hero.pearl", "配套鱼珠", current.pearlId ?? 0, 0);
    return { command: "artifact_unload", payload: { heroId } };
  }
  if (op.kind === "crystal.switch") {
    const crystal = crystalOf(h);
    if (!after)
      eligible(
        crystal.trumpId !== crystal.trumpId2,
        "两面水晶没有可核对的差异",
      );
    ctx.change(
      "crystal.current",
      "当前水晶",
      crystal.trumpId,
      crystal.trumpId2,
    );
    ctx.change(
      "crystal.other",
      "另一面水晶",
      crystal.trumpId2,
      crystal.trumpId,
    );
    ctx.watch(crystal.curTrump, crystal.transTrumpId);
    return { command: "trump_change", payload: { heroId } };
  }
  const { part } = op;
  const source = equipmentOf(h, part);
  if (op.kind === "equipment.switchQuench") {
    const [first, second] = source.ids;
    requireState(
      first && second && first !== "0" && second !== "0",
      "无法核实装备的两个洗练面",
    );
    requireUniqueEquipment(actor, [first, second]);
    ctx.pin(first, second);
    ctx.change(
      "equipment.face",
      "洗练面",
      source.active,
      source.active === 0 ? 1 : 0,
    );
    return { command: "equipment_changequench", payload: { heroId, part } };
  }
  const uid = source.ids[op.face];
  requireState(uid && uid !== "0", "无法核实来源装备实例");
  const links = enchantLinks(actor);
  const destination = links.get(uid) ?? "0";
  ctx.pin(uid);
  if (op.kind === "equipment.cancelEnchant") {
    requireUniqueEquipment(actor, [uid]);
    if (!after) {
      eligible(destination !== "0", "当前来源面没有赐福关系");
      requireUniqueEquipment(actor, [uid, destination]);
    }
    ctx.change("enchant.target", "赐福指向的装备实例", destination, "0");
    return {
      command: "equipment_cancelenchant",
      payload: { heroId, part, enchantUId: uid },
    };
  }
  const target = equipmentOf(operationHero(actor, op.targetHeroId), part);
  const active = target.ids[target.active];
  requireState(active && active !== "0", "目标装备当前面没有可核对的实例");
  requireUniqueEquipment(actor, [uid, active]);
  ctx.pin(active, target.active);
  if (!after) {
    const colors = source.colors(op.face);
    eligible(
      colors.length >= 5 && colors.includes(6),
      "赐福来源需至少五条洗练属性，且含红色属性",
    );
    unoccupied(destination === "0" && ![...links.values()].includes(active));
    ctx.watch(colors, source.active);
  }
  ctx.change("enchant.target", "赐福指向的装备实例", destination, active);
  return {
    command: "equipment_enchant",
    payload: {
      tarHeroId: op.targetHeroId,
      oriHeroId: heroId,
      oriPart: part,
      oriQuenchId: op.face,
    },
  };
}

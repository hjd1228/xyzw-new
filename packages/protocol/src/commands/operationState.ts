import { z } from "zod";
import { gameCount, gameId, sameValue } from "./queryFields.js";

const id = z.int().positive();
const uint = z.int().nonnegative();
const index = z.string().regex(/^(?:0|[1-9]\d{0,18})$/);
const map = <T extends z.ZodType>(item: T, limit = 4096) =>
  z.record(index, item).refine((v) => Object.keys(v).length <= limit);
const fields = map(z.unknown());
const actor = z.object({
  roleId: gameId,
  id: gameId.optional(),
  legionId: z.unknown().optional(),
  gold: z.unknown().optional(),
  diamond: z.unknown().optional(),
  lord: z.unknown().optional(),
  items: z.unknown().optional(),
  heroes: z.unknown().optional(),
  battleTeam: z.unknown().optional(),
  pearlMap: z.unknown().optional(),
  pearlSkillStorage: z.unknown().optional(),
  enchantMap: z.unknown().optional(),
  legionResearch: z.unknown().optional(),
  serverId: z.unknown().optional(),
  roleIndex: z.unknown().optional(),
  index: z.unknown().optional(),
});
export type OperationActor = z.infer<typeof actor>;
export function parseOperationActor(data: unknown) {
  const { role } = z.object({ role: actor }).parse(data);
  if (role.id && role.id !== role.roleId)
    throw new Error("Conflicting profile");
  return role;
}
const item = z.union([
  gameCount,
  z.object({
    itemId: id.optional(),
    id: id.optional(),
    count: gameCount.optional(),
    num: gameCount.optional(),
    quantity: gameCount.optional(),
  }),
]);
export function operationBalance(
  role: OperationActor,
  currency: "gold" | "diamond" | "item" | "pearl_skill",
  itemId: number | null,
) {
  if (currency === "gold" || currency === "diamond")
    return gameCount.parse(role[currency]);
  const key = id.parse(itemId);
  if (currency === "pearl_skill")
    return gameCount.parse(fields.parse(role.pearlSkillStorage)[key] ?? 0);
  const row = item.parse(fields.parse(role.items)[key]);
  if (typeof row === "number") return row;
  sameValue(key, row.itemId, row.id);
  return uint.parse(sameValue(row.count, row.num, row.quantity));
}

const equipped = z
  .int()
  .min(-1)
  .transform((v) => Math.max(0, v));
const hero = z.object({
  heroId: id.optional(),
  level: z.int().min(1).max(6000).optional(),
  order: uint.max(19).optional(),
  star: uint.optional(),
  color: z.unknown().optional(),
  heroFragmentId: z.unknown().optional(),
  maxStar: z.unknown().optional(),
  bookStar: z.int().min(-1).optional(),
  battleTeamSlot: z.int().min(-1).max(4).optional(),
  artifactId: equipped.nullish(),
  pearlId: equipped.nullish(),
  artifact: z.unknown().optional(),
  equipment: z.unknown().optional(),
  equips: z.unknown().optional(),
  curTrump: z.unknown().optional(),
  trumpId: z.unknown().optional(),
  trumpId2: z.unknown().optional(),
  transTrumpId: z.unknown().optional(),
  crystal: z.unknown().optional(),
});
export type OperationHero = z.infer<typeof hero>;
export function operationHero(role: OperationActor, heroId: number) {
  const h = hero.parse(fields.parse(role.heroes)[heroId]);
  if (h.heroId !== undefined && h.heroId !== heroId)
    throw new Error("Hero identity mismatch");
  return h;
}
export function growthOf(h: OperationHero) {
  return {
    level: id.max(6000).parse(h.level),
    order: uint.max(19).parse(h.order),
  };
}
const slot = z.union([
  uint,
  z.object({ heroId: uint }).transform((v) => v.heroId),
]);
export function activeHeroes(role: OperationActor) {
  const team = z
    .record(z.string().regex(/^[0-4]$/), slot)
    .parse(role.battleTeam);
  const active = Object.values(team).filter((v) => v !== 0);
  if (!active.length || new Set(active).size !== active.length)
    throw new Error("Ambiguous active team");
  for (const [position, heroId] of Object.entries(team)) {
    if (!heroId) continue;
    const hero = operationHero(role, heroId);
    if (
      hero.battleTeamSlot !== undefined &&
      hero.battleTeamSlot !== Number(position)
    )
      throw new Error("Active team and hero slot differ");
  }
  return team;
}
export const lordLevel = (role: OperationActor) =>
  z.object({ level: id }).parse(role.lord).level;
export function artifactOf(h: OperationHero) {
  const data = z
    .object({
      id: equipped.optional(),
      itemId: equipped.optional(),
      pearlId: equipped.optional(),
    })
    .nullish()
    .parse(h.artifact);
  return {
    artifactId: uint.parse(sameValue(h.artifactId, data?.itemId, data?.id)),
    pearlId: sameValue(h.pearlId, data?.pearlId),
  };
}
export function pearlOf(role: OperationActor, pearlId: number) {
  return parsePearl(fields.parse(role.pearlMap)[pearlId], pearlId);
}
function parsePearl(data: unknown, pearlId: number) {
  const row = z
    .object({
      pearlId: id.optional(),
      skillId: equipped,
      artifactId: equipped.optional(),
    })
    .parse(data);
  sameValue(pearlId, row.pearlId);
  return { skillId: row.skillId, artifactId: row.artifactId ?? null };
}
const crystal = z.object({
  trumpId: id,
  trumpId2: id,
  curTrump: z.literal([1, 2]).optional(),
  transTrumpId: z.int().min(-1).optional(),
});
export function crystalOf(h: OperationHero) {
  const other = crystal.nullish().parse(h.crystal);
  if (!other) return crystal.parse(h);
  if (h.trumpId !== undefined || h.trumpId2 !== undefined) {
    const current = crystal.parse(h);
    sameValue(current.trumpId, other.trumpId);
    sameValue(current.trumpId2, other.trumpId2);
    sameValue(current.curTrump, other.curTrump);
  }
  return other;
}

const uid = z
  .union([gameId, z.literal(0), z.literal(0n), z.literal("0")])
  .transform(String);
const face = z.literal([0, 1]);
const quench = z.object({ colorId: uint });
const attributes = z.union([
  map(quench, 12).transform(Object.values),
  z.array(quench).max(12),
]);
const gear = z.object({
  level: uint.optional(),
  forge: uint.optional(),
  quenchTimes: uint.optional(),
  quenchTimes2: uint.optional(),
  curQuenchId: face.optional(),
  enchantUId: uid.optional(),
  enchantUId2: uid.optional(),
  curEnchantUId: uid.optional(),
  quenches: z.unknown().optional(),
  quenches2: z.unknown().optional(),
});
function equipment(h: OperationHero) {
  if (h.equipment && h.equips) throw new Error("Ambiguous equipment");
  return z
    .record(z.string().regex(/^[1-4]$/), gear)
    .parse(h.equipment ?? h.equips);
}
export function equipmentOf(h: OperationHero, part: number) {
  const piece = equipment(h)[part];
  if (!piece) throw new Error("Missing equipment");
  const active = face.parse(piece.curQuenchId);
  const ids = [piece.enchantUId, piece.enchantUId2] as const;
  const current = ids[active];
  if (
    piece.curEnchantUId &&
    piece.curEnchantUId !== "0" &&
    piece.curEnchantUId !== current
  )
    throw new Error("Wrong equipment face");
  if (ids[0] && ids[0] !== "0" && ids[0] === ids[1])
    throw new Error("Ambiguous equipment faces");
  return {
    active,
    ids,
    colors: (side: 0 | 1) =>
      attributes
        .parse(side === 0 ? piece.quenches : piece.quenches2)
        .map((row) => row.colorId),
  };
}
export function gearIdentity(h: OperationHero) {
  if (h.equipment === undefined && h.equips === undefined) return null;
  return Object.entries(equipment(h)).map(([part, e]) => [
    part,
    e.level,
    e.forge,
    e.quenchTimes,
    e.quenchTimes2,
    e.curQuenchId,
    e.enchantUId,
    e.enchantUId2,
  ]);
}
export function enchantLinks(role: OperationActor) {
  const links = map(uid).parse(role.enchantMap);
  const active = Object.entries(links).filter(([, to]) => to !== "0");
  if (
    active.some(([from, to]) => from === "0" || from === to) ||
    new Set(active.map(([, to]) => to)).size !== active.length
  )
    throw new Error("Conflicting enchantment");
  return new Map(active);
}
export function uniqueEquipmentInstances(role: Pick<OperationActor, "heroes">) {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const [key, data] of Object.entries(fields.parse(role.heroes))) {
    const h = hero.parse(data);
    if (h.heroId !== undefined && String(h.heroId) !== key)
      throw new Error("Wrong equipment owner");
    if (!h.equipment && !h.equips) continue;
    for (const e of Object.values(equipment(h)))
      for (const instance of [e.enchantUId, e.enchantUId2]) {
        if (!instance || instance === "0") continue;
        if (seen.has(instance)) repeated.add(instance);
        seen.add(instance);
      }
  }
  for (const duplicate of repeated) seen.delete(duplicate);
  return seen;
}
export function requireUniqueEquipment(role: OperationActor, ids: string[]) {
  const requested = new Set(ids);
  if (requested.size !== ids.length || requested.has("0"))
    throw new Error("Invalid equipment IDs");
  const unique = uniqueEquipmentInstances(role);
  if (ids.some((id) => !unique.has(id)))
    throw new Error("Equipment identity ambiguous");
}
export function researchOf(role: OperationActor) {
  return map(uint, 512).parse(role.legionResearch);
}
export function operationLegion(role: OperationActor) {
  return gameId.parse(role.legionId);
}

// Return bounded selectors, never the original hero/gear dictionaries or UIDs.
export function operationHeroOptions(role: OperationActor) {
  const data = fields.parse(role.heroes);
  const team =
    role.battleTeam == null ? null : new Set(Object.values(activeHeroes(role)));
  const links = role.enchantMap == null ? null : enchantLinks(role);
  return Object.entries(data).map(([key, raw]) => {
    const heroId = id.min(101).max(599).parse(Number(key));
    const h = hero.parse(raw);
    sameValue(heroId, h.heroId);
    const deployed = team?.has(heroId) ?? null;
    if (
      deployed !== null &&
      h.battleTeamSlot !== undefined &&
      h.battleTeamSlot >= 0 !== deployed
    )
      throw new Error("Contradictory deployment");
    const gear = h.equipment == null && h.equips == null ? null : equipment(h);
    const current = crystal.safeParse(h.crystal ?? h);
    if (current.success) crystalOf(h);
    const artifact =
      h.artifact != null || h.artifactId != null ? artifactOf(h) : null;
    return {
      heroId,
      level: h.level ?? null,
      order: h.order ?? null,
      star: h.star ?? null,
      bookStar: h.bookStar ?? null,
      deployed,
      artifactId: artifact?.artifactId ?? null,
      pearlId: artifact?.pearlId ?? h.pearlId ?? null,
      crystals: current.success
        ? [current.data.trumpId, current.data.trumpId2]
        : null,
      equipment: gear
        ? Object.entries(gear).map(([part, row]) => ({
            part: Number(part),
            activeFace: row.curQuenchId ?? null,
            faces: [row.enchantUId, row.enchantUId2].flatMap((key, face) =>
              key && key !== "0"
                ? [{ face, granted: links?.has(key) ?? null }]
                : [],
            ),
          }))
        : null,
    };
  });
}

export function operationPearlOptions(role: OperationActor) {
  const data = fields.parse(role.pearlMap);
  const items = Object.entries(data).map(([key, raw]) => {
    const pearlId = id.parse(Number(key));
    return { pearlId, ...parsePearl(raw, pearlId) };
  });
  const storedSkills =
    role.pearlSkillStorage == null
      ? null
      : Object.entries(map(gameCount).parse(role.pearlSkillStorage)).flatMap(
          ([key, count]) =>
            count ? [{ skillId: id.parse(Number(key)), count }] : [],
        );
  return { items, storedSkills };
}

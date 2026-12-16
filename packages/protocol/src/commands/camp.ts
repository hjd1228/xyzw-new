import { z } from "zod";

const uint = z.int().nonnegative();
const defender = z.object({
  nodeId: uint.optional(),
  roleId: z.int().positive().optional(),
  defeated: z.boolean().optional(),
  challengeCnt: uint.optional(),
  failCnt: uint.optional(),
});
const roster = z.union([
  z.array(defender).max(100),
  z
    .record(z.string().regex(/^(0|[1-9]\d{0,15})$/), defender)
    .refine((rows) => Object.keys(rows).length <= 100),
]);
const reply = z.object({
  siege: z
    .object({
      attackMap: z
        .record(
          z.string().regex(/^\d{6}$/),
          z.object({
            attackCnt: uint.optional(),
          }),
        )
        .optional(),
    })
    .optional(),
  club: z
    .object({
      oppoMap: z.record(z.string().max(32), z.unknown()).optional(),
    })
    .optional(),
});
const opponent = z.object({ defenders: roster.optional() });

// Only today's roster is relevant. Array indices do not identify camp nodes.
function readCamp(data: unknown, day: string, weekday: number) {
  const { siege, club } = reply.parse(data);
  const map = siege?.attackMap;
  const used = map?.[day]?.attackCnt ?? null;
  const stale =
    !!map && !Object.hasOwn(map, day) && Object.keys(map).length > 0;
  const raw = club?.oppoMap?.[weekday];
  const defenders =
    raw === undefined ? undefined : opponent.parse(raw).defenders;
  if (!defenders || used === null) return { used, stale, targets: null };

  const nodes = new Set<number>();
  const targets = [];
  for (const [key, row] of Object.entries(defenders)) {
    const nodeId = Array.isArray(defenders)
      ? row.nodeId
      : uint.parse(Number(key));
    if (
      row.roleId === undefined ||
      nodeId === undefined ||
      (row.nodeId !== undefined && row.nodeId !== nodeId) ||
      nodes.has(nodeId)
    )
      return { used, stale, targets: null };
    nodes.add(nodeId);
    const wins = (row.challengeCnt ?? 0) - (row.failCnt ?? 0);
    if (wins < 0) return { used, stale, targets: null };
    targets.push({
      nodeId,
      roleId: row.roleId,
      challengeCnt: row.challengeCnt ?? null,
      failCnt: row.failCnt ?? null,
      defeated: row.defeated === true || wins >= 5,
    });
  }
  return { used, stale, targets };
}

export function parseCampPreview(data: unknown, day: string, weekday: number) {
  const { used, stale, targets } = readCamp(data, day, weekday);
  return {
    used,
    stale,
    targets:
      targets?.map(({ nodeId, roleId, defeated }) => ({
        nodeId,
        roleId,
        defeated,
      })) ?? null,
  };
}
const tier = z.object({
  club: z.object({ dan: z.int().min(1).max(7).catch(0) }).optional(),
});
export function parseCampRoster(data: unknown, day: string, weekday: number) {
  const { club } = tier.parse(data);
  return { ...readCamp(data, day, weekday), dan: club?.dan || null };
}

const id = z.int().positive();
const power = z.union([
  uint,
  z
    .bigint()
    .nonnegative()
    .max(10n ** 40n - 1n),
  z.string().regex(/^\d{1,40}$/),
]);
const hero = z.union([
  id,
  z.object({
    id: id.optional(),
    heroId: id.optional(),
    hid: id.optional(),
    power: power.optional(),
  }),
]);
const lineup = z.union([
  z.array(hero).min(1).max(5),
  z.record(z.string().regex(/^[0-4]$/), hero),
]);
const identity = z.object({ roleId: id.optional(), id: id.optional() });
const team = z.object({
  roleId: id.optional(),
  role: identity.optional(),
  battleTeam: lineup.optional(),
  heroes: lineup.optional(),
});
const targetTeam = z.object({
  targetId: id.optional(),
  roleId: id.optional(),
  role: identity.optional(),
  roleBattleTeam: team.optional(),
  team: team.optional(),
  battleTeam: team.optional(),
});
export function parseCampTeam(data: unknown, targetId: number) {
  const reply = targetTeam.parse(data);
  const sources = [reply.roleBattleTeam, reply.team, reply.battleTeam].filter(
    (x) => x !== undefined,
  );
  if (sources.length !== 1) return null;
  const t = sources[0];
  if (!t || (t.battleTeam && t.heroes)) return null;
  const owners = [
    reply.targetId,
    reply.roleId,
    reply.role?.roleId,
    reply.role?.id,
    t.roleId,
    t.role?.roleId,
    t.role?.id,
  ].filter((x) => x !== undefined);
  if (!owners.length || owners.some((x) => x !== targetId)) return null;
  const rows = Object.values(t.battleTeam ?? t.heroes ?? {});
  if (!rows.length) return null;
  const heroes: number[] = [];
  let total: bigint | null = 0n;
  for (const row of rows) {
    const ids =
      typeof row === "number"
        ? [row]
        : [row.id, row.heroId, row.hid].filter((x) => x !== undefined);
    const heroId = ids[0];
    if (!heroId || ids.some((x) => x !== heroId) || heroes.includes(heroId))
      return null;
    heroes.push(heroId);
    if (typeof row === "number" || row.power === undefined) total = null;
    else if (total !== null) total += BigInt(row.power);
  }
  return {
    heroes: heroes.sort((a, b) => a - b),
    teamPower: total?.toString() ?? null,
  };
}

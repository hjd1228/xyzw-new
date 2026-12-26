import { z } from "zod";

const key = z.string().regex(/^[1-9]\d{0,31}$/);
const id = z
  .union([key, z.int().positive(), z.bigint().positive()])
  .transform(String)
  .pipe(key);
const name = z
  .string()
  .trim()
  .max(100)
  .nullish()
  .transform((v) => v || null);
const power = z
  .union([z.string(), z.int().nonnegative(), z.bigint().nonnegative()])
  .transform(String)
  .pipe(z.string().regex(/^\d{1,40}$/))
  .nullish()
  .transform((v) => v ?? null);
const uint = z.union([
  z.int().nonnegative(),
  z
    .string()
    .regex(/^\d{1,16}$/)
    .transform(Number)
    .pipe(z.int().nonnegative()),
]);
const identity = z.object({ name, serverId: id.nullish(), power });
const score = z
  .union([
    z
      .number()
      .finite()
      .min(Number.MIN_SAFE_INTEGER)
      .max(Number.MAX_SAFE_INTEGER)
      .transform(Math.trunc),
    z
      .bigint()
      .min(BigInt(Number.MIN_SAFE_INTEGER))
      .max(BigInt(Number.MAX_SAFE_INTEGER))
      .transform(Number),
    z
      .string()
      .trim()
      .regex(/^-?\d{1,16}(?:\.\d+)?$/)
      .transform((v) => Math.trunc(Number(v))),
  ])
  .pipe(z.int())
  .nullish()
  .transform((v) => v ?? null);
const ranked = identity.extend({
  rank: uint.nullish().transform((v) => v || null),
  score,
});
const redCount = uint.nullish().catch(undefined);
const player = ranked.extend({
  roleId: id,
  red: redCount,
  headImg: z.string().max(1024).nullish(),
  headUrl: z.string().max(1024).nullish(),
  avatar: z.string().max(1024).nullish(),
  avatarUrl: z.string().max(1024).nullish(),
  roleInfo: z.object({ headImg: z.string().max(1024).nullish() }).nullish(),
});
const club = ranked.extend({
  id: id.optional(),
  legionId: id.optional(),
  announcement: z.string().trim().max(2000).nullish(),
  redQuench: redCount,
});
function rows<T extends z.ZodType>(item: T, limit: number) {
  return z.union([
    z.array(item).max(limit),
    z
      .record(z.string().regex(/^\d{1,32}$/), item)
      .refine((v) => Object.keys(v).length <= limit)
      .transform((v) => Object.values(v)),
  ]);
}
function sorted<T extends { rank: number | null }>(
  items: T[],
  getId: (row: T) => string,
) {
  if (new Set(items.map(getId)).size !== items.length)
    throw new Error("Duplicate ranking identity");
  return items.sort((a, b) =>
    a.rank === b.rank
      ? 0
      : a.rank === null
        ? 1
        : b.rank === null
          ? -1
          : a.rank - b.rank,
  );
}
export function parsePlayerRanking(data: unknown, board: "server" | "peak") {
  const body = z
    .object({ list: rows(player, 1000), rankType: z.int().optional() })
    .parse(data);
  if (board === "peak" && body.rankType !== undefined && body.rankType !== 1)
    throw new Error("Unexpected arena rank type");
  return sorted(
    body.list.map(({ roleId, name, serverId, power, rank, score, red, headImg, headUrl, avatar, avatarUrl, roleInfo }) => ({
      playerId: roleId,
      name,
      serverId: serverId ?? null,
      power,
      rank,
      score,
      redQuench: red ?? null,
      avatarUrl: headImg ?? headUrl ?? avatarUrl ?? avatar ?? roleInfo?.headImg ?? null,
    })),
    (r) => r.playerId,
  );
}
export function parseClubRanking(
  data: unknown,
  range?: { startRank: number; endRank: number },
) {
  const list = range
    ? z
        .object({
          legionList: rows(club, 100),
          startRank: z.literal(range.startRank).optional(),
          endRank: z.literal(range.endRank).optional(),
        })
        .parse(data).legionList
    : z.object({ list: rows(club, 1000) }).parse(data).list;
  return sorted(
    list.map(
      ({
        id, legionId, rank, name, serverId, power, score, announcement, redQuench,
      }) => {
        const clubId = id ?? legionId;
        if (!clubId || (legionId && legionId !== clubId))
          throw new Error("Invalid club rank identity");
        if (
          range &&
          rank !== null &&
          (rank < range.startRank || rank > range.endRank)
        )
          throw new Error("Rank outside requested group");
        return {
          clubId,
          rank,
          name,
          serverId: serverId ?? null,
          power,
          score,
          redQuench: redQuench ?? null,
          announcement,
        };
      },
    ),
    (r) => r.clubId,
  );
}

const member = identity.extend({
  roleId: id.optional(),
  id: id.optional(),
  roleName: name,
  realServerId: id.nullish(),
  areaId: id.nullish(),
  headImg: z.string().max(1024).nullish(),
  headUrl: z.string().max(1024).nullish(),
  avatar: z.string().max(1024).nullish(),
  avatarUrl: z.string().max(1024).nullish(),
  roleInfo: z
    .object({
      headImg: z.string().max(1024).nullish(),
      serverId: id.nullish(),
    })
    .nullish(),
  custom: z
    .object({
      name,
      power,
      headImg: z.string().max(1024).nullish(),
      serverId: id.nullish(),
    })
    .nullish(),
});
const roster = z.object({
  id: id.optional(),
  legionId: id.optional(),
  name,
  members: z.union([
    z.record(key, member).refine((v) => Object.keys(v).length <= 500),
    z.array(member).max(500),
  ]),
});
export function parseClubRoster(data: unknown) {
  const { info, legionData } = z
    .object({
      info: z
        .union([
          roster.extend({ legionData: z.never().optional() }),
          z.object({ legionData: roster, members: z.never().optional() }),
        ])
        .optional(),
      legionData: roster.optional(),
    })
    .parse(data);
  const group = info?.legionData ?? (info?.members ? info : legionData);
  if (!group || (info && legionData))
    throw new Error("Missing or ambiguous tower roster");
  const clubId = group.id ?? group.legionId;
  if (!clubId || (group.legionId && group.legionId !== clubId))
    throw new Error("Invalid tower club");
  const ids = new Set<string>();
  const items = Object.entries(group.members).map(([key, m]) => {
    const mapId = Array.isArray(group.members) ? undefined : key;
    const playerId = m.roleId ?? m.id ?? mapId;
    if (
      !playerId ||
      ids.has(playerId) ||
      (m.id && m.id !== playerId) ||
      (mapId && mapId !== playerId)
    )
      throw new Error("Invalid tower member identity");
    ids.add(playerId);
    return {
      playerId,
      name: m.name ?? m.roleName ?? m.custom?.name ?? null,
      power: m.power ?? m.custom?.power ?? null,
      serverId:
        m.serverId ??
        m.custom?.serverId ??
        m.roleInfo?.serverId ??
        m.realServerId ??
        m.areaId ??
        null,
      avatarUrl:
        m.headImg ??
        m.headUrl ??
        m.avatarUrl ??
        m.avatar ??
        m.roleInfo?.headImg ??
        m.custom?.headImg ??
        null,
    };
  });
  return { clubId, clubName: group.name, items };
}
export function parseTowerRanking(
  group: ReturnType<typeof parseClubRoster>,
  data: unknown,
) {
  const rawObj = z.record(z.string(), z.unknown()).parse(data);
  const empty = Object.keys(rawObj).length === 0;
  const { memberScores, legionId } = z
    .object({
      legionId: id.optional(),
      memberScores: z
        .record(key, uint)
        .refine((v) => Object.keys(v).length <= 500)
        .optional(),
    })
    .parse(rawObj);
  if (!empty && memberScores === undefined)
    throw new Error("Missing tower memberScores");
  if (legionId && legionId !== group.clubId)
    throw new Error("Tower scores for another club");
  const remaining = new Map(Object.entries(memberScores ?? {}));
  const items = group.items.map((m) => {
    const towerId = remaining.get(m.playerId);
    remaining.delete(m.playerId);
    return {
      ...m,
      progress:
        towerId === undefined
          ? null
          : {
              towerId,
              chapter: Math.floor(towerId / 10) + 1,
              floor: (towerId % 10) + 1,
            },
    };
  });
  items.sort((a, b) => {
    const diff = (b.progress?.towerId ?? -1) - (a.progress?.towerId ?? -1);
    if (diff) return diff;
    const x = BigInt(a.power ?? -1),
      y = BigInt(b.power ?? -1);
    return x === y
      ? a.playerId.length - b.playerId.length ||
          a.playerId.localeCompare(b.playerId)
      : x > y
        ? -1
        : 1;
  });
  return { ...group, items, unmatchedCount: remaining.size };
}

const owner = z.object({ roleId: id.optional(), id: id.optional() });
const opponentIdentity = z.object({
  roleId: id.optional(),
  targetId: id.optional(),
  role: owner.optional(),
});
const opponentHero = z.object({
  heroId: z.int().positive().optional(),
  id: z.int().positive().optional(),
  name: z.string().max(100).optional(),
  heroName: z.string().max(100).optional(),
  level: z.int().nonnegative().optional(),
  power,
  fightPower: power,
});
const lineup = z.record(z.string().regex(/^[0-4]$/), opponentHero);
const opponentReply = opponentIdentity.extend({
  roleBattleTeam: opponentIdentity.extend({ battleTeam: lineup }).optional(),
  teamInfo: opponentIdentity.extend({ team: lineup }).optional(),
});
export function parseOpponent(data: unknown, targetId: number) {
  const r = opponentReply.parse(data);
  const team = r.roleBattleTeam ?? r.teamInfo;
  if (!team || (r.roleBattleTeam && r.teamInfo))
    throw new Error("Missing or ambiguous opponent lineup");
  const owners = [r, team]
    .flatMap((x) => [x.targetId, x.roleId, x.role?.id, x.role?.roleId])
    .filter((x) => x !== undefined);
  if (owners.some((x) => x !== String(targetId)))
    throw new Error("Opponent identity mismatch");
  const seen = new Set<number>();
  const heroes = Object.entries(
    "battleTeam" in team ? team.battleTeam : team.team,
  ).map(([pos, h]) => {
    const heroId = h.heroId ?? h.id;
    if (!heroId || (h.id !== undefined && h.id !== heroId) || seen.has(heroId))
      throw new Error("Invalid opponent hero");
    seen.add(heroId);
    return {
      slot: Number(pos) + 1,
      heroId,
      name: h.name ?? h.heroName,
      level: h.level,
      power: h.power ?? h.fightPower ?? undefined,
    };
  });
  return { heroes, verified: owners.length > 0 };
}

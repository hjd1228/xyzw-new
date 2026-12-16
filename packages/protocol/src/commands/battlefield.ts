import { z } from "zod";

const uint = z.int().nonnegative();
const id = z
  .union([
    z.string().regex(/^[1-9]\d{0,31}$/),
    uint.positive(),
    z.bigint().positive(),
  ])
  .transform(String);
const coordinate = z.string().regex(/^-?\d{1,4}_-?\d{1,4}$/);
const building = z.object({
  id: coordinate,
  type: uint,
  point: uint,
  hP: uint.optional(),
  maxHP: uint.optional(),
  belongsLegionId: z
    .union([z.literal([-1, 0, "0", "-1"]).transform(() => null), id])
    .nullish(),
});
const legion = z.object({
  id,
  name: z.string().trim().min(1).max(100),
  killCnt: uint,
  blessingScore: uint,
  announcement: z.string().trim().max(2000).nullish().catch(null),
});
const role = z.object({ legionID: id, isOnline: z.boolean(), revive: uint });
function rows<T extends z.ZodType>(item: T, limit: number) {
  return z
    .record(z.string(), item)
    .transform(Object.values)
    .refine((rows) => rows.length <= limit);
}
const snapshot = z.object({
  battlefield: z.object({
    buildingData: rows(building, 5000),
    legions: rows(legion, 500),
    roles: rows(role, 10000),
  }),
});
export function parseBattlefield(data: unknown) {
  const { buildingData, legions, roles } = snapshot.parse(data).battlefield;
  const groups = new Map(
    legions.map((group) => [
      group.id,
      {
        id: group.id,
        name: group.name,
        kills: group.killCnt,
        participants: 0,
        online: 0,
        revives: 0,
        score: group.blessingScore,
        announcement: group.announcement,
        scoreParts: {
          blessing: group.blessingScore,
          core: 0,
          goldJar: 0,
          silverJar: 0,
          headquarters: 0,
          smallPoint: 0,
          other: 0,
        },
      },
    ]),
  );
  if (groups.size !== legions.length) throw new Error("Duplicate club");
  for (const member of roles) {
    const team = groups.get(member.legionID);
    if (!team) throw new Error("Missing club");
    team.participants++;
    if (member.isOnline) team.online++;
    team.revives += member.revive;
  }
  const positions = new Set<string>();
  const buildings = buildingData.map((item) => {
    if (positions.has(item.id)) throw new Error("Duplicate building");
    positions.add(item.id);
    const clubId = item.belongsLegionId ?? null;
    if (clubId) {
      const team = groups.get(clubId);
      if (!team) throw new Error("Missing building owner");
      const category =
        (
          [
            "other",
            "smallPoint",
            "smallPoint",
            "silverJar",
            "headquarters",
            "goldJar",
            "core",
          ] as const
        )[item.type] ?? "other";
      team.scoreParts[category] += item.point;
      team.score = uint.parse(team.score + item.point);
    }
    return {
      id: item.id,
      type: item.type,
      clubId,
      point: item.point,
      hp: item.hP,
      maxHp: item.maxHP,
    };
  });
  return {
    buildings,
    clubs: [...groups.values()].sort((a, b) => b.score - a.score),
  };
}

import { z } from "zod";

const positive = z.union([
  z.int().positive(),
  z
    .string()
    .regex(/^[1-9]\d{0,15}$/)
    .transform(Number)
    .pipe(z.int().positive()),
]);
const battleId = z
  .union([z.int().positive(), z.bigint().positive(), z.string()])
  .transform(String)
  .pipe(z.string().regex(/^[1-9]\d{0,39}$/));
const accepted = z.object({ success: z.literal(true).optional() });

function one<T extends string | number>(values: (T | undefined)[]) {
  const known = new Set(values.filter((v): v is T => v !== undefined));
  if (known.size !== 1) throw new Error("Missing or ambiguous battle identity");
  return [...known][0]!;
}

const version = accepted.extend({
  version: positive.optional(),
  battleVersion: positive.optional(),
  battleData: z.object({ version: positive.optional() }).optional(),
});
export function parseBattleVersion(data: unknown) {
  const result = version.parse(data);
  return one([
    result.battleData?.version,
    result.version,
    result.battleVersion,
  ]);
}

const right = z.object({ roleId: positive.optional() });
const receipt = accepted.extend({
  battleId: battleId.optional(),
  targetId: positive.optional(),
  oppositeId: positive.optional(),
  battleData: z
    .object({
      id: battleId.optional(),
      targetId: positive.optional(),
      accept: right.optional(),
      rightTeam: right.optional(),
      result: z.unknown().optional(),
    })
    .optional(),
});

// Battle IDs are opaque. Converting a BON int64 to Number can merge two fights.
export function parseBattleId(data: unknown, targetId?: number) {
  const result = receipt.parse(data);
  const battle = result.battleData;
  if (targetId !== undefined) {
    const raw = battle?.result;
    const details = z
      .object({ accept: right.optional(), defender: right.optional() })
      .nullish()
      .parse(
        typeof raw === "string"
          ? JSON.parse(z.string().max(262144).parse(raw))
          : raw,
      );
    one([
      targetId,
      result.targetId,
      result.oppositeId,
      battle?.targetId,
      battle?.accept?.roleId,
      battle?.rightTeam?.roleId,
      details?.accept?.roleId,
      details?.defender?.roleId,
    ]);
  }
  return one([battle?.id, result.battleId]);
}

const record = z.record(z.string(), z.unknown());
const area = accepted.extend({
  areaArena: record.refine((area) => Object.keys(area).length > 0),
});
export function checkArenaArea(data: unknown) {
  area.parse(data);
}

const candidate = z.object({
  roleId: positive.optional(),
  targetId: positive.optional(),
  id: positive.optional(),
  lineupType: z.unknown().optional(),
  lineup: z.unknown().optional(),
  teamType: z.unknown().optional(),
});
const candidates = z.union([
  z.array(candidate).max(500),
  z
    .record(z.string(), candidate)
    .transform(Object.values)
    .pipe(z.array(candidate).max(500)),
]);
const lineupType = z.string().trim().min(1).max(48);
const lists = [
  "targets",
  "target",
  "targetList",
  "roleList",
  "rankList",
  "list",
];

export function parseArenaTargets(data: unknown) {
  const body = Array.isArray(data) ? { list: data } : record.parse(data);
  accepted.parse(body);
  const fields = lists.filter((key) => Object.hasOwn(body, key));
  if (fields.length > 1) throw new Error("Ambiguous arena target lists");
  const rows = fields.length
    ? candidates.parse(body[fields[0]!])
    : [candidate.parse(body)];
  const seen = new Set<number>();
  return rows.map((row) => {
    const targetId = one([row.roleId, row.targetId, row.id]);
    if (seen.has(targetId)) throw new Error("Duplicate arena target");
    seen.add(targetId);
    const labels = [row.lineupType, row.lineup, row.teamType].filter(
      (v) => v != null,
    );
    const types = new Set(labels.map((v) => lineupType.safeParse(v).data));
    return {
      targetId,
      lineupType: types.size === 1 ? [...types][0] : undefined,
    };
  });
}

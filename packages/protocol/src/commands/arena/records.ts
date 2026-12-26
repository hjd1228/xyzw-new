import { createHash } from "node:crypto";
import { z } from "zod";
import {
  arenaBody,
  arenaFormation,
  arenaId,
  arenaIdentity,
  arenaImage,
  arenaList,
  arenaName,
  arenaRows,
  arenaSide,
  arenaUint,
} from "./players.js";

const recordId = z
  .union([
    z.int().nonnegative(),
    z.bigint().nonnegative(),
    z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[^\p{Cc}]+$/u),
  ])
  .transform(String);
const signed = z
  .union([
    z.int(),
    z
      .string()
      .regex(/^-?\d{1,16}$/)
      .transform(Number),
  ])
  .pipe(z.int());
const result = z.object({
  isWin: z.boolean().nullish(),
  sponsor: arenaSide.nullish(),
  attacker: arenaSide.nullish(),
  accept: arenaSide.nullish(),
  defender: arenaSide.nullish(),
  defense: arenaSide.nullish(),
  defence: arenaSide.nullish(),
  opponent: arenaSide.nullish(),
  target: arenaSide.nullish(),
  leftTeam: arenaSide.nullish(),
  rightTeam: arenaSide.nullish(),
});
const wire = z.object({
  id: recordId.nullish(),
  recordId: recordId.nullish(),
  recordName: recordId.nullish(),
  created: arenaUint.nullish(),
  createTime: arenaUint.nullish(),
  createdAt: arenaUint.nullish(),
  isWin: z.boolean().nullish(),
  isAttack: z.boolean().nullish(),
  oppositeId: arenaId.nullish(),
  targetId: arenaId.nullish(),
  roleId: arenaId.nullish(),
  oppositeName: arenaName,
  name: arenaName,
  roleName: arenaName,
  oppositeHead: arenaImage,
  oppositeHeadImg: arenaImage,
  oppositeHeadUrl: arenaImage,
  oppositeAvatar: arenaImage,
  headImg: arenaImage,
  headUrl: arenaImage,
  avatarUrl: arenaImage,
  avatar: arenaImage,
  scoreDelta: signed.nullish(),
  pointDelta: signed.nullish(),
  scoreChange: signed.nullish(),
  pointChange: signed.nullish(),
  score: signed.nullish(),
  point: signed.nullish(),
  result: z.unknown().optional(),
  battleData: result
    .extend({ id: recordId.nullish(), result: z.unknown().optional() })
    .nullish(),
});
type Wire = z.infer<typeof wire>;
type Side = z.infer<typeof arenaSide>;

function readDetail(value: unknown) {
  if (value == null || value === "") return {};
  const data: unknown =
    typeof value === "string"
      ? JSON.parse(z.string().max(262144).parse(value))
      : value;
  return result.parse(data);
}

function opponentOf(row: Wire, selfId: string | null) {
  const detail = readDetail(row.result ?? row.battleData?.result);
  const battle = row.battleData;
  const sides: { side: Side; id: string | null; attack?: boolean }[] = [];
  for (const source of [detail, battle]) {
    if (!source) continue;
    const add = (side: Side | null | undefined, attack?: boolean) => {
      if (side)
        sides.push({
          side,
          id: arenaIdentity([side.roleId, side.targetId]),
          attack,
        });
    };
    // Attack is from the current role's perspective, so its rival defends.
    for (const side of [
      source.accept,
      source.defender,
      source.defense,
      source.defence,
      source.rightTeam,
    ])
      add(side, true);
    for (const side of [source.sponsor, source.attacker, source.leftTeam])
      add(side, false);
    add(source.opponent);
    add(source.target);
  }
  const explicit = arenaIdentity([row.oppositeId, row.targetId]);
  if (explicit && explicit === selfId)
    throw new Error("Arena opponent is self");
  const others = sides.filter((s) => !s.id || s.id !== selfId);
  const match = explicit ? others.find((s) => s.id === explicit) : undefined;
  const bySelf = selfId
    ? sides.find((s) => s.id === selfId && s.attack !== undefined)
    : undefined;
  const attack =
    row.isAttack ?? match?.attack ?? (bySelf ? !bySelf.attack : undefined);
  const valid = others.filter((s) => !explicit || !s.id || s.id === explicit);
  // Some envelopes use roleId for the owner. Prefer a directed side over
  // that weak alias, especially before the first profile read identifies us.
  const directional =
    attack === undefined ? undefined : valid.find((s) => s.attack === attack);
  const soleOther =
    selfId && new Set(valid.map((s) => s.id).filter(Boolean)).size === 1
      ? valid.find((s) => s.id)
      : undefined;
  const picked =
    match ??
    directional ??
    valid.find((s) => s.attack === undefined) ??
    soleOther;
  const opponent = picked?.side;
  const alias =
    row.roleId !== selfId &&
    !sides.some((s) => s.id === row.roleId && s.attack !== attack)
      ? row.roleId
      : null;
  const opponentRoleId = explicit ?? picked?.id ?? alias ?? null;
  const direction =
    attack === undefined ? "unknown" : attack ? "attack" : "defense";
  const attackerWon = detail.isWin ?? battle?.isWin;
  const isWin =
    row.isWin ??
    (attack === undefined || attackerWon == null
      ? null
      : attack === attackerWon);
  return {
    direction,
    opponentRoleId,
    isWin,
    opponentName:
      row.oppositeName ??
      opponent?.name ??
      opponent?.roleName ??
      opponent?.roleInfo?.name ??
      opponent?.roleInfo?.roleName ??
      row.name ??
      row.roleName ??
      null,
    oppositeHead:
      row.oppositeHead ??
      row.oppositeHeadImg ??
      row.oppositeHeadUrl ??
      row.oppositeAvatar ??
      opponent?.headImg ??
      opponent?.headUrl ??
      opponent?.avatarUrl ??
      opponent?.avatar ??
      opponent?.roleInfo?.headImg ??
      opponent?.roleInfo?.headUrl ??
      opponent?.roleInfo?.avatarUrl ??
      opponent?.roleInfo?.avatar ??
      row.headImg ??
      row.headUrl ??
      row.avatarUrl ??
      row.avatar ??
      null,
    detectedLineupType: opponent
      ? arenaFormation(opponent, opponentRoleId).lineupType
      : null,
  } as const;
}

function parseRecord(value: unknown, selfId: string | null) {
  const row = wire.parse(value);
  const time = row.created ?? row.createTime ?? row.createdAt;
  if (!time) throw new Error("Missing arena record time");
  const foughtAt = z.iso
    .datetime()
    .parse(new Date(time < 1e12 ? time * 1000 : time).toISOString());
  const opponent = opponentOf(row, selfId);
  const change =
    row.scoreDelta ?? row.pointDelta ?? row.scoreChange ?? row.pointChange;
  const score = row.score ?? row.point;
  // Signed delta fields are authoritative, including zero. Some servers
  // supply an unsigned score instead of the delta on a loss.
  const scoreDelta =
    change ??
    (score == null
      ? null
      : score > 0 && opponent.isWin === false
        ? -score
        : score);
  if (
    !opponent.opponentRoleId &&
    !opponent.opponentName &&
    opponent.isWin == null &&
    scoreDelta == null
  )
    throw new Error("Missing arena record evidence");
  const id =
    row.id ??
    row.recordId ??
    row.recordName ??
    row.battleData?.id ??
    "derived-" +
      createHash("sha256")
        .update(
          JSON.stringify([
            foughtAt,
            opponent.direction,
            opponent.opponentRoleId ?? opponent.opponentName,
            opponent.isWin,
            scoreDelta,
          ]),
        )
        .digest("hex");
  return { id, foughtAt, ...opponent, scoreDelta, source: "game" as const };
}

export function parseArenaRecords(data: unknown, selfId: string | null) {
  const body = arenaBody(data);
  if (Object.keys(body).length === 0) return [];
  const field = arenaList(body, [
    "list",
    "records",
    "recordList",
    "battleRecords",
  ]);
  if (!field) throw new Error("Missing arena records");
  const ownId = selfId === null ? null : arenaId.parse(selfId);
  return arenaRows(body[field], 1000).map((v) => parseRecord(v, ownId));
}

import { z } from "zod";
import { parseReceipt } from "./receipts.js";
import {
  boundedRows,
  gameCount,
  gameId,
  gamePower,
  gameText,
  gameTime,
  readField,
  sameValue,
} from "./queryFields.js";

const optionalId = z.preprocess(
  (v) => (v === 0 || v === "0" || v === "" ? null : v),
  gameId.nullish(),
);
const attack = z
  .object({
    created: gameTime,
    roleId: optionalId,
    name: gameText,
    legionName: gameText,
    monsterId: gameCount.nullish(),
    difficulty: gameCount.nullish(),
    isWin: z.boolean().nullish(),
    power: gamePower.nullish(),
    rewards: z.unknown().optional(),
  })
  .refine((r) => r.roleId || r.name || r.monsterId);
export function parseCampAttacks(data: unknown) {
  const obj = z.record(z.string(), z.unknown()).parse(data);
  if (Object.keys(obj).length === 0 || obj.records === null) return [];
  return boundedRows(attack, 1000)
    .parse(readField(data, ["records"]))
    .map((r) => ({
      foughtAt: new Date(r.created).toISOString(),
      opponentId: r.roleId ?? null,
      name: r.name,
      clubName: r.legionName,
      power: r.power ?? null,
      monsterId: r.monsterId || null,
      difficulty: r.difficulty ?? null,
      isWin: r.isWin ?? null,
      rewards: parseReceipt({ reward: r.rewards }).rewards,
    }));
}

const draw = z.object({
  created: gameTime.nullish(),
  time: gameTime.nullish(),
  createTime: gameTime.nullish(),
  reward: z.unknown().optional(),
  randReward: z.unknown().optional(),
  rewardIdx: gameCount.nullish(),
});
export function parseCampDraws(data: unknown) {
  const obj = z.record(z.string(), z.unknown()).parse(data);
  if (Object.keys(obj).length === 0) return { items: [], last: true };
  const items = boundedRows(draw, 100)
    .parse(readField(data, ["records"]))
    .map((row) => {
      const created = sameValue(row.created, row.time, row.createTime);
      if (!created) throw new Error("Missing draw time");
      const reward =
        row.reward != null && row.randReward != null
          ? null
          : (parseReceipt({ reward: [row.reward ?? row.randReward] })
              .rewards?.[0] ?? null);
      return {
        createdAt: new Date(created).toISOString(),
        rewardIndex: row.rewardIdx ?? null,
        reward,
      };
    });
  return { items, last: z.boolean().parse(readField(data, ["last"])) };
}

const rank = z.object({
  rank: gameCount.nullish(),
  legionId: optionalId,
  id: optionalId,
  roleId: optionalId,
  serverId: optionalId,
  serverViewId: optionalId,
  viewId: optionalId,
  name: gameText,
  nickname: gameText,
  legionName: gameText,
  power: gamePower.nullish(),
  score: gameCount.nullish(),
  sRScore: gameCount.nullish(),
  dan: gameCount.nullish(),
});
const containers = [
  "rankData",
  "rankInfo",
  "result",
  "rawData",
  "data",
  "info",
];
function ranked(row: z.infer<typeof rank>) {
  return {
    name: row.name ?? row.nickname,
    power: row.power ?? null,
    rank: row.rank || null,
    score: row.score ?? row.sRScore ?? null,
    serverId: row.serverId ?? row.serverViewId ?? row.viewId ?? null,
  };
}
function player(row: z.infer<typeof rank>) {
  return {
    ...ranked(row),
    playerId: gameId.parse(row.roleId),
    clubName: row.legionName,
  };
}
function group(row: z.infer<typeof rank>) {
  return {
    ...ranked(row),
    name: row.name ?? row.legionName ?? row.nickname,
    clubId: gameId.parse(sameValue(row.id, row.legionId)),
    division: row.dan ?? null,
  };
}
export function parseCampRanking(data: unknown, kind: "group" | "player") {
  const list = readField(data, ["list", "rankList", "records"], containers);
  const rows = boundedRows(rank, kind === "group" ? 500 : 1000).parse(list);
  rows.sort((a, b) => (a.rank || Infinity) - (b.rank || Infinity));
  if (kind === "group") return { items: rows.map(group) };
  const mine = readField(data, ["myRank"], containers);
  const myRank = mine == null ? null : player(rank.parse(mine));
  const items = rows.map(player);
  const self = items.find((r) => r.playerId === myRank?.playerId);
  if (self && myRank) {
    sameValue(self.rank, myRank.rank);
    sameValue(self.score, myRank.score);
  }
  return { items, myRank };
}

import { z } from "zod";
import { gameCount, gameId, gameMap } from "./queryFields.js";

const id = z.int().positive();
const flags = z.record(
  z.string().regex(/^\d{1,9}$/),
  z.union([gameCount, z.boolean()]),
);
const dayMap = z
  .record(z.string().regex(/^\d{6}$/), flags)
  .refine((rows) => Object.keys(rows).length <= 100);
const tower = z.object({
  roleId: gameId.optional(),
  energy: gameCount.optional(),
  towerId: gameCount.optional(),
  taskMap: dayMap.optional(),
  taskClaimMap: dayMap.optional(),
  legionPrivilege: flags.optional(),
});
const board = z.object({
  roleId: gameId.optional(),
  actType: z.literal(1).optional(),
  actId: id.optional(),
  taskMap: flags.optional(),
  costTotalCnt: gameCount.optional(),
  costClaimCnt: gameCount.optional(),
  gridMap: z.unknown().optional(),
});
function unwrap(data: unknown, key: string) {
  const root = gameMap.parse(data);
  if (root.success === false) throw new Error("Game read rejected");
  return Object.hasOwn(root, key) ? root[key] : root;
}
export function parseOperationTower(data: unknown, roleId: string) {
  const row = tower.parse(unwrap(data, "evoTower"));
  if (row.roleId && row.roleId !== roleId) throw new Error("Wrong tower owner");
  return row;
}
export function parseOperationBoard(data: unknown, roleId: string) {
  const row = board.parse(unwrap(data, "mergeBox"));
  if (row.roleId && row.roleId !== roleId) throw new Error("Wrong board owner");
  return row;
}
const coord = z.string().regex(/^(?:[0-9]|[12][0-9]|3[01])$/);
const cell = z.object({
  gridType: gameCount,
  gridItemId: gameCount,
  gridConfId: gameCount,
  isLock: z.boolean(),
  openCnt: gameCount.optional(),
});
export function parseMergeGrid(data: unknown) {
  const grid = z.record(coord, z.record(coord, cell)).parse(data);
  const cells = Object.entries(grid).flatMap(([x, column]) =>
    Object.entries(column).map(([y, item]) => ({ x, y, ...item })),
  );
  if (!cells.length) throw new Error("Missing merge grid");
  return cells;
}
export function operationParticipants(data: unknown, legionId: string) {
  const root = gameMap.parse(data);
  if (Object.keys(root).length === 0) return 0;
  const members = z
    .record(z.string().regex(/^[1-9]\d{0,31}$/), gameCount)
    .refine((rows) => Object.keys(rows).length <= 500);
  const info = z
    .object({
      legionId: gameId.optional(),
      memberScores: members.optional(),
      scores: members.optional(),
      scoreMap: members.optional(),
    })
    .parse(root);
  const lists = [info.memberScores, info.scores, info.scoreMap].filter(
    (v) => v !== undefined,
  );
  if ((info.legionId && info.legionId !== legionId) || lists.length !== 1)
    throw new Error("Wrong or ambiguous legion participants");
  return Object.keys(lists[0]!).length;
}
const prize = z.object({ type: id, itemId: gameCount.optional(), value: id });
export function parseRewardPool(
  data: unknown,
  roleId: string,
  legionId: string,
) {
  const { club, siege } = z
    .object({
      club: z.object({ legionId: gameId, phase: z.string().regex(/^\d{6}$/) }),
      siege: z.object({
        roleId: gameId,
        boxId: id,
        poolRewards: z.array(prize).min(1).max(10),
      }),
    })
    .parse(data);
  if (club.legionId !== legionId || siege.roleId !== roleId)
    throw new Error("Wrong reward pool");
  return {
    phase: club.phase,
    boxId: siege.boxId,
    rewards: siege.poolRewards.map((row, index) => ({
      index,
      type: row.type,
      itemId: row.itemId ?? 0,
      quantity: row.value,
    })),
  };
}

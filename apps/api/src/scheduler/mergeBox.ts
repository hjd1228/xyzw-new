import { z } from "zod";
import type { RoleSettingValues } from "@xyzw/contracts";
import type { Send } from "../modules/game/actions.js";
import { shanghaiDay } from "../modules/game/reports.js";

const uint = z.int().nonnegative();
const axis = z.string().regex(/^(?:[0-9]|[12][0-9]|3[01])$/);
const cell = z.object({
  gridConfId: uint,
  gridItemId: uint,
  isLock: z.boolean().default(false),
});
const taskId = z.string().regex(/^[1-9]\d{0,9}$/);
const info = z.object({
  mergeBox: z.object({
    freeEnergy: uint.optional(),
    costTotalCnt: uint.optional(),
    gridMap: z.record(axis, z.record(axis, cell)).optional(),
    taskMap: z.record(taskId, uint).optional(),
    taskClaimMap: z.record(taskId, z.union([uint, z.boolean()])).optional(),
  }),
});
type Board = z.infer<typeof info>["mergeBox"];
type Position = { gridX: number; gridY: number };
function pair(grid: Board["gridMap"]) {
  const first = new Map<number, Position>();
  for (const [x, column] of Object.entries(grid ?? {})) {
    for (const [y, item] of Object.entries(column)) {
      if (item.isLock || item.gridConfId !== 0 || !item.gridItemId) continue;
      const targetPos = { gridX: Number(x), gridY: Number(y) };
      const sourcePos = first.get(item.gridItemId);
      if (sourcePos) return { sourcePos, targetPos, itemId: item.gridItemId };
      first.set(item.gridItemId, targetPos);
    }
  }
}
export async function mergeBox(send: Send, settings: () => RoleSettingValues) {
  const day = shanghaiDay();
  const enabled = (
    key:
      | "dungeon.weirdTowerKey"
      | "dungeon.weirdTowerMergeReward"
      | "dungeon.weirdTowerAutoMerge",
  ) => {
    const v = settings();
    return v["dungeon.weirdTowerEnable"] && v[key] && shanghaiDay() === day;
  };
  const auto = () => enabled("dungeon.weirdTowerAutoMerge");
  const rewards = () => enabled("dungeon.weirdTowerMergeReward");
  if (!auto() && !rewards() && !enabled("dungeon.weirdTowerKey")) return;
  const activity = { actType: 1 };
  const read = async () =>
    info.parse(await send("mergebox_getinfo", activity)).mergeBox;
  let board = await read();
  if (enabled("dungeon.weirdTowerKey") && (board.freeEnergy ?? 0) > 0) {
    await send("mergebox_claimfreeenergy", activity);
    board = await read();
    if (board.freeEnergy !== 0) throw new Error("Free items not confirmed");
  }
  const available = async () =>
    z
      .object({ evoTower: z.object({ lotteryLeftCnt: uint }) })
      .parse(await send("evotower_getinfo")).evoTower.lotteryLeftCnt;
  let left = auto() ? await available() : 0;
  for (let i = 0; i < 100 && left > 0 && auto(); i++) {
    const n = board.costTotalCnt;
    if (n === undefined) throw new Error("Missing box progress");
    const pos =
      n < 2 ? { gridX: 4, gridY: 5 } : { gridX: n < 102 ? 7 : 6, gridY: 3 };
    await send("mergebox_openbox", { ...activity, pos });
    board = await read();
    const after = await available();
    if (board.costTotalCnt !== n + 1 || after !== left - 1)
      throw new Error("Box opening not confirmed");
    left = after;
  }
  for (let i = 0; i < 100 && auto(); i++) {
    const match = pair(board.gridMap);
    if (!match) break;
    const { sourcePos, targetPos, itemId } = match;
    await send("mergebox_mergeitem", { ...activity, sourcePos, targetPos });
    board = await read();
    const result = board.gridMap?.[targetPos.gridX]?.[targetPos.gridY];
    const source = board.gridMap?.[sourcePos.gridX]?.[sourcePos.gridY];
    if (
      !result?.gridItemId ||
      result.gridItemId === itemId ||
      source?.gridItemId === itemId
    )
      throw new Error("Merge not confirmed");
  }
  const eligible = Object.keys(board.taskMap ?? {}).filter(
    (id) => board.taskMap?.[id] && !board.taskClaimMap?.[id],
  );
  for (const id of eligible.slice(0, 100)) {
    if (!rewards()) break;
    if (!board.taskMap?.[id] || board.taskClaimMap?.[id]) continue;
    await send("mergebox_claimmergeprogress", {
      ...activity,
      taskId: Number(id),
    });
    board = await read();
    if (!board.taskClaimMap?.[id])
      throw new Error("Merge reward not confirmed");
  }
}

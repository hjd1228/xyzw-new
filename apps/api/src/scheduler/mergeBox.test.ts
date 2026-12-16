import { test } from "node:test";
import assert from "node:assert/strict";
import { commands } from "@xyzw/protocol";
import { RoleSettingValuesSchema } from "@xyzw/contracts";
import type { Send } from "../modules/game/actions.js";
import { mergeBox } from "./mergeBox.js";

function setup() {
  const values = RoleSettingValuesSchema.parse({
    "dungeon.weirdTowerEnable": true,
    "dungeon.weirdTowerKey": true,
    "dungeon.weirdTowerMergeReward": true,
    "dungeon.weirdTowerAutoMerge": true,
  });
  const grid = (gridItemId: number, isLock = false, gridConfId = 0) => ({
    gridItemId,
    isLock,
    gridConfId,
  });
  const board = {
    freeEnergy: 1,
    costTotalCnt: 1,
    taskMap: { 1: 0, 2: 1, 3: 2 },
    taskClaimMap: { 2: 1, 3: 0 },
    gridMap: {
      1: {
        1: grid(8, true),
        2: grid(8, false, 1),
        3: grid(8),
        4: grid(8),
        5: grid(9),
      },
    },
  };
  const state = { left: 2, stale: false, stopAfterFirst: false };
  const calls: string[] = [];
  const send: Send = async (command, payload) => {
    commands[command].payload.parse(payload ?? {});
    calls.push(command);
    switch (command) {
      case "mergebox_getinfo":
        return { mergeBox: board };
      case "evotower_getinfo":
        return { evoTower: { lotteryLeftCnt: state.left } };
      case "mergebox_claimfreeenergy":
        board.freeEnergy = 0;
        break;
      case "mergebox_openbox":
        assert.deepEqual(
          payload?.pos,
          board.costTotalCnt === 1
            ? { gridX: 4, gridY: 5 }
            : { gridX: 7, gridY: 3 },
        );
        board.costTotalCnt++;
        if (!state.stale) state.left--;
        if (state.stopAfterFirst) values["dungeon.weirdTowerEnable"] = false;
        break;
      case "mergebox_mergeitem":
        assert.deepEqual(payload?.sourcePos, { gridX: 1, gridY: 3 });
        assert.deepEqual(payload?.targetPos, { gridX: 1, gridY: 4 });
        board.gridMap[1][3] = grid(0);
        board.gridMap[1][4] = grid(10);
        break;
      case "mergebox_claimmergeprogress":
        assert.equal(payload?.taskId, 3);
        board.taskClaimMap[3] = 1;
        break;
      default:
        throw new Error("Unexpected command");
    }
    return {};
  };
  return {
    values,
    board,
    state,
    calls,
    run: () => mergeBox(send, () => values),
  };
}
test("tower merges only unlocked pairs and skips completed rewards on the next run", async () => {
  const f = setup();
  await f.run();
  await f.run();
  assert.deepEqual(
    f.calls.filter((cmd) => !cmd.endsWith("_getinfo")),
    [
      "mergebox_claimfreeenergy",
      "mergebox_openbox",
      "mergebox_openbox",
      "mergebox_mergeitem",
      "mergebox_claimmergeprogress",
    ],
  );
  assert.equal(f.board.gridMap[1][1].gridItemId, 8);
  assert.equal(f.board.gridMap[1][2].gridItemId, 8);
});
test("tower honours individual switches and mid-run cancellation", async () => {
  const f = setup();
  f.values["dungeon.weirdTowerEnable"] = false;
  await f.run();
  assert.equal(f.calls.length, 0);
  f.values["dungeon.weirdTowerEnable"] = true;
  f.values["dungeon.weirdTowerAutoMerge"] = false;
  f.values["dungeon.weirdTowerKey"] = false;
  await f.run();
  assert.deepEqual(f.calls, [
    "mergebox_getinfo",
    "mergebox_claimmergeprogress",
    "mergebox_getinfo",
  ]);
  const stopped = setup();
  stopped.state.stopAfterFirst = true;
  await stopped.run();
  assert.equal(stopped.state.left, 1);
  assert.equal(stopped.board.taskClaimMap[3], 0);
  assert.ok(!stopped.calls.includes("mergebox_mergeitem"));
});
test("unchanged tower inventory stops further use and invalid positions fail validation", async () => {
  const f = setup();
  f.state.stale = true;
  await assert.rejects(f.run(), /Box opening not confirmed/);
  assert.equal(f.calls.filter((cmd) => cmd === "mergebox_openbox").length, 1);
  const pos = { gridX: 1, gridY: 1 };
  assert.equal(
    commands.mergebox_mergeitem.payload.safeParse({
      actType: 1,
      sourcePos: pos,
      targetPos: pos,
    }).success,
    false,
  );
  assert.equal(
    commands.mergebox_openbox.payload.safeParse({
      actType: 1,
      pos: { gridX: 32, gridY: 1 },
    }).success,
    false,
  );
});

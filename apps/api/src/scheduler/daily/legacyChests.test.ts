import test from "node:test";
import assert from "node:assert/strict";
import { commands } from "@xyzw/protocol";
import { RoleSettingValuesSchema } from "@xyzw/contracts";
import type { Db } from "../../db/client.js";
import { gameDate, type Send } from "../../modules/game/actions.js";
import { GameFailure } from "../gameFailure.js";
import { openDailyChests, ChestDenied } from "../dailyChests.js";
import { reserveOnce } from "../automation/reservation.js";
import { setup } from "./testSupport.js";

// Preserve direct coverage of the legacy helper; the global daily entry no
// longer selects this strategy by obsolete per-role batch/type settings.
function legacyChests(
  db: Db, id: string,
  settings: () => ReturnType<typeof RoleSettingValuesSchema.parse>, send: Send,
  log: (message: string, level?: "warn") => void,
  _answers?: unknown, _definitions?: unknown,
  options: () => { "daily.woodenChestBatchSize"?: 3 | 10 } = () => ({}),
  wait?: (ms: number) => Promise<void>,
) {
  const v = settings(), day = gameDate();
  const ids = { wood: 2001, bronze: 2002, gold: 2003, platinum: 2004, diamond: 2005 };
  return openDailyChests(send, settings, v["daily.openBoxType"], ids[v["daily.openBoxType"]],
    3, day, () => reserveOnce(db, id, "daily.openBoxes3", day), options, log, wait);
}

test("daily.openBoxes3 falls back to single chest openings when opted out to 3 and multi-box number is rejected", async (t) => {
  const { db, id } = setup();
  t.after(() => db.$client.close());
  const settings = RoleSettingValuesSchema.parse({
    "daily.openBoxes3": true,
    "daily.openBoxType": "wood",
  });
  const nowSec = Math.floor(Date.now() / 1000);
  let chests = 10;
  const numbers: number[] = [];
  const warnings: string[] = [];
  const send: Send = async (command, payload) => {
    commands[command].payload.parse(payload ?? {});
    if (command === "role_getroleinfo") {
      return {
        role: {
          diamond: 0,
          gold: 0,
          items: { 2001: chests },
          dailyTask: { dailyTime: nowSec, complete: {} },
        },
      };
    }
    if (command === "item_openbox") {
      const n = Number(payload?.number);
      numbers.push(n);
      if (n !== 1 && n !== 10) {
        throw new GameFailure("游戏服务拒绝请求（错误码 9999999）", true);
      }
      chests -= n;
      return {};
    }
    return {};
  };
  await legacyChests(
    db,
    id,
    () => settings,
    send,
    (msg, level) => {
      if (level === "warn") warnings.push(msg);
    },
    undefined,
    undefined,
    () => ({ "daily.woodenChestBatchSize": 3 }),
    async () => {},
  );
  assert.deepEqual(numbers, [3, 1, 1, 1]);
  assert.equal(chests, 7);
  assert.ok(warnings.some((w) => w.includes("错误码 9999999")));
});

test("ten-chest batch is the default for wood and bronze boxes, skips under 10, and confirms once", async (t) => {
  const { db, id } = setup();
  t.after(() => db.$client.close());
  const settings = RoleSettingValuesSchema.parse({
    "daily.openBoxes3": true,
    "daily.openBoxType": "wood",
  });
  let stock = 9,
    done = 2;
  const writes: number[] = [];
  const dailyTime = Math.floor(Date.now() / 1000);
  const send: Send = async (cmd, body) => {
    if (cmd === "role_getroleinfo")
      return {
        role: {
          gold: 0,
          diamond: 0,
          items: { 2001: stock, 2002: stock },
          dailyTask: { dailyTime, complete: { 7: done } },
        },
      };
    if (cmd === "system_getdatabundlever") return {};
    assert.equal(cmd, "item_openbox");
    assert.equal(body?.number, 10);
    writes.push(Number(body.number));
    stock -= 10;
    done += 10;
    return {};
  };
  const run = () =>
    legacyChests(
      db,
      id,
      () => settings,
      send,
      () => {},
    );
  await run();
  assert.equal(writes.length, 0);
  stock = 45;
  await run();
  await run();
  assert.deepEqual(writes, [10]);
  assert.equal(stock, 35);
  assert.equal(done, 12);

  // Bronze chests also default to 10-at-a-time when stock >= 10.
  const b = setup();
  t.after(() => b.db.$client.close());
  const bronzeSettings = RoleSettingValuesSchema.parse({
    "daily.openBoxes3": true,
    "daily.openBoxType": "bronze",
  });
  let bronzeStock = 25,
    bronzeDone = 0;
  const bronzeWrites: Array<{ itemId: number; number: number }> = [];
  await legacyChests(
    b.db,
    b.id,
    () => bronzeSettings,
    async (cmd, body) => {
      if (cmd === "role_getroleinfo")
        return {
          role: {
            gold: 0,
            diamond: 0,
            items: { 2002: bronzeStock },
            dailyTask: { dailyTime, complete: { 7: bronzeDone } },
          },
        };
      if (cmd === "system_getdatabundlever") return {};
      assert.equal(cmd, "item_openbox");
      bronzeWrites.push({
        itemId: Number(body?.itemId),
        number: Number(body?.number),
      });
      bronzeStock -= Number(body?.number);
      bronzeDone += Number(body?.number);
      return {};
    },
    () => {},
  );
  assert.deepEqual(bronzeWrites, [{ itemId: 2002, number: 10 }]);
  assert.equal(bronzeStock, 15);
});

test("changing the batch option during preflight aborts, and explicit opt-out 3 restores exact remaining opening", async (t) => {
  const { db, id } = setup();
  t.after(() => db.$client.close());
  const settings = RoleSettingValuesSchema.parse({
    "daily.openBoxes3": true,
    "daily.openBoxType": "wood",
  });
  const dailyTime = Math.floor(Date.now() / 1000);
  const writes: number[] = [];
  let reads = 0,
    batch10 = true,
    stock = 20;
  const send: Send = async (cmd, payload) => {
    if (cmd === "role_getroleinfo") {
      if (++reads === 1) batch10 = false;
      return {
        role: {
          diamond: 0,
          gold: 0,
          items: { 2001: 33, 2003: stock },
          dailyTask: { dailyTime, complete: { 7: 2 } },
        },
      };
    }
    if (cmd === "system_getdatabundlever") return {};
    assert.equal(cmd, "item_openbox");
    writes.push(Number(payload?.number));
    stock -= Number(payload?.number);
    return {};
  };
  const run = () =>
    legacyChests(
      db,
      id,
      () => settings,
      send,
      () => {},
      undefined,
      undefined,
      () => (batch10 ? {} : { "daily.woodenChestBatchSize": 3 }),
    );
  await assert.rejects(run(), /Chest plan changed/);
  assert.deepEqual(writes, []);
  batch10 = false;
  settings["daily.openBoxType"] = "gold";
  await run();
  assert.deepEqual(writes, [1]);
});

test("a refused default 10-chest batch is never split or retried", async (t) => {
  const { db, id } = setup();
  t.after(() => db.$client.close());
  const settings = RoleSettingValuesSchema.parse({
    "daily.openBoxes3": true,
    "daily.openBoxType": "wood",
  });
  const dailyTime = Math.floor(Date.now() / 1000);
  const writes: number[] = [];
  const send: Send = async (cmd, payload) => {
    if (cmd === "role_getroleinfo")
      return {
        role: {
          diamond: 0,
          gold: 0,
          items: { 2001: 120 },
          dailyTask: { dailyTime, complete: {} },
        },
      };
    writes.push(Number(payload?.number));
    throw new GameFailure(
      "游戏服务拒绝请求（宝箱数量不符合要求，错误码 400122）",
      true,
    );
  };
  const run = () =>
    legacyChests(
      db,
      id,
      () => settings,
      send,
      () => {},
    );
  await assert.rejects(run(), ChestDenied);
  await run();
  assert.deepEqual(writes, [10]);
});

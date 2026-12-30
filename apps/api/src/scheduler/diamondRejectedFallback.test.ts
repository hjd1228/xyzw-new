import test from "node:test";
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { automationFixture } from "../test/automation.js";
import { readAutomation } from "../modules/roles/automationApproval.js";
import { dailyActions } from "../db/schema/game.js";
import { gameDate } from "../modules/game/actions.js";
import { daily } from "./daily.js";
import { GameFailure } from "./gameFailure.js";

const denied = () => new GameFailure("游戏服务拒绝请求（宝箱数量不符合要求，错误码 400122）", true);
function setup(t: TestContext, wood = 20) {
  const f = automationFixture(t, "2026-12-30T14:00:00+08:00");
  f.settings({ "daily.openBoxes3": true });
  Object.assign(f.actor, { gold: 0 });
  f.actor.items[2005] = 3; f.actor.items[2001] = wood;
  f.actor.dailyTask.complete[7] = 0;
  f.handlers.item_openbox = ({ itemId, number }) => {
    if (itemId === 2005) throw denied();
    assert.deepEqual({ itemId, number }, { itemId: 2001, number: 10 });
    f.actor.items[2001] = (f.actor.items[2001] ?? 0) - 10;
    f.actor.dailyTask.complete[7] = 3;
    return { success: true };
  };
  const run = () => daily(f.db, f.role.id,
    () => readAutomation(f.db, f.role).values, f.send,
    s => f.logs.push(s), undefined, async () => f.rules, undefined, async () => {});
  return { ...f, run, opens: () => f.actions.filter(a => a.command === "item_openbox").map(a => a.payload) };
}

test("an explicit unchanged diamond rejection opens one wooden batch and never replays across runs", async (t) => {
  const f = setup(t);
  await f.run();
  await f.run();
  assert.deepEqual(f.opens(), [{ itemId: 2005, number: 1 }, { itemId: 2001, number: 10 }]);
  assert.equal(f.actor.items[2005], 3);
  assert.equal(f.actor.items[2001], 10);
  assert.equal(f.db.select().from(dailyActions).all().filter(r => r.key === "daily.openBoxes3").length, 1);
  assert.ok(f.logs.includes("钻石箱单开被明确拒绝且库存/进度未变，转木箱10连开一次，不再尝试钻石箱"));
});

test("an explicit diamond rejection with insufficient wood cannot spend or replay", async (t) => {
  const f = setup(t, 9);
  assert.equal(await f.run(), "本轮部分失败 · 钻石箱单开已被明确拒绝，木箱不足10个或已尝试，日常目标未完成");
  await f.run();
  assert.deepEqual(f.opens(), [{ itemId: 2005, number: 1 }]);
});

test("a wooden fallback rejection is terminal and neither batch is retried", async (t) => {
  const f = setup(t);
  f.handlers.item_openbox = () => { throw denied(); };
  assert.match(String(await f.run()), /本轮部分失败/);
  await f.run();
  assert.deepEqual(f.opens(), [{ itemId: 2005, number: 1 }, { itemId: 2001, number: 10 }]);
});

test("diamond timeout is never interpreted as a safe rejection", async (t) => {
  const f = setup(t);
  f.handlers.item_openbox = () => { throw new GameFailure("指令超时"); };
  await assert.rejects(f.run(), { message: "指令超时" });
  await f.run();
  assert.deepEqual(f.opens(), [{ itemId: 2005, number: 1 }]);
});

for (const changed of ["diamond", "wood", "progress", "disabled", "read-failed"] as const) {
  test(`diamond rejection does not authorize fallback when ${changed} changes`, async (t) => {
    const f = setup(t);
    const before = f.handlers.role_getroleinfo!;
    let sent = false;
    f.handlers.item_openbox = () => {
      sent = true;
      if (changed === "diamond") f.actor.items[2005] = (f.actor.items[2005] ?? 0) - 1;
      if (changed === "wood") f.actor.items[2001] = (f.actor.items[2001] ?? 0) - 1;
      if (changed === "progress") f.actor.dailyTask.complete[7] = 1;
      if (changed === "disabled") f.settings({ "daily.openBoxes3": false });
      throw denied();
    };
    f.handlers.role_getroleinfo = (payload) => {
      if (sent && changed === "read-failed") throw new GameFailure("等待游戏回包时连接断开");
      return before(payload);
    };
    await assert.rejects(f.run());
    assert.deepEqual(f.opens(), [{ itemId: 2005, number: 1 }]);
  });
}

test("an uncertain wooden fallback keeps the original reservation and is never replayed", async (t) => {
  const f = setup(t);
  f.handlers.item_openbox = ({ itemId }) => {
    if (itemId === 2005) throw denied();
    throw new GameFailure("指令超时");
  };
  await assert.rejects(f.run(), { message: "指令超时" });
  await f.run();
  assert.deepEqual(f.opens(), [{ itemId: 2005, number: 1 }, { itemId: 2001, number: 10 }]);
});

test("an unknown diamond rejection never authorizes fallback", async (t) => {
  const f = setup(t);
  f.handlers.item_openbox = () => { throw new GameFailure("游戏服务拒绝请求（错误码 9999999）", true); };
  await assert.rejects(f.run());
  await f.run();
  assert.deepEqual(f.opens(), [{ itemId: 2005, number: 1 }]);
});

test("a preexisting whole-day attempt is not cleared by the fallback fix", async (t) => {
  const f = setup(t);
  f.db.insert(dailyActions).values({ roleId: f.role.id, key: "daily.openBoxes3", day: gameDate() }).run();
  await f.run();
  assert.deepEqual(f.opens(), []);
  assert.equal(f.db.select().from(dailyActions).all()[0]?.day, gameDate());
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { automationFixture } from "../test/automation.js";
import { readAutomation } from "../modules/roles/automationApproval.js";
import { dailyActions } from "../db/schema/game.js";
import { gameDate } from "../modules/game/actions.js";
import { daily } from "./daily.js";
import { GameFailure } from "./gameFailure.js";

const execute = (f: ReturnType<typeof automationFixture>) => daily(
  f.db, f.role.id, () => readAutomation(f.db, f.role).values,
  f.send, (text) => f.logs.push(text), undefined, async () => f.rules,
  undefined, async () => {},
);

test("a failed read-only treasure preflight never consumes the write attempt", async (t) => {
  const f = automationFixture(t);
  f.settings({ "treasure.claimWelfare": true });
  f.handlers.collection_goodslist = () => { throw new GameFailure("指令超时"); };
  f.handlers.collection_claimfreereward = () => ({});
  await assert.rejects(execute(f), /指令超时/);
  assert.deepEqual(f.db.select().from(dailyActions).all(), []);
  f.handlers.collection_goodslist = () => ({});
  await execute(f);
  assert.equal(f.actions.filter(a => a.command === "collection_claimfreereward").length, 1);
});

test("disabling treasure during its preflight prevents reservation and spending", async (t) => {
  const f = automationFixture(t);
  f.settings({ "treasure.claimWelfare": true });
  f.handlers.collection_goodslist = () => {
    f.settings({ "treasure.claimWelfare": false });
    return {};
  };
  f.handlers.collection_claimfreereward = () => ({});
  await execute(f);
  assert.ok(!f.actions.some(a => a.command === "collection_claimfreereward"));
  assert.deepEqual(f.db.select().from(dailyActions).all(), []);
});

test("an uncertain treasure write keeps its attempt and is never replayed", async (t) => {
  const f = automationFixture(t);
  f.settings({ "treasure.claimWelfare": true });
  f.handlers.collection_goodslist = () => ({});
  f.handlers.collection_claimfreereward = () => { throw new GameFailure("指令超时"); };
  await assert.rejects(execute(f), /指令超时/);
  await execute(f);
  assert.equal(f.actions.filter(a => a.command === "collection_claimfreereward").length, 1);
  assert.equal(f.db.select().from(dailyActions).all()[0]?.key, "treasure.claimWelfare");
});

test("an explicitly unpurchased card cannot suppress a distinct permanent card", async (t) => {
  const f = automationFixture(t);
  f.settings({ "daily.welfareCard": true });
  f.handlers.role_getroleinfo = () => ({ role: { ...f.actor,
    cardTime: { 4003: { lastClaimTime: f.actor.dailyTask.dailyTime - 86400 } },
  } });
  f.handlers.card_claimreward = ({ cardId }) => {
    if (cardId === 1)
      throw new GameFailure("游戏服务拒绝请求（没有购买该月卡，不能领取每日奖励）", true);
    return {};
  };
  await execute(f);
  await execute(f);
  assert.deepEqual(f.actions.filter(a => a.command === "card_claimreward").map(a => a.payload.cardId), [1, 4003]);
});

test("legacy whole-card attempts prevent unsafe replay during the migration day", async (t) => {
  const f = automationFixture(t);
  f.settings({ "daily.welfareCard": true });
  f.db.insert(dailyActions).values({ roleId: f.role.id, key: "daily.welfareCard", day: gameDate() }).run();
  await execute(f);
  assert.ok(!f.actions.some(a => a.command === "card_claimreward"));
});

test("an explicit negative sharing receipt cannot be treated as successful", async (t) => {
  const f = automationFixture(t);
  f.settings({ "daily.shareOnce": true });
  f.actor.dailyTask.complete[2] = 0;
  f.handlers.system_mysharecallback = () => ({ success: false });
  await assert.rejects(execute(f), /操作未成功/);
  assert.equal(f.actions.filter(a => a.command === "system_mysharecallback").length, 1);
});

test("sharing receipts without a success field retain the legacy accepted contract", async (t) => {
  const f = automationFixture(t);
  f.settings({ "daily.shareOnce": true });
  f.actor.dailyTask.complete[2] = 0;
  f.handlers.system_mysharecallback = () => {
    f.actor.dailyTask.complete[2] = 1;
    return {};
  };
  assert.equal(await execute(f), undefined);
  assert.equal(f.actions.filter(a => a.command === "system_mysharecallback").length, 1);
});

test("an acknowledged share with unchanged official progress is incomplete without replay", async (t) => {
  const f = automationFixture(t);
  f.settings({ "daily.shareOnce": true, "daily.friendGold": true });
  f.handlers.system_mysharecallback = () => ({ success: true });
  f.handlers.friend_batch = () => {
    f.actor.dailyTask.complete[3] = 3;
    return {};
  };
  const pending = /部分未完成.*daily\.shareOnce.*0\/1.*待核验/;
  assert.match((await execute(f)) ?? "", pending);
  assert.match((await execute(f)) ?? "", pending);
  assert.equal(f.actor.dailyTask.complete[3], 3);
  assert.deepEqual(f.actions.map(a => a.command), ["system_mysharecallback", "friend_batch"]);
  f.actor.dailyTask.complete[2] = -1;
  assert.equal(await execute(f), undefined);
  assert.equal(f.actions.length, 2);
});

test("a share read-back from a different task cycle cannot confirm completion or authorize claims", async (t) => {
  const f = automationFixture(t);
  f.settings({ "daily.shareOnce": true });
  f.handlers.system_mysharecallback = () => {
    f.actor.dailyTask.dailyTime -= 1;
    f.actor.dailyTask.complete[2] = 1;
    return { success: true };
  };
  await assert.rejects(execute(f), /Daily task day changed/);
  assert.deepEqual(f.actions.map(a => a.command), ["system_mysharecallback"]);
});

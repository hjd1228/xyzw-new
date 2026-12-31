import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { eq } from "drizzle-orm";
import { automationFixture } from "../../test/automation.js";
import { readAutomation } from "../../modules/roles/automationApproval.js";
import { dailyActions, operations } from "../../db/schema/game.js";
import { rewardClaims } from "../../db/schema/rewardClaim.js";
import { logs, runs } from "../../db/schema/workbench.js";
import { randomUUID } from "node:crypto";
import { gameDate } from "../../modules/game/actions.js";
import { daily } from "../daily.js";
import { GameFailure } from "../gameFailure.js";

const gongfa = "legacy_claimhangup", hangup = "system_claimhangupreward";
const epoch = () => Math.floor(Date.now() / 1000);
function setup(t: TestContext, time = "2026-12-31T08:05:00+08:00") {
  const f = automationFixture(t, time);
  const settings = () => readAutomation(f.db, f.role).values;
  const tick = (ms: number) => t.mock.timers.tick(ms);
  const run = async (wait = async (ms: number) => { tick(ms); }) => daily(
    f.db, f.role.id, settings, f.send, m => f.logs.push(m), undefined,
    async () => f.rules, undefined, wait,
  );
  const actor = Object.assign(f.actor, { hangUp: { lastTime: epoch() - 30 } });
  const count = () => actor.dailyTask.complete[5] ?? 0;
  const sent = (key: typeof hangup | typeof gongfa) => f.actions.filter(x => x.command === key).length;
  const ledger = () => f.db.select().from(rewardClaims).all();
  const legacy = { hangUpBeginTime: epoch() - 4 * 3600 };
  f.handlers.legacy_getinfo = () => ({ roleLegacy: legacy });
  f.handlers.legacy_claimhangup = () => { legacy.hangUpBeginTime = Date.now(); };
  const applyHangup = () => {
    actor.hangUp.lastTime = epoch();
    if (count() < 5) actor.dailyTask.complete[5] = count() + 1;
  };
  f.handlers.system_claimhangupreward = applyHangup;
  const mark = (key: string) => f.db.insert(dailyActions).values({ roleId: f.role.id, key, day: gameDate() }).run();
  function receipt(command: typeof gongfa | typeof hangup, at: number, status: "responded" | "unconfirmed" = "responded") {
    f.db.insert(operations).values({ roleId: f.role.id, batchId: "test-batch", runId: "test-batch", sequence: 1,
      source: "schedule", action: "daily-tasks", createdAt: new Date(at).toISOString(), receipt: {
        command, status, requestedResource: null, requestedCount: null, costs: null,
        rewards: status === "responded" ? [{ type: 3, itemId: command === gongfa ? 37007 : 1006, quantity: "2", key: null }] : null,
      },
    }).run();
  }
  return { ...f, actor, count, legacy, tick, run, sent, ledger, mark, receipt, applyHangup };
}

test("gongfa only claims a new elapsed cycle, more than once on the same Shanghai day", async t => {
  const f = setup(t);
  f.settings({ "daily.claimGongfa": true });
  await f.run();
  assert.equal(f.sent(gongfa), 1);
  await f.run();
  assert.equal(f.sent(gongfa), 1);
  assert.ok(f.logs.some(m => m.includes("没有达到领取条件")));
  f.tick(4 * 3600000);
  await f.run();
  assert.equal(f.sent(gongfa), 2);
  assert.equal(f.ledger().length, 1);
  assert.ok(f.ledger()[0]?.confirmedTimer);
});

test("uncertain gongfa write is not replayed even across midnight with the same timer", async t => {
  const f = setup(t, "2026-12-31T23:55:00+08:00");
  f.settings({ "daily.claimGongfa": true });
  f.handlers.legacy_claimhangup = () => { throw new GameFailure("指令超时"); };
  await assert.rejects(f.run(), /指令超时/);
  f.tick(10 * 60000);
  f.actor.dailyTask.dailyTime = epoch();
  assert.match(await f.run() ?? "", /上次功法领取记录待核对/);
  assert.equal(f.sent(gongfa), 1);
  f.legacy.hangUpBeginTime = epoch() - 120;
  f.handlers.legacy_claimhangup = () => { f.legacy.hangUpBeginTime = epoch(); };
  await f.run();
  assert.equal(f.sent(gongfa), 2);
});

test("a prior same-day gongfa marker is honored unless the recorded reward and live timer prove a new cycle", async t => {
  const f = setup(t);
  f.settings({ "daily.claimGongfa": true });
  f.mark("daily.claimGongfa");
  assert.match(await f.run() ?? "", /上次功法领取记录待核对/);
  f.receipt(gongfa, Date.now() - 2 * 3600000);
  assert.match(await f.run() ?? "", /上次功法领取记录待核对/);
  f.legacy.hangUpBeginTime = epoch() - 2 * 3600;
  await f.run();
  assert.equal(f.sent(gongfa), 1);
  assert.equal(f.db.select().from(dailyActions).all().length, 1);
});

for (const proof of ["verified", "failed", "missing-readback", "older-timer"] as const) {
  test("legacy gongfa receipt lag requires verified historical evidence: " + proof, async t => {
    const f = setup(t, "2026-12-31T11:45:15+08:00");
    f.settings({ "daily.claimGongfa": true, "other.claimMail": true });
    f.handlers.mail_claimallattachment = () => ({});
    f.mark("daily.claimGongfa");
    const start = Date.parse("2026-12-31T00:01:00+08:00");
    const receiptAt = start + 2437;
    f.receipt(gongfa, receiptAt);
    f.db.insert(runs).values({ id: "test-batch", userId: f.role.userId, roleId: f.role.id,
      roleName: f.role.name, trigger: "schedule", status: proof === "failed" ? "failed" : "succeeded",
      summary: "旧版任务", startedAt: new Date(start).toISOString(), finishedAt: new Date(start + 5000).toISOString(),
    }).run();
    const messages = ["已收到回包 legacy_getinfo", "已收到回包 legacy_claimhangup"];
    if (proof !== "missing-readback") messages.push("已收到回包 legacy_getinfo");
    f.db.insert(logs).values(messages.map((message, position) => ({ id: randomUUID(), runId: "test-batch",
      position, message, level: "info" as const, createdAt: new Date(receiptAt).toISOString(),
    }))).run();
    f.legacy.hangUpBeginTime = start / 1000 - (proof === "older-timer" ? 1 : 0);
    const result = await f.run();
    assert.equal(f.sent(gongfa), proof === "verified" ? 1 : 0);
    if (proof === "verified") assert.equal(result, undefined);
    else assert.match(result ?? "", /部分失败.*本轮未下发领取指令/);
    assert.ok(f.actions.some(x => x.command === "mail_claimallattachment"));
    assert.equal(f.db.select().from(dailyActions).all().find(r => r.key === "daily.claimGongfa")?.day, gameDate());
  });
}

test("hangup 400340 after two writes resumes from official 2/5 and sends only three remaining claims", async t => {
  const f = setup(t);
  f.settings({ "daily.claimHangup": true, "daily.claimHangup5": true });
  let rejectRead = true;
  f.handlers.role_getroleinfo = () => {
    if (rejectRead && f.count() === 2) {
      rejectRead = false;
      throw new GameFailure("游戏服务拒绝请求（错误码 400340）", true);
    }
    return { role: f.actor };
  };
  await assert.rejects(f.run(), /400340/);
  assert.equal(f.sent(hangup), 2);
  assert.equal(f.ledger()[0]?.confirmedTimer, null);
  assert.equal(f.ledger()[0]?.beforeCount, 1);
  await f.run();
  assert.equal(f.count(), 5);
  assert.equal(f.sent(hangup), 5);
  await f.run();
  assert.equal(f.sent(hangup), 5);
});

test("old hangup reservation resumes only with positive receipts and matching fresh count and timer", async t => {
  const f = setup(t);
  f.settings({ "daily.claimHangup": true, "daily.claimHangup5": true });
  f.mark("daily.claimHangup5");
  f.receipt(hangup, Date.now() - 40_000);
  f.receipt(hangup, Date.now() - 30_000);
  f.actor.dailyTask.complete[5] = 1;
  assert.match(await f.run() ?? "", /已有挂机领取记录待核对/);
  f.actor.dailyTask.complete[5] = 2;
  await f.run();
  assert.equal(f.sent(hangup), 3);
});

test("an old reservation with an unconfirmed receipt is not unlocked by an unrelated progress increase", async t => {
  const f = setup(t);
  f.settings({ "daily.claimHangup": true, "daily.claimHangup5": true });
  f.mark("daily.claimHangup5");
  f.receipt(hangup, Date.now() - 40_000, "unconfirmed");
  f.actor.dailyTask.complete[5] = 2;
  assert.match(await f.run() ?? "", /已有挂机领取记录待核对/);
  assert.equal(f.sent(hangup), 0);
});

test("a second runner cannot take over a reserved reward while a write is in flight", async t => {
  const f = setup(t);
  f.settings({ "daily.claimGongfa": true });
  let entered!: () => void, release!: () => void;
  const sending = new Promise<void>(resolve => { entered = resolve; });
  const gate = new Promise<void>(resolve => { release = resolve; });
  f.handlers.legacy_claimhangup = async () => {
    entered();
    await gate;
    f.legacy.hangUpBeginTime = epoch();
  };
  const first = f.run();
  try {
    await sending;
    assert.match(await f.run() ?? "", /上次功法领取记录待核对/);
    assert.equal(f.sent(gongfa), 1);
  } finally {
    release();
    await first;
  }
});

test("uncertain hangup remains blocked on unchanged progress and respects opt-out during a wait", async t => {
  const f = setup(t);
  f.settings({ "daily.claimHangup": true, "daily.claimHangup5": true });
  f.tick(5000);
  f.handlers.system_claimhangupreward = () => { throw new GameFailure("指令超时"); };
  await assert.rejects(f.run(), /指令超时/);
  f.settings({ "other.claimMail": true });
  f.handlers.mail_claimallattachment = () => ({});
  assert.match(await f.run() ?? "", /已有挂机领取记录待核对/);
  assert.equal(f.sent(hangup), 1);
  assert.ok(f.actions.some(x => x.command === "mail_claimallattachment"));
  f.db.delete(rewardClaims).where(eq(rewardClaims.roleId, f.role.id)).run();
  f.actor.hangUp.lastTime = epoch();
  await f.run(async ms => { f.tick(ms); f.settings({ "daily.claimHangup5": false }); });
  assert.equal(f.sent(hangup), 1);
});

test("a changed game daily cycle between the initial profile and fill read cannot send a claim", async t => {
  const f = setup(t);
  f.settings({ "daily.claimHangup": true, "daily.claimHangup5": true });
  let reads = 0;
  f.handlers.role_getroleinfo = () => ({ role: { ...f.actor, dailyTask: {
    ...f.actor.dailyTask, dailyTime: f.actor.dailyTask.dailyTime - reads++,
  } } });
  await assert.rejects(f.run(), /state unavailable/);
  assert.equal(f.sent(hangup), 0);
  assert.deepEqual(f.ledger(), []);
});

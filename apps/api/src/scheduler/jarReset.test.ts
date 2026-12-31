import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { automationFixture } from "../test/automation.js";
import { resetJar } from "./jar/jarReset.js";
import { jarStatus } from "./jar/jarResetStore.js";
import { jarResetOperations } from "../db/schema/jar.js";
import { dailyActions } from "../db/schema/game.js";
import { gameDate } from "../modules/game/actions.js";
import { GameFailure } from "./gameFailure.js";

function setup(t: TestContext) {
  const f = automationFixture(t, "2026-12-30T14:00:00+08:00");
  const state = { stopTime: Math.floor(Date.now() / 1000) + 60, enabled: true };
  const delays: number[] = [];
  f.handlers.role_getroleinfo = () => ({ role: { ...f.actor, bottleHelpers: { helperStopTime: state.stopTime } } });
  f.handlers.bottlehelper_stop = () => { state.stopTime = 0; return { success: true }; };
  f.handlers.bottlehelper_start = () => { state.stopTime = Math.floor(Date.now() / 1000) + 3600; return { success: true }; };
  const run = (operationId = randomUUID(), recover = false) => resetJar({ db: f.db, role: f.role, send: f.send, recover,
    enabled: () => state.enabled, operationId, runId: operationId,
    wait: async ms => { delays.push(ms); t.mock.timers.tick(ms); }, log: m => f.logs.push(m) });
  return { ...f, run, state, delays };
}

test("active jar resets once per operation, records time, and respects success cooldown", async t => {
  const f = setup(t); const id = randomUUID();
  await f.run(id); await f.run(id); await f.run();
  assert.deepEqual(f.actions.map(a => a.command), ["bottlehelper_stop", "bottlehelper_start"]);
  assert.deepEqual(f.delays, [500]);
  assert.equal(jarStatus(f.db, f.role).operation?.phase, "completed");
  t.mock.timers.tick(300001);
  await f.run();
  assert.deepEqual(f.actions.map(a => a.command), ["bottlehelper_stop", "bottlehelper_start", "bottlehelper_stop", "bottlehelper_start"]);
});

test("expired jar starts without stopping and never claims rewards", async t => {
  const f = setup(t); f.state.stopTime = 0;
  await f.run();
  assert.deepEqual(f.actions.map(a => a.command), ["bottlehelper_start"]);
  assert.deepEqual(f.delays, []);
});

test("VIP timer with more than eight hours never sends stop, start or claim", async t => {
  const f = setup(t);
  f.state.stopTime = Math.floor(Date.now() / 1000) + 28801;
  const result = await f.run(undefined, true);
  assert.ok("vip" in result && result.vip);
  assert.deepEqual(f.actions, []);
  assert.equal(jarStatus(f.db, f.role).helperStopTime, f.state.stopTime);
});

test("an unchanged normal timer is not counted as a successful reset", async t => {
  const f = setup(t);
  const original = f.state.stopTime;
  f.handlers.bottlehelper_start = () => { f.state.stopTime = original; return { success: true }; };
  await assert.rejects(f.run(), /未确认/);
  assert.equal(jarStatus(f.db, f.role).operation?.phase, "start_sent");
});

test("a lost start is persisted and cannot be replayed by a new operation id", async t => {
  const f = setup(t);
  f.handlers.bottlehelper_start = () => { throw new GameFailure("指令超时"); };
  await assert.rejects(f.run(), { message: "指令超时" });
  assert.equal(jarStatus(f.db, f.role).operation?.phase, "start_sent");
  await assert.rejects(f.run());
  assert.deepEqual(f.actions.map(a => a.command), ["bottlehelper_stop", "bottlehelper_start"]);
});

test("a scheduled reset retries a definitively refused start only once after verifying the stopped timer", async t => {
  const f = setup(t), original = f.handlers.bottlehelper_start!;
  let starts = 0;
  f.handlers.bottlehelper_start = payload => {
    if (++starts === 1) throw new GameFailure("游戏服务拒绝请求（操作太快，请稍后再试）", true);
    return original(payload);
  };
  await f.run(undefined, true);
  assert.deepEqual(f.delays, [500, 5000]);
  assert.deepEqual(f.actions.map(a => a.command), ["bottlehelper_stop", "bottlehelper_start", "bottlehelper_start"]);
  assert.equal(jarStatus(f.db, f.role).operation?.phase, "completed");
});

test("a scheduled reset only verifies an uncertain start and never resends it", async t => {
  const f = setup(t);
  f.handlers.bottlehelper_start = () => {
    f.state.stopTime = Math.floor(Date.now() / 1000) + 3600;
    throw new GameFailure("指令超时");
  };
  await f.run(undefined, true);
  assert.deepEqual(f.actions.map(a => a.command), ["bottlehelper_stop", "bottlehelper_start"]);
  assert.equal(jarStatus(f.db, f.role).operation?.phase, "completed");
});

test("an unclassified upstream rejection never triggers an automatic write retry", async t => {
  const f = setup(t);
  f.handlers.bottlehelper_start = () => { throw new GameFailure("游戏服务拒绝请求（错误码 200350）", true); };
  await assert.rejects(f.run(undefined, true), /200350/);
  assert.deepEqual(f.actions.map(a => a.command), ["bottlehelper_stop", "bottlehelper_start"]);
  assert.equal(jarStatus(f.db, f.role).operation?.phase, "stop_confirmed");
});

test("a scheduled reset uses timer evidence after a lost stop but never reissues the stop", async t => {
  const f = setup(t);
  f.handlers.bottlehelper_stop = () => {
    f.state.stopTime = 0;
    throw new GameFailure("指令超时");
  };
  await f.run(undefined, true);
  assert.deepEqual(f.actions.map(a => a.command), ["bottlehelper_stop", "bottlehelper_start"]);
  assert.equal(jarStatus(f.db, f.role).operation?.phase, "completed");
});

test("a definitively rejected start can resume without stopping again", async t => {
  const f = setup(t), rejectedId = randomUUID(), start = f.handlers.bottlehelper_start;
  const originalDeadline = f.state.stopTime;
  f.handlers.bottlehelper_start = () => { throw new GameFailure("游戏服务拒绝请求（操作过于频繁）", true); };
  await assert.rejects(f.run(rejectedId), { message: "游戏服务拒绝请求（操作过于频繁）" });
  assert.equal(f.state.stopTime, 0);
  const rejected = jarStatus(f.db, f.role).operation;
  assert.equal(rejected?.phase, "stop_confirmed");
  assert.match(rejected?.message ?? "", /游戏拒绝启动发条/);
  assert.equal(rejected?.beforeStopTime, originalDeadline);
  await assert.rejects(f.run(rejectedId), /本批次结果未确认/);
  f.handlers.bottlehelper_start = start;
  const recoveryId = randomUUID();
  await f.run(recoveryId);
  assert.deepEqual(f.actions.map(a => a.command), ["bottlehelper_stop", "bottlehelper_start", "bottlehelper_start"]);
  const rows = f.db.select().from(jarResetOperations).all();
  assert.equal(rows.find(r => r.operationId === rejectedId)?.phase, "resolved");
  assert.equal(rows.find(r => r.operationId === recoveryId)?.phase, "completed");
  assert.equal(rows.find(r => r.operationId === recoveryId)?.beforeStopTime, originalDeadline);
});

test("a rejected read after start is not proof that the write was rejected", async t => {
  const f = setup(t), read = f.handlers.role_getroleinfo!;
  let reads = 0;
  f.handlers.role_getroleinfo = payload => {
    if (++reads === 3) throw new GameFailure("游戏服务拒绝请求（操作过于频繁）", true);
    return read(payload);
  };
  f.handlers.bottlehelper_start = () => ({ success: true });
  await assert.rejects(f.run(), /操作过于频繁/);
  assert.equal(jarStatus(f.db, f.role).operation?.phase, "start_sent");
  await assert.rejects(f.run(), /发条旧操作未确认/);
  assert.deepEqual(f.actions.map(a => a.command), ["bottlehelper_stop", "bottlehelper_start"]);
});

test("unconfirmed stop with a running readback only resolves without another stop or start", async t => {
  const f = setup(t); f.handlers.bottlehelper_stop = () => ({ success: true });
  await assert.rejects(f.run());
  await f.run();
  assert.deepEqual(f.actions.map(a => a.command), ["bottlehelper_stop"]);
  assert.equal(jarStatus(f.db, f.role).operation?.phase, "resolved");
});

test("revocation between stop and start records a recoverable confirmed stop", async t => {
  const f = setup(t); const id = randomUUID();
  await assert.rejects(resetJar({ db: f.db, role: f.role, send: f.send, enabled: () => f.state.enabled,
    operationId: id, wait: async () => { f.state.enabled = false; } }));
  assert.equal(jarStatus(f.db, f.role).operation?.phase, "stop_confirmed");
  f.state.enabled = true;
  await f.run();
  assert.deepEqual(f.actions.map(a => a.command), ["bottlehelper_stop", "bottlehelper_start"]);
});

test("a recovered start preserves the original future deadline instead of accepting a shorter timer", async t => {
  const f = setup(t), oldId = randomUUID(), oldDeadline = Math.floor(Date.now() / 1000) + 7200;
  f.state.stopTime = 0;
  f.db.insert(jarResetOperations).values({ roleId: f.role.id, operationId: oldId,
    server: f.role.server, gameRoleId: f.role.gameRoleId!, phase: "stop_confirmed",
    beforeStopTime: oldDeadline, afterStopTime: null, message: "stopped", updatedAt: new Date().toISOString() }).run();
  const newId = randomUUID();
  await assert.rejects(f.run(newId));
  const row = f.db.select().from(jarResetOperations).all().find(r => r.operationId === newId);
  assert.equal(row?.beforeStopTime, oldDeadline);
  assert.equal(row?.phase, "start_sent");
  assert.deepEqual(f.actions.map(a => a.command), ["bottlehelper_start"]);
});

test("a queued request cannot bypass a legacy uncertain daily attempt", async t => {
  const f = setup(t), id = randomUUID();
  f.db.insert(dailyActions).values({ roleId: f.role.id, key: "living.refillJarClock", day: gameDate() }).run();
  f.db.insert(jarResetOperations).values({ roleId: f.role.id, operationId: id, runId: id,
    server: f.role.server, gameRoleId: f.role.gameRoleId!, phase: "queued", message: "queued", updatedAt: new Date().toISOString() }).run();
  const result = await f.run(id);
  assert.deepEqual(result, { skipReason: "旧版当日发条尝试标记仍保留，本次仅核验计时" });
  assert.deepEqual(f.actions, []);
  await f.run();
  assert.deepEqual(f.actions, []);
  assert.equal(jarStatus(f.db, f.role).operation?.phase, "resolved");
});

test("a recovery skipped by the legacy guard keeps the original stop evidence", async t => {
  const f = setup(t), oldId = randomUUID(), oldDeadline = f.state.stopTime;
  f.state.stopTime = 0;
  f.db.insert(jarResetOperations).values({ roleId: f.role.id, operationId: oldId,
    server: f.role.server, gameRoleId: f.role.gameRoleId!, phase: "stop_confirmed",
    beforeStopTime: oldDeadline, afterStopTime: null, message: "stopped", updatedAt: new Date().toISOString() }).run();
  f.db.insert(dailyActions).values({ roleId: f.role.id, key: "living.refillJarClock", day: gameDate() }).run();
  await f.run();
  assert.equal(jarStatus(f.db, f.role).operation?.phase, "stop_confirmed");
  assert.equal(jarStatus(f.db, f.role).operation?.beforeStopTime, oldDeadline);
  assert.deepEqual(f.actions, []);
});

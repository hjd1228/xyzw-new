import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { automationFixture } from "../test/automation.js";
import { readAutomation } from "../modules/roles/automationApproval.js";
import { daily } from "./daily.js";
import { GameFailure } from "./gameFailure.js";
import { dailyActions, operations } from "../db/schema/game.js";
import { runs, logs } from "../db/schema/workbench.js";
import { gameDate } from "../modules/game/actions.js";
import Fastify from "fastify";
import { eq } from "drizzle-orm";
import { roles } from "../db/schema/roles.js";
import { seal } from "../modules/auth/crypto.js";
import { createScheduler } from "./tasks.js";
import { chestExecution } from "./daily/dailyChestExecution.js";
import { dailyChestSteps } from "../db/schema/chest.js";
import type { GameProtocolAdapter } from "@xyzw/shared";
import type { CommandName } from "@xyzw/protocol";
import type { WsEvent } from "@xyzw/contracts";

function setup(t: Parameters<typeof automationFixture>[0], wood = 0) {
  const f = automationFixture(t, "2026-12-30T14:00:00+08:00");
  Object.assign(f.actor, { gold: 0 });
  f.actor.items[2005] = 1; f.actor.items[2001] = wood;
  f.actor.dailyTask.complete[7] = 0;
  f.settings({ "daily.openBoxes3": true });
  f.handlers.item_openbox = ({ itemId, number }) => {
    if (itemId === 2005) throw new GameFailure("游戏服务拒绝请求（宝箱数量不符合要求，错误码 400122）", true);
    f.actor.items[2001] = (f.actor.items[2001] ?? 0) - Number(number);
    f.actor.dailyTask.complete[7] = 3;
    return { success: true };
  };
  const run = () => daily(f.db, f.role.id, () => readAutomation(f.db, f.role).values,
    f.send, m => f.logs.push(m), undefined, async () => f.rules, undefined, async () => {});
  const opens = () => f.actions.filter(a => a.command === "item_openbox").map(a => a.payload);
  return { ...f, run, opens };
}

test("a refused diamond with initially insufficient wood resumes wood on the next run", async (t) => {
  const f = setup(t);
  assert.match(String(await f.run()), /部分失败/);
  f.actor.items[2001] = 20;
  await f.run();
  assert.deepEqual(f.opens(), [{ itemId: 2005, number: 1 }, { itemId: 2001, number: 10 }]);
  assert.equal(f.actor.items[2001], 10);
  assert.equal(f.actor.dailyTask.complete[7], 3);
  await f.run();
  assert.equal(f.opens().length, 2);
});

test("confirmed diamond consumption resumes within the same daily cap without replay", async (t) => {
  const f = setup(t);
  f.actor.items[2005] = 2;
  f.handlers.item_openbox = ({ itemId, number }) => {
    f.actor.items[Number(itemId)] = (f.actor.items[Number(itemId)] ?? 0) - Number(number);
    f.actor.dailyTask.complete[7] = (f.actor.dailyTask.complete[7] ?? 0) + Number(number);
    return { success: true };
  };
  await f.run();
  f.actor.items[2001] = 20;
  await f.run();
  assert.deepEqual(f.opens(), [{ itemId: 2005, number: 1 }, { itemId: 2005, number: 1 }, { itemId: 2001, number: 10 }]);
});

test("an unresolved write remains uncompleted and cannot be retried from unchanged inventory", async (t) => {
  const f = setup(t, 20);
  f.handlers.item_openbox = () => { throw new GameFailure("指令超时"); };
  await assert.rejects(f.run(), { message: "指令超时" });
  const result = await f.run();
  assert.match(String(result), /部分失败.*待核验/);
  assert.deepEqual(f.opens(), [{ itemId: 2005, number: 1 }]);
});

function oldAttempt(f: ReturnType<typeof setup>, proof: boolean) {
  const day = gameDate(), runId = randomUUID(), at = new Date().toISOString();
  f.db.insert(dailyActions).values({ roleId: f.role.id, key: "daily.openBoxes3", day }).run();
  f.db.insert(runs).values({ id: runId, userId: f.role.userId, roleId: f.role.id,
    roleName: f.role.name, trigger: "manual", status: "failed", startedAt: at,
    finishedAt: at, summary: "本轮部分失败 · 游戏拒绝本次宝箱数量（400122），已核对库存和进度未变，今日不再尝试" }).run();
  if (proof) {
    f.db.insert(logs).values({ id: randomUUID(), runId, position: 0, level: "warn", createdAt: at,
      message: "daily.openBoxes3 · 游戏拒绝本次宝箱数量（400122），已核对库存和进度未变，今日不再尝试，继续其余任务" }).run();
    f.db.insert(operations).values({ roleId: f.role.id, runId, batchId: runId, sequence: 1,
      source: "manual", action: "daily-tasks", createdAt: at,
      receipt: { command: "item_openbox", status: "unconfirmed", requestedResource: "diamond-chest",
        requestedCount: 1, rewards: null, costs: null } }).run();
  }
}

test("a single historical proven non-consuming diamond refusal can resume only wood", async (t) => {
  const f = setup(t, 20); oldAttempt(f, true);
  await f.run();
  assert.deepEqual(f.opens(), [{ itemId: 2001, number: 10 }]);
  assert.equal(f.actor.items[2005], 1);
  assert.equal(f.db.select().from(dailyActions).all().length, 1);
});

test("a legacy overall marker without execution proof reports unresolved instead of completion", async (t) => {
  const f = setup(t, 20); oldAttempt(f, false);
  assert.match(String(await f.run()), /部分失败.*待核验/);
  assert.deepEqual(f.opens(), []);
});

test("daily ledger prevents another wooden batch when official progress later becomes incomplete", async (t) => {
  const f = setup(t, 30); await f.run();
  f.actor.dailyTask.complete[7] = 0;
  assert.match(String(await f.run()), /部分失败.*上限/);
  assert.deepEqual(f.opens(), [{ itemId: 2005, number: 1 }, { itemId: 2001, number: 10 }]);
});

test("a later confirmed consumption of an unknown step uses its budget, never replays it", async (t) => {
  const f = setup(t, 20);
  let failed = false;
  f.handlers.item_openbox = ({ itemId, number }) => {
    if (!failed) {
      failed = true;
      f.actor.items[2005] = 0;
      f.actor.dailyTask.complete[7] = 1;
      throw new GameFailure("指令超时");
    }
    f.actor.items[Number(itemId)] = (f.actor.items[Number(itemId)] ?? 0) - Number(number);
    f.actor.dailyTask.complete[7] = 3;
    return { success: true };
  };
  await assert.rejects(f.run(), { message: "指令超时" });
  await f.run();
  assert.deepEqual(f.opens(), [{ itemId: 2005, number: 1 }, { itemId: 2001, number: 10 }]);
});

test("an in-flight step cannot be replayed by another concurrent execution", async (t) => {
  const f = setup(t, 20);
  let sent!: () => void, release!: () => void;
  const started = new Promise<void>(r => { sent = r; });
  const gate = new Promise<void>(r => { release = r; });
  f.handlers.item_openbox = async () => {
    sent(); await gate;
    f.actor.items[2005] = 0; f.actor.dailyTask.complete[7] = 3;
    return { success: true };
  };
  const first = f.run();
  try {
    await started;
    assert.match(String(await f.run()), /部分失败.*待核验/);
    assert.deepEqual(f.opens(), [{ itemId: 2005, number: 1 }]);
  } finally { release(); await first; }
});

test("scheduler startup recovers an orphaned step only after confirming its consumption", async (t) => {
  const f = setup(t, 20);
  const ledger = chestExecution(f.db, f.role.id, gameDate());
  // Simulate termination after persisting the reservation but before saving
  // its outcome. The restarted scheduler has no live sender for this step.
  assert.equal(ledger.begin(true, { diamond: 1, wood: 20, remaining: 3 }), "diamond.1");
  const statuses = () => f.db.select().from(dailyChestSteps).all().map(row => [row.step, row.status]);
  assert.deepEqual(statuses(), [["diamond.1", "in_flight"]]);
  const app = Fastify({ logger: false });
  const adapter: GameProtocolAdapter = {
    adapterName: "chest-restart-test", isStub: false,
    getStatus: () => "disconnected", onPacket: () => () => {},
    async connect() { assert.fail("startup recovery must not connect to the game"); },
    async disconnect() {},
    async sendCommand() { assert.fail("startup recovery must not send commands"); },
  };
  try {
    createScheduler(app, f.db, { emit() {} } as never, adapter, "1".repeat(64),
      () => false, false, { answers: new Map(), bundles: new Map(), features: [] }, false);
    assert.deepEqual(statuses(), [["diamond.1", "unknown"]]);
    assert.match(String(await f.run()), /部分失败.*待核验/);
    assert.deepEqual(f.opens(), []);

    // A later read confirms the prior write, so continue with the outstanding
    // wooden batch without replaying or refunding the diamond reservation.
    f.actor.items[2005] = 0;
    f.actor.dailyTask.complete[7] = 1;
    assert.equal(await f.run(), undefined);
    assert.deepEqual(f.opens(), [{ itemId: 2001, number: 10 }]);
    assert.deepEqual(statuses(), [["diamond.1", "confirmed"], ["wood.1", "confirmed"]]);
  } finally { await app.close(); }
});

test("a failed wooden step is not repeatedly retried while its original failure stays observable", async (t) => {
  const f = setup(t, 20);
  f.handlers.item_openbox = () => { throw new GameFailure("游戏服务拒绝请求（错误码 400122）", true); };
  await f.run();
  assert.match(String(await f.run()), /部分失败.*上限/);
  assert.deepEqual(f.opens(), [{ itemId: 2005, number: 1 }, { itemId: 2001, number: 10 }]);
});

test("the original overall marker is preserved while the additive step ledger enables recovery", async (t) => {
  const f = setup(t); await f.run();
  const before = f.db.select().from(dailyActions).all();
  f.actor.items[2001] = 20; await f.run();
  assert.deepEqual(f.db.select().from(dailyActions).all(), before);
  assert.equal(f.db.$client.prepare("SELECT COUNT(*) FROM daily_chest_steps WHERE role_id=?").pluck().get(f.role.id), 2);
});

test("a new Shanghai day has an independent step budget, without deleting history", async (t) => {
  const f = setup(t); await f.run();
  t.mock.timers.tick(86400000);
  f.actor.dailyTask.dailyTime = Math.floor(Date.now() / 1000);
  f.actor.items[2001] = 20;
  await f.run();
  assert.deepEqual(f.opens(), [{ itemId: 2005, number: 1 }, { itemId: 2005, number: 1 }, { itemId: 2001, number: 10 }]);
  assert.equal(f.db.$client.prepare("SELECT COUNT(DISTINCT day) FROM daily_chest_steps WHERE role_id=?").pluck().get(f.role.id), 2);
});

for (const wood of [0, 5]) {
  test(`unmet chest goal with no spendable stock is partial failure and resumes later (wood=${wood})`, async (t) => {
    const f = setup(t, wood); f.actor.items[2005] = 0;
    assert.equal(await f.run(), "本轮部分失败 · 钻石箱不足，木箱不足10个或本轮已开过一批，日常目标未完成");
    assert.equal(f.actor.dailyTask.complete[7], 0);
    assert.deepEqual(f.opens(), []);
    assert.deepEqual(f.db.select().from(dailyActions).all(), []);
    assert.equal(f.db.$client.prepare('SELECT COUNT(*) FROM daily_chest_steps').pluck().get(), 0);
    f.actor.items[2001] = 20;
    await f.run();
    assert.deepEqual(f.opens(), [{ itemId: 2001, number: 10 }]);
    assert.equal(f.actor.dailyTask.complete[7], 3);
  });
}

test("a scheduler run cannot succeed while an enabled chest goal lacks stock", async (t) => {
  const f = setup(t, 5); f.actor.items[2005] = 0;
  const key = "1".repeat(64);
  const current = { ...f.role, encrypted: seal(key, `role:${f.role.userId}:${f.role.id}`, "isolated-chest-token") };
  f.db.update(roles).set({ encrypted: current.encrypted }).where(eq(roles.id, current.id)).run();
  const app = Fastify({ logger: false });
  let connected = false;
  const adapter: GameProtocolAdapter = {
    adapterName: "no-stock-test", isStub: false,
    async connect() { connected = true; }, async disconnect() { connected = false; },
    getStatus: () => connected ? "connected" : "disconnected", onPacket: () => () => {},
    async sendCommand(_id, request) {
      return { command: request.command, ok: true, data: await f.send(request.command as CommandName, request.payload) };
    },
  };
  let finish!: () => void;
  const done = new Promise<void>(resolve => { finish = resolve; });
  const scheduler = createScheduler(app, f.db, {
    emit(_owner: string, event: WsEvent) {
      if (event.type === "task.run.updated" && ["succeeded", "failed", "cancelled"].includes(event.payload.status)) finish();
    },
  } as never, adapter, key, () => false, false,
    { answers: new Map(), bundles: new Map(), features: [] }, false,
    async () => f.rules, undefined, async () => {});
  try {
    const started = scheduler.start(current, "manual", ["daily-tasks"]);
    await done;
    const run = f.db.select().from(runs).where(eq(runs.id, started.id)).get();
    assert.equal(run?.status, "failed");
    assert.equal(run?.summary, "本轮部分失败 · 钻石箱不足，木箱不足10个或本轮已开过一批，日常目标未完成");
    assert.deepEqual(f.opens(), []);
    assert.equal(f.db.$client.prepare('SELECT COUNT(*) FROM daily_chest_steps').pluck().get(), 0);
  } finally { await app.close(); }
});

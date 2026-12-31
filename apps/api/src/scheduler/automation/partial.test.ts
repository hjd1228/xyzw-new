import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import { eq } from "drizzle-orm";
import { automationFixture } from "../../test/automation.js";
import { roles } from "../../db/schema/roles.js";
import { runs, logs } from "../../db/schema/workbench.js";
import { seal } from "../../modules/auth/crypto.js";
import { createScheduler } from "../tasks.js";
import { GameFailure } from "../gameFailure.js";
import type { GameProtocolAdapter } from "@xyzw/shared";
import type { CommandName } from "@xyzw/protocol";
import type { WsEvent } from "@xyzw/contracts";

function terminalClaim(f: ReturnType<typeof automationFixture>) {
  let completed = false;
  f.settings({ "event.gachaWorkshop": true, "event.gachaClaimTotal": true });
  f.handlers.gacha_getinfo = () => ({ roleGacha: {
    roleId: f.actor.roleId,
    stageGachaCnt: completed ? 0 : 30,
    claimedStageIdMap: completed ? {} : { 1: true, 2: true },
  } });
  f.handlers.gacha_claimstagereward = () => {
    completed = true;
    return { success: true };
  };
  return () => completed;
}

test("an unconfirmed independent free claim returns partial failure without replay", async (t) => {
  const f = automationFixture(t);
  terminalClaim(f);
  const result = await f.run();
  assert.equal(result, "本轮部分失败 · event.gachaClaimTotal 领取结果未确认");
  await f.run();
  assert.deepEqual(f.actions, [{ command: "gacha_claimstagereward", payload: { stageId: 3 } }]);
  assert.ok(f.logs.includes("event.gachaClaimTotal 领取结果未确认，未重发本项，继续其他独立任务"));
});

test("independent claim isolation never swallows a failed identity or connection readback", async (t) => {
  const f = automationFixture(t);
  const completed = terminalClaim(f);
  f.handlers.role_getroleinfo = () => {
    if (completed()) throw new GameFailure("等待游戏回包时连接断开");
    return { role: f.actor };
  };
  await assert.rejects(f.run(), /连接断开/);
  assert.equal(f.actions.length, 1);
});

test("a changed identity after a free claim still stops the session", async (t) => {
  const f = automationFixture(t);
  const completed = terminalClaim(f);
  f.handlers.role_getroleinfo = () => ({ role: { ...f.actor,
    roleId: completed() ? 8001 : f.actor.roleId,
  } });
  await assert.rejects(f.run(), /identity/);
  assert.equal(f.actions.length, 1);
});

test("a malformed gacha claim readback is unconfirmed, not a new attempt", async (t) => {
  const f = automationFixture(t);
  const completed = terminalClaim(f);
  const original = f.handlers.gacha_getinfo!;
  f.handlers.gacha_getinfo = p => completed() ? { roleGacha: { claimedStageIdMap: [] } } : original(p);
  assert.match(await f.run() ?? "", /event.gachaClaimTotal 领取结果未确认/);
  await f.run();
  assert.equal(f.actions.filter(a => a.command === "gacha_claimstagereward").length, 1);
});

test("a changed setting during a free claim still stops the session", async (t) => {
  const f = automationFixture(t);
  terminalClaim(f);
  f.handlers.gacha_claimstagereward = () => {
    f.settings({ "event.gachaClaimTotal": false });
    return { success: true };
  };
  await assert.rejects(f.run());
  assert.equal(f.actions.length, 1);
});

test("an unconfirmed free claim does not prevent ordinary sharing, but the run is not succeeded", async (t) => {
  const f = automationFixture(t);
  terminalClaim(f);
  f.settings({ "daily.shareOnce": true });
  f.actor.dailyTask.complete[2] = 0;
  f.actor.statistics["gacha:free"] = Math.floor(Date.now() / 1000);
  f.actor.statisticsTime["gacha:free"] = Math.floor(Date.now() / 1000);
  f.handlers.system_mysharecallback = () => {
    f.actor.dailyTask.complete[2] = 1;
    return { success: true };
  };
  const key = "1".repeat(64);
  const current = { ...f.role, encrypted: seal(key, `role:${f.role.userId}:${f.role.id}`, "fake-audit-token") };
  f.db.update(roles).set({ encrypted: current.encrypted }).where(eq(roles.id, current.id)).run();
  const app = Fastify({ logger: false });
  let connected = false;
  const adapter: GameProtocolAdapter = {
    adapterName: "isolated-test", isStub: false,
    async connect() { connected = true; },
    async disconnect() { connected = false; },
    getStatus: () => connected ? "connected" : "disconnected",
    onPacket: () => () => {},
    async sendCommand(_id, request) {
      return { command: request.command, ok: true, data: await f.send(request.command as CommandName, request.payload) };
    },
  };
  let finish!: () => void;
  const terminal = new Promise<void>((resolve) => { finish = resolve; });
  const scheduler = createScheduler(app, f.db, {
    emit(_owner: string, event: WsEvent) {
      if (event.type === "task.run.updated" && ["succeeded", "failed", "cancelled"].includes(event.payload.status)) finish();
    },
  } as never, adapter, key, () => false, false,
  { answers: new Map(), bundles: new Map(), features: [] }, false,
  async () => f.rules, undefined, async () => {});
  try {
    scheduler.start(current, "manual", ["daily-tasks"]);
    await terminal;
    assert.ok(f.actions.some(a => a.command === "system_mysharecallback"));
    assert.equal(f.db.select().from(runs).get()?.status, "failed");
    assert.equal(f.db.select().from(runs).get()?.summary, "本轮部分失败 · event.gachaClaimTotal 领取结果未确认");
    assert.ok(f.db.select().from(logs).all().some(l => l.message === "本轮部分失败 · event.gachaClaimTotal 领取结果未确认"));
  } finally { await app.close(); }
});

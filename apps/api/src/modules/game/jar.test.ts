import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setImmediate as next } from "node:timers/promises";
import { createStubProtocolAdapter } from "@xyzw/shared";
import { RoleSummarySchema, TaskRunSummarySchema } from "@xyzw/contracts";
import { fixture, account, key } from "../../test/client.js";

async function setup(t: Parameters<typeof fixture>[0], missingTimer = false) {
  const calls: string[] = [];
  let stopTime = Math.floor(Date.now() / 1000) + 60;
  const adapter = {
    ...createStubProtocolAdapter(), getStatus: () => "disconnected" as const,
    async sendCommand(_id: string, { command }: { command: string }) {
      calls.push(command);
      if (command === "bottlehelper_stop") stopTime = 0;
      if (command === "bottlehelper_start") stopTime = Math.floor(Date.now() / 1000) + 3600;
      return { command, ok: true, data: command === "role_getroleinfo"
        ? { role: { roleId: 7001, diamond: 0, gold: 0, items: { 1007: 5 }, ...(missingTimer ? {} : { bottleHelpers: { helperStopTime: stopTime } }) } }
        : { success: true } };
    },
  };
  const f = await fixture(t, undefined, { adapter })();
  await f.call("register", 200, account());
  const role = RoleSummarySchema.parse(await f.call("/roles", 200, { name: "Jar", server: "1", rawToken: key() }));
  const path = "/game/roles/" + role.id + "/jar";
  return { ...f, role, path, calls, stopTime: () => stopTime };
}

test("jar cached status requires ownership and never opens a game connection", async (t) => {
  const f = await setup(t);
  const data = await f.call(f.path, 200, undefined, "GET") as { sampledAt: string | null };
  assert.equal(data.sampledAt, null);
  assert.deepEqual(f.calls, []);
  const stranger = await fixture(t)(); await stranger.call("register", 200, account());
  await stranger.call(f.path, 404, undefined, "GET");
});

test("jar refresh only reads timer and returns a verified timestamp", async (t) => {
  const f = await setup(t);
  const result = await f.call(f.path + "/refresh", 200, {}) as { helperStopTime: number; sampledAt: string };
  assert.equal(result.helperStopTime, f.stopTime());
  assert.ok(result.sampledAt);
  assert.deepEqual(f.calls, ["role_getroleinfo"]);
});

test("one live resource refresh also updates the cached jar timer without a second game connection", async (t) => {
  const f = await setup(t);
  await f.call(f.path.replace(/jar$/, "resources/refresh"), 200, {});
  const value = await f.call(f.path, 200, undefined, "GET") as { helperStopTime: number; sampledAt: string };
  assert.equal(value.helperStopTime, f.stopTime());
  assert.ok(value.sampledAt);
  assert.deepEqual(f.calls, ["role_getroleinfo"]);
});

test("jar manual reset is a background single request operation with verified timing and cooldown", async (t) => {
  const f = await setup(t); const requestId = randomUUID();
  const run = TaskRunSummarySchema.parse(await f.call(f.path + "/reset", 200, { requestId }));
  assert.equal(run.status, "queued");
  assert.equal(run.id, requestId);
  for (let n = 0; n < 40; n++) {
    await next();
    const status = await f.call(f.path, 200, undefined, "GET") as { operation: { phase: string } | null };
    if (status.operation?.phase === "completed") break;
  }
  const status = await f.call(f.path, 200, undefined, "GET") as {
    helperStopTime: number; cooldownUntil: string | null; operation: { phase: string; beforeStopTime: number; afterStopTime: number };
  };
  assert.equal(status.operation.phase, "completed");
  assert.ok(status.operation.afterStopTime > status.operation.beforeStopTime);
  assert.equal(status.helperStopTime, f.stopTime());
  assert.ok(status.cooldownUntil);
  const repeated = TaskRunSummarySchema.parse(await f.call(f.path + "/reset", 200, { requestId }));
  assert.equal(repeated.id, run.id);
  assert.equal(f.calls.filter(c => c === "bottlehelper_stop").length, 1);
  assert.equal(f.calls.filter(c => c === "bottlehelper_start").length, 1);
  assert.ok(!f.calls.includes("bottlehelper_claim"));
  await f.call(f.path + "/reset", 409, { requestId: randomUUID() });
});

test("an unverified first timer closes the queued reset instead of leaving a permanent pending UI", async (t) => {
  const f = await setup(t, true), requestId = randomUUID();
  await f.call(f.path + "/reset", 200, { requestId });
  let status: { activeRunId: string | null; operation: { phase: string; message: string } | null } | undefined;
  for (let n = 0; n < 40; n++) {
    await next(); status = await f.call(f.path, 200, undefined, "GET") as typeof status;
    if (status?.operation?.phase === "failed") break;
  }
  assert.equal(status?.activeRunId, null);
  assert.equal(status?.operation?.phase, "failed");
  assert.equal(status?.operation?.message, "发条资料或执行条件未核验，未完成重置");
  assert.ok(!f.calls.includes("bottlehelper_start") && !f.calls.includes("bottlehelper_stop"));
});

test("jar task main switch triggers active reset rather than waiting for expiry", async (t) => {
  const f = await setup(t);
  await f.saveSettings("/roles/" + f.role.id + "/settings", { values: { "living.refillJarClock": true } });
  await f.call("/tasks/" + f.role.id + "/run", 200, { modules: ["daily-tasks"] });
  for (let n = 0; n < 40; n++) { await next(); if (f.calls.includes("bottlehelper_start")) break; }
  assert.deepEqual(f.calls.filter(c => c.startsWith("bottlehelper_")), ["bottlehelper_stop", "bottlehelper_start"]);
});

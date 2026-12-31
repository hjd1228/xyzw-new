import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setImmediate as next } from "node:timers/promises";
import { eq } from "drizzle-orm";
import cron from "node-cron";
import { openDatabase } from "../db/client.js";
import { users } from "../db/schema/auth.js";
import { roles } from "../db/schema/roles.js";
import { configs } from "../db/schema/workbench.js";
import { settings } from "../db/schema/persistence.js";
import { writeSettings } from "../modules/roles/settings.js";
import { createSystemSchedulesController } from "./systemSchedules.js";

function setup(t: TestContext, now = "2026-12-30T07:59:00+08:00") {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.parse(now) });
  const db = openDatabase(":memory:");
  const userId = randomUUID(), id = randomUUID(), at = new Date().toISOString();
  db.insert(users).values({ id: userId, username: "deferred", usernameKey: userId,
    email: "deferred@example.invalid", passwordHash: "not-real", createdAt: at }).run();
  const role = db.insert(roles).values({ id, userId, name: "deferred", server: "1",
    encrypted: "not-real", autoTaskEnabled: true, createdAt: at }).returning().get()!;
  db.insert(configs).values({ roleId: id, enabled: true, enabledModules: ["daily-tasks"],
    cronExpression: "0 8 * * *", updatedAt: at }).run();
  writeSettings(db, role, { values: { "daily.shareOnce": true } });
  const state = { busy: true, maintenance: false };
  const started: string[] = [], messages: string[] = [], scopes: string[][] = [];
  const logger = (...args: unknown[]) => { messages.push(String(args.at(-1))); };
  const controller = createSystemSchedulesController({ app: { log: {
    info: logger, warn: logger, error: logger,
  } } as never, db, cronEnabled: true, isClosing: () => false,
  isMaintenance: () => state.maintenance, gameBusy: () => state.busy,
  start: async (_role, _modules, scope) => {
    started.push(new Date().toISOString());
    scopes.push([...(scope?.keys ?? [])]);
  },
  });
  controller.schedule(id, { enabled: true, cronExpression: "0 8 * * *", enabledModules: ["daily-tasks"] });
  t.after(() => { controller.clear(); db.$client.close(); });
  return { db, id, role, controller, state, started, messages, scopes };
}
async function tick(t: TestContext, ms: number) {
  t.mock.timers.tick(ms);
  await next(); await next();
}

test("a role busy at the due minute runs once after release within the grace period", async (t) => {
  const f = setup(t);
  await tick(t, 60000);
  assert.equal(f.started.length, 0);
  f.state.busy = false;
  await tick(t, 60000);
  assert.deepEqual(f.started, ["2026-12-30T00:01:00.000Z"]);
  await tick(t, 60000);
  assert.equal(f.started.length, 1);
});

test("a deferred due item expires observably and is not run late", async (t) => {
  const f = setup(t);
  await tick(t, 60000);
  for (let n = 0; n < 5; n++) await tick(t, 60000);
  f.state.busy = false;
  await tick(t, 60000);
  assert.equal(f.started.length, 0);
  assert.ok(f.messages.includes("延后任务超过5分钟或已跨日，已跳过"));
});

test("the four-hour jar timer gets a dedicated occurrence and leaves colliding work for the next free minute", async (t) => {
  const f = setup(t);
  writeSettings(f.db, f.role, { values: { "living.refillJarClock": true, "daily.shareOnce": true } });
  f.controller.save([], [{ taskKey: "living.refillJarClock", enabled: true, cronExpression: "0 */4 * * *" }]);
  await tick(t, 60000);
  for (let n = 0; n < 6; n++) await tick(t, 60000);
  assert.deepEqual(f.scopes, []);
  f.state.busy = false;
  await tick(t, 60000);
  assert.deepEqual(f.scopes, [["living.refillJarClock"]]);
  await tick(t, 60000);
  assert.deepEqual(f.scopes, [["living.refillJarClock"], ["daily.shareOnce"]]);
});

test("disabling the role before deferred execution prevents a game start", async (t) => {
  const f = setup(t);
  await tick(t, 60000);
  f.db.update(roles).set({ autoTaskEnabled: false }).where(eq(roles.id, f.id)).run();
  f.state.busy = false;
  await tick(t, 60000);
  assert.equal(f.started.length, 0);
});

test("maintenance prevents all starts; a due jar can run once maintenance ends", async (t) => {
  const f = setup(t);
  writeSettings(f.db, f.role, { values: { "living.refillJarClock": true } });
  f.controller.save([], [{ taskKey: "living.refillJarClock", enabled: true, cronExpression: "0 */4 * * *" }]);
  f.state.maintenance = true;
  f.state.busy = false;
  await tick(t, 60000);
  await tick(t, 60000);
  assert.deepEqual(f.scopes, []);
  f.state.maintenance = false;
  await tick(t, 60000);
  assert.deepEqual(f.scopes, [["living.refillJarClock"]]);
});

test("changing the system schedule clears pending starts under the old schedule", async (t) => {
  const f = setup(t);
  f.controller.save([], [{ taskKey: "daily.shareOnce", enabled: true, cronExpression: "0 8 * * *" }]);
  await tick(t, 60000);
  f.controller.save([], [{ taskKey: "daily.shareOnce", enabled: false, cronExpression: "0 8 * * *" }]);
  f.state.busy = false;
  await tick(t, 60000);
  assert.deepEqual(f.scopes, []);
});

test("changing a role's cron cannot resurrect a cancelled occurrence in the same minute", async (t) => {
  const f = setup(t);
  await tick(t, 60000);
  f.state.busy = false;
  const pattern = "0 8 * * 3";
  f.controller.schedule(f.id, { enabled: true, cronExpression: pattern, enabledModules: ["daily-tasks"] });
  const current = [...cron.getTasks().values()].find(x => x.getPattern() === pattern);
  assert.ok(current);
  await current.execute();
  await tick(t, 60000);
  assert.deepEqual(f.started, []);
});

test("invalid persisted settings cannot crash the deferred dispatcher", async (t) => {
  const f = setup(t);
  await tick(t, 60000);
  f.db.update(settings).set({ values: { "daily.shareOnce": "invalid" } as never })
    .where(eq(settings.roleId, f.id)).run();
  f.state.busy = false;
  await tick(t, 60000);
  assert.equal(f.started.length, 0);
  assert.ok(f.messages.includes("延后任务调度失败"));
});

test("pausing the role and clearing the scheduler never start a deferred item", async (t) => {
  const f = setup(t);
  await tick(t, 60000);
  writeSettings(f.db, f.role, { pausedUntil: "2026-12-30T09:00:00+08:00" });
  f.state.busy = false;
  await tick(t, 60000);
  f.controller.clear();
  await tick(t, 60000);
  assert.equal(f.started.length, 0);
});

for (const order of ["deferred-first", "cron-first"] as const) {
  test(`an old deferred launch never consumes a new due occurrence (${order})`, async (t) => {
    const f = setup(t);
    writeSettings(f.db, f.role, { values: { "daily.friendGold": true } });
    f.controller.save([], [
      { taskKey: "daily.shareOnce", enabled: true, cronExpression: "0 8 * * *" },
      { taskKey: "daily.friendGold", enabled: true, cronExpression: "2 8 * * *" },
    ]);
    const timeout = globalThis.setTimeout;
    let retry: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    t.mock.method(globalThis, "setTimeout", (callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => {
      const result = timeout(callback, delay, ...args);
      if (new Error().stack?.includes("at Object.drain")) {
        retry = () => callback(...args);
        timer = result;
      }
      return result;
    });
    await tick(t, 60000);
    assert.ok(retry);
    clearTimeout(timer);
    // Simulate an event-loop-delayed 08:01 callback at 08:02, without
    // running the other cron heartbeat before choosing the callback order.
    t.mock.timers.setTime(Date.parse("2026-12-30T08:02:00+08:00"));
    f.state.busy = false;
    const current = [...cron.getTasks().values()].find(x => x.getPattern() === "2 8 * * *");
    assert.ok(current);
    if (order === "deferred-first") {
      retry();
      await current.execute();
    } else {
      await current.execute();
      retry();
    }
    await tick(t, 2000);
    assert.deepEqual(f.scopes, [["daily.shareOnce"], ["daily.friendGold"]]);
    await current.execute();
    assert.equal(f.started.length, 2);
  });
}

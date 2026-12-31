import assert from "node:assert/strict";
import { setImmediate as next } from "node:timers/promises";
import { test, type TestContext } from "node:test";
import { RoleSummarySchema, TaskOverviewInspectionSchema, TaskOverviewSchema } from "@xyzw/contracts";
import { createStubProtocolAdapter } from "@xyzw/shared";
import { openDatabase } from "../../db/client.js";
import { dailyActions, dailySnapshots, operations } from "../../db/schema/game.js";
import { taskObservations } from "../../db/schema/taskOverview.js";
import { runs } from "../../db/schema/workbench.js";
import { account, env, fixture, key } from "../../test/client.js";

const date = "2026-12-31";
const dt = Date.parse(date + "T14:00:00+08:00");
const expectedReads = ["role_getroleinfo", "activity_get", "legacy_getinfo", "evotower_getinfo", "system_getdatabundlever"];

async function setup(t: TestContext, params: { openDay?: number; incomplete?: boolean; epochShift?: number; blockedProfile?: Promise<void>; noId?: boolean } = {}) {
  t.mock.timers.enable({ apis: ["Date"], now: dt });
  const db = openDatabase(":memory:");
  const now = dt / 1000;
  const sent: string[] = [];
  let sessions = 0;
  const factory = fixture(t, undefined, { db, env: { ...env(), TASK_CRON_ENABLED: "false" },
    dailyConfigTransport: async () => ({ status: 200, headers: {}, body: Buffer.from(JSON.stringify({
      COMMIT_ID: "inspect_v1", GachaConstant: { gachaFreeDay: [params.openDay ?? 4], gachaFreeNum: 1 },
    })) }),
    adapter: { ...createStubProtocolAdapter(), getStatus: () => "disconnected",
      async connect() { sessions++; },
      async sendCommand(_id, { command }) {
        sent.push(command);
        let data: unknown;
        switch (command) {
          case "role_getroleinfo":
            await params.blockedProfile;
            data = { role: { roleId: params.noId ? undefined : 7001, dailyTask: { dailyTime: now - 300, complete: {} },
              statistics: params.incomplete ? {} : { "gacha:free": now - 120 },
              study: { beginTime: now - 60, maxCorrectNum: params.incomplete ? 4 : 10 },
              hangUp: { lastTime: now - 36000 }, bottleHelpers: { helperStopTime: now + 9 * 3600 } } };
            break;
          case "activity_get":
            data = { activity: { myMonthInfo: { "2": params.incomplete ? {} : { num: 120 } }, myArenaInfo: { num: 240 } } };
            if (params.epochShift) t.mock.timers.tick(params.epochShift);
            break;
          case "evotower_getinfo": data = { evoTower: { towerId: 51, energy: 1 } }; break;
          case "legacy_getinfo":
            if (params.incomplete) return { command, ok: false, errorMessage: "游戏服务拒绝请求（模块未开启）" };
            data = { roleLegacy: { hangUpBeginTime: now - 600 } }; break;
          case "system_getdatabundlever": data = { dataBundleVer: "inspect_v1" }; break;
          default: assert.fail("Inspect called command: " + command);
        }
        return { command, ok: true, data };
      },
    },
  });
  const a = await factory();
  await a.call("register", 200, account());
  const role = RoleSummarySchema.parse(await a.call("/roles", 200,
    { name: "Test", server: "1", rawToken: key(), autoTaskEnabled: false }));
  const path = "/tasks/roles/" + role.id + "/overview";
  return { a, factory, db, path, sent, sessions: () => sessions,
    go: async () => TaskOverviewInspectionSchema.parse(await a.call(path + "/inspect", 200, { date })) };
}

test("manual inspection reports current official data with cron disabled without writing to the game or counting tasks", async t => {
  const f = await setup(t);
  const result = await f.go();
  const find = (key: string) => result.items.find(item => item.key === key);
  assert.equal(result.date, date);
  assert.deepEqual(f.sent, expectedReads);
  assert.equal(f.sessions(), 1);
  assert.deepEqual(find("living.normalFishMonthly")?.progress, { current: 120, target: 320 });
  assert.equal(find("daily.monthlyArena")?.status, "completed");
  assert.equal(find("event.gachaWorkshop")?.status, "completed");
  assert.equal(find("living.weeklyQuiz")?.status, "completed");
  assert.equal(find("daily.claimGongfa")?.status, "available");
  assert.equal(find("living.refillJarClock")?.status, "not_applicable");
  assert.equal(find("daily.claimHangup")?.status, "available");
  assert.equal(find("dungeon.weirdTowerClimb")?.status, "available");
  assert.deepEqual(f.db.select().from(dailyActions).all(), []);
  assert.deepEqual(f.db.select().from(dailySnapshots).all(), []);
  assert.deepEqual(f.db.select().from(taskObservations).all(), []);
  assert.deepEqual(f.db.select().from(operations).all(), []);
  assert.deepEqual(f.db.select().from(runs).all(), []);
  const offline = TaskOverviewSchema.parse(await f.a.call(f.path, 200, undefined, "GET"));
  assert.ok(offline.groups.every(group => group.total === 0));
  assert.equal(f.sessions(), 1);
});

test("an optional failure or missing counter is unknown, but other progress and closed event days remain available", async t => {
  const f = await setup(t, { openDay: 2, incomplete: true });
  const result = await f.go();
  const find = (key: string) => result.items.find(item => item.key === key);
  assert.equal(find("daily.claimGongfa")?.status, "unknown");
  assert.equal(find("living.normalFishMonthly")?.status, "unknown");
  assert.equal(find("daily.monthlyArena")?.status, "completed");
  assert.equal(find("event.gachaWorkshop")?.status, "not_applicable");
  assert.deepEqual(find("living.weeklyQuiz")?.progress, { current: 4, target: 10 });
});

test("manual inspection rejects other owners, historical dates and unknown request fields before connecting", async t => {
  const f = await setup(t);
  const other = await f.factory();
  await other.call("register", 200, { ...account(), username: "Other", email: "other@example.org" });
  await other.call(f.path + "/inspect", 404, { date });
  await f.a.call(f.path + "/inspect", 400, { date: "2026-12-30" });
  await f.a.call(f.path + "/inspect", 400, { date, command: "anything" });
  const cookies = Object.entries(f.a.cookies).map(([name, value]) => name + "=" + value).join("; ");
  const noCsrf = await f.a.app.inject({ method: "POST", url: "/api/v1" + f.path + "/inspect",
    headers: { cookie: cookies, origin: "http://localhost:5173" }, payload: { date } });
  assert.equal(noCsrf.statusCode, 403);
  assert.equal(f.sessions(), 0);
});

test("a second simultaneous inspection does not open another game session", async t => {
  let release!: () => void;
  const blockedProfile = new Promise<void>(resolve => { release = resolve; });
  const f = await setup(t, { blockedProfile });
  const first = f.go();
  try {
    await next();
    await f.a.call(f.path + "/inspect", 409, { date });
    assert.equal(f.sessions(), 1);
  } finally {
    release();
    await first;
  }
});

test("a missing game identity stops before optional reads", async t => {
  const f = await setup(t, { noId: true });
  await f.a.call(f.path + "/inspect", 502, { date });
  assert.deepEqual(f.sent, ["role_getroleinfo"]);
});

test("a rollover during the game read never returns a result labelled yesterday", async t => {
  const f = await setup(t, { epochShift: 12 * 3600000 });
  await f.a.call(f.path + "/inspect", 409, { date });
  assert.deepEqual(f.sent, ["role_getroleinfo", "activity_get"]);
});

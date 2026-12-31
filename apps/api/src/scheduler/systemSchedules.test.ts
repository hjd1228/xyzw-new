import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setImmediate as next } from "node:timers/promises";
import cron from "node-cron";
import {
  AutomationApprovalSchema,
  RoleSummarySchema,
  type RoleSettingValues,
} from "@xyzw/contracts";
import { createStubProtocolAdapter } from "@xyzw/shared";
import { openDatabase } from "../db/client.js";
import { logs, runs, systemTaskSchedules } from "../db/schema/workbench.js";
import { dailyActions, operations, scannedRoles } from "../db/schema/game.js";
import { jarResetOperations } from "../db/schema/jar.js";
import { account, fixture, key } from "../test/client.js";
import { sampleRole } from "../test/automation.js";
import { DAILY_CATCHUP_CRON } from "./schedules/dailyCatchup.js";
import { gameDate } from "../modules/game/actions.js";

const morning = "0 8 * * *";
const everyTwoHours = "0 */2 * * *";
const hangup = "5 */8 * * *";
const monday = "15 8 * * 1";

async function setup(
  t: TestContext,
  time: string,
  values: Partial<RoleSettingValues>,
  schedules: [string, string, boolean?][],
  advanceClock = false,
) {
  t.mock.timers.enable({
    apis: advanceClock ? ["Date", "setTimeout"] : ["Date"],
    now: Date.parse("2026-12-28T" + time + ":00+08:00"),
  });
  const db = openDatabase(":memory:");
  for (const [taskKey, cronExpression, enabled = true] of schedules)
    db.insert(systemTaskSchedules)
      .values({
        taskKey,
        cronExpression,
        enabled,
        updatedAt: new Date().toISOString(),
      })
      .run();
  const calls: string[] = [];
  const player = {
    ...sampleRole(),
    gold: 1000,
    hangUp: { lastTime: Date.now() / 1000 - 36000 },
    bottleHelpers: { helperStopTime: Math.floor(Date.now() / 1000) + 60 },
    signInReward: {} as Record<string, unknown>,
  };
  const failure = new Map<string, string>();
  const firstProfileErrors: string[] = [];
  let duringWait: ((ms: number) => Promise<void>) | undefined;
  const failReadAfter = new Map<string, string>();
  let holdDisconnect: Promise<void> | undefined;
  let connections = 0, connected = false;
  const a = await fixture(t, undefined, {
    db,
    dailyConfigTransport: async () => ({ status: 200, headers: {}, body: Buffer.from(JSON.stringify({
      COMMIT_ID: "v-gacha-test", GachaConstant: { gachaFreeDay: [1], gachaFreeNum: 1 },
      GachaAccumRewardConf: { 1: { id: 1, num: 1 } },
    })) }),
    wait: (ms) => duringWait?.(ms) ?? Promise.resolve(),
    adapter: {
      ...createStubProtocolAdapter(),
      getStatus: () => connected ? "connected" : "disconnected",
      async connect() {
        connections++;
        connected = true;
      },
      async disconnect() {
        await holdDisconnect;
        connected = false;
      },
      async sendCommand(_id, { command, payload }) {
        calls.push(command);
        if (command === "role_getroleinfo") {
          const errorMessage = firstProfileErrors.shift();
          if (errorMessage) {
            if (["连接已断开", "指令超时", "连接不可用或队列已满"].includes(errorMessage)) connected = false;
            return { command, ok: false, errorMessage };
          }
          for (const [write, errorMessage] of failReadAfter) {
            if (!calls.includes(write)) continue;
            failReadAfter.delete(write);
            return { command, ok: false, errorMessage };
          }
        }
        if (failure.has(command))
          return { command, ok: false, errorMessage: failure.get(command) };
        let data: unknown = {};
        if (command === "system_getdatabundlever" && values["event.gachaWorkshop"])
          data = { dataBundleVer: "v-gacha-test" };
        if (command === "gacha_drawreward") {
          player.statisticsTime["gacha:free"] = Math.floor(Date.now() / 1000);
          data = { reward: [{ type: 1, value: 20 }] };
        }
        if (command === "gacha_getinfo") data = { roleGacha: { roleId: player.roleId,
          stageGachaCnt: calls.includes("gacha_drawreward") ? 1 : 0,
          claimedStageIdMap: calls.includes("gacha_claimstagereward") ? { 1: true } : {},
        } };
        if (command === "role_getroleinfo")
          data = { role: structuredClone(player) };
        if (command === "friend_batch") player.dailyTask.complete[3] = 3;
        if (command === "system_buygold") player.dailyTask.complete[6] = (player.dailyTask.complete[6] ?? 0) + 1;
        if (command === "system_claimhangupreward") {
          player.hangUp.lastTime = Math.floor(Date.now() / 1000);
          const count = (player.dailyTask.complete[5] ?? 0) + 1;
          player.dailyTask.complete[5] = Math.min(5, count);
          // Existing worker pacing is disabled in the fixture; walk the
          // mocked clock for tests that exercise multiple claims in one run.
          if (advanceClock) t.mock.timers.tick(5000);
        }
        if (command === "bottlehelper_stop") player.bottleHelpers.helperStopTime = 0;
        if (command === "bottlehelper_start") player.bottleHelpers.helperStopTime = Math.floor(Date.now() / 1000) + 28800;
        if (command === "legacy_getinfo")
          data = { roleLegacy: { hangUpBeginTime: 0 } };
        if (command === "apex_getroleinfo")
          data = { apexRoleInfo: { guessMap: {} } };
        if (command === "item_openbox") {
          const n = Number(payload?.number);
          player.items[2001]! -= n;
          player.dailyTask.complete[7] =
            (player.dailyTask.complete[7] ?? 0) + n;
        }
        if (command === "activity_get")
          data = { activity: { activity: [], myStoreInfo: {} } };
        return { command, ok: true, data };
      },
    },
  })();
  await a.call("register", 200, account());
  const { id } = RoleSummarySchema.parse(
    await a.call("/roles", 200, {
      name: "Test",
      server: "1",
      rawToken: key(),
      autoTaskEnabled: true,
    }),
  );
  const path = "/roles/" + id + "/settings";
  if (Object.keys(values).length) await a.saveSettings(path, { values });
  const trigger = async (pattern: string) => {
    const timer = [...cron.getTasks().values()].find(
      (entry) => entry.getPattern() === pattern,
    );
    assert.ok(timer);
    await timer.execute();
    await next();
  };
  return {
    a,
    id,
    path,
    db,
    calls,
    player,
    failure,
    firstProfileErrors,
    onWait: (callback: (ms: number) => Promise<void>) => { duringWait = callback; },
    failReadAfter,
    holdDisconnect(value: Promise<void>) { holdDisconnect = value; },
    trigger,
    connections: () => connections,
    history: () => db.select().from(runs).all(),
    messages: () =>
      db
        .select()
        .from(logs)
        .all()
        .map((row) => row.message),
    attempts: () =>
      db
        .select()
        .from(dailyActions)
        .all()
        .map((row) => row.key),
  };
}

test("a four-hour automatic jar reset has a separate confirmed run even if the colliding daily task fails", async (t) => {
  const jar = "0 */4 * * *";
  const f = await setup(t, "08:00", { "living.refillJarClock": true, "daily.dailyDeal": true }, [
    ["living.refillJarClock", jar], ["daily.dailyDeal", morning],
  ], true);
  f.failure.set("discount_claimreward", "指令超时");
  await f.trigger(jar);
  await next();
  const first = f.history()[0]!;
  assert.equal(first.status, "succeeded", f.messages().join(" | "));
  const [operation] = f.db.select().from(jarResetOperations).all();
  assert.equal(operation?.runId, first.id);
  assert.equal(operation?.phase, "completed");
  assert.ok(!f.calls.includes("discount_claimreward"));
  t.mock.timers.tick(60000);
  await next(); await next();
  assert.equal(f.history().at(-1)?.status, "failed");
  assert.equal(f.calls.filter(cmd => cmd === "bottlehelper_start").length, 1);
});

test("scheduled gacha draws before checking stages in a separate run, unaffected by colliding failures", async (t) => {
  const f = await setup(t, "08:00", { "event.gachaWorkshop": true, "event.gachaClaimTotal": true, "daily.dailyDeal": true }, [
    ["event.gachaWorkshop", morning], ["event.gachaClaimTotal", morning], ["daily.dailyDeal", morning],
  ], true);
  f.failure.set("discount_claimreward", "指令超时");
  await f.trigger(morning);
  assert.equal(f.history()[0]?.status, "succeeded", f.messages().join(" | "));
  assert.equal(f.calls.filter(x => x === "gacha_drawreward").length, 1);
  assert.equal(f.calls.filter(x => x === "gacha_claimstagereward").length, 1);
  assert.ok(f.calls.indexOf("gacha_drawreward") < f.calls.indexOf("gacha_getinfo"));
  assert.ok(!f.calls.includes("discount_claimreward"));
  t.mock.timers.tick(60000);
  await next(); await next();
  assert.equal(f.history().length, 2);
  assert.equal(f.history()[1]?.status, "failed");
  assert.equal(f.calls.filter(x => x === "gacha_drawreward").length, 1);
  assert.equal(f.calls.filter(x => x === "gacha_claimstagereward").length, 1);
  const receipts = f.db.select().from(operations).all().filter(r => r.receipt.command.startsWith("gacha_"));
  assert.deepEqual(receipts.map(r => r.runId), [f.history()[0]?.id, f.history()[0]?.id]);
});

for (const [expression, enabled] of [["0 9 * * *", true], [morning, false]] as const) {
  test("a cumulative check never draws outside its scheduled scope: " + expression + " " + enabled, async (t) => {
    const f = await setup(t, "08:00", { "event.gachaWorkshop": true, "event.gachaClaimTotal": true }, [
      ["event.gachaWorkshop", expression, enabled], ["event.gachaClaimTotal", morning],
    ]);
    await f.trigger(morning);
    assert.equal(f.history().length, 1);
    assert.ok(f.calls.includes("gacha_getinfo"));
    assert.ok(!f.calls.includes("gacha_drawreward"));
  });
}

test("a free draw with failed readback is not replayed and cannot start cumulative writes in that batch", async (t) => {
  const f = await setup(t, "08:00", { "event.gachaWorkshop": true, "event.gachaClaimTotal": true }, [
    ["event.gachaWorkshop", morning], ["event.gachaClaimTotal", morning],
  ]);
  f.failReadAfter.set("gacha_drawreward", "游戏服务拒绝请求（错误码 400340）");
  await f.trigger(morning);
  await f.trigger(morning);
  assert.equal(f.calls.filter(x => x === "gacha_drawreward").length, 1);
  assert.ok(!f.calls.includes("gacha_claimstagereward"));
  assert.match(f.history()[0]!.summary, /写操作结果待核对.*400340/);
});

test("the scheduled jar records an over-eight-hour VIP timer as a read-only skip", async (t) => {
  const pattern = "0 */4 * * *";
  const f = await setup(t, "08:00", { "living.refillJarClock": true }, [
    ["living.refillJarClock", pattern],
  ]);
  const deadline = Math.floor(Date.now() / 1000) + 28801;
  f.player.bottleHelpers.helperStopTime = deadline;
  await f.trigger(pattern);
  assert.equal(f.history()[0]?.summary, "已完成检查，未下发操作");
  const [row] = f.db.select().from(jarResetOperations).all();
  assert.equal(row?.phase, "resolved");
  assert.equal(row?.afterStopTime, deadline);
  assert.match(row?.message ?? "", /VIP自动发条/);
  assert.deepEqual(f.calls, ["role_getroleinfo"]);
});

test("a signed sign-in map does not stop unrelated daily work before the first chest", async (t) => {
  const f = await setup(
    t,
    "08:00",
    {
      "daily.openBoxes3": true,
      "daily.openBoxType": "wood",
      "daily.friendGold": true,
    },
    [
      ["daily.openBoxes3", morning],
      ["daily.friendGold", morning],
    ],
  );
  f.player.items[2001] = 14;
  f.player.signInReward = { 1: -1798387200, 2: -2 };
  await f.trigger(morning);
  assert.equal(f.history()[0]?.status, "succeeded", f.messages().join(" | "));
  assert.equal(f.player.items[2001], 4);
  assert.ok(f.calls.includes("friend_batch"));
  assert.ok(!f.calls.includes("system_signinreward"));
});

test("a scheduled share receipt without official progress does not succeed or replay", async (t) => {
  const f = await setup(t, "08:00", { "daily.shareOnce": true }, [
    ["daily.shareOnce", morning],
  ]);
  await f.trigger(morning);
  assert.equal(f.history()[0]?.status, "failed");
  assert.match(f.history()[0]?.summary ?? "", /daily\.shareOnce.*官方进度 0\/1.*待核验/);
  await f.a.call("/tasks/" + f.id + "/run", 200, { modules: ["daily-tasks"] });
  await next();
  assert.equal(f.history().at(-1)?.status, "failed");
  assert.equal(f.calls.filter(command => command === "system_mysharecallback").length, 1);
});

test("the actual next catch-up tick recovers a failed start, uses only due daily switches, then stops", async (t) => {
  const f = await setup(t, "07:59", {
    "daily.friendGold": true, "daily.goldTouch": true, "daily.shareOnce": true,
    "daily.collectAnyJar": true, "daily.jarSaveMode": true, "daily.openBoxes3": true,
    "other.claimMail": true,
  }, [
    ["daily.friendGold", morning], ["daily.goldTouch", morning], ["daily.collectAnyJar", morning],
    ["daily.shareOnce", morning, false], ["daily.openBoxes3", "0 9 * * *"], ["other.claimMail", morning],
  ], true);
  f.failure.set("role_getroleinfo", "游戏服务拒绝请求（错误码 200350）");
  t.mock.timers.tick(60000);
  await next();
  await next();
  assert.equal(f.history()[0]?.status, "failed");
  assert.equal(f.db.select().from(operations).all().length, 0);
  f.failure.clear();
  t.mock.timers.tick(20 * 60000);
  await next();
  t.mock.timers.tick(2000);
  await next();
  await next();
  assert.equal(f.history()[1]?.status, "succeeded", f.messages().join(" | "));
  assert.match(f.messages().find(m => m.startsWith("日常补跑")) ?? "", /friendGold.*goldTouch/);
  assert.equal(f.calls.filter(c => c === "friend_batch").length, 1);
  assert.equal(f.player.dailyTask.complete[6], 3);
  assert.deepEqual(f.calls.slice(2).filter(c => c !== "role_getroleinfo" && c !== "system_getdatabundlever"), [
    "friend_batch", "system_buygold", "system_buygold", "system_buygold",
  ]);
  t.mock.timers.tick(30 * 60000);
  await next();
  assert.equal(f.connections(), 2);
});

test("unmanaged daily actions use the role cron, with stale local state rechecked before any write", async t => {
  const f = await setup(t, "08:20", { "daily.friendGold": true }, []);
  await f.a.call("/tasks/configs/" + f.id, 200, {
    enabled: true, cronExpression: morning, enabledModules: ["battle-reports"],
  }, "PUT");
  await f.trigger(DAILY_CATCHUP_CRON);
  assert.equal(f.connections(), 0);
  await f.a.call("/tasks/configs/" + f.id, 200, {
    enabled: true, cronExpression: morning, enabledModules: ["daily-tasks"],
  }, "PUT");
  f.player.dailyTask.complete[3] = -1;
  await f.trigger(DAILY_CATCHUP_CRON);
  assert.deepEqual(f.calls, ["role_getroleinfo"]);
  assert.equal(f.history()[0]?.status, "succeeded");
});

test("a same-minute regular schedule has priority and its new progress cancels a queued catch-up", async t => {
  const f = await setup(t, "08:19", { "daily.friendGold": true }, [["daily.friendGold", "20 8 * * *"]], true);
  t.mock.timers.tick(60000);
  await next();
  await next();
  assert.equal(f.history()[0]?.status, "succeeded");
  assert.ok(!f.messages().some(m => m.startsWith("日常补跑")));
  t.mock.timers.tick(2000);
  await next();
  assert.equal(f.connections(), 1);
});

for (const applied of [true, false]) {
  test("catch-up does not replay an unknown point-gold step; official count settles it: " + applied, async t => {
    const f = await setup(t, "08:20", { "daily.goldTouch": true, "daily.shareOnce": true, "daily.friendGold": true }, [
      ["daily.goldTouch", morning], ["daily.shareOnce", morning], ["daily.friendGold", morning],
    ]);
    for (const key of ["daily.goldTouch.step.0", "daily.shareOnce"])
      f.db.insert(dailyActions).values({ roleId: f.id, key, day: gameDate() }).run();
    if (applied) f.player.dailyTask.complete[6] = 1;
    await f.trigger(DAILY_CATCHUP_CRON);
    assert.equal(f.calls.filter(c => c === "system_buygold").length, applied ? 2 : 0);
    assert.ok(f.calls.includes("friend_batch"));
    assert.ok(!f.calls.includes("system_mysharecallback"));
    assert.equal(f.history()[0]?.status, applied ? "succeeded" : "failed");
  });
}

test("catch-up won't continue a previous Shanghai day before today's due time", async t => {
  const f = await setup(t, "23:50", { "daily.friendGold": true }, [["daily.friendGold", morning]]);
  t.mock.timers.tick(30 * 60000);
  await f.trigger(DAILY_CATCHUP_CRON);
  assert.equal(f.connections(), 0);
});

test("catch-up observes weekly cron gates and the role pause", async t => {
  const f = await setup(t, "08:20", { "daily.friendGold": true }, [["daily.friendGold", monday]]);
  await f.a.saveSettings(f.path, { pausedUntil: new Date(Date.now() + 30000).toISOString() });
  await f.trigger(DAILY_CATCHUP_CRON);
  assert.equal(f.connections(), 0);
  t.mock.timers.tick(24 * 3600000);
  await f.trigger(DAILY_CATCHUP_CRON);
  assert.equal(f.connections(), 0);
});

test("an 08:05 hangup timer never runs the market, other daily settings or a disabled timer", async (t) => {
  const f = await setup(
    t,
    "08:05",
    {
      "daily.claimHangup": true,
      "other.claimMail": true,
      "daily.friendGold": true,
      "event.bm.rods": true,
      "daily.dailyDeal": true,
    },
    [
      ["daily.claimHangup", hangup],
      ["event.bm.rods", "5 12 * * 5"],
      ["daily.friendGold", morning],
      ["other.claimMail", hangup, false],
    ],
  );
  await f.trigger(hangup);
  assert.deepEqual(f.calls, [
    "role_getroleinfo",
    "role_getroleinfo",
    "system_claimhangupreward",
    "role_getroleinfo",
    "role_getroleinfo",
    "system_getdatabundlever",
  ]);
  assert.deepEqual(f.attempts(), []);
  assert.equal(f.history()[0]?.status, "succeeded");
});

test("the independently due hangup fill switch honors the parent opt-in without the parent cron being due", async (t) => {
  const f = await setup(t, "08:05", { "daily.claimHangup": true, "daily.claimHangup5": true }, [
    ["daily.claimHangup", "10 */8 * * *"], ["daily.claimHangup5", hangup],
  ], true);
  f.player.dailyTask.complete[5] = 2;
  await f.trigger(hangup);
  assert.equal(f.history()[0]?.status, "succeeded", f.messages().join(" | "));
  assert.equal(f.calls.filter(x => x === "system_claimhangupreward").length, 3);
  assert.equal(f.player.dailyTask.complete[5], 5);
});

test("different expressions due at 08:00 share one reservation even if Apex ticks first", async (t) => {
  const f = await setup(
    t,
    "08:00",
    {
      "daily.friendGold": true,
      "daily.dailyDeal": true,
      "other.claimMail": true,
      "event.apexEnable": true,
      "event.apexAutoBet": true,
      "event.apexClaimTask": true,
      "daily.loginReward": true,
    },
    [
      ["event.apexAutoBet", everyTwoHours],
      ["event.apexClaimTask", "30 8 * * *"],
      ["event.apexEnable", "30 8 * * *"],
      ["daily.friendGold", morning],
      ["daily.dailyDeal", morning],
      ["other.claimMail", morning, false],
      ["daily.loginReward", monday],
    ],
  );
  await f.trigger(everyTwoHours);
  await f.trigger(morning);
  assert.equal(f.connections(), 1);
  assert.equal(f.history().length, 1);
  assert.equal(f.history()[0]?.status, "succeeded");
  assert.equal(f.calls.filter((x) => x === "friend_batch").length, 1);
  assert.ok(f.calls.includes("discount_claimreward"));
  assert.ok(f.calls.includes("apex_getroleinfo"));
  assert.ok(!f.calls.includes("mail_claimallattachment"));
  assert.ok(!f.calls.includes("system_signinreward"));
  assert.ok(!f.messages().some((m) => m.includes("event.apexClaimTask")));
});

test("an empty role plan does not open a game session when switch timers manage daily work", async (t) => {
  const f = await setup(t, "08:00", {}, [["daily.friendGold", morning]]);
  for (const timer of cron.getTasks().values()) await timer.execute();
  await next();
  assert.equal(f.connections(), 0);
  assert.equal(f.history().length, 0);
});

test("a disabled role cannot queue switch jobs", async (t) => {
  const f = await setup(t, "08:05", { "daily.claimHangup": true }, [
    ["daily.claimHangup", hangup],
  ]);
  await f.a.call(
    "/tasks/configs/" + f.id,
    200,
    {
      enabled: false,
      cronExpression: morning,
      enabledModules: ["daily-tasks"],
    },
    "PUT",
  );
  await f.trigger(hangup);
  assert.deepEqual(f.history(), []);
  assert.equal(f.connections(), 0);
});

test("only a validated negative sign-in entry can trigger a claim, once per day", async (t) => {
  const f = await setup(
    t,
    "08:00",
    { "daily.loginReward": true, "daily.friendGold": true },
    [["daily.loginReward", morning]],
  );
  const manual = async () => {
    await f.a.call("/tasks/" + f.id + "/run", 200, {
      modules: ["daily-tasks"],
    });
    await next();
  };
  f.player.signInReward = { 1: 1798300800 };
  await manual();
  f.player.signInReward = { 1: "-1" };
  await manual();
  assert.equal(f.calls.includes("system_signinreward"), false);
  assert.ok(f.calls.includes("friend_batch"));
  assert.ok(f.messages().some((m) => m.includes("signInReward")));
  f.player.signInReward = { 1: 1798300800, 2: -1798387200 };
  await manual();
  await manual();
  assert.equal(
    f.calls.filter((cmd) => cmd === "system_signinreward").length,
    1,
  );
});

test("only the due automation key runs, even when the role has other daily tasks", async (t) => {
  const f = await setup(
    t,
    "08:15",
    {
      "daily.friendGold": true,
      "event.tenPalacePack": true,
      "event.bm.rods": true,
    },
    [
      ["event.tenPalacePack", monday],
      ["event.bm.rods", "5 12 * * 5"],
    ],
  );
  f.player.statistics["night:mare:buy:17"] = 1;
  f.player.statisticsTime["night:mare:buy:17"] = Math.floor(Date.now() / 1000);
  await f.trigger(monday);
  assert.ok(f.messages().some((m) => m.includes("本周已领取")));
  assert.deepEqual(f.calls, ["role_getroleinfo", "role_getroleinfo"]);
  assert.match(f.history()[0]!.summary, /未下发/);
});

test("invalid daily progress stops before any write with a safe diagnostic", async (t) => {
  const f = await setup(t, "08:00", { "daily.friendGold": true }, [
    ["daily.friendGold", morning],
  ]);
  f.player.dailyTask.complete = { PRIVATE_MARKER: -9 };
  await f.trigger(morning);
  assert.deepEqual(f.calls, ["role_getroleinfo"]);
  assert.equal(f.history()[0]?.status, "failed");
  assert.match(f.history()[0]!.summary, /dailyTask/);
  assert.ok(!f.messages().join(" ").includes("PRIVATE_MARKER"));
});

test("an already claimed free reward cannot block subsequent independent work", async (t) => {
  const f = await setup(
    t,
    "08:00",
    {
      "daily.dailyDeal": true,
      "other.claimMail": true,
    },
    [
      ["daily.dailyDeal", morning],
      ["other.claimMail", morning],
    ],
  );
  f.failure.set(
    "discount_claimreward",
    "游戏服务拒绝请求（今天已经领取过奖励了）",
  );
  await f.trigger(morning);
  assert.equal(f.history()[0]?.status, "succeeded");
  assert.ok(
    f
      .messages()
      .some((m) => m.includes("daily.dailyDeal") && m.includes("今天已经领取")),
  );
  assert.equal(f.calls.filter((c) => c === "discount_claimreward").length, 1);
  assert.ok(f.calls.includes("mail_claimallattachment"));
});

test("a timed-out write stops the batch and is not replayed by the next timer", async (t) => {
  const f = await setup(
    t,
    "08:00",
    {
      "daily.dailyDeal": true,
      "other.claimMail": true,
    },
    [
      ["daily.dailyDeal", "0 * * * *"],
      ["other.claimMail", morning],
    ],
  );
  f.failure.set("discount_claimreward", "指令超时");
  await f.trigger(morning);
  assert.equal(f.history()[0]?.status, "failed");
  assert.match(f.history()[0]!.summary, /discount_claimreward.*指令超时/);
  assert.ok(!f.calls.includes("mail_claimallattachment"));
  t.mock.timers.tick(3600000);
  await f.trigger("0 * * * *");
  assert.equal(f.calls.filter((c) => c === "discount_claimreward").length, 1);
  assert.ok(!f.calls.includes("mail_claimallattachment"));
});

test("the role cron covers unconfigured actions and leaves managed tasks alone, manual runs remain explicit", async (t) => {
  const f = await setup(
    t,
    "08:00",
    {
      "daily.friendGold": true,
      "daily.dailyDeal": true,
      "other.claimMail": true,
    },
    [
      ["daily.dailyDeal", hangup],
      ["other.claimMail", morning, false],
    ],
  );
  await f.trigger(morning);
  assert.deepEqual(f.calls, [
    "role_getroleinfo",
    "friend_batch",
    "role_getroleinfo",
    "system_getdatabundlever",
  ]);
  await f.a.call("/tasks/" + f.id + "/run", 200, { modules: ["daily-tasks"] });
  await next();
  assert.equal(f.history().length, 2);
  assert.equal(f.calls.filter((c) => c === "friend_batch").length, 1);
  assert.ok(f.calls.includes("discount_claimreward"));
  assert.ok(f.calls.includes("mail_claimallattachment"));
});

test("the scheduled role gate still enforces a pause and an in-flight manual reservation", async (t) => {
  const f = await setup(t, "08:05", { "daily.claimHangup": true }, [
    ["daily.claimHangup", hangup],
  ]);
  await f.a.saveSettings(f.path, {
    pausedUntil: new Date(Date.now() + 60000).toISOString(),
  });
  await f.trigger(hangup);
  assert.deepEqual(f.history(), []);
  await f.a.saveSettings(f.path, { pausedUntil: null });
  await f.a.call("/tasks/" + f.id + "/run", 200, { modules: ["daily-tasks"] });
  await f.trigger(hangup);
  assert.equal(f.history().length, 1);
  assert.equal(f.history()[0]?.trigger, "manual");
});

test("the Shanghai minute boundary coalesces the real cron callbacks across two roles", async (t) => {
  const f = await setup(
    t,
    "07:59",
    {
      "daily.friendGold": true,
      "event.apexEnable": true,
      "event.apexAutoBet": true,
    },
    [
      ["daily.friendGold", morning],
      ["other.claimMail", morning],
      ["event.apexAutoBet", everyTwoHours],
    ],
    true,
  );
  const other = RoleSummarySchema.parse(
    await f.a.call("/roles", 200, {
      name: "Second",
      server: "2",
      rawToken: key(),
      autoTaskEnabled: true,
    }),
  );
  await f.a.saveSettings("/roles/" + other.id + "/settings", {
    values: { "other.claimMail": true },
  });
  assert.equal(
    [...cron.getTasks().values()].filter((x) => x.getPattern() === morning)
      .length,
    1,
  );
  t.mock.timers.tick(59999);
  await next();
  assert.deepEqual(f.calls, []);
  t.mock.timers.tick(1);
  await next();
  await next();
  assert.equal(f.connections(), 1);
  t.mock.timers.tick(2000);
  await next();
  assert.equal(f.connections(), 2);
  assert.deepEqual(
    new Set(f.history().map((run) => run.roleId)),
    new Set([f.id, other.id]),
  );
  assert.equal(f.calls.filter((c) => c === "friend_batch").length, 1);
  assert.equal(
    f.calls.filter((c) => c === "mail_claimallattachment").length,
    1,
  );
  assert.equal(f.calls.filter((c) => c === "apex_getroleinfo").length, 1);
  assert.ok(f.history().every((run) => run.status === "succeeded"));
});

test("a power-scroll inspection with no available reward is not a completed claim", async (t) => {
  const f = await setup(
    t,
    "04:00",
    {
      "daily.claimGongfa": true,
      "daily.gongfaRaiseCap": true,
    },
    [
      ["daily.claimGongfa", "0 */4 * * *"],
      ["daily.gongfaRaiseCap", morning],
    ],
  );
  await f.trigger("0 */4 * * *");
  assert.deepEqual(f.calls, ["role_getroleinfo", "legacy_getinfo"]);
  assert.match(f.history()[0]!.summary, /未下发/);
  assert.deepEqual(f.attempts(), []);
});

test("400122 rejects only chest opening, never retries singles, and reports partial failure", async (t) => {
  const f = await setup(
    t,
    "08:00",
    {
      "daily.openBoxes3": true,
      "daily.openBoxType": "wood",
      "daily.friendGold": true,
    },
    [
      ["daily.openBoxes3", morning],
      ["daily.friendGold", morning],
    ],
  );
  f.player.items[2001] = 50;
  f.failure.set("item_openbox", "游戏服务拒绝请求（错误码 400122）");
  await f.trigger(morning);
  assert.equal(
    f.calls.filter((command) => command === "item_openbox").length,
    1,
  );
  assert.equal(f.player.items[2001], 50);
  assert.ok(f.calls.includes("friend_batch"));
  assert.equal(f.history()[0]?.status, "failed");
  assert.match(f.history()[0]!.summary, /部分.*400122/);
  assert.ok(f.attempts().includes("daily.openBoxes3"));
});

test("old dream stock is not evidence of an active dungeon, even on a Monday", async (t) => {
  const f = await setup(
    t,
    "09:00",
    {
      "dungeon.dreamEnable": true,
      "dungeon.dreamBuyGoldItems": true,
      "dungeon.dreamAutoClear": true,
    },
    [
      ["dungeon.dreamEnable", "0 9 * * 0,1,3,4"],
      ["dungeon.dreamBuyGoldItems", "0 9 * * 0,1,3,4"],
      ["dungeon.dreamAutoClear", "0 9 * * 0,1,3,4"],
    ],
  );
  Object.assign(f.player, {
    dungeon: {
      id: 141,
      beginTime: Date.parse("2026-03-29T12:00:00+08:00") / 1000,
      activeHeroId: 0,
      currMerchantId: 0,
      battleTeam: {},
      merchant: { 1: [5], 2: [6] },
    },
  });
  await f.trigger("0 9 * * 0,1,3,4");
  assert.ok(!f.calls.includes("dungeon_buymerchant"));
  assert.ok(!f.calls.includes("fight_startdungeon"));
  assert.deepEqual(f.attempts(), []);
  assert.ok(f.messages().some((message) => message.includes("本期梦境")));
  assert.equal(f.history()[0]?.status, "succeeded");
});

test("a dream session must start in the current two-day period and remain stable", async (t) => {
  const { currentDreamSession } = await import("./dungeon.js");
  const now = Date.parse("2026-12-28T09:00:00+08:00");
  t.mock.timers.enable({ apis: ["Date"], now });
  const start = Date.parse("2026-12-27T00:00:00+08:00") / 1000;
  const profile = (beginTime?: number) => ({
    role: { dungeon: { beginTime } },
  });
  const send = async () => profile(start + 1);
  for (const x of [undefined, 0, start - 1, now / 1000 + 1])
    assert.equal(currentDreamSession(send, profile(x)), undefined);
  const current = currentDreamSession(send, profile(start));
  assert.ok(current);
  await assert.rejects(current("role_getroleinfo"), /Dream session changed/);
  t.mock.timers.tick(86400000);
  assert.equal(currentDreamSession(send, profile(start + 1)), undefined);
  await assert.rejects(current("dungeon_buymerchant"), /Dream day changed/);
});

test("default 10-chest batch opens ten once without opt-in and records the receipt", async (t) => {
  const f = await setup(
    t,
    "07:59",
    {
      "daily.openBoxes3": true,
      "daily.openBoxType": "wood",
      "daily.loginOnce": true,
    },
    [
      ["daily.openBoxes3", morning],
      ["daily.loginOnce", "59 7 * * *"],
    ],
  );
  f.player.items[2001] = 120;
  await f.trigger("59 7 * * *");
  assert.ok(!f.calls.includes("item_openbox"));
  t.mock.timers.tick(60000);
  await f.trigger(morning);
  await f.trigger(morning);
  assert.equal(f.player.items[2001], 110);
  assert.deepEqual(
    f.calls.filter((c) => c === "item_openbox"),
    ["item_openbox"],
  );
  const receipts = f.db.select().from(operations).all();
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0]!.receipt.requestedCount, 10);
  assert.equal(receipts[0]!.receipt.status, "responded");
  assert.ok(
    f
      .messages()
      .some((m) => m === "日常开箱已确认：钻石箱 0 个，木箱 10 个，目标已达成"),
  );
  assert.equal(f.history().at(-1)?.status, "succeeded");
});

test("unknown keys persisted in role_settings are stripped on read so scheduling never halts", async (t) => {
  const f = await setup(
    t,
    "08:00",
    {
      "daily.friendGold": true,
    },
    [["daily.friendGold", morning]],
  );
  // Simulate stray/legacy key persisted directly in role_settings.settings JSON
  const raw = f.db.$client
    .prepare("select settings from role_settings limit 1")
    .pluck()
    .get() as string;
  const corrupted = {
    ...(JSON.parse(raw) as Record<string, unknown>),
    "daily.woodenChestBatchSize": 10,
    "legacy.unknownFlag": true,
  };
  f.db.$client
    .prepare("update role_settings set settings = ?")
    .run(JSON.stringify(corrupted));

  // Reading via API and dispatching scheduled tasks must both succeed without ZodError
  const loaded = (await f.a.call(f.path, 200, undefined, "GET")) as {
    values: Record<string, unknown>;
  };
  assert.equal(loaded.values["daily.friendGold"], true);
  assert.equal("daily.woodenChestBatchSize" in loaded.values, false);
  assert.equal("legacy.unknownFlag" in loaded.values, false);

  await f.trigger(morning);
  assert.ok(f.calls.includes("friend_batch"));
  assert.equal(f.history().length, 1);
  assert.equal(f.history()[0]?.status, "succeeded");
});

test("dispatch failure logs include roleId and safe error summary instead of bare 调度失败", async (t) => {
  const f = await setup(
    t,
    "08:00",
    {
      "daily.friendGold": true,
    },
    [["daily.friendGold", morning]],
  );
  // Corrupt a known key's type so RoleSettingsSchema still rejects it even after unknown-key stripping
  const raw = f.db.$client
    .prepare("select settings from role_settings limit 1")
    .pluck()
    .get() as string;
  const invalidKnown = {
    ...(JSON.parse(raw) as Record<string, unknown>),
    "daily.openBoxType": "invalid_chest_type",
  };
  f.db.$client
    .prepare("update role_settings set settings = ?")
    .run(JSON.stringify(invalidKnown));

  const logged: unknown[][] = [];
  const origError = f.a.app.log.error.bind(f.a.app.log);
  f.a.app.log.error = ((...args: unknown[]) => {
    logged.push(args);
    return (origError as (...a: unknown[]) => unknown)(...args);
  }) as typeof f.a.app.log.error;

  await f.trigger(morning);
  assert.equal(f.history().length, 0);
  assert.ok(logged.length >= 1, "expected dispatch error log");
  const joined = logged.map((entry) => JSON.stringify(entry)).join("\n");
  assert.match(joined, /调度失败/);
  assert.match(joined, /roleId/);
  assert.match(joined, /ZodError|invalid_value|daily\.openBoxType/);
});

test("scheduled daily wrap-up claims completed points and chests, records receipts, and updates daily snapshot", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-12-28T08:00:00+08:00"),
  });
  const db = openDatabase(":memory:");
  db.insert(systemTaskSchedules)
    .values([
      {
        taskKey: "daily.openBoxes3",
        cronExpression: morning,
        enabled: true,
        updatedAt: new Date().toISOString(),
      },
      {
        taskKey: "daily.friendGold",
        cronExpression: morning,
        enabled: true,
        updatedAt: new Date().toISOString(),
      },
    ])
    .run();
  const dailyTime = Date.parse("2026-12-28T00:00:00+08:00") / 1000;
  const player = {
    ...sampleRole(),
    gold: 1000,
    items: { ...sampleRole().items, 2001: 20 },
    dailyTask: {
      dailyTime,
      weekTime: dailyTime,
      dailyPoint: 0,
      weekPoint: 80,
      complete: { "1": 1 } as Record<string, number>,
      dailyReward: {} as Record<string, boolean>,
      weekReward: {} as Record<string, boolean>,
    },
  };
  const configBody = Buffer.from(
    JSON.stringify({
      COMMIT_ID: "v-e2e-1",
      DailyTaskConf: {
        "1": { id: 1, completeCondition: 1, completeValue: 1 },
        "3": { id: 3, completeCondition: 3, completeValue: 3 },
        "7": { id: 7, completeCondition: 7, completeValue: 3 },
      },
      DayLimitConf: {
        "1": { id: 1, limit: 20 },
        "2": { id: 2, limit: 40 },
      },
      WeekLimitConf: {
        "1": { id: 1, limit: 100 },
      },
    }),
  );
  const condByTaskId = new Map([
    [1, "1"],
    [3, "3"],
    [7, "7"],
  ]);
  const a = await fixture(t, undefined, {
    db,
    dailyConfigTransport: async () => ({
      status: 200,
      headers: {},
      body: configBody,
    }),
    adapter: {
      ...createStubProtocolAdapter(),
      getStatus: () => "disconnected",
      async connect() {},
      async sendCommand(_id, { command, payload }) {
        if (command === "role_getroleinfo")
          return { command, ok: true, data: { role: structuredClone(player) } };
        if (command === "system_getdatabundlever")
          return { command, ok: true, data: { dataBundleVer: "v-e2e-1" } };
        if (command === "item_openbox") {
          const n = Number(payload?.number);
          player.items[2001]! -= n;
          player.dailyTask.complete["7"] =
            (player.dailyTask.complete["7"] ?? 0) + n;
          return { command, ok: true, data: {} };
        }
        if (command === "friend_batch") {
          player.dailyTask.complete["3"] = 3;
          return { command, ok: true, data: {} };
        }
        if (command === "task_claimdailypoint") {
          const cond = condByTaskId.get(Number(payload?.taskId))!;
          player.dailyTask.complete[cond] = -1;
          player.dailyTask.dailyPoint += 10;
          player.dailyTask.weekPoint += 10;
          return { command, ok: true, data: {} };
        }
        if (command === "task_claimdailyreward") {
          player.dailyTask.dailyReward[String(payload?.rewardId)] = true;
          return {
            command,
            ok: true,
            data: { reward: [{ type: 2, value: 20 }] },
          };
        }
        if (command === "task_claimweekreward") {
          player.dailyTask.weekReward[String(payload?.rewardId)] = true;
          return {
            command,
            ok: true,
            data: { reward: [{ type: 3, itemId: 1001, value: 1 }] },
          };
        }
        return { command, ok: true, data: {} };
      },
    },
  })();
  await a.call("register", 200, account());
  const { id } = RoleSummarySchema.parse(
    await a.call("/roles", 200, {
      name: "WrapUp",
      server: "1",
      rawToken: key(),
      autoTaskEnabled: true,
    }),
  );
  await a.saveSettings("/roles/" + id + "/settings", {
    values: {
      "daily.openBoxes3": true,
      "daily.openBoxType": "wood",
      "daily.friendGold": true,
    },
  });
  const timer = [...cron.getTasks().values()].find(
    (entry) => entry.getPattern() === morning,
  );
  assert.ok(timer);
  await timer.execute();
  await next();

  const history = db.select().from(runs).all();
  assert.equal(history[0]?.status, "succeeded", history[0]?.summary ?? "");
  const receipts = db.select().from(operations).all();
  assert.deepEqual(
    receipts.map((r) => r.receipt.command),
    [
      "item_openbox",
      "task_claimdailypoint",
      "task_claimdailypoint",
      "task_claimdailypoint",
      "task_claimdailyreward",
      "task_claimweekreward",
    ],
  );
  const status = (await a.call(
    "/tasks/roles/" + id + "/daily-status",
    200,
    undefined,
    "GET",
  )) as { items: Array<{ key: string; claimState: string }> };
  for (const keyName of [
    "daily.loginOnce",
    "daily.friendGold",
    "daily.openBoxes3",
  ]) {
    assert.equal(
      status.items.find((item) => item.key === keyName)?.claimState,
      "claimed",
    );
  }
});

test("a rate-limited role query backs off once without replaying a write", async (t) => {
  const f = await setup(
    t,
    "08:00",
    { "daily.openBoxes3": true, "daily.openBoxType": "wood" },
    [["daily.openBoxes3", morning]],
  );
  f.player.items[2001] = 20;
  f.failReadAfter.set(
    "item_openbox",
    "游戏服务拒绝请求（操作太快，请稍后再试）",
  );
  await f.trigger(morning);
  assert.equal(f.failReadAfter.size, 0);
  assert.ok(f.messages().some((text) => text.includes("仅重试本次查询")));
  assert.equal(f.history()[0]?.status, "succeeded", f.messages().join(" | "));
  assert.equal(f.calls.filter((cmd) => cmd === "item_openbox").length, 1);
  assert.equal(f.player.items[2001], 10);
});

test("a repeated 200350 fails after one same-connection reread and writes nothing", async (t) => {
  const f = await setup(t, "08:00", { "daily.dailyDeal": true }, [["daily.dailyDeal", morning]]);
  f.failure.set("role_getroleinfo", "游戏服务拒绝请求（错误码 200350）");
  await f.trigger(morning);
  await f.trigger(morning);
  assert.deepEqual(f.calls, ["role_getroleinfo", "role_getroleinfo"]);
  assert.equal(f.connections(), 1);
  assert.equal(f.history()[0]?.status, "failed");
  assert.match(f.history()[0]!.summary, /前置查询失败，未下发写操作.*200350/);
  assert.equal(f.db.select().from(operations).all().length, 0);
});

for (const [error, sessions] of [["游戏服务拒绝请求（错误码 200350）", 1], ["指令超时", 2], ["连接已断开", 2], ["连接不可用或队列已满", 2]] as const) {
  test("a recovered startup read continues the same scheduled run: " + error, async (t) => {
    const f = await setup(t, "08:00", { "daily.dailyDeal": true }, [["daily.dailyDeal", morning]]);
    f.firstProfileErrors.push(error);
    await f.trigger(morning);
    assert.deepEqual(f.calls, ["role_getroleinfo", "role_getroleinfo", "discount_claimreward"]);
    assert.equal(f.connections(), sessions);
    assert.equal(f.history().length, 1);
    assert.equal(f.history()[0]?.status, "succeeded");
    assert.ok(f.messages().some(m => m.includes("首查补查成功")));
  });
}

test("stopping a scheduled task during read recovery sends no reread and does not reconnect", async (t) => {
  const f = await setup(t, "08:00", { "daily.dailyDeal": true }, [["daily.dailyDeal", morning]]);
  f.firstProfileErrors.push("连接已断开");
  let waiting!: () => void, release!: () => void;
  const entering = new Promise<void>(resolve => { waiting = resolve; });
  const pause = new Promise<void>(resolve => { release = resolve; });
  f.onWait(async () => { waiting(); await pause; });
  try {
    await f.trigger(morning);
    await entering;
    await f.a.call("/tasks/" + f.id + "/stop");
  } finally {
    release();
  }
  await next();
  assert.deepEqual(f.calls, ["role_getroleinfo"]);
  assert.equal(f.connections(), 1);
  assert.equal(f.history()[0]?.status, "cancelled");
});

test("the scheduled jar does not layer another initial timeout retry over startup recovery", async (t) => {
  const jar = "0 */4 * * *";
  const f = await setup(t, "08:00", { "living.refillJarClock": true }, [["living.refillJarClock", jar]]);
  f.firstProfileErrors.push("指令超时", "指令超时");
  await f.trigger(jar);
  assert.deepEqual(f.calls, ["role_getroleinfo", "role_getroleinfo"]);
  assert.equal(f.connections(), 2);
  assert.match(f.history()[0]!.summary, /前置查询失败.*指令超时/);
});

test("a failed post-write profile read keeps the acknowledged receipt and does not replay", async (t) => {
  const f = await setup(t, "08:00", { "daily.friendGold": true, "daily.dailyDeal": true }, [
    ["daily.friendGold", morning], ["daily.dailyDeal", morning],
  ]);
  f.failReadAfter.set("discount_claimreward", "游戏服务拒绝请求（错误码 400340）");
  await f.trigger(morning);
  await f.trigger(morning);
  assert.equal(f.calls.filter(command => command === "role_getroleinfo").length, 2);
  assert.equal(f.calls.filter(command => command === "discount_claimreward").length, 1);
  assert.equal(f.history()[0]?.status, "failed");
  assert.match(f.history()[0]!.summary, /写操作结果待核对.*未自动重跑.*400340/);
  const receipt = f.db.select().from(operations).all().find(row => row.receipt.command === "discount_claimreward");
  assert.equal(receipt?.runId, f.history()[0]?.id);
  assert.equal(receipt?.receipt.command, "discount_claimreward");
  assert.equal(receipt?.receipt.status, "responded");
});

test("a verified alias defers until the original role disconnects, but a matching nickname does not", async (t) => {
  const f = await setup(t, "07:59", {}, [["daily.dailyDeal", morning]], true);
  const add = async (name: string, server: string) => {
    const { id } = RoleSummarySchema.parse(await f.a.call("/roles", 200, {
      name, server, rawToken: key(), autoTaskEnabled: true,
    }));
    await f.a.saveSettings("/roles/" + id + "/settings", { values: { "daily.dailyDeal": true } });
    return id;
  };
  const alias = await add("Verified alias", "1");
  const sameName = await add("Test", "2");
  f.db.insert(scannedRoles).values([f.id, alias].map(roleId => ({ roleId, serverId: 1, gameRoleId: String(f.player.roleId) }))).run();
  let release!: () => void;
  f.holdDisconnect(new Promise<void>(resolve => { release = resolve; }));
  try {
    await f.a.call("/tasks/" + f.id + "/run", 200, { modules: ["lineup-assistant"] });
    await next();
    await f.a.call("/tasks/" + alias + "/run", 409, { modules: ["lineup-assistant"] });
    t.mock.timers.tick(60000);
    await next(); await next();
    const scheduled = () => f.history().filter(run => run.trigger === "schedule").map(run => run.roleId);
    assert.deepEqual(scheduled(), [sameName]);
    // An explicit stop removes only this role's pending occurrences.
    await f.a.call("/tasks/" + f.id + "/stop", 200);
    await f.a.call("/tasks/" + alias + "/run", 409, { modules: ["lineup-assistant"] });
    release();
    await next();
    t.mock.timers.tick(60000);
    await next(); await next();
    assert.deepEqual(scheduled(), [sameName, alias], f.messages().join(" | "));
  } finally {
    release();
  }
});

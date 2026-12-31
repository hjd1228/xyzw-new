import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { eq } from "drizzle-orm";
import { RoleSummarySchema, TaskOverviewSchema } from "@xyzw/contracts";
import { createStubProtocolAdapter } from "@xyzw/shared";
import { configs, systemTaskSchedules } from "../../db/schema/workbench.js";
import { dailySnapshots } from "../../db/schema/game.js";
import { roles } from "../../db/schema/roles.js";
import { automationFixture } from "../../test/automation.js";
import { account, fixture, key } from "../../test/client.js";
import { readTaskOverview } from "./taskOverview.js";
import { observeTasks } from "./taskObservations.js";
import { dailyStatus } from "./dailyStatus.js";

function setup(t: TestContext, at = "2026-12-31T14:00:00+08:00") {
  const f = automationFixture(t, at);
  f.db.update(roles).set({ autoTaskEnabled: true }).where(eq(roles.id, f.role.id)).run();
  f.role.autoTaskEnabled = true;
  f.db.insert(configs).values({ roleId: f.role.id, enabled: true, enabledModules: ["daily-tasks", "camp-challenge"],
    cronExpression: "0 8 * * *", updatedAt: new Date().toISOString() }).run();
  const override = (taskKey: string, cronExpression: string, enabled = true) => f.db.insert(systemTaskSchedules)
    .values({ taskKey, enabled, cronExpression, updatedAt: new Date().toISOString() }).run();
  return { ...f, override, read: (date = "2026-12-31", cron = true) => readTaskOverview(f.db, f.role, date, cron).groups };
}

test("overview counts only eligible due rows; excluded rows keep useful reasons and ordinary fish shares its override", t => {
  const f = setup(t);
  f.settings({ "living.refillJarClock": true, "daily.claimGongfa": true,
    "living.normalFish": true, "living.normalFishMonthly": true, "daily.dailyDeal": true, "other.claimMail": true,
    "club.campAutoChallenge": true, "club.saltWarSignup": true, "daily.loginReward": true });
  f.override("living.refillJarClock", "0 */4 * * *");
  f.override("living.normalFish", "30 15 * * *");
  f.override("daily.loginReward", "0 8 * * *", false);
  f.override("club.campAutoChallenge", "0 10 * * 2-4");
  f.override("club.saltWarSignup", "25 17 * * 6");
  const observe = observeTasks(f.db, f.role);
  observe("daily.dailyDeal", { status: "completed", detail: "已回读奖励" });
  observe("other.claimMail", { status: "pending_verification" });
  const [daily, weekly, monthly] = f.read();
  assert.ok(daily && weekly && monthly);
  const jars = daily.items.filter(x => x.key.startsWith("living.refillJarClock:"));
  assert.equal(jars.length, 6);
  assert.equal(jars.filter(x => x.counted).length, 4);
  assert.equal(jars.filter(x => x.status === "not_due").length, 2);
  assert.equal(daily.items.find(x => x.key === "living.normalFish")?.status, "not_applicable");
  assert.equal(daily.items.find(x => x.key === "daily.loginReward")?.status, "disabled");
  assert.equal(daily.items.find(x => x.key === "other.claimMail")?.status, "pending_verification");
  assert.equal(daily.total, 6);
  assert.equal(daily.completed, 1);
  assert.equal(weekly.total, 0);
  assert.equal(weekly.items.find(x => x.key.startsWith("club.saltWarSignup:"))?.status, "not_due");
  assert.match(monthly.items.find(x => x.key === "living.normalFishMonthly")?.dueAt ?? "", /T07:30:00/);
  assert.equal(f.read(undefined, false)[0]?.total, 0);
});

test("cycle progress stays separate; history uses only proven observations, including distinct dates for free draws", t => {
  const f = setup(t, "2026-12-28T09:00:00+08:00");
  f.settings({ "living.weeklyQuiz": true, "living.normalFishMonthly": true, "event.gachaWorkshop": true });
  f.override("event.gachaWorkshop", "0 8,12 * * *");
  observeTasks(f.db, f.role)("event.gachaWorkshop", { status: "not_applicable", detail: "今日不开放" });
  t.mock.timers.tick(86400000);
  const tuesday = observeTasks(f.db, f.role);
  tuesday("event.gachaWorkshop", { status: "pending_verification" });
  tuesday("event.gachaWorkshop", { status: "completed" });
  tuesday("living.weeklyQuiz", { status: "completed", progress: { current: 10, target: 10 } });
  tuesday("living.normalFishMonthly", { status: "in_progress", progress: { current: 200, target: 320 } });
  t.mock.timers.tick(2 * 86400000);
  const thursday = observeTasks(f.db, f.role);
  thursday("event.gachaWorkshop", { status: "pending_verification" });
  thursday("event.gachaWorkshop", { status: "completed" });
  thursday("living.normalFishMonthly", { status: "completed", progress: { current: 320, target: 320 } });
  const [, week, month] = f.read();
  assert.ok(week && month);
  assert.equal(week.items.filter(x => x.key.startsWith("event.gachaWorkshop:")).length, 7);
  assert.equal(week.total, 3);
  assert.equal(week.completed, 3);
  assert.equal(month.completed, 1);
  const [, pastWeek, pastMonth] = f.read("2026-12-29");
  assert.equal(pastWeek?.total, null);
  assert.equal(pastWeek?.completed, 2);
  assert.equal(pastWeek?.items.filter(x => x.key.startsWith("event.gachaWorkshop:")).length, 2);
  assert.equal(pastMonth?.total, null);
  assert.deepEqual(pastMonth?.items[0]?.progress, { current: 200, target: 320 });
  const otherRole = { ...f.role, gameRoleId: "555" };
  assert.equal(readTaskOverview(f.db, otherRole, "2026-12-29", true).groups[1]?.completed, 0);
});

test("the last result in a confirmed single-task batch can still report an unverified later step", t => {
  const f = setup(t);
  f.settings({ "daily.welfareCard": true });
  const observe = observeTasks(f.db, f.role);
  observe("daily.welfareCard", { status: "completed" });
  observe("daily.welfareCard", { status: "pending_verification" });
  const card = f.read()[0]?.items.find(x => x.key === "daily.welfareCard");
  assert.equal(card?.status, "pending_verification");
  assert.equal(card?.counted, true);
});

test("official jar save mode marks a current skip without changing the 10 conditions or historical status", t => {
  const f = setup(t);
  for (const day of ["2026-12-30", "2026-12-31"]) f.db.insert(dailySnapshots).values({ roleId: f.role.id, day,
    updatedAt: day + "T01:00:00.000Z", progress: {} }).run();
  const current = dailyStatus(f.db, f.role.id, "2026-12-31", true);
  assert.equal(current.items.length, 10);
  const jar = current.items.find(x => x.key === "daily.collectAnyJar");
  assert.equal(jar?.status, "skipped");
  assert.match(jar?.detail ?? "", /存罐模式/);
  assert.equal(dailyStatus(f.db, f.role.id, "2026-12-30", true).items.find(x => x.key === jar?.key)?.status, "pending");
});

test("overview route is role-scoped, refuses future dates and reads history without connecting to game", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T14:00:00+08:00") });
  let connected = false;
  const factory = fixture(t, undefined, { adapter: { ...createStubProtocolAdapter(),
    async connect() { connected = true; throw new Error("read-only overview must not connect"); },
  } });
  const owner = await factory(), other = await factory();
  await owner.call("register", 200, account());
  await other.call("register", 200, { ...account(), username: "Second", email: "second@example.org" });
  const role = RoleSummarySchema.parse(await owner.call("/roles", 200, { name: "tester", server: "1", rawToken: key(), autoTaskEnabled: true }));
  const route = "/tasks/roles/" + role.id + "/overview";
  assert.equal(TaskOverviewSchema.parse(await owner.call(route, 200, undefined, "GET")).date, "2026-12-31");
  const past = TaskOverviewSchema.parse(await owner.call(route + "?date=2026-12-30", 200, undefined, "GET"));
  assert.ok(past.groups.every(group => group.total === null));
  await owner.call(route + "?date=2027-01-01", 400, undefined, "GET");
  await other.call(route, 404, undefined, "GET");
  assert.equal(connected, false);
});

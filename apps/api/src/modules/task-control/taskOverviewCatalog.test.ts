import assert from "node:assert/strict";
import { test } from "node:test";
import { DailyExtrasSchema, RoleSettingValuesSchema } from "@xyzw/contracts";
import { dailyProgressConditions } from "./dailyStatus.js";
import { taskOverviewCatalog } from "./taskOverviewCatalog.js";

const byKey = new Map(taskOverviewCatalog.map(row => [row.key, row]));
const at = (date: string, time: string) => Date.parse(date + "T" + time + ":00+08:00");

test("overview describes unique automation actions without duplicating official daily conditions", () => {
  const values = RoleSettingValuesSchema.parse({});
  assert.equal(byKey.size, taskOverviewCatalog.length);
  for (const [, key] of dailyProgressConditions) assert.ok(!byKey.has(key));
  for (const row of taskOverviewCatalog) {
    if (row.settingsKey) assert.equal(typeof values[row.settingsKey], "boolean");
    if (row.parent) assert.equal(typeof values[row.parent], "boolean");
    if (row.option) assert.ok(DailyExtrasSchema.keyof().safeParse(row.option).success);
  }
  assert.equal(byKey.get("living.refillJarClock")?.cadence, "each");
  assert.equal(byKey.get("living.weeklyQuiz")?.cadence, "cycle");
  assert.equal(byKey.get("daily.monthlyArena")?.group, "monthly");
  assert.equal(byKey.get("event.gachaWorkshop")?.requiresEvidenceForEligibility, true);
  assert.equal(byKey.get("dungeon.weirdTowerClimb")?.parent, "dungeon.weirdTowerEnable");
});

test("recurring windows use Shanghai time, while alternatives respect role configuration", () => {
  const salt = byKey.get("club.saltWarSignup")?.window;
  const peach = byKey.get("club.peachSignup")?.window;
  const camp = byKey.get("club.campAutoChallenge")?.window;
  assert.equal(salt?.(at("2027-01-02", "17:20")), true);
  assert.equal(salt?.(at("2027-01-02", "17:55")), false);
  assert.equal(peach?.(at("2027-01-02", "17:25")), false);
  assert.equal(peach?.(at("2027-01-03", "17:25")), true);
  assert.equal(camp?.(at("2026-12-31", "10:00")), true);
  assert.equal(camp?.(at("2026-12-31", "22:00")), false);
  assert.equal(camp?.(at("2027-01-01", "12:00")), false);
  const values = RoleSettingValuesSchema.parse({ "club.bossTimes": "0", "living.normalFishMonthly": true });
  assert.equal(byKey.get("club.bossEnable")?.applicable?.(values), false);
  assert.equal(byKey.get("living.normalFish")?.applicable?.(values), false);
});

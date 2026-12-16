import test from "node:test";
import assert from "node:assert/strict";
import { RoleSettingValuesSchema } from "@xyzw/contracts";
import {
  createDefaultRoleSettingsValues,
  ROLE_TASK_SETTINGS_CATALOG,
} from "@/features/role-settings/catalog";
import {
  analyzeScheduleLinkage,
  getRequiredModuleForSetting,
  getSettingExecutionCondition,
  getSettingSupportMeta,
  UNIMPLEMENTED_SETTING_COUNT,
  UNIMPLEMENTED_SETTINGS_MAP,
} from "@/features/role-settings/support";

test("role settings catalog matches @xyzw/contracts 155 keys 1-to-1", () => {
  const contractKeys = Object.keys(RoleSettingValuesSchema.shape).sort();
  const catalogKeys = ROLE_TASK_SETTINGS_CATALOG.map((item) => item.key).sort();

  assert.equal(ROLE_TASK_SETTINGS_CATALOG.length, 155);
  assert.deepEqual(catalogKeys, contractKeys);

  const switches = ROLE_TASK_SETTINGS_CATALOG.filter((i) => i.type === "switch");
  const params = ROLE_TASK_SETTINGS_CATALOG.filter((i) => i.type !== "switch");
  assert.equal(switches.length, 138);
  assert.equal(params.length, 17);

  // Default values satisfy contract schema without throwing
  const defaults = createDefaultRoleSettingsValues();
  const parsed = RoleSettingValuesSchema.safeParse(defaults);
  assert.equal(parsed.success, true);
});

test("support map tracks exact 31 unimplemented (27 pending + 4 policy-disabled) and 7 newly supported settings including other.claimAchievements", () => {
  assert.equal(UNIMPLEMENTED_SETTING_COUNT, 31);
  assert.equal(155 - UNIMPLEMENTED_SETTING_COUNT, 124);

  const policyDisabled = Object.values(UNIMPLEMENTED_SETTINGS_MAP).filter(
    (meta) => meta.status === "policy_disabled"
  );
  assert.equal(policyDisabled.length, 4);

  const newlySupported = [
    "club.saltWarSignup",
    "club.peachSignup",
    "living.refillJarClock",
    "living.weeklyQuiz",
    "dungeon.weirdTowerPass",
    "dungeon.dreamAutoClear",
    "other.claimAchievements",
  ];
  for (const key of newlySupported) {
    assert.equal(getSettingSupportMeta(key).status, "supported");
    assert.equal(getRequiredModuleForSetting(key), "daily-tasks");
    assert.ok(
      getSettingExecutionCondition(key),
      `expected execution condition for ${key}`
    );
  }
});

test("analyzeScheduleLinkage detects missing modules while excluding unimplemented switches", () => {
  const report = analyzeScheduleLinkage(
    {
      "daily.claimHangup": true,
      "club.saltWarSignup": true,
      "lineup.defaultFormation": "1",
      "club.campAutoChallenge": true,
      "event.apexEnable": true,
      "treasure.buyPack1": true,
      "other.deleteMail": true,
    },
    ["daily-tasks"]
  );

  assert.deepEqual(report.missingModules.sort(), [
    "apex-challenge",
    "camp-challenge",
    "lineup-assistant",
  ]);
  assert.deepEqual(report.enabledUnimplementedKeys.sort(), [
    "other.deleteMail",
    "treasure.buyPack1",
  ]);
  assert.ok(report.byModule["daily-tasks"].activeSettingKeys.includes("club.saltWarSignup"));
  assert.equal(report.byModule["daily-tasks"].missing, false);
});

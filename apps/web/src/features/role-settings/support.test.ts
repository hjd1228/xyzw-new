import test from "node:test";
import assert from "node:assert/strict";
import {
  AutomationApprovalKeySchema,
  AutomationKeySchema,
  RoleSettingValuesSchema,
  automationModule,
} from "@xyzw/contracts";
import {
  createDefaultRoleSettingsValues,
  ROLE_TASK_SETTINGS_CATALOG,
} from "@/features/role-settings/catalog";
import {
  analyzeScheduleLinkage,
  AUTOMATION_APPROVAL_COUNT,
  AUTOMATION_TASK_COUNT,
  getRequiredModuleForSetting,
  getSettingExecutionCondition,
  getSettingSupportMeta,
  isAutomationApprovalRequired,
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

test("support map tracks 151/155 supported (27 automation tasks with 18 requiring approval) and exact 4 policy-disabled settings", () => {
  assert.equal(UNIMPLEMENTED_SETTING_COUNT, 4);
  assert.equal(155 - UNIMPLEMENTED_SETTING_COUNT, 151);
  assert.equal(AUTOMATION_TASK_COUNT, 27);
  assert.equal(AUTOMATION_APPROVAL_COUNT, 18);

  const policyDisabledKeys = Object.keys(UNIMPLEMENTED_SETTINGS_MAP).sort();
  assert.deepEqual(policyDisabledKeys, [
    "other.deleteMail",
    "treasure.buyPack1",
    "treasure.buyPack18",
    "treasure.buyPack6",
  ]);
  for (const key of policyDisabledKeys) {
    const expectedStatus =
      key === "other.deleteMail" ? "policy_disabled" : "unimplemented";
    assert.equal(getSettingSupportMeta(key).status, expectedStatus);
    assert.equal(getRequiredModuleForSetting(key), null);
  }

  // All 27 automation tasks are supported, map to their contract module, and have explicit execution conditions
  for (const key of AutomationKeySchema.options) {
    const meta = getSettingSupportMeta(key);
    assert.equal(meta.status, "supported", `${key} should be supported`);
    assert.equal(getRequiredModuleForSetting(key), automationModule(key));
    assert.ok(
      getSettingExecutionCondition(key),
      `expected execution condition for ${key}`
    );
    assert.equal(
      Boolean(meta.requiresApproval),
      isAutomationApprovalRequired(key)
    );
  }

  for (const key of AutomationApprovalKeySchema.options) {
    assert.equal(getSettingSupportMeta(key).requiresApproval, true);
  }

  const existingConditionKeys = [
    "club.saltWarSignup",
    "club.peachSignup",
    "living.refillJarClock",
    "living.weeklyQuiz",
    "dungeon.weirdTowerPass",
    "dungeon.dreamAutoClear",
    "other.claimAchievements",
  ];
  for (const key of existingConditionKeys) {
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

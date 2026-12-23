import test from "node:test";
import assert from "node:assert/strict";
import {
  parseSharedSettingsPatch,
  resolveShareImportOutcome,
  resolveSingleRoleServerPreview,
} from "./shareImport";
import { ROLE_TASK_SETTINGS_CATALOG } from "./catalog";
import { computeSettingsDiff } from "./dependencies";
import { pickValidRoleSettingValues } from "@/features/task-control/templates";

test("parseSharedSettingsPatch returns ONLY explicitly imported keys and never pads defaults (P1-05)", () => {
  const flatRes = parseSharedSettingsPatch(
    JSON.stringify({ "other.claimMail": true })
  );
  assert.equal(flatRes.error, undefined);
  assert.equal(flatRes.matchedCount, 1);
  assert.equal(flatRes.skippedCount, 0);
  assert.deepEqual(flatRes.patch, { "other.claimMail": true });
  assert.deepEqual(Object.keys(flatRes.patch ?? {}), ["other.claimMail"]);
  assert.equal("daily.shareOnce" in (flatRes.patch ?? {}), false);

  const wrappedRes = parseSharedSettingsPatch(
    JSON.stringify({
      version: "3.0",
      source: "测试角色",
      values: {
        "other.claimMail": true,
        "daily.recruitTimes": "5",
      },
    })
  );
  assert.equal(wrappedRes.error, undefined);
  assert.equal(wrappedRes.matchedCount, 2);
  assert.equal(wrappedRes.skippedCount, 0);
  assert.deepEqual(wrappedRes.patch, {
    "other.claimMail": true,
    "daily.recruitTimes": "5",
  });

  // Diffing against another role with daily.shareOnce=true must NOT report daily.shareOnce as changed
  const diffs = computeSettingsDiff(
    { "daily.shareOnce": true, "other.claimMail": false },
    wrappedRes.patch ?? {}
  );
  assert.deepEqual(
    diffs.map((d) => d.key),
    ["daily.recruitTimes", "other.claimMail"]
  );
});

test("parseSharedSettingsPatch skips invalid/unknown entries while keeping valid keys", () => {
  const res = parseSharedSettingsPatch(
    JSON.stringify({
      "other.claimMail": true,
      "unknown.setting": true,
      "daily.recruitTimes": "invalid_option",
      "daily.shareOnce": "not_a_boolean",
    })
  );
  assert.equal(res.error, undefined);
  assert.equal(res.matchedCount, 1);
  assert.equal(res.skippedCount, 3);
  assert.deepEqual(res.patch, { "other.claimMail": true });
});

test("parseSharedSettingsPatch rejects malformed JSON, non-objects, and empty matches", () => {
  assert.ok(parseSharedSettingsPatch("{bad json").error);
  assert.ok(parseSharedSettingsPatch("[]").error);
  assert.ok(parseSharedSettingsPatch('"str"').error);
  assert.ok(
    parseSharedSettingsPatch(JSON.stringify({ "unknown.only": true })).error
  );
});

test("resolveShareImportOutcome handles saved, 409 conflict handoff, and errors without stale failure banner (P2-01)", () => {
  assert.deepEqual(resolveShareImportOutcome("saved"), {
    closeDialog: true,
    clearImportText: true,
    clearPreview: true,
    errorMessage: null,
  });

  assert.deepEqual(resolveShareImportOutcome("conflict"), {
    closeDialog: true,
    clearImportText: false,
    clearPreview: true,
    errorMessage: null,
  });

  const errorAction = resolveShareImportOutcome("error");
  assert.equal(errorAction.closeDialog, false);
  assert.equal(errorAction.clearImportText, false);
  assert.equal(errorAction.clearPreview, false);
  assert.ok(errorAction.errorMessage && errorAction.errorMessage.includes("失败"));
});

test("A2 extended options parse strictly in share import, templates, and catalog without changing defaults", () => {
  assert.equal(ROLE_TASK_SETTINGS_CATALOG.length, 155);

  const sample = JSON.stringify({
    values: {
      "login.kickReconnectDelay": "60",
      "daily.hangupDuration": "3h5m",
      "event.skinKeepTimes": "10",
    },
  });
  const res = parseSharedSettingsPatch(sample);
  assert.equal(res.error, undefined);
  assert.equal(res.matchedCount, 3);
  assert.equal(res.skippedCount, 0);
  assert.deepEqual(res.patch, {
    "login.kickReconnectDelay": "60",
    "daily.hangupDuration": "3h5m",
    "event.skinKeepTimes": "10",
  });
  assert.deepEqual(Object.keys(res.patch ?? {}).sort(), [
    "daily.hangupDuration",
    "event.skinKeepTimes",
    "login.kickReconnectDelay",
  ]);

  // Verify cloud template helper also preserves all 9 newly added values
  const picked = pickValidRoleSettingValues({
    "login.kickReconnectDelay": "20",
    "daily.hangupDuration": "3h5m",
    "event.skinKeepTimes": "9",
  });
  assert.deepEqual(picked, {
    "login.kickReconnectDelay": "20",
    "daily.hangupDuration": "3h5m",
    "event.skinKeepTimes": "9",
  });

  // Verify every new skinKeepTimes option (4, 6, 7, 8, 9, 10) parses cleanly
  for (const keep of ["4", "6", "7", "8", "9", "10"]) {
    const keepRes = parseSharedSettingsPatch(
      JSON.stringify({ "event.skinKeepTimes": keep })
    );
    assert.equal(keepRes.error, undefined, keep);
    assert.equal(keepRes.matchedCount, 1, keep);
    assert.equal(keepRes.skippedCount, 0, keep);
    assert.deepEqual(keepRes.patch, { "event.skinKeepTimes": keep });
  }

  // Verify defaults remain unchanged
  const byKey = new Map(ROLE_TASK_SETTINGS_CATALOG.map((item) => [item.key, item]));
  assert.equal(byKey.get("login.kickReconnectDelay")?.defaultValue, "5");
  assert.equal(byKey.get("daily.hangupDuration")?.defaultValue, "8h5m");
  assert.equal(byKey.get("event.skinKeepTimes")?.defaultValue, "0");
});

test("resolveSingleRoleServerPreview extracts authoritative server diffs and version lock", () => {
  const roleId = "10000000-0000-4000-8000-000000000001";
  const version = "2026-12-20T10:30:00.000Z";
  const patch = {
    "other.claimMail": true,
    "daily.shareOnce": true,
  };

  const okRes = resolveSingleRoleServerPreview(roleId, patch, {
    totalRoles: 1,
    affectedRoles: 1,
    versions: { [roleId]: version },
    keyDiffs: {
      "other.claimMail": {
        sameCount: 0,
        changedCount: 1,
        currentValues: [false],
      },
      "daily.shareOnce": {
        sameCount: 1,
        changedCount: 0,
        currentValues: [true],
      },
    },
  });
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.data.expectedUpdatedAt, version);
    assert.equal(okRes.data.diffs.length, 1);
    assert.equal(okRes.data.diffs[0]?.key, "other.claimMail");
    assert.equal(okRes.data.diffs[0]?.before, false);
    assert.equal(okRes.data.diffs[0]?.after, true);
  }

  const missingLock = resolveSingleRoleServerPreview(roleId, patch, {
    totalRoles: 1,
    affectedRoles: 0,
    versions: {},
    keyDiffs: {},
  });
  assert.equal(missingLock.ok, false);
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  BATCH_SETTINGS_MAX_ROLES,
  collectVersionMapFromLookup,
  createBatchPreviewRequestSnapshot,
  diffStagedAgainstPreviewSnapshot,
  executeTemplateApplyFlow,
  hasCompleteVersionLock,
  mergeConflictVersions,
  mergeUpdatedVersions,
  removeCommittedPatchKeys,
  resolveBatchTargetIds,
  retryFailedScheduleItems,
} from "./batchApply";

const makeRoles = (count: number) =>
  Array.from({ length: count }, (_, idx) => ({
    id: `role-${idx + 1}`,
    name: `角色${idx + 1}`,
  }));

test("resolveBatchTargetIds never falls back to all roles on empty input and validates limit 0/1/100/101", () => {
  const roles101 = makeRoles(101);

  // 0 targets
  const empty = resolveBatchTargetIds([], roles101);
  assert.deepEqual(empty.targetIds, []);
  assert.equal(empty.exceedsLimit, false);

  // 1 target + duplicate + invalid ID
  const one = resolveBatchTargetIds(["role-2", "role-2", "missing-id"], roles101);
  assert.deepEqual(one.targetIds, ["role-2"]);
  assert.deepEqual(one.invalidIds, ["missing-id"]);
  assert.equal(one.exceedsLimit, false);

  // 100 targets (at limit)
  const atLimit = resolveBatchTargetIds(
    roles101.slice(0, 100).map((r) => r.id),
    roles101
  );
  assert.equal(atLimit.targetIds.length, BATCH_SETTINGS_MAX_ROLES);
  assert.equal(atLimit.exceedsLimit, false);

  // 101 targets (exceeds limit)
  const overLimit = resolveBatchTargetIds(
    roles101.map((r) => r.id),
    roles101
  );
  assert.equal(overLimit.targetIds.length, 101);
  assert.equal(overLimit.exceedsLimit, true);
});

test("executeTemplateApplyFlow aborts immediately with 0 schedule requests when settings fail (P0-01)", async () => {
  let scheduleCalls = 0;
  const roleMap = new Map([
    ["r1", "一区主号"],
    ["r2", "二区小号"],
    ["r3", "三区小号"],
  ]);

  const outcome = await executeTemplateApplyFlow({
    targetIds: ["r1", "r2", "r3"],
    roleNameById: roleMap,
    values: { "daily.loginOnce": true },
    includeSchedule: true,
    schedule: { cronExpression: "0 8 * * *", enabledModules: ["daily-tasks"] },
    resolveScheduleEnabled: () => true,
    commitSettings: async () => {
      throw new Error("HTTP 409：存在冲突的角色配置");
    },
    commitSchedule: async () => {
      scheduleCalls += 1;
    },
  });

  assert.equal(outcome.settingsSucceeded, false);
  assert.equal(outcome.settingsError, "HTTP 409：存在冲突的角色配置");
  assert.equal(outcome.scheduleAttempted, false);
  assert.equal(scheduleCalls, 0);
  assert.equal(outcome.succeededCount, 0);
  assert.equal(outcome.failedCount, 0);
  assert.equal(outcome.skippedCount, 3);
  assert.equal(outcome.scheduleResults.length, 3);
  assert.ok(outcome.scheduleResults.every((r) => r.status === "skipped"));
});

test("executeTemplateApplyFlow isolates partial schedule failures and retries only failed roles", async () => {
  const roleMap = new Map([
    ["r1", "主号"],
    ["r2", "副号"],
    ["r3", "三号"],
  ]);
  const calls: string[] = [];

  const first = await executeTemplateApplyFlow({
    targetIds: ["r1", "r2", "r3"],
    roleNameById: roleMap,
    values: { "daily.loginOnce": true },
    includeSchedule: true,
    schedule: { cronExpression: "30 9 * * *", enabledModules: ["daily-tasks"] },
    resolveScheduleEnabled: () => true,
    commitSettings: async () => {},
    commitSchedule: async (roleId) => {
      calls.push(roleId);
      if (roleId === "r2") throw new Error("角色 r2 正在运行任务");
    },
  });

  assert.equal(first.settingsSucceeded, true);
  assert.equal(first.scheduleAttempted, true);
  assert.equal(first.succeededCount, 2);
  assert.equal(first.failedCount, 1);
  assert.equal(first.skippedCount, 0);
  assert.deepEqual(calls, ["r1", "r2", "r3"]);

  const retryCalls: string[] = [];
  const retried = await retryFailedScheduleItems(first, {
    schedule: { cronExpression: "30 9 * * *", enabledModules: ["daily-tasks"] },
    resolveScheduleEnabled: () => true,
    commitSchedule: async (roleId) => {
      retryCalls.push(roleId);
    },
  });

  assert.deepEqual(retryCalls, ["r2"]);
  assert.equal(retried.succeededCount, 3);
  assert.equal(retried.failedCount, 0);
  assert.equal(retried.skippedCount, 0);
});

test("batch preview snapshot stays immutable when staged edits change during in-flight preview", () => {
  const roleIds = ["r1", "r2"];
  const liveStaged: Record<string, boolean | string | number> = {
    "other.claimMail": true,
  };

  const snapshot = createBatchPreviewRequestSnapshot(roleIds, liveStaged);

  // Simulate user editing another setting and target array mutating while preview is in flight
  liveStaged["other.sevenDaySign"] = true;
  roleIds.push("r3");

  assert.deepEqual(snapshot.roleIds, ["r1", "r2"]);
  assert.deepEqual(snapshot.patch, { "other.claimMail": true });

  const drift = diffStagedAgainstPreviewSnapshot(liveStaged, snapshot.patch);
  assert.equal(drift.hasDrift, true);
  assert.deepEqual(drift.addedKeys, ["other.sevenDaySign"]);
  assert.deepEqual(drift.modifiedKeys, []);
  assert.deepEqual(drift.removedKeys, []);

  // Committing the snapshot only clears committed keys and preserves newer unpreviewed edits
  const remaining = removeCommittedPatchKeys(liveStaged, snapshot.patch);
  assert.deepEqual(remaining, { "other.sevenDaySign": true });

  // If the same key was changed to a different value after preview, preserve the newer value
  const liveWithUpdatedSameKey: Record<string, boolean | string | number> = {
    "other.claimMail": false,
    "other.sevenDaySign": true,
  };
  const driftModified = diffStagedAgainstPreviewSnapshot(
    liveWithUpdatedSameKey,
    snapshot.patch
  );
  assert.deepEqual(driftModified.modifiedKeys, ["other.claimMail"]);
  assert.deepEqual(
    removeCommittedPatchKeys(liveWithUpdatedSameKey, snapshot.patch),
    {
      "other.claimMail": false,
      "other.sevenDaySign": true,
    }
  );
});

test("hasCompleteVersionLock requires exact version coverage for all batch targets", () => {
  assert.equal(hasCompleteVersionLock(["r1", "r2"], undefined), false);
  assert.equal(hasCompleteVersionLock([], {}), false);
  assert.equal(
    hasCompleteVersionLock(["r1", "r2"], { r1: "2026-12-14T10:00:00.000Z" }),
    false
  );
  assert.equal(
    hasCompleteVersionLock(["r1", "r2"], {
      r1: "2026-12-14T10:00:00.000Z",
      r2: "",
    }),
    false
  );
  assert.equal(
    hasCompleteVersionLock(["r1", "r2"], {
      r1: "2026-12-14T10:00:00.000Z",
      r2: "2026-12-14T10:01:00.000Z",
      r3: "2026-12-14T10:02:00.000Z",
    }),
    false
  );
  assert.equal(
    hasCompleteVersionLock(["r1", "r2"], {
      r1: "2026-12-14T10:00:00.000Z",
      r2: "2026-12-14T10:01:00.000Z",
    }),
    true
  );
});

test("collectVersionMapFromLookup, mergeUpdatedVersions, and mergeConflictVersions enforce complete version locks (P1-04)", () => {
  const store = new Map<string, string>([
    ["r1", "2026-12-14T10:00:00.000Z"],
    ["r2", "2026-12-14T10:01:00.000Z"],
  ]);

  assert.equal(
    collectVersionMapFromLookup([], (id) => store.get(id)),
    null
  );
  // Missing r3 -> refuses to return partial map
  assert.equal(
    collectVersionMapFromLookup(["r1", "r2", "r3"], (id) => store.get(id)),
    null
  );
  const full = collectVersionMapFromLookup(["r1", "r2"], (id) => store.get(id));
  assert.deepEqual(full, {
    r1: "2026-12-14T10:00:00.000Z",
    r2: "2026-12-14T10:01:00.000Z",
  });

  // Post-write update refreshes timestamps
  const updated = mergeUpdatedVersions(full, [
    { roleId: "r1", updatedAt: "2026-12-14T10:05:00.000Z" },
    { roleId: "r2", updatedAt: "2026-12-14T10:05:01.000Z" },
  ]);
  assert.deepEqual(updated, {
    r1: "2026-12-14T10:05:00.000Z",
    r2: "2026-12-14T10:05:01.000Z",
  });

  // 409 conflict merge replaces only conflicted roles while preserving others
  const merged = mergeConflictVersions(["r1", "r2"], updated, [
    { roleId: "r2", latest: { updatedAt: "2026-12-14T10:09:00.000Z" } },
  ]);
  assert.deepEqual(merged, {
    r1: "2026-12-14T10:05:00.000Z",
    r2: "2026-12-14T10:09:00.000Z",
  });

  // Incomplete previous versions with partial conflict cannot produce a valid lock
  assert.equal(
    mergeConflictVersions(["r1", "r2"], undefined, [
      { roleId: "r2", latest: { updatedAt: "2026-12-14T10:09:00.000Z" } },
    ]),
    null
  );
});

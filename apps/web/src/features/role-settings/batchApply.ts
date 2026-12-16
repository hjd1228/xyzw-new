import type { RoleSettingValues, UpdateTaskScheduleRequest } from "@xyzw/contracts";

/** Matches BatchRoleSettingsRequestSchema max(100) in @xyzw/contracts */
export const BATCH_SETTINGS_MAX_ROLES = 100;

export interface ResolvedBatchTargets {
  targetIds: string[];
  invalidIds: string[];
  exceedsLimit: boolean;
  limit: number;
}

/**
 * Strictly resolves batch target role IDs from explicit selection/URL query.
 * Never silently falls back to the entire roles list when empty.
 */
export function resolveBatchTargetIds(
  rawIds: readonly string[],
  availableRoles: ReadonlyArray<{ id: string }>,
  limit = BATCH_SETTINGS_MAX_ROLES
): ResolvedBatchTargets {
  const validSet = new Set(availableRoles.map((r) => r.id));
  const seen = new Set<string>();
  const targetIds: string[] = [];
  const invalidIds: string[] = [];

  for (const raw of rawIds) {
    const id = raw.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (validSet.has(id)) {
      targetIds.push(id);
    } else {
      invalidIds.push(id);
    }
  }

  return {
    targetIds,
    invalidIds,
    exceedsLimit: targetIds.length > limit,
    limit,
  };
}

export type ScheduleItemStatus = "succeeded" | "failed" | "skipped";

export interface ScheduleApplyItemResult {
  roleId: string;
  roleName: string;
  status: ScheduleItemStatus;
  error?: string;
}

export interface TemplateApplyOutcome {
  settingsSucceeded: boolean;
  settingsError?: string;
  scheduleAttempted: boolean;
  scheduleResults: ScheduleApplyItemResult[];
  succeededCount: number;
  failedCount: number;
  skippedCount: number;
}

export interface ExecuteTemplateApplyOptions {
  targetIds: readonly string[];
  roleNameById: ReadonlyMap<string, string>;
  values: Partial<RoleSettingValues>;
  includeSchedule: boolean;
  schedule?: {
    cronExpression: string;
    enabledModules: UpdateTaskScheduleRequest["enabledModules"];
  } | null;
  resolveScheduleEnabled: (roleId: string) => boolean;
  commitSettings: (
    targetIds: string[],
    values: Partial<RoleSettingValues>
  ) => Promise<void>;
  commitSchedule: (
    roleId: string,
    payload: UpdateTaskScheduleRequest
  ) => Promise<void>;
  formatError?: (error: unknown) => string;
}

function defaultFormatError(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  return "请求失败，请重试";
}

/**
 * Applies template settings first; if settings fail, aborts immediately with 0 schedule requests.
 * When schedule updates run per-role, isolates errors and reports succeeded / failed / skipped counts
 * so partial success is never misreported as full success.
 */
export async function executeTemplateApplyFlow(
  opts: ExecuteTemplateApplyOptions
): Promise<TemplateApplyOutcome> {
  const fmt = opts.formatError ?? defaultFormatError;
  const targetIds = Array.from(new Set(opts.targetIds.filter(Boolean)));

  if (targetIds.length === 0) {
    return {
      settingsSucceeded: false,
      settingsError: "没有可操作的目标角色。",
      scheduleAttempted: false,
      scheduleResults: [],
      succeededCount: 0,
      failedCount: 0,
      skippedCount: 0,
    };
  }

  if (targetIds.length > BATCH_SETTINGS_MAX_ROLES) {
    return {
      settingsSucceeded: false,
      settingsError: `单批最多更新 ${BATCH_SETTINGS_MAX_ROLES} 个角色，当前选择了 ${targetIds.length} 个，请缩小范围后重试。`,
      scheduleAttempted: false,
      scheduleResults: targetIds.map((roleId) => ({
        roleId,
        roleName: opts.roleNameById.get(roleId) ?? roleId,
        status: "skipped" as const,
      })),
      succeededCount: 0,
      failedCount: 0,
      skippedCount: targetIds.length,
    };
  }

  try {
    await opts.commitSettings(targetIds, opts.values);
  } catch (error) {
    const settingsError = fmt(error);
    const scheduleResults: ScheduleApplyItemResult[] =
      opts.includeSchedule && opts.schedule
        ? targetIds.map((roleId) => ({
            roleId,
            roleName: opts.roleNameById.get(roleId) ?? roleId,
            status: "skipped" as const,
            error: "任务设置保存失败，已终止排程更新",
          }))
        : [];
    return {
      settingsSucceeded: false,
      settingsError,
      scheduleAttempted: false,
      scheduleResults,
      succeededCount: 0,
      failedCount: 0,
      skippedCount: scheduleResults.length,
    };
  }

  if (!opts.includeSchedule || !opts.schedule) {
    return {
      settingsSucceeded: true,
      scheduleAttempted: false,
      scheduleResults: [],
      succeededCount: targetIds.length,
      failedCount: 0,
      skippedCount: 0,
    };
  }

  const scheduleResults: ScheduleApplyItemResult[] = [];
  for (const roleId of targetIds) {
    const roleName = opts.roleNameById.get(roleId) ?? roleId;
    try {
      await opts.commitSchedule(roleId, {
        enabled: opts.resolveScheduleEnabled(roleId),
        cronExpression: opts.schedule.cronExpression,
        enabledModules: opts.schedule.enabledModules,
      });
      scheduleResults.push({
        roleId,
        roleName,
        status: "succeeded",
      });
    } catch (error) {
      scheduleResults.push({
        roleId,
        roleName,
        status: "failed",
        error: fmt(error),
      });
    }
  }

  const succeededCount = scheduleResults.filter(
    (r) => r.status === "succeeded"
  ).length;
  const failedCount = scheduleResults.filter(
    (r) => r.status === "failed"
  ).length;
  const skippedCount = scheduleResults.filter(
    (r) => r.status === "skipped"
  ).length;

  return {
    settingsSucceeded: true,
    scheduleAttempted: true,
    scheduleResults,
    succeededCount,
    failedCount,
    skippedCount,
  };
}

/**
 * Retries only failed or skipped schedule items from a previous TemplateApplyOutcome.
 */
export async function retryFailedScheduleItems(
  previous: TemplateApplyOutcome,
  opts: Pick<
    ExecuteTemplateApplyOptions,
    "schedule" | "resolveScheduleEnabled" | "commitSchedule" | "formatError"
  >
): Promise<TemplateApplyOutcome> {
  if (!opts.schedule) return previous;
  const fmt = opts.formatError ?? defaultFormatError;
  const nextResults: ScheduleApplyItemResult[] = [];

  for (const item of previous.scheduleResults) {
    if (item.status === "succeeded") {
      nextResults.push(item);
      continue;
    }
    try {
      await opts.commitSchedule(item.roleId, {
        enabled: opts.resolveScheduleEnabled(item.roleId),
        cronExpression: opts.schedule.cronExpression,
        enabledModules: opts.schedule.enabledModules,
      });
      nextResults.push({
        roleId: item.roleId,
        roleName: item.roleName,
        status: "succeeded",
      });
    } catch (error) {
      nextResults.push({
        roleId: item.roleId,
        roleName: item.roleName,
        status: "failed",
        error: fmt(error),
      });
    }
  }

  const succeededCount = nextResults.filter(
    (r) => r.status === "succeeded"
  ).length;
  const failedCount = nextResults.filter((r) => r.status === "failed").length;
  const skippedCount = nextResults.filter((r) => r.status === "skipped").length;

  return {
    ...previous,
    scheduleAttempted: true,
    scheduleResults: nextResults,
    succeededCount,
    failedCount,
    skippedCount,
  };
}

export interface BatchPreviewRequestSnapshot {
  roleIds: string[];
  patch: Partial<RoleSettingValues>;
}

/**
 * Captures an immutable shallow snapshot of the batch targets and staged patch
 * right before sending POST /api/v1/roles/settings/batch/preview so later edits
 * during the in-flight request never cause preview vs. commit divergence.
 */
export function createBatchPreviewRequestSnapshot(
  roleIds: readonly string[],
  stagedValues: Readonly<Record<string, boolean | string | number>>
): BatchPreviewRequestSnapshot {
  return {
    roleIds: [...roleIds],
    patch: { ...(stagedValues as Partial<RoleSettingValues>) },
  };
}

/**
 * Verifies that optimistic-lock version timestamps cover every target roleId
 * exactly once (matching BatchRoleSettingsRequestSchema in @xyzw/contracts).
 */
export function hasCompleteVersionLock(
  roleIds: readonly string[],
  versions: Readonly<Record<string, string>> | undefined
): versions is Record<string, string> {
  if (!versions || roleIds.length === 0) return false;
  const versionKeys = Object.keys(versions);
  if (versionKeys.length !== roleIds.length) return false;
  return roleIds.every(
    (id) =>
      Object.prototype.hasOwnProperty.call(versions, id) &&
      typeof versions[id] === "string" &&
      versions[id].length > 0
  );
}

export interface BatchPreviewDrift {
  addedKeys: string[];
  modifiedKeys: string[];
  removedKeys: string[];
  hasDrift: boolean;
}

/**
 * Compares live staged edits against the snapshotted preview patch so the UI can
 * surface edits made while the preview request was in flight.
 */
export function diffStagedAgainstPreviewSnapshot(
  liveStaged: Readonly<Record<string, boolean | string | number>>,
  previewPatch: Partial<RoleSettingValues>
): BatchPreviewDrift {
  const addedKeys: string[] = [];
  const modifiedKeys: string[] = [];
  const removedKeys: string[] = [];
  const previewRecord = previewPatch as Record<
    string,
    boolean | string | number | undefined
  >;

  for (const [key, val] of Object.entries(liveStaged)) {
    if (!Object.prototype.hasOwnProperty.call(previewRecord, key)) {
      addedKeys.push(key);
    } else if (previewRecord[key] !== val) {
      modifiedKeys.push(key);
    }
  }
  for (const key of Object.keys(previewRecord)) {
    if (!Object.prototype.hasOwnProperty.call(liveStaged, key)) {
      removedKeys.push(key);
    }
  }

  return {
    addedKeys,
    modifiedKeys,
    removedKeys,
    hasDrift:
      addedKeys.length > 0 || modifiedKeys.length > 0 || removedKeys.length > 0,
  };
}

/**
 * After committing a preview snapshot, removes only the staged keys whose current
 * value matches what was actually committed, preserving any newer unpreviewed edits.
 */
export function removeCommittedPatchKeys(
  liveStaged: Readonly<Record<string, boolean | string | number>>,
  committedPatch: Partial<RoleSettingValues>
): Record<string, boolean | string | number> {
  const committedRecord = committedPatch as Record<
    string,
    boolean | string | number | undefined
  >;
  const remaining: Record<string, boolean | string | number> = {};
  for (const [key, val] of Object.entries(liveStaged)) {
    if (
      !Object.prototype.hasOwnProperty.call(committedRecord, key) ||
      committedRecord[key] !== val
    ) {
      remaining[key] = val;
    }
  }
  return remaining;
}

/**
 * Collects a complete optimistic-lock version map for all target roleIds from a lookup
 * (e.g. React Query cache or settings map). Returns null if any target role is missing
 * a valid updatedAt timestamp so callers never silently fall back to lockless writes.
 */
export function collectVersionMapFromLookup(
  roleIds: readonly string[],
  getUpdatedAt: (roleId: string) => string | undefined
): Record<string, string> | null {
  if (roleIds.length === 0) return null;
  const map: Record<string, string> = {};
  for (const id of roleIds) {
    const updatedAt = getUpdatedAt(id);
    if (typeof updatedAt !== "string" || updatedAt.length === 0) {
      return null;
    }
    map[id] = updatedAt;
  }
  return hasCompleteVersionLock(roleIds, map) ? map : null;
}

/**
 * Updates cached baseline versions after a successful batch PUT response.
 */
export function mergeUpdatedVersions(
  previous: Readonly<Record<string, string>> | null | undefined,
  items: ReadonlyArray<{ roleId: string; updatedAt: string }>
): Record<string, string> {
  const next: Record<string, string> = { ...(previous ?? {}) };
  for (const item of items) {
    next[item.roleId] = item.updatedAt;
  }
  return next;
}

/**
 * Merges 409 conflict latest timestamps into the previous batch version map
 * and verifies that every target roleId still has a valid version lock.
 */
export function mergeConflictVersions(
  roleIds: readonly string[],
  previousVersions: Readonly<Record<string, string>> | undefined,
  conflicts: ReadonlyArray<{ roleId: string; latest: { updatedAt: string } }>
): Record<string, string> | null {
  const merged: Record<string, string> = { ...(previousVersions ?? {}) };
  for (const item of conflicts) {
    merged[item.roleId] = item.latest.updatedAt;
  }
  return hasCompleteVersionLock(roleIds, merged) ? merged : null;
}

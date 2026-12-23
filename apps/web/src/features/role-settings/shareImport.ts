import {
  RoleSettingValuesSchema,
  type RoleSettingValues,
} from "@xyzw/contracts";
import type { SettingsPreviewResponse } from "@/features/role-settings/api";
import { ROLE_TASK_SETTINGS_CATALOG } from "@/features/role-settings/catalog";
import {
  getSettingLabel,
  type SettingDiffEntry,
} from "@/features/role-settings/dependencies";

const CATALOG_BY_KEY = new Map(
  ROLE_TASK_SETTINGS_CATALOG.map((item) => [item.key, item])
);

const CONTRACT_FIELD_SHAPE = RoleSettingValuesSchema.shape;

export interface ParsedSharedSettingsPatch {
  patch?: Partial<RoleSettingValues>;
  matchedCount: number;
  skippedCount: number;
  error?: string;
}

export type ShareImportSubmitStatus = "saved" | "conflict" | "error";

export interface ShareImportOutcomeAction {
  closeDialog: boolean;
  clearImportText: boolean;
  clearPreview: boolean;
  errorMessage: string | null;
}

/**
 * Resolves how ShareSettingsDialog should update its local UI state after a submit attempt.
 * - "saved": close and clear draft/preview/error.
 * - "conflict": 409 conflict hands off to the Conflict Resolution Dialog; close without
 *   showing a misleading failure banner while keeping the draft text until overwrite succeeds.
 * - "error": keep dialog open with an actionable error message for retry.
 */
export interface SingleRoleServerPreviewResult {
  expectedUpdatedAt: string;
  diffs: SettingDiffEntry[];
}

/**
 * Extracts the authoritative single-role diff list and version lock from
 * POST /api/v1/roles/settings/batch/preview for short-code single-role import.
 */
export function resolveSingleRoleServerPreview(
  roleId: string,
  patch: Partial<RoleSettingValues>,
  preview: SettingsPreviewResponse
): { ok: true; data: SingleRoleServerPreviewResult } | { ok: false; error: string } {
  const expectedUpdatedAt = preview.versions[roleId];
  if (!expectedUpdatedAt) {
    return {
      ok: false,
      error: "服务端差异预览未返回当前角色的版本锁，已拦截本次导入，请刷新页面后重试。",
    };
  }

  const diffs: SettingDiffEntry[] = [];
  for (const [key, after] of Object.entries(patch)) {
    if (after === undefined) continue;
    const entry = preview.keyDiffs[key];
    if (!entry || entry.changedCount === 0) continue;
    diffs.push({
      key,
      label: getSettingLabel(key),
      before: entry.currentValues[0],
      after,
    });
  }

  return {
    ok: true,
    data: {
      expectedUpdatedAt,
      diffs,
    },
  };
}

export function resolveShareImportOutcome(
  status: ShareImportSubmitStatus
): ShareImportOutcomeAction {
  if (status === "saved") {
    return {
      closeDialog: true,
      clearImportText: true,
      clearPreview: true,
      errorMessage: null,
    };
  }
  if (status === "conflict") {
    return {
      closeDialog: true,
      clearImportText: false,
      clearPreview: true,
      errorMessage: null,
    };
  }
  return {
    closeDialog: false,
    clearImportText: false,
    clearPreview: false,
    errorMessage: "服务端保存失败，请查看页面顶部错误提示并重试。",
  };
}

/**
 * Parses shared settings JSON into a STRICT PARTIAL patch containing ONLY explicitly
 * provided valid setting keys. Never pads missing keys with defaults so importing a
 * subset of settings never resets unrelated keys on single or batch target roles.
 */
export function parseSharedSettingsPatch(
  rawText: string
): ParsedSharedSettingsPatch {
  try {
    const parsed: unknown = JSON.parse(rawText.trim());
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        matchedCount: 0,
        skippedCount: 0,
        error: "配置内容必须是合法的 JSON 对象",
      };
    }

    const rawValues =
      "values" in parsed &&
      parsed.values &&
      typeof parsed.values === "object" &&
      !Array.isArray(parsed.values)
        ? (parsed.values as Record<string, unknown>)
        : (parsed as Record<string, unknown>);

    const patch: Record<string, boolean | string | number> = {};
    let matchedCount = 0;
    let skippedCount = 0;

    for (const [key, incoming] of Object.entries(rawValues)) {
      const def = CATALOG_BY_KEY.get(key);
      if (!def || !Object.prototype.hasOwnProperty.call(CONTRACT_FIELD_SHAPE, key)) {
        skippedCount += 1;
        continue;
      }

      const fieldSchema =
        CONTRACT_FIELD_SHAPE[key as keyof typeof CONTRACT_FIELD_SHAPE];
      const fieldResult = fieldSchema.removeDefault().safeParse(incoming);
      if (!fieldResult.success) {
        skippedCount += 1;
        continue;
      }

      const validatedValue: unknown = fieldResult.data;

      if (def.type === "switch" && typeof validatedValue === "boolean") {
        patch[key] = validatedValue;
        matchedCount += 1;
      } else if (
        def.type === "select" &&
        typeof validatedValue === "string" &&
        (!def.options || def.options.some((opt) => opt.value === validatedValue))
      ) {
        patch[key] = validatedValue;
        matchedCount += 1;
      } else if (
        def.type === "number" &&
        typeof validatedValue === "number" &&
        Number.isFinite(validatedValue) &&
        validatedValue >= (def.min ?? 0) &&
        validatedValue <= (def.max ?? 999)
      ) {
        patch[key] = validatedValue;
        matchedCount += 1;
      } else {
        skippedCount += 1;
      }
    }

    if (matchedCount === 0) {
      return {
        matchedCount: 0,
        skippedCount,
        error: "未识别到符合当前契约的有效任务设置项，请确认来源格式正确",
      };
    }

    return {
      patch: patch as Partial<RoleSettingValues>,
      matchedCount,
      skippedCount,
    };
  } catch {
    return {
      matchedCount: 0,
      skippedCount: 0,
      error: "JSON 解析失败，请检查粘贴是否完整",
    };
  }
}

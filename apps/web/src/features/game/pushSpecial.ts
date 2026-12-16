import {
  PUSH_LOG_CATEGORY_LABELS,
  PushLineupRecordSchema,
  PushLineupsSchema,
  PushLogsQuerySchema,
  PushLogsSchema,
  type PushLineupPreview,
  type PushLineupPreviewRequest,
  type PushLineupRecord,
  type PushLineups,
  type PushLogCategory,
  type PushLogs,
  type PushLogsQuery,
  type UpdatePushLineups,
} from "@xyzw/contracts";
import type { TaskRunStatus } from "@xyzw/shared";
import { ApiClientError } from "@/lib/api-client";
import { isAbortError } from "./campPreview";
import { isTimeoutError } from "./campStrategy";

export type PushTargetKey = "main" | "huatuo" | "dongzhuo" | "weiweiyu";
export type PushPreviewStatus = PushLineupPreview["status"];
export type PushSlotStatus = PushLineupPreview["slots"][number]["status"];
export type PushLogsCategoryFilter = "all" | PushLogCategory;
export type PushLogsOrder = "desc" | "asc";

export interface PushTargetMeta {
  key: PushTargetKey;
  label: string;
  emptyLabel: string;
  hint: string;
}

export const PUSH_TARGET_FIELDS: readonly PushTargetMeta[] = [
  {
    key: "main",
    label: "主线阵容",
    emptyLabel: "留空（使用本轮初始卡槽）",
    hint: "普通/非专项关卡使用；留空则沿用本轮推图开始时的当前卡槽",
  },
  {
    key: "huatuo",
    label: "华佗专项",
    emptyLabel: "留空（沿用主线）",
    hint: "服务端明确识别为华佗（不含机甲变体）时使用；留空则沿用主线",
  },
  {
    key: "dongzhuo",
    label: "董卓专项",
    emptyLabel: "留空（沿用主线）",
    hint: "服务端明确识别为董卓（不含机甲变体）时使用；留空则沿用主线",
  },
  {
    key: "weiweiyu",
    label: "畏尾鱼专项",
    emptyLabel: "留空（沿用主线）",
    hint: "服务端明确识别为畏尾鱼（不含机甲变体）时使用；留空则沿用主线",
  },
] as const;

export const PUSH_SLOT_NUMBERS = [1, 2, 3, 4, 5, 6] as const;

export const PUSH_BOSS_LABELS: Readonly<Record<PushTargetKey, string>> = {
  main: "主线常规",
  huatuo: "华佗",
  dongzhuo: "董卓",
  weiweiyu: "畏尾鱼",
};

export interface PushPreviewStatusMeta {
  label: string;
  alertTone: "info" | "ok" | "warn" | "danger";
  badgeTone: "neutral" | "accent" | "ok" | "warn" | "danger";
  description: string;
}

export const PUSH_PREVIEW_STATUS_META: Readonly<
  Record<PushPreviewStatus, PushPreviewStatusMeta>
> = {
  keep: {
    label: "保持当前卡槽（仅试算，未执行）",
    alertTone: "ok",
    badgeTone: "ok",
    description:
      "当前激活卡槽已符合草稿映射，本关无需切阵。试算不会启动推图、切阵或消耗道具。",
  },
  switch: {
    label: "预计切换卡槽（仅试算，未执行）",
    alertTone: "info",
    badgeTone: "accent",
    description:
      "当前关卡与草稿映射匹配，推图时预计将先切换至目标卡槽，战斗有结果后核验并尝试恢复至返回槽。本次试算未发送任何切阵指令。",
  },
  unknown_stage: {
    label: "关卡或对手证据不足（无法可靠匹配）",
    alertTone: "warn",
    badgeTone: "warn",
    description:
      "未能从游戏回包核实当前关卡或对手类别，不能将未知对手视为已确认主线；配置专项映射时后台推图将安全停止。",
  },
  unavailable: {
    label: "相关卡槽不可用（无法切换）",
    alertTone: "danger",
    badgeTone: "danger",
    description:
      "目标卡槽、当前卡槽或返回卡槽存在锁定、空阵或状态未知，不会盲目切阵，请核对下方 1–6 号卡槽状态。",
  },
};

export const PUSH_SLOT_STATUS_META: Readonly<
  Record<
    PushSlotStatus,
    { label: string; tone: "neutral" | "accent" | "ok" | "warn" | "danger" }
  >
> = {
  usable: { label: "可用", tone: "ok" },
  locked: { label: "已锁定", tone: "danger" },
  empty: { label: "空阵", tone: "warn" },
  unknown: { label: "状态未知", tone: "neutral" },
};

export const PUSH_LOG_CATEGORY_OPTIONS: readonly {
  value: PushLogsCategoryFilter;
  label: string;
}[] = [
  { value: "all", label: "全部类别" },
  { value: "result", label: PUSH_LOG_CATEGORY_LABELS.result },
  { value: "connection", label: PUSH_LOG_CATEGORY_LABELS.connection },
  { value: "lineup", label: PUSH_LOG_CATEGORY_LABELS.lineup },
  { value: "progress", label: PUSH_LOG_CATEGORY_LABELS.progress },
  { value: "detail", label: PUSH_LOG_CATEGORY_LABELS.detail },
] as const;

export const PUSH_LOG_CATEGORY_META: Readonly<
  Record<
    PushLogCategory,
    { label: string; tone: "neutral" | "accent" | "ok" | "warn" | "danger" }
  >
> = {
  result: { label: PUSH_LOG_CATEGORY_LABELS.result, tone: "ok" },
  connection: { label: PUSH_LOG_CATEGORY_LABELS.connection, tone: "accent" },
  lineup: { label: PUSH_LOG_CATEGORY_LABELS.lineup, tone: "accent" },
  progress: { label: PUSH_LOG_CATEGORY_LABELS.progress, tone: "neutral" },
  detail: { label: PUSH_LOG_CATEGORY_LABELS.detail, tone: "neutral" },
};

export function formatPushBoss(boss: PushLineupPreview["boss"]): string {
  return boss === null ? "未知" : PUSH_BOSS_LABELS[boss];
}

export function formatPushLevel(level: number | null): string {
  return level === null ? "未知" : `第 ${level} 关`;
}

export function formatPushSlotValue(
  slot: number | null,
  key?: PushTargetKey
): string {
  if (slot !== null) return `${slot} 号卡槽`;
  if (key === "main") return "留空（使用本轮初始卡槽）";
  if (key) return "留空（沿用主线）";
  return "无";
}

export function formatPushHeroCount(count: number | null): string {
  return count === null ? "未知" : `${count} 名`;
}

export function formatPushLogStage(stage: number | null): string {
  return stage === null ? "未知" : `第 ${stage} 关`;
}

export interface PushLineupsDraft {
  enabled: boolean;
  main: string;
  huatuo: string;
  dongzhuo: string;
  weiweiyu: string;
}

export interface PushLineupsFieldErrors {
  enabled?: string;
  main?: string;
  huatuo?: string;
  dongzhuo?: string;
  weiweiyu?: string;
}

export function pushLineupsToDraft(lineups: PushLineups): PushLineupsDraft {
  return {
    enabled: lineups.enabled,
    main: lineups.main === null ? "" : String(lineups.main),
    huatuo: lineups.huatuo === null ? "" : String(lineups.huatuo),
    dongzhuo: lineups.dongzhuo === null ? "" : String(lineups.dongzhuo),
    weiweiyu: lineups.weiweiyu === null ? "" : String(lineups.weiweiyu),
  };
}

export function parsePushSlotInput(
  raw: string
): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { ok: true, value: null };
  }
  if (!/^[1-6]$/.test(trimmed)) {
    return {
      ok: false,
      error: "卡槽必须留空或选择 1 至 6 号卡槽。",
    };
  }
  return { ok: true, value: Number(trimmed) };
}

export function validatePushLineupsDraft(
  draft: PushLineupsDraft
):
  | { ok: true; lineups: PushLineups }
  | { ok: false; fieldErrors: PushLineupsFieldErrors; errors: string[] } {
  const fieldErrors: PushLineupsFieldErrors = {};

  const parsedMain = parsePushSlotInput(draft.main);
  if (!parsedMain.ok) fieldErrors.main = `主线阵容：${parsedMain.error}`;

  const parsedHuatuo = parsePushSlotInput(draft.huatuo);
  if (!parsedHuatuo.ok) fieldErrors.huatuo = `华佗专项：${parsedHuatuo.error}`;

  const parsedDongzhuo = parsePushSlotInput(draft.dongzhuo);
  if (!parsedDongzhuo.ok)
    fieldErrors.dongzhuo = `董卓专项：${parsedDongzhuo.error}`;

  const parsedWeiweiyu = parsePushSlotInput(draft.weiweiyu);
  if (!parsedWeiweiyu.ok)
    fieldErrors.weiweiyu = `畏尾鱼专项：${parsedWeiweiyu.error}`;

  if (
    !parsedMain.ok ||
    !parsedHuatuo.ok ||
    !parsedDongzhuo.ok ||
    !parsedWeiweiyu.ok
  ) {
    const errors = Object.values(fieldErrors).filter(
      (msg): msg is string => Boolean(msg)
    );
    return { ok: false, fieldErrors, errors };
  }

  const candidate: PushLineups = {
    enabled: draft.enabled,
    main: parsedMain.value,
    huatuo: parsedHuatuo.value,
    dongzhuo: parsedDongzhuo.value,
    weiweiyu: parsedWeiweiyu.value,
  };

  if (
    candidate.enabled &&
    candidate.main === null &&
    candidate.huatuo === null &&
    candidate.dongzhuo === null &&
    candidate.weiweiyu === null
  ) {
    fieldErrors.enabled =
      "启用推图专项卡槽时，请至少为主线、华佗、董卓或畏尾鱼指定 1 个卡槽（1–6 号）。";
    return {
      ok: false,
      fieldErrors,
      errors: [fieldErrors.enabled],
    };
  }

  const checked = PushLineupsSchema.safeParse(candidate);
  if (!checked.success) {
    return {
      ok: false,
      fieldErrors,
      errors: ["推图卡槽配置不符合契约校验，请检查各项设置。"],
    };
  }

  return { ok: true, lineups: checked.data };
}

export function pushLineupsEquals(a: PushLineups, b: PushLineups): boolean {
  return (
    a.enabled === b.enabled &&
    a.main === b.main &&
    a.huatuo === b.huatuo &&
    a.dongzhuo === b.dongzhuo &&
    a.weiweiyu === b.weiweiyu
  );
}

export function isPushLineupsDraftDirty(
  draft: PushLineupsDraft | null,
  saved: PushLineups | null
): boolean {
  if (!draft || !saved) return false;
  const validated = validatePushLineupsDraft(draft);
  if (!validated.ok) return true;
  return !pushLineupsEquals(validated.lineups, saved);
}

export interface PushLineupConflictDiffItem {
  key: "enabled" | PushTargetKey;
  label: string;
  localValue: string;
  serverValue: string;
  changed: boolean;
}

export function diffPushLineupsDraftWithServer(
  draft: PushLineupsDraft,
  latest: PushLineups
): PushLineupConflictDiffItem[] {
  const items: PushLineupConflictDiffItem[] = [
    {
      key: "enabled",
      label: "专项卡槽开关",
      localValue: draft.enabled ? "已启用" : "已关闭",
      serverValue: latest.enabled ? "已启用" : "已关闭",
      changed: draft.enabled !== latest.enabled,
    },
  ];

  for (const field of PUSH_TARGET_FIELDS) {
    const parsed = parsePushSlotInput(draft[field.key]);
    const localValue = parsed.ok
      ? formatPushSlotValue(parsed.value, field.key)
      : `当前输入无效（${draft[field.key].trim()}）`;
    const serverValue = formatPushSlotValue(latest[field.key], field.key);
    const changed = !parsed.ok || parsed.value !== latest[field.key];
    items.push({
      key: field.key,
      label: field.label,
      localValue,
      serverValue,
      changed,
    });
  }

  return items;
}

export interface PushLineupsConflict {
  message: string;
  latestRecord: PushLineupRecord | null;
  invalidDetails: boolean;
}

export function extractPushLineupsConflict(
  error: unknown,
  expectedRoleId: string
): PushLineupsConflict | null {
  if (!(error instanceof ApiClientError) || error.status !== 409) {
    return null;
  }
  const baseMessage = error.message.trim() || "推图卡槽已更新，请核对最新配置";
  const rawLatest = error.details?.[0];
  const parsed = PushLineupRecordSchema.safeParse(rawLatest);
  if (parsed.success && parsed.data.roleId === expectedRoleId) {
    return {
      message: baseMessage,
      latestRecord: parsed.data,
      invalidDetails: false,
    };
  }
  return {
    message:
      "推图卡槽版本冲突（409），但返回的最新记录校验失败或与当前角色不匹配；已保留本地草稿，请重新读取后再核对保存。",
    latestRecord: null,
    invalidDetails: true,
  };
}

function isZodSchemaError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    name?: unknown;
    issues?: unknown;
    message?: unknown;
  };
  if (candidate.name === "ZodError" || Array.isArray(candidate.issues)) {
    return true;
  }
  if (typeof candidate.message === "string") {
    const trimmed = candidate.message.trim();
    if (
      trimmed.startsWith("[") &&
      trimmed.includes('"code"') &&
      trimmed.includes('"path"')
    ) {
      return true;
    }
  }
  return false;
}

export function formatPushError(
  error: unknown,
  action: "load" | "save" | "preview" | "logs"
): string {
  const actionLabel =
    action === "load"
      ? "读取推图卡槽配置"
      : action === "save"
        ? "保存推图卡槽配置"
        : action === "preview"
          ? "推图卡槽试算"
          : "查询推图日志";

  if (isTimeoutError(error)) {
    return `${actionLabel}请求超时，未自动重试，请稍后手动重试。`;
  }

  if (isZodSchemaError(error)) {
    if (action === "load") {
      return "服务端返回的推图卡槽配置格式异常，已拦截，请稍后重新读取。";
    }
    if (action === "save") {
      return "服务端返回的保存结果格式异常，暂无法确认是否已生效；已保留本地草稿，请先点击「重读配置」核对后再操作。";
    }
    if (action === "preview") {
      return "服务端返回的推图卡槽试算结果格式异常，已拦截并清空旧结果，请稍后手动重试。";
    }
    return "服务端返回的推图日志格式异常，已拦截，请稍后重试。";
  }

  if (error instanceof ApiClientError) {
    const detail = error.message.trim();
    if (error.status === 409) {
      if (action === "preview") {
        return detail
          ? `角色当前占用或暂停（409）：${detail}`
          : "角色当前处于占用、暂停或冷却状态（409），请稍后再试。";
      }
      return detail
        ? `版本冲突（409）：${detail}`
        : "推图卡槽配置已更新（409），请核对后再试。";
    }
    if (error.status === 429) {
      return detail
        ? `请求过于频繁（429）：${detail}，请稍后再试。`
        : `${actionLabel}请求过于频繁（429），请稍后再试。`;
    }
    if (error.status === 502) {
      return detail
        ? `服务端连接或回包异常（502）：${detail}`
        : "游戏服连接失败或返回数据异常（502），请稍后重试。";
    }
    if (error.status === 503) {
      return detail
        ? `服务端暂不可用（503）：${detail}`
        : "游戏协议未配置或系统维护中（503），请稍后再试。";
    }
    if (error.status === 400) {
      return detail || `${actionLabel}参数不符合契约要求，请检查输入。`;
    }
    if (error.status === 401 || error.status === 403) {
      return detail || `${actionLabel}鉴权或 CSRF 校验失败，请刷新后重试。`;
    }
    if (error.status === 404) {
      if (action === "logs") {
        return detail || "未找到该角色或指定的推图运行记录（404）。";
      }
      return detail || "未找到该角色或无权访问（404）。";
    }
    return detail || `${actionLabel}失败，请稍后重试。`;
  }

  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return `${actionLabel}失败，请稍后重试。`;
}

function createAbortWithTimeout(timeoutMs: number | undefined): {
  controller: AbortController;
  didTimeout: () => boolean;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  if (timeoutMs !== undefined && timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  }
  return {
    controller,
    didTimeout: () => timedOut,
    cleanup: () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}

export interface PushLineupsState {
  roleId: string;
  loadStatus: "idle" | "loading" | "ready" | "error";
  loadError: string | null;
  serverRecord: PushLineupRecord | null;
  draft: PushLineupsDraft | null;
  saving: boolean;
  saveError: string | null;
  saveSuccess: string | null;
  conflict: PushLineupsConflict | null;
  previewLoading: boolean;
  previewData: PushLineupPreview | null;
  previewError: string | null;
  validationErrors: PushLineupsFieldErrors;
}

export interface PushLineupsController {
  getState: () => PushLineupsState;
  getRoleId: () => string;
  setRole: (nextRoleId: string) => void;
  load: () => Promise<boolean>;
  updateDraft: (updater: (draft: PushLineupsDraft) => PushLineupsDraft) => void;
  resetDraftToServer: () => void;
  adoptConflictRecord: () => void;
  save: (options?: { expectedUpdatedAt?: string }) => Promise<boolean>;
  preview: () => Promise<boolean>;
  clearPreview: () => void;
  dispose: () => void;
}

function createEmptyLineupsState(roleId: string): PushLineupsState {
  return {
    roleId,
    loadStatus: "idle",
    loadError: null,
    serverRecord: null,
    draft: null,
    saving: false,
    saveError: null,
    saveSuccess: null,
    conflict: null,
    previewLoading: false,
    previewData: null,
    previewError: null,
    validationErrors: {},
  };
}

/**
 * Coordinates B2 push lineups load, edit, versioned save (409-safe), and draft preview.
 * - Strictly isolates per roleId and aborts in-flight requests on role switch / dispose.
 * - Never falls back to defaults when GET fails.
 * - Never auto-runs preview, never auto-retries, and never auto-overwrites 409 conflicts.
 * - Never rolls back to a known-stale serverRecord when a 409 conflict is active.
 */
export function createPushLineupsController(options: {
  initialRoleId: string;
  loadLineups: (
    roleId: string,
    signal: AbortSignal
  ) => Promise<PushLineupRecord>;
  saveLineups: (
    roleId: string,
    payload: UpdatePushLineups,
    signal: AbortSignal
  ) => Promise<PushLineupRecord>;
  previewLineups: (
    roleId: string,
    request: PushLineupPreviewRequest,
    signal: AbortSignal
  ) => Promise<PushLineupPreview>;
  onStateChange: (state: PushLineupsState) => void;
  loadTimeoutMs?: number;
  saveTimeoutMs?: number;
  previewTimeoutMs?: number;
}): PushLineupsController {
  let activeRoleId = options.initialRoleId;
  let disposed = false;
  let loadSeq = 0;
  let saveSeq = 0;
  let previewSeq = 0;
  let draftVersion = 0;

  let loadAbort: AbortController | null = null;
  let saveAbort: AbortController | null = null;
  let previewAbort: AbortController | null = null;

  let state: PushLineupsState = createEmptyLineupsState(activeRoleId);

  const emit = (next: PushLineupsState) => {
    state = next;
    if (!disposed) {
      options.onStateChange(next);
    }
  };

  const patchState = (partial: Partial<PushLineupsState>) => {
    emit({ ...state, ...partial });
  };

  const abortLoad = () => {
    loadSeq += 1;
    if (loadAbort) {
      loadAbort.abort();
      loadAbort = null;
    }
  };

  const abortSave = () => {
    saveSeq += 1;
    if (saveAbort) {
      saveAbort.abort();
      saveAbort = null;
    }
  };

  const abortPreview = () => {
    previewSeq += 1;
    if (previewAbort) {
      previewAbort.abort();
      previewAbort = null;
    }
  };

  const abortAll = () => {
    abortLoad();
    abortSave();
    abortPreview();
  };

  const setRole = (nextRoleId: string) => {
    if (nextRoleId === activeRoleId) return;
    activeRoleId = nextRoleId;
    draftVersion += 1;
    abortAll();
    emit(createEmptyLineupsState(nextRoleId));
  };

  const dispose = () => {
    disposed = true;
    draftVersion += 1;
    abortAll();
    state = createEmptyLineupsState(activeRoleId);
  };

  const load = async (): Promise<boolean> => {
    if (disposed || !activeRoleId) return false;
    const reqRoleId = activeRoleId;
    abortAll();
    const reqSeq = ++loadSeq;
    draftVersion += 1;

    const { controller, didTimeout, cleanup } = createAbortWithTimeout(
      options.loadTimeoutMs ?? 15_000
    );
    loadAbort = controller;

    emit({
      ...createEmptyLineupsState(reqRoleId),
      loadStatus: "loading",
    });

    try {
      const record = await options.loadLineups(reqRoleId, controller.signal);
      cleanup();
      if (
        disposed ||
        controller.signal.aborted ||
        loadSeq !== reqSeq ||
        activeRoleId !== reqRoleId
      ) {
        return false;
      }
      const checked = PushLineupRecordSchema.safeParse(record);
      if (!checked.success || checked.data.roleId !== reqRoleId) {
        loadAbort = null;
        emit({
          ...createEmptyLineupsState(reqRoleId),
          loadStatus: "error",
          loadError: "推图卡槽响应无效或与当前角色不匹配，已拦截。",
        });
        return false;
      }
      loadAbort = null;
      draftVersion += 1;
      emit({
        ...createEmptyLineupsState(reqRoleId),
        loadStatus: "ready",
        serverRecord: checked.data,
        draft: pushLineupsToDraft(checked.data.lineups),
      });
      return true;
    } catch (error) {
      cleanup();
      if (disposed || loadSeq !== reqSeq || activeRoleId !== reqRoleId) {
        return false;
      }
      if (!didTimeout() && (controller.signal.aborted || isAbortError(error))) {
        return false;
      }
      loadAbort = null;
      const errForFormat = didTimeout()
        ? new DOMException("Request timed out", "TimeoutError")
        : error;
      emit({
        ...createEmptyLineupsState(reqRoleId),
        loadStatus: "error",
        loadError: formatPushError(errForFormat, "load"),
      });
      return false;
    }
  };

  const updateDraft = (
    updater: (draft: PushLineupsDraft) => PushLineupsDraft
  ) => {
    if (disposed || state.loadStatus !== "ready" || !state.draft) return;
    const nextDraft = updater(state.draft);
    draftVersion += 1;
    abortPreview();
    patchState({
      draft: nextDraft,
      previewLoading: false,
      previewData: null,
      previewError: null,
      saveError: null,
      saveSuccess: null,
      validationErrors: {},
    });
  };

  const adoptConflictRecord = () => {
    if (disposed || !state.conflict?.latestRecord) return;
    const latest = state.conflict.latestRecord;
    if (latest.roleId !== activeRoleId) return;
    draftVersion += 1;
    abortPreview();
    patchState({
      serverRecord: latest,
      draft: pushLineupsToDraft(latest.lineups),
      conflict: null,
      saveError: null,
      saveSuccess: "已载入服务端最新推图卡槽配置。",
      previewLoading: false,
      previewData: null,
      previewError: null,
      validationErrors: {},
    });
  };

  const resetDraftToServer = () => {
    if (disposed || !state.serverRecord) return;
    if (state.conflict) {
      const latest = state.conflict.latestRecord;
      if (latest && latest.roleId === activeRoleId) {
        adoptConflictRecord();
        return;
      }
      patchState({
        saveError:
          "当前本地版本已过期且未能核实服务端最新记录，请先点击「重新读取服务器配置」同步后再操作。",
        saveSuccess: null,
      });
      return;
    }
    draftVersion += 1;
    abortPreview();
    patchState({
      draft: pushLineupsToDraft(state.serverRecord.lineups),
      saveError: null,
      saveSuccess: null,
      previewLoading: false,
      previewData: null,
      previewError: null,
      validationErrors: {},
    });
  };

  const save = async (saveOptions?: {
    expectedUpdatedAt?: string;
  }): Promise<boolean> => {
    if (
      disposed ||
      !activeRoleId ||
      state.loadStatus !== "ready" ||
      !state.draft ||
      !state.serverRecord ||
      state.saving
    ) {
      return false;
    }

    const validated = validatePushLineupsDraft(state.draft);
    if (!validated.ok) {
      patchState({
        validationErrors: validated.fieldErrors,
        saveError: validated.errors[0] ?? "推图卡槽配置校验未通过，请检查输入。",
        saveSuccess: null,
      });
      return false;
    }

    const expectedUpdatedAt =
      saveOptions?.expectedUpdatedAt ?? state.serverRecord.updatedAt;
    const reqRoleId = activeRoleId;
    const reqDraftVersion = draftVersion;
    const reqSeq = ++saveSeq;
    const { controller, didTimeout, cleanup } = createAbortWithTimeout(
      options.saveTimeoutMs ?? 15_000
    );
    saveAbort = controller;

    patchState({
      saving: true,
      saveError: null,
      saveSuccess: null,
      validationErrors: {},
    });

    try {
      const saved = await options.saveLineups(
        reqRoleId,
        {
          lineups: validated.lineups,
          expectedUpdatedAt,
        },
        controller.signal
      );
      cleanup();
      if (
        disposed ||
        controller.signal.aborted ||
        saveSeq !== reqSeq ||
        activeRoleId !== reqRoleId
      ) {
        return false;
      }
      const checked = PushLineupRecordSchema.safeParse(saved);
      if (!checked.success || checked.data.roleId !== reqRoleId) {
        saveAbort = null;
        patchState({
          saving: false,
          saveError:
            "服务端返回的保存结果异常或与当前角色不匹配，暂无法确认是否已生效；已保留本地草稿，请先点击「重读配置」核对后再操作。",
          saveSuccess: null,
        });
        return false;
      }
      saveAbort = null;
      patchState({
        saving: false,
        serverRecord: checked.data,
        ...(draftVersion === reqDraftVersion
          ? { draft: pushLineupsToDraft(checked.data.lineups) }
          : {}),
        conflict: null,
        saveError: null,
        saveSuccess:
          "推图卡槽配置已保存。保存不会连接游戏、切阵、启动推图或修改排程。",
      });
      return true;
    } catch (error) {
      cleanup();
      if (disposed || saveSeq !== reqSeq || activeRoleId !== reqRoleId) {
        return false;
      }
      if (!didTimeout() && (controller.signal.aborted || isAbortError(error))) {
        return false;
      }
      saveAbort = null;

      if (!didTimeout()) {
        const conflict = extractPushLineupsConflict(error, reqRoleId);
        if (conflict) {
          patchState({
            saving: false,
            conflict,
            saveError: null,
            saveSuccess: null,
          });
          return false;
        }
      }

      const errForFormat = didTimeout()
        ? new DOMException("Request timed out", "TimeoutError")
        : error;
      patchState({
        saving: false,
        saveError: formatPushError(errForFormat, "save"),
        saveSuccess: null,
      });
      return false;
    }
  };

  const preview = async (): Promise<boolean> => {
    if (
      disposed ||
      !activeRoleId ||
      state.loadStatus !== "ready" ||
      !state.draft ||
      state.previewLoading
    ) {
      return false;
    }

    const validated = validatePushLineupsDraft(state.draft);
    if (!validated.ok) {
      abortPreview();
      patchState({
        validationErrors: validated.fieldErrors,
        previewLoading: false,
        previewData: null,
        previewError: validated.errors[0] ?? "卡槽参数无效，无法发起试算。",
      });
      return false;
    }

    const reqRoleId = activeRoleId;
    const reqLineups = validated.lineups;
    const reqDraftVersion = draftVersion;
    const reqSeq = ++previewSeq;
    const { controller, didTimeout, cleanup } = createAbortWithTimeout(
      options.previewTimeoutMs ?? 45_000
    );
    previewAbort = controller;

    patchState({
      validationErrors: {},
      previewLoading: true,
      previewData: null,
      previewError: null,
    });

    try {
      const result = await options.previewLineups(
        reqRoleId,
        { lineups: reqLineups },
        controller.signal
      );
      cleanup();
      if (
        disposed ||
        controller.signal.aborted ||
        previewSeq !== reqSeq ||
        activeRoleId !== reqRoleId ||
        draftVersion !== reqDraftVersion
      ) {
        return false;
      }
      if (result.roleId !== reqRoleId) {
        previewAbort = null;
        patchState({
          previewLoading: false,
          previewData: null,
          previewError: "推图卡槽试算响应与当前角色不匹配，已丢弃过期结果。",
        });
        return false;
      }
      if (!pushLineupsEquals(result.lineups, reqLineups)) {
        previewAbort = null;
        patchState({
          previewLoading: false,
          previewData: null,
          previewError: "推图卡槽试算响应与当前草稿不匹配，已丢弃过期结果。",
        });
        return false;
      }
      previewAbort = null;
      patchState({
        previewLoading: false,
        previewData: result,
        previewError: null,
      });
      return true;
    } catch (error) {
      cleanup();
      if (
        disposed ||
        previewSeq !== reqSeq ||
        activeRoleId !== reqRoleId ||
        draftVersion !== reqDraftVersion
      ) {
        return false;
      }
      if (!didTimeout() && (controller.signal.aborted || isAbortError(error))) {
        return false;
      }
      previewAbort = null;
      const errForFormat = didTimeout()
        ? new DOMException("Request timed out", "TimeoutError")
        : error;
      patchState({
        previewLoading: false,
        previewData: null,
        previewError: formatPushError(errForFormat, "preview"),
      });
      return false;
    }
  };

  const clearPreview = () => {
    if (disposed) return;
    abortPreview();
    patchState({
      previewLoading: false,
      previewData: null,
      previewError: null,
    });
  };

  return {
    getState: () => state,
    getRoleId: () => activeRoleId,
    setRole,
    load,
    updateDraft,
    resetDraftToServer,
    adoptConflictRecord,
    save,
    preview,
    clearPreview,
    dispose,
  };
}

/* ==================== Push Logs Filter & CSV Export ==================== */

export interface PushLogsFilter {
  runId: string;
  category: PushLogsCategoryFilter;
  detail: boolean;
  keyword: string;
  order: PushLogsOrder;
}

export function defaultPushLogsFilter(): PushLogsFilter {
  return {
    runId: "",
    category: "all",
    detail: false,
    keyword: "",
    order: "desc",
  };
}

export function buildPushLogsQuery(
  filter: PushLogsFilter
): { ok: true; query: PushLogsQuery } | { ok: false; error: string } {
  const trimmedRunId = filter.runId.trim();
  const trimmedKeyword = filter.keyword.trim();

  if (trimmedKeyword.length > 100) {
    return { ok: false, error: "搜索关键词最多填写 100 个字符。" };
  }

  const candidate: PushLogsQuery = {
    ...(trimmedRunId ? { runId: trimmedRunId } : {}),
    category: filter.category,
    detail: filter.category === "detail" || filter.detail ? "true" : "false",
    ...(trimmedKeyword ? { keyword: trimmedKeyword } : {}),
    order: filter.order,
    includeCsv: "true",
  };

  const parsed = PushLogsQuerySchema.safeParse(candidate);
  if (!parsed.success) {
    if (trimmedRunId) {
      return {
        ok: false,
        error: "指定的运行 ID 格式无效（需为标准 UUID，或留空查询最近一次推图）。",
      };
    }
    return { ok: false, error: "推图日志筛选参数无效，请检查后重试。" };
  }

  return { ok: true, query: parsed.data };
}

export type PushTerminalRunStatus = "succeeded" | "failed" | "cancelled";

export const PUSH_TERMINAL_RUN_STATUS_LABELS: Readonly<
  Record<PushTerminalRunStatus, string>
> = {
  succeeded: "已完成",
  failed: "异常停止",
  cancelled: "已取消",
};

export interface PushLogsRunSnapshot {
  roleId: string;
  running: boolean;
  runId: string | null;
  status: TaskRunStatus | null;
  finishedAt: string | null;
  lastLogId: string | null;
}

export interface PushLogsPendingRunUpdate {
  runId: string;
  status: PushTerminalRunStatus;
}

export function isTerminalPushRunStatus(
  status: TaskRunStatus | null
): status is PushTerminalRunStatus {
  return (
    status === "succeeded" || status === "failed" || status === "cancelled"
  );
}

export function getPushLogsTerminalKey(
  snapshot: PushLogsRunSnapshot | null
): string | null {
  if (
    !snapshot ||
    snapshot.running ||
    !snapshot.runId ||
    !isTerminalPushRunStatus(snapshot.status)
  ) {
    return null;
  }
  return [
    snapshot.runId,
    snapshot.status,
    snapshot.finishedAt ?? "",
    snapshot.lastLogId ?? "",
  ].join("|");
}

export function getPushLogsSyncKey(
  snapshot: PushLogsRunSnapshot | null
): string | null {
  if (!snapshot) return null;
  const terminalKey = getPushLogsTerminalKey(snapshot);
  if (terminalKey) return `terminal:${terminalKey}`;
  if (snapshot.running && snapshot.runId) return `running:${snapshot.runId}`;
  return null;
}

function isUnfilteredLatestLogsFilter(filter: PushLogsFilter): boolean {
  return (
    filter.runId.trim() === "" &&
    filter.category === "all" &&
    filter.keyword.trim() === ""
  );
}

export function doesLogsCoverTerminalSnapshot(
  data: PushLogs | null,
  filter: PushLogsFilter,
  snapshot: PushLogsRunSnapshot
): boolean {
  if (!data || !snapshot.runId) return false;
  if (data.runId !== snapshot.runId) return false;
  if (!snapshot.lastLogId) return true;
  if (!isUnfilteredLatestLogsFilter(filter)) return true;
  return data.items.some((entry) => entry.id === snapshot.lastLogId);
}

export function extractPushLogsRunSnapshot(
  roleId: string,
  status:
    | {
        running: boolean;
        run: {
          id: string;
          roleId: string;
          status: TaskRunStatus;
          finishedAt: string | null;
        } | null;
        logs: ReadonlyArray<{ id: string; runId: string }>;
      }
    | null
    | undefined
): PushLogsRunSnapshot | null {
  if (!status) return null;
  if (status.run && status.run.roleId !== roleId) return null;
  const runId = status.run?.id ?? null;
  let lastLogId: string | null = null;
  if (runId) {
    for (let i = status.logs.length - 1; i >= 0; i -= 1) {
      const entry = status.logs[i];
      if (entry && entry.runId === runId) {
        lastLogId = entry.id;
        break;
      }
    }
  }
  return {
    roleId,
    running: status.running,
    runId,
    status: status.run?.status ?? null,
    finishedAt: status.run?.finishedAt ?? null,
    lastLogId,
  };
}

export interface PushLogsState {
  roleId: string;
  filter: PushLogsFilter;
  committedFilter: PushLogsFilter;
  filterDirty: boolean;
  loading: boolean;
  data: PushLogs | null;
  error: string | null;
  pendingRunUpdate: PushLogsPendingRunUpdate | null;
}

export type PushLogsViewState =
  | "loading"
  | "error"
  | "pending_filter"
  | "empty_no_runs"
  | "empty_no_matches"
  | "list";

export function resolvePushLogsViewState(
  state: PushLogsState
): PushLogsViewState {
  if (state.loading) return "loading";
  if (state.error !== null) return "error";
  if (state.data === null) return "pending_filter";
  if (state.data.runId === null) return "empty_no_runs";
  if (state.data.items.length === 0) return "empty_no_matches";
  return "list";
}

export function canExportPushLogsCsv(state: PushLogsState): boolean {
  return (
    !state.loading &&
    !state.filterDirty &&
    state.pendingRunUpdate === null &&
    state.error === null &&
    state.data !== null &&
    state.data.runId !== null &&
    state.data.items.length > 0 &&
    typeof state.data.csv === "string" &&
    state.data.csv.length > 0
  );
}

export function buildPushLogsCsvFilename(
  roleName: string | undefined,
  roleId: string,
  now: Date = new Date()
): string {
  const rawIdent = (roleName?.trim() || roleId.slice(0, 8) || "role")
    .replace(/[/\\:*?"<>|\s]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
  const safeIdent = rawIdent || roleId.slice(0, 8) || "role";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = parts.find((p) => p.type === "year")?.value ?? "0000";
  const month = parts.find((p) => p.type === "month")?.value ?? "00";
  const day = parts.find((p) => p.type === "day")?.value ?? "00";
  return `push-logs-${safeIdent}-${year}-${month}-${day}.csv`;
}

/**
 * Downloads backend-provided CSV text directly without prepending a duplicate UTF-8 BOM.
 * Releases the created object URL after triggering download.
 */
export function downloadPushLogsCsv(csv: string, filename: string): boolean {
  if (!csv || typeof document === "undefined" || typeof URL === "undefined") {
    return false;
  }
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 0);
  }
  return true;
}

export interface PushLogsController {
  getState: () => PushLogsState;
  getRoleId: () => string;
  setRole: (nextRoleId: string) => void;
  updateFilter: (
    updater: (filter: PushLogsFilter) => PushLogsFilter,
    options?: { autoLoad?: boolean }
  ) => void;
  load: () => Promise<boolean>;
  refreshCommitted: () => Promise<boolean>;
  syncExternalRefresh: () => Promise<boolean>;
  syncRunSnapshot: (snapshot: PushLogsRunSnapshot | null) => Promise<boolean>;
  dispose: () => void;
}

function createEmptyLogsState(roleId: string): PushLogsState {
  return {
    roleId,
    filter: defaultPushLogsFilter(),
    committedFilter: defaultPushLogsFilter(),
    filterDirty: false,
    loading: false,
    data: null,
    error: null,
    pendingRunUpdate: null,
  };
}

export function createPushLogsController(options: {
  initialRoleId: string;
  fetchLogs: (
    roleId: string,
    query: PushLogsQuery,
    signal: AbortSignal
  ) => Promise<PushLogs>;
  onStateChange: (state: PushLogsState) => void;
  timeoutMs?: number;
}): PushLogsController {
  let activeRoleId = options.initialRoleId;
  let disposed = false;
  let seq = 0;
  let abortController: AbortController | null = null;
  let hasObservedRunSnapshot = false;
  let handledTerminalKey: string | null = null;
  let handledActiveRunId: string | null = null;
  let pendingBaselineTerminal: {
    snapshot: PushLogsRunSnapshot;
    terminalKey: string;
  } | null = null;
  let state: PushLogsState = createEmptyLogsState(activeRoleId);

  const emit = (next: PushLogsState) => {
    state = next;
    if (!disposed) {
      options.onStateChange(next);
    }
  };

  const abortInFlight = () => {
    seq += 1;
    if (abortController) {
      abortController.abort();
      abortController = null;
    }
  };

  const setRole = (nextRoleId: string) => {
    if (nextRoleId === activeRoleId) return;
    activeRoleId = nextRoleId;
    hasObservedRunSnapshot = false;
    handledTerminalKey = null;
    handledActiveRunId = null;
    pendingBaselineTerminal = null;
    abortInFlight();
    emit(createEmptyLogsState(nextRoleId));
  };

  const dispose = () => {
    disposed = true;
    hasObservedRunSnapshot = false;
    handledTerminalKey = null;
    handledActiveRunId = null;
    pendingBaselineTerminal = null;
    abortInFlight();
    state = createEmptyLogsState(activeRoleId);
  };

  const settlePendingBaselineOnFailure = () => {
    if (!pendingBaselineTerminal) return;
    handledTerminalKey = pendingBaselineTerminal.terminalKey;
    handledActiveRunId = pendingBaselineTerminal.snapshot.runId;
    pendingBaselineTerminal = null;
  };

  const executeLoad = async (
    targetFilter: PushLogsFilter,
    mode: "submit" | "committed"
  ): Promise<boolean> => {
    if (disposed || !activeRoleId) return false;
    const built = buildPushLogsQuery(targetFilter);
    if (!built.ok) {
      abortInFlight();
      settlePendingBaselineOnFailure();
      emit({
        ...state,
        loading: false,
        data: null,
        filterDirty: mode === "submit" ? true : state.filterDirty,
        error: built.error,
      });
      return false;
    }

    abortInFlight();
    const reqRoleId = activeRoleId;
    const reqRunId = built.query.runId;
    const reqSeq = ++seq;
    const committedSnapshot: PushLogsFilter = { ...targetFilter };
    const { controller, didTimeout, cleanup } = createAbortWithTimeout(
      options.timeoutMs ?? 15_000
    );
    abortController = controller;

    emit({
      ...state,
      ...(mode === "submit"
        ? { committedFilter: committedSnapshot, filterDirty: false }
        : {}),
      loading: true,
      error: null,
      pendingRunUpdate: null,
    });

    try {
      const result = await options.fetchLogs(
        reqRoleId,
        built.query,
        controller.signal
      );
      cleanup();
      if (
        disposed ||
        controller.signal.aborted ||
        seq !== reqSeq ||
        activeRoleId !== reqRoleId
      ) {
        return false;
      }
      const checked = PushLogsSchema.safeParse(result);
      if (
        !checked.success ||
        checked.data.roleId !== reqRoleId ||
        (reqRunId && checked.data.runId !== reqRunId)
      ) {
        abortController = null;
        settlePendingBaselineOnFailure();
        emit({
          ...state,
          loading: false,
          data: null,
          error: "推图日志响应无效或与当前角色/运行不匹配，已忽略。",
        });
        return false;
      }
      abortController = null;

      const resolvedCommittedFilter =
        mode === "submit" ? committedSnapshot : state.committedFilter;
      const pendingBaseline = pendingBaselineTerminal;
      if (pendingBaseline) {
        pendingBaselineTerminal = null;
        const { snapshot: baselineSnap, terminalKey: baselineKey } =
          pendingBaseline;
        handledTerminalKey = baselineKey;
        handledActiveRunId = baselineSnap.runId;

        const pinnedRunId = resolvedCommittedFilter.runId.trim();
        const pinnedToOtherRun =
          pinnedRunId !== "" && pinnedRunId !== baselineSnap.runId;
        const covered =
          pinnedToOtherRun ||
          doesLogsCoverTerminalSnapshot(
            checked.data,
            resolvedCommittedFilter,
            baselineSnap
          );

        if (
          !covered &&
          baselineSnap.runId &&
          isTerminalPushRunStatus(baselineSnap.status)
        ) {
          if (state.filterDirty) {
            emit({
              ...state,
              loading: false,
              data: checked.data,
              error: null,
              pendingRunUpdate: {
                runId: baselineSnap.runId,
                status: baselineSnap.status,
              },
            });
            return true;
          }
          if (mode === "submit") {
            state = {
              ...state,
              committedFilter: committedSnapshot,
              filterDirty: false,
            };
          }
          return executeLoad(resolvedCommittedFilter, "committed");
        }
      }

      emit({
        ...state,
        ...(mode === "submit"
          ? { committedFilter: committedSnapshot, filterDirty: false }
          : {}),
        loading: false,
        data: checked.data,
        error: null,
        pendingRunUpdate: null,
      });
      return true;
    } catch (error) {
      cleanup();
      if (disposed || seq !== reqSeq || activeRoleId !== reqRoleId) {
        return false;
      }
      if (!didTimeout() && (controller.signal.aborted || isAbortError(error))) {
        return false;
      }
      abortController = null;
      settlePendingBaselineOnFailure();
      const errForFormat = didTimeout()
        ? new DOMException("Request timed out", "TimeoutError")
        : error;
      emit({
        ...state,
        loading: false,
        data: null,
        error: formatPushError(errForFormat, "logs"),
      });
      return false;
    }
  };

  const load = async (): Promise<boolean> => executeLoad(state.filter, "submit");

  const refreshCommitted = async (): Promise<boolean> =>
    executeLoad(state.committedFilter, "committed");

  const syncExternalRefresh = async (): Promise<boolean> => {
    if (disposed || !activeRoleId) return false;
    hasObservedRunSnapshot = true;
    const pinnedRunId = state.committedFilter.runId.trim();
    if (pinnedRunId !== "") {
      return false;
    }
    if (state.filterDirty) {
      return false;
    }
    return executeLoad(state.committedFilter, "committed");
  };

  const applyTerminalSync = (
    snap: PushLogsRunSnapshot & {
      runId: string;
      status: PushTerminalRunStatus;
    },
    terminalKey: string
  ): Promise<boolean> => {
    handledTerminalKey = terminalKey;
    handledActiveRunId = snap.runId;
    pendingBaselineTerminal = null;

    const pinnedRunId = state.committedFilter.runId.trim();
    if (pinnedRunId !== "" && pinnedRunId !== snap.runId) {
      return Promise.resolve(false);
    }

    if (state.filterDirty) {
      emit({
        ...state,
        pendingRunUpdate: {
          runId: snap.runId,
          status: snap.status,
        },
      });
      return Promise.resolve(false);
    }

    return executeLoad(state.committedFilter, "committed");
  };

  const syncRunSnapshot = async (
    snapshot: PushLogsRunSnapshot | null
  ): Promise<boolean> => {
    if (disposed || !snapshot || snapshot.roleId !== activeRoleId) {
      return false;
    }

    if (snapshot.running) {
      const isFirstObservation = !hasObservedRunSnapshot;
      hasObservedRunSnapshot = true;
      handledTerminalKey = null;
      pendingBaselineTerminal = null;

      if (!snapshot.runId) {
        return false;
      }

      if (isFirstObservation) {
        handledActiveRunId = snapshot.runId;
        const pinnedRunId = state.committedFilter.runId.trim();
        const alreadyLoadedDifferentRun =
          !state.loading &&
          state.error === null &&
          state.data !== null &&
          pinnedRunId === "" &&
          state.data.runId !== snapshot.runId;
        if (!alreadyLoadedDifferentRun || state.filterDirty) {
          return false;
        }
        return executeLoad(state.committedFilter, "committed");
      }

      if (snapshot.runId === handledActiveRunId) {
        return false;
      }
      handledActiveRunId = snapshot.runId;

      const pinnedRunId = state.committedFilter.runId.trim();
      if (pinnedRunId !== "" && pinnedRunId !== snapshot.runId) {
        return false;
      }
      if (state.filterDirty) {
        return false;
      }
      return executeLoad(state.committedFilter, "committed");
    }

    const terminalKey = getPushLogsTerminalKey(snapshot);
    if (
      !terminalKey ||
      !snapshot.runId ||
      !isTerminalPushRunStatus(snapshot.status)
    ) {
      hasObservedRunSnapshot = true;
      pendingBaselineTerminal = null;
      return false;
    }

    const terminalSnap = snapshot as PushLogsRunSnapshot & {
      runId: string;
      status: PushTerminalRunStatus;
    };

    if (!hasObservedRunSnapshot) {
      hasObservedRunSnapshot = true;

      if (state.loading) {
        pendingBaselineTerminal = { snapshot: terminalSnap, terminalKey };
        return false;
      }

      if (state.error !== null) {
        handledTerminalKey = terminalKey;
        handledActiveRunId = terminalSnap.runId;
        return false;
      }

      const pinnedRunId = state.committedFilter.runId.trim();
      if (pinnedRunId !== "" && pinnedRunId !== terminalSnap.runId) {
        handledTerminalKey = terminalKey;
        handledActiveRunId = terminalSnap.runId;
        return false;
      }

      if (
        doesLogsCoverTerminalSnapshot(
          state.data,
          state.committedFilter,
          terminalSnap
        )
      ) {
        handledTerminalKey = terminalKey;
        handledActiveRunId = terminalSnap.runId;
        return false;
      }

      return applyTerminalSync(terminalSnap, terminalKey);
    }

    if (
      terminalKey === handledTerminalKey ||
      pendingBaselineTerminal?.terminalKey === terminalKey
    ) {
      return false;
    }

    return applyTerminalSync(terminalSnap, terminalKey);
  };

  const updateFilter = (
    updater: (filter: PushLogsFilter) => PushLogsFilter,
    updateOptions?: { autoLoad?: boolean }
  ) => {
    if (disposed) return;
    const nextFilter = updater(state.filter);
    abortInFlight();

    let nextPendingRunUpdate = state.pendingRunUpdate;
    if (pendingBaselineTerminal) {
      const baseline = pendingBaselineTerminal;
      pendingBaselineTerminal = null;
      handledTerminalKey = baseline.terminalKey;
      handledActiveRunId = baseline.snapshot.runId;
      const pinnedRunId = state.committedFilter.runId.trim();
      const pinnedToOtherRun =
        pinnedRunId !== "" && pinnedRunId !== baseline.snapshot.runId;
      if (
        !updateOptions?.autoLoad &&
        !pinnedToOtherRun &&
        baseline.snapshot.runId &&
        isTerminalPushRunStatus(baseline.snapshot.status)
      ) {
        nextPendingRunUpdate = {
          runId: baseline.snapshot.runId,
          status: baseline.snapshot.status,
        };
      }
    }

    emit({
      ...state,
      filter: nextFilter,
      filterDirty: true,
      loading: false,
      error: null,
      pendingRunUpdate: nextPendingRunUpdate,
    });
    if (updateOptions?.autoLoad) {
      void load();
    }
  };

  return {
    getState: () => state,
    getRoleId: () => activeRoleId,
    setRole,
    updateFilter,
    load,
    refreshCommitted,
    syncExternalRefresh,
    syncRunSnapshot,
    dispose,
  };
}

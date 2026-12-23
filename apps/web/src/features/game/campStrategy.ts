import {
  CAMP_DAILY_LIMIT,
  CampStrategyRecordSchema,
  CampStrategySchema,
  type CampStrategy,
  type CampStrategyPreview,
  type CampStrategyPreviewRequest,
  type CampStrategyRecord,
  type UpdateCampStrategy,
} from "@xyzw/contracts";
import { ApiClientError } from "@/lib/api-client";
import {
  CAMP_PREVIEW_STATUS_META,
  CAMP_TARGET_REASON_META,
  isAbortError,
} from "./campPreview";

export type CampDifficulty = CampStrategy["difficulties"][number];
export type CampRank = CampStrategy["ranks"][number];
export type CampLane = CampStrategy["lanes"][number];
export type CampOrder = CampStrategy["order"];
export type CampStrategyTarget = CampStrategyPreview["targets"][number];
export type CampStrategyTargetReason = CampStrategyTarget["reason"];
export type CampLineupMode = "any" | "custom";

export interface CampOptionMeta<T extends string> {
  value: T;
  label: string;
  hint: string;
}

export const CAMP_DIFFICULTY_OPTIONS: readonly CampOptionMeta<CampDifficulty>[] =
  [
    { value: "easy", label: "简单", hint: "0–2 胜（参考估算）" },
    { value: "hard", label: "困难", hint: "3 胜（参考估算）" },
    { value: "inferno", label: "炼狱", hint: "4 胜（参考估算）" },
  ] as const;

export const CAMP_RANK_OPTIONS: readonly CampOptionMeta<CampRank>[] = [
  { value: "commander", label: "统帅", hint: "每路第 3 位" },
  { value: "general", label: "骁将", hint: "每路第 2/4/8 位" },
  { value: "vanguard", label: "先锋", hint: "其余节点" },
] as const;

export const CAMP_LANE_OPTIONS: readonly CampOptionMeta<CampLane>[] = [
  { value: "top", label: "上路", hint: "节点 1–10" },
  { value: "middle", label: "中路", hint: "节点 11–20" },
  { value: "bottom", label: "下路", hint: "节点 21–30" },
] as const;

export const CAMP_ORDER_OPTIONS: readonly CampOptionMeta<CampOrder>[] = [
  { value: "node", label: "按节点顺序", hint: "默认，按节点号升序" },
  {
    value: "lowest_power",
    label: "最低战力优先",
    hint: "对手阵容总战力升序（需额外读取对手阵容）",
  },
  {
    value: "highest_campfire",
    label: "最高篝火收益",
    hint: "按预计篝火降序，同分按节点号升序",
  },
  {
    value: "closest_break",
    label: "最接近击破",
    hint: "按已胜场次降序，同分按节点号升序",
  },
] as const;

export const CAMP_DIFFICULTY_VALUES = CAMP_DIFFICULTY_OPTIONS.map(
  (item) => item.value
);
export const CAMP_RANK_VALUES = CAMP_RANK_OPTIONS.map((item) => item.value);
export const CAMP_LANE_VALUES = CAMP_LANE_OPTIONS.map((item) => item.value);

const DIFFICULTY_LABEL: Readonly<Record<CampDifficulty, string>> = {
  easy: "简单",
  hard: "困难",
  inferno: "炼狱",
};

const RANK_LABEL: Readonly<Record<CampRank, string>> = {
  commander: "统帅",
  general: "骁将",
  vanguard: "先锋",
};

const LANE_LABEL: Readonly<Record<CampLane, string>> = {
  top: "上路",
  middle: "中路",
  bottom: "下路",
};

const ORDER_LABEL: Readonly<Record<CampOrder, string>> = {
  node: "按节点顺序",
  lowest_power: "最低战力优先",
  highest_campfire: "最高篝火收益",
  closest_break: "最接近击破",
};

export const CAMP_STRATEGY_STATUS_META = CAMP_PREVIEW_STATUS_META;

export const CAMP_STRATEGY_REASON_META: Readonly<
  Record<
    CampStrategyTargetReason,
    { label: string; tone: "neutral" | "accent" | "ok" | "warn" | "danger" }
  >
> = {
  ...CAMP_TARGET_REASON_META,
  difficulty: { label: "难度不符", tone: "neutral" },
  rank: { label: "级别不符", tone: "neutral" },
  lane: { label: "分路不符", tone: "neutral" },
  lineup: { label: "阵容不符", tone: "warn" },
  unknown: { label: "资料不足", tone: "warn" },
};

export function formatCampDifficulty(value: CampDifficulty | null): string {
  return value === null ? "未知" : DIFFICULTY_LABEL[value];
}

export function formatCampRank(value: CampRank | null): string {
  return value === null ? "未知" : RANK_LABEL[value];
}

export function formatCampLane(value: CampLane | null): string {
  return value === null ? "未知" : LANE_LABEL[value];
}

export function formatCampOrder(value: CampOrder): string {
  return ORDER_LABEL[value];
}

export function formatCampWins(value: number | null): string {
  return value === null ? "未知" : `${value} 胜`;
}

export function formatCampEstimatedCampfire(value: number | null): string {
  return value === null ? "未知" : String(value);
}

/**
 * Formats integer power strings losslessly without converting through IEEE-754 Number.
 * Preserves exact digits beyond Number.MAX_SAFE_INTEGER (up to 42 digits per contract).
 */
export function formatCampTeamPower(value: string | null): string {
  if (value === null) return "未知";
  const trimmed = value.trim();
  if (!/^\d{1,42}$/.test(trimmed)) return trimmed || "未知";
  const normalized = BigInt(trimmed).toString(10);
  return normalized.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export interface CampStrategyDraft {
  enabled: boolean;
  difficulties: CampDifficulty[];
  ranks: CampRank[];
  lanes: CampLane[];
  reserveInput: string;
  lineupMode: CampLineupMode;
  lineupsText: string;
  order: CampOrder;
  petFallback: boolean;
}

export interface CampStrategyFieldErrors {
  difficulties?: string;
  ranks?: string;
  lanes?: string;
  reserveInput?: string;
  targetLineups?: string;
}

export function strategyToDraft(strategy: CampStrategy): CampStrategyDraft {
  const hasLineups = strategy.targetLineups.length > 0;
  return {
    enabled: strategy.enabled,
    difficulties: CAMP_DIFFICULTY_VALUES.filter((v) =>
      strategy.difficulties.includes(v)
    ),
    ranks: CAMP_RANK_VALUES.filter((v) => strategy.ranks.includes(v)),
    lanes: CAMP_LANE_VALUES.filter((v) => strategy.lanes.includes(v)),
    reserveInput: String(strategy.reserveCount),
    lineupMode: hasLineups ? "custom" : "any",
    lineupsText: hasLineups
      ? strategy.targetLineups.map((group) => group.join(", ")).join("\n")
      : "",
    order: strategy.order,
    petFallback: strategy.enabled ? strategy.petFallback : false,
  };
}

export function toggleStrategyOption<T extends string>(
  current: readonly T[],
  value: T,
  canonicalOrder: readonly T[]
): T[] {
  const set = new Set(current);
  if (set.has(value)) {
    set.delete(value);
  } else {
    set.add(value);
  }
  return canonicalOrder.filter((item) => set.has(item));
}

export function parseCampStrategyReserveInput(
  raw: string
): { ok: true; value: number } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return {
      ok: false,
      error: `保留次数不能为空，请填写 0 至 ${CAMP_DAILY_LIMIT} 之间的整数。`,
    };
  }
  if (!/^\d+$/.test(trimmed)) {
    return {
      ok: false,
      error: `保留次数必须是 0 至 ${CAMP_DAILY_LIMIT} 之间的整数。`,
    };
  }
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < 0 || num > CAMP_DAILY_LIMIT) {
    return {
      ok: false,
      error: `保留次数必须是 0 至 ${CAMP_DAILY_LIMIT} 之间的整数。`,
    };
  }
  return { ok: true, value: num };
}

export function parseCampTargetLineupsInput(
  mode: CampLineupMode,
  raw: string
): { ok: true; value: number[][] } | { ok: false; error: string } {
  if (mode === "any") {
    return { ok: true, value: [] };
  }

  const lines = raw.split(/\r?\n/);
  const groups: number[][] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]?.trim() ?? "";
    if (!line) continue;
    const lineNo = i + 1;
    const tokens = line
      .split(/[\s,，;；、]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    if (tokens.length === 0) continue;
    if (tokens.length > 5) {
      return {
        ok: false,
        error: `第 ${lineNo} 行最多填写 5 个英雄 ID（当前 ${tokens.length} 个）。`,
      };
    }

    const group: number[] = [];
    const seen = new Set<number>();

    for (const token of tokens) {
      if (!/^[1-9]\d*$/.test(token)) {
        return {
          ok: false,
          error: `第 ${lineNo} 行包含无效英雄 ID「${token}」：仅支持正整数英雄 ID，暂不支持未核实的流派名称映射。`,
        };
      }
      const num = Number(token);
      if (!Number.isSafeInteger(num) || num <= 0) {
        return {
          ok: false,
          error: `第 ${lineNo} 行英雄 ID「${token}」超出安全整数范围。`,
        };
      }
      if (seen.has(num)) {
        return {
          ok: false,
          error: `第 ${lineNo} 行包含重复英雄 ID（${num}），同一组合内不可重复。`,
        };
      }
      seen.add(num);
      group.push(num);
    }

    groups.push(group);
  }

  if (groups.length === 0) {
    return {
      ok: false,
      error:
        "已选择按英雄 ID 组合筛选，请至少填写 1 组英雄 ID（每行一组）；若不限制阵容，请明确切换为「不限阵容」。",
    };
  }

  if (groups.length > 16) {
    return {
      ok: false,
      error: `阵容组合最多配置 16 组（当前 ${groups.length} 组）。`,
    };
  }

  const schemaCheck =
    CampStrategySchema.shape.targetLineups.safeParse(groups);
  if (!schemaCheck.success) {
    return {
      ok: false,
      error: "目标阵容格式不符合契约要求，请检查英雄 ID 组合。",
    };
  }

  return { ok: true, value: schemaCheck.data };
}

export function validateCampStrategyDraft(
  draft: CampStrategyDraft
):
  | { ok: true; strategy: CampStrategy }
  | { ok: false; fieldErrors: CampStrategyFieldErrors; errors: string[] } {
  const fieldErrors: CampStrategyFieldErrors = {};

  const difficulties = CAMP_DIFFICULTY_VALUES.filter((v) =>
    draft.difficulties.includes(v)
  );
  if (difficulties.length === 0) {
    fieldErrors.difficulties = "请至少选择 1 项挑战难度。";
  }

  const ranks = CAMP_RANK_VALUES.filter((v) => draft.ranks.includes(v));
  if (ranks.length === 0) {
    fieldErrors.ranks = "请至少选择 1 项目标级别。";
  }

  const lanes = CAMP_LANE_VALUES.filter((v) => draft.lanes.includes(v));
  if (lanes.length === 0) {
    fieldErrors.lanes = "请至少选择 1 条营地分路。";
  }

  const reserveParsed = parseCampStrategyReserveInput(draft.reserveInput);
  if (!reserveParsed.ok) {
    fieldErrors.reserveInput = reserveParsed.error;
  }

  const lineupsParsed = parseCampTargetLineupsInput(
    draft.lineupMode,
    draft.lineupsText
  );
  if (!lineupsParsed.ok) {
    fieldErrors.targetLineups = lineupsParsed.error;
  }

  const errors = Object.values(fieldErrors).filter(
    (msg): msg is string => Boolean(msg)
  );
  if (errors.length > 0 || !reserveParsed.ok || !lineupsParsed.ok) {
    return { ok: false, fieldErrors, errors };
  }

  const candidate: CampStrategy = {
    enabled: draft.enabled,
    difficulties,
    ranks,
    lanes,
    reserveCount: reserveParsed.value,
    targetLineups: lineupsParsed.value,
    order: draft.order,
    petFallback: draft.enabled ? draft.petFallback : false,
  };

  const parsed = CampStrategySchema.safeParse(candidate);
  if (!parsed.success) {
    return {
      ok: false,
      fieldErrors,
      errors: ["营地策略草稿不符合契约校验，请检查各项输入。"],
    };
  }

  return { ok: true, strategy: parsed.data };
}

function sameStringSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  if (setA.size !== a.length) return false;
  for (const item of b) {
    if (!setA.has(item)) return false;
  }
  return true;
}

function canonicalizeLineups(lineups: readonly (readonly number[])[]): string[] {
  return lineups
    .map((group) => [...group].sort((x, y) => x - y).join(","))
    .sort();
}

function sameCanonicalLineups(
  a: readonly (readonly number[])[],
  b: readonly (readonly number[])[]
): boolean {
  if (a.length !== b.length) return false;
  const canonA = canonicalizeLineups(a);
  const canonB = canonicalizeLineups(b);
  for (let i = 0; i < canonA.length; i += 1) {
    if (canonA[i] !== canonB[i]) return false;
  }
  return true;
}

export function formatCampMultiSelectSummary<T extends string>(
  selected: readonly T[],
  canonicalAll: readonly T[],
  formatOne: (value: T) => string
): string {
  const ordered = canonicalAll.filter((v) => selected.includes(v));
  if (ordered.length === 0) return "未选择（无效）";
  const labels = ordered.map(formatOne).join(" / ");
  if (ordered.length === canonicalAll.length) {
    return `全部（${labels}）`;
  }
  return labels;
}

export function formatCampTargetLineupsSummary(
  lineups: readonly (readonly number[])[]
): string {
  if (lineups.length === 0) return "不限阵容";
  return lineups
    .map((group, idx) => `组 ${idx + 1}: [${group.join(" + ")}]`)
    .join("；");
}

export interface CampStrategyConflictDiffItem {
  key:
    | "enabled"
    | "difficulties"
    | "ranks"
    | "lanes"
    | "reserveCount"
    | "targetLineups"
    | "order"
    | "petFallback";
  label: string;
  localValue: string;
  serverValue: string;
  changed: boolean;
}

export function diffCampStrategyDraftWithServer(
  draft: CampStrategyDraft,
  latest: CampStrategy
): CampStrategyConflictDiffItem[] {
  const localDifficulties = CAMP_DIFFICULTY_VALUES.filter((v) =>
    draft.difficulties.includes(v)
  );
  const localRanks = CAMP_RANK_VALUES.filter((v) => draft.ranks.includes(v));
  const localLanes = CAMP_LANE_VALUES.filter((v) => draft.lanes.includes(v));

  const reserveParsed = parseCampStrategyReserveInput(draft.reserveInput);
  const reserveLocalLabel = reserveParsed.ok
    ? `${reserveParsed.value} 次`
    : `当前输入无效（${draft.reserveInput.trim() || "空"}）`;
  const reserveChanged =
    !reserveParsed.ok || reserveParsed.value !== latest.reserveCount;

  const lineupsParsed = parseCampTargetLineupsInput(
    draft.lineupMode,
    draft.lineupsText
  );
  const lineupsLocalLabel = lineupsParsed.ok
    ? formatCampTargetLineupsSummary(lineupsParsed.value)
    : "当前输入无效（需修正后再保存）";
  const lineupsChanged =
    !lineupsParsed.ok ||
    !sameCanonicalLineups(lineupsParsed.value, latest.targetLineups);

  return [
    {
      key: "enabled",
      label: "策略开关",
      localValue: draft.enabled ? "已启用" : "已关闭",
      serverValue: latest.enabled ? "已启用" : "已关闭",
      changed: draft.enabled !== latest.enabled,
    },
    {
      key: "difficulties",
      label: "挑战难度",
      localValue: formatCampMultiSelectSummary(
        localDifficulties,
        CAMP_DIFFICULTY_VALUES,
        formatCampDifficulty
      ),
      serverValue: formatCampMultiSelectSummary(
        latest.difficulties,
        CAMP_DIFFICULTY_VALUES,
        formatCampDifficulty
      ),
      changed: !sameStringSet(localDifficulties, latest.difficulties),
    },
    {
      key: "ranks",
      label: "目标级别",
      localValue: formatCampMultiSelectSummary(
        localRanks,
        CAMP_RANK_VALUES,
        formatCampRank
      ),
      serverValue: formatCampMultiSelectSummary(
        latest.ranks,
        CAMP_RANK_VALUES,
        formatCampRank
      ),
      changed: !sameStringSet(localRanks, latest.ranks),
    },
    {
      key: "lanes",
      label: "营地分路",
      localValue: formatCampMultiSelectSummary(
        localLanes,
        CAMP_LANE_VALUES,
        formatCampLane
      ),
      serverValue: formatCampMultiSelectSummary(
        latest.lanes,
        CAMP_LANE_VALUES,
        formatCampLane
      ),
      changed: !sameStringSet(localLanes, latest.lanes),
    },
    {
      key: "reserveCount",
      label: "保留次数",
      localValue: reserveLocalLabel,
      serverValue: `${latest.reserveCount} 次`,
      changed: reserveChanged,
    },
    {
      key: "targetLineups",
      label: "目标阵容",
      localValue: lineupsLocalLabel,
      serverValue: formatCampTargetLineupsSummary(latest.targetLineups),
      changed: lineupsChanged,
    },
    {
      key: "order",
      label: "选敌顺序",
      localValue: formatCampOrder(draft.order),
      serverValue: formatCampOrder(latest.order),
      changed: draft.order !== latest.order,
    },
    {
      key: "petFallback",
      label: "宠物空投兜底",
      localValue:
        draft.enabled && draft.petFallback ? "已开启（每日最多 1 次）" : "关闭",
      serverValue: latest.petFallback ? "已开启（每日最多 1 次）" : "关闭",
      changed: (draft.enabled && draft.petFallback) !== latest.petFallback,
    },
  ];
}

export function campStrategyEquals(a: CampStrategy, b: CampStrategy): boolean {
  if (a.enabled !== b.enabled) return false;
  if (a.reserveCount !== b.reserveCount) return false;
  if (a.order !== b.order) return false;
  if (a.petFallback !== b.petFallback) return false;
  if (!sameStringSet(a.difficulties, b.difficulties)) return false;
  if (!sameStringSet(a.ranks, b.ranks)) return false;
  if (!sameStringSet(a.lanes, b.lanes)) return false;
  return sameCanonicalLineups(a.targetLineups, b.targetLineups);
}

export function isCampStrategyDraftDirty(
  draft: CampStrategyDraft | null,
  saved: CampStrategy | null
): boolean {
  if (!draft || !saved) return false;
  const validated = validateCampStrategyDraft(draft);
  if (!validated.ok) return true;
  return !campStrategyEquals(validated.strategy, saved);
}

export interface CampStrategyConflict {
  message: string;
  latestRecord: CampStrategyRecord | null;
  invalidDetails: boolean;
}

export function extractCampStrategyConflict(
  error: unknown,
  expectedRoleId: string
): CampStrategyConflict | null {
  if (!(error instanceof ApiClientError) || error.status !== 409) {
    return null;
  }
  const baseMessage = error.message.trim() || "营地策略已更新，请重新核对";
  const rawLatest = error.details?.[0];
  const parsed = CampStrategyRecordSchema.safeParse(rawLatest);
  if (parsed.success && parsed.data.roleId === expectedRoleId) {
    return {
      message: baseMessage,
      latestRecord: parsed.data,
      invalidDetails: false,
    };
  }
  return {
    message:
      "营地策略版本冲突（409），但返回的最新记录校验失败或与当前角色不匹配；已保留本地草稿，请重新读取后再核对保存。",
    latestRecord: null,
    invalidDetails: true,
  };
}

export function isTimeoutError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "TimeoutError") ||
    (error instanceof Error && error.name === "TimeoutError")
  );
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

export function formatCampStrategyError(
  error: unknown,
  action: "load" | "save" | "preview"
): string {
  const actionLabel =
    action === "load"
      ? "读取营地策略"
      : action === "save"
        ? "保存营地策略"
        : "营地策略试算";

  if (isTimeoutError(error)) {
    return `${actionLabel}请求超时，未自动重试，请稍后手动重试。`;
  }

  if (isZodSchemaError(error)) {
    if (action === "load") {
      return "服务端返回的营地策略数据格式异常，已拦截，请稍后重新读取。";
    }
    if (action === "save") {
      return "服务端返回的保存结果格式异常，暂无法确认是否已生效；已保留本地草稿，请先点击「重读配置」核对后再操作。";
    }
    return "服务端返回的营地策略试算结果格式异常，已拦截并清空旧候选，请稍后手动重试。";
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
        : "营地策略已更新（409），请核对后再试。";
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
      return detail || "未找到该角色或无权访问。";
    }
    return detail || `${actionLabel}失败，请稍后重试。`;
  }

  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return `${actionLabel}失败，请稍后重试。`;
}

export interface CampStrategyState {
  roleId: string;
  loadStatus: "idle" | "loading" | "ready" | "error";
  loadError: string | null;
  serverRecord: CampStrategyRecord | null;
  draft: CampStrategyDraft | null;
  saving: boolean;
  saveError: string | null;
  saveSuccess: string | null;
  conflict: CampStrategyConflict | null;
  previewLoading: boolean;
  previewData: CampStrategyPreview | null;
  previewError: string | null;
  validationErrors: CampStrategyFieldErrors;
}

export interface CampStrategyController {
  getState: () => CampStrategyState;
  getRoleId: () => string;
  setRole: (nextRoleId: string) => void;
  load: () => Promise<boolean>;
  updateDraft: (updater: (draft: CampStrategyDraft) => CampStrategyDraft) => void;
  resetDraftToServer: () => void;
  adoptConflictRecord: () => void;
  save: (options?: { expectedUpdatedAt?: string }) => Promise<boolean>;
  preview: () => Promise<boolean>;
  clearPreview: () => void;
  dispose: () => void;
}

function createEmptyState(roleId: string): CampStrategyState {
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

/**
 * Coordinates B1 camp strategy load, edit, versioned save (409-safe), and draft preview.
 * - Strictly isolates state per roleId and aborts all in-flight requests on role switch / dispose.
 * - Never substitutes default strategy when GET fails.
 * - Never auto-polls, auto-retries, or auto-overwrites 409 conflicts.
 * - Clears preview candidates immediately on edit, while querying, on error, mismatch, close, or role switch.
 */
export function createCampStrategyController(options: {
  initialRoleId: string;
  loadStrategy: (
    roleId: string,
    signal: AbortSignal
  ) => Promise<CampStrategyRecord>;
  saveStrategy: (
    roleId: string,
    payload: UpdateCampStrategy,
    signal: AbortSignal
  ) => Promise<CampStrategyRecord>;
  previewStrategy: (
    roleId: string,
    request: CampStrategyPreviewRequest,
    signal: AbortSignal
  ) => Promise<CampStrategyPreview>;
  onStateChange: (state: CampStrategyState) => void;
  loadTimeoutMs?: number;
  saveTimeoutMs?: number;
  previewTimeoutMs?: number;
}): CampStrategyController {
  let activeRoleId = options.initialRoleId;
  let disposed = false;
  let loadSeq = 0;
  let saveSeq = 0;
  let previewSeq = 0;
  let draftVersion = 0;

  let loadAbort: AbortController | null = null;
  let saveAbort: AbortController | null = null;
  let previewAbort: AbortController | null = null;

  let state: CampStrategyState = createEmptyState(activeRoleId);

  const emit = (next: CampStrategyState) => {
    state = next;
    if (!disposed) {
      options.onStateChange(next);
    }
  };

  const patchState = (partial: Partial<CampStrategyState>) => {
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
    emit(createEmptyState(nextRoleId));
  };

  const dispose = () => {
    disposed = true;
    draftVersion += 1;
    abortAll();
    state = createEmptyState(activeRoleId);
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
      ...createEmptyState(reqRoleId),
      loadStatus: "loading",
    });

    try {
      const record = await options.loadStrategy(reqRoleId, controller.signal);
      cleanup();
      if (
        disposed ||
        controller.signal.aborted ||
        loadSeq !== reqSeq ||
        activeRoleId !== reqRoleId
      ) {
        return false;
      }
      const checked = CampStrategyRecordSchema.safeParse(record);
      if (!checked.success || checked.data.roleId !== reqRoleId) {
        loadAbort = null;
        emit({
          ...createEmptyState(reqRoleId),
          loadStatus: "error",
          loadError: "营地策略响应无效或与当前角色不匹配，已拦截。",
        });
        return false;
      }
      loadAbort = null;
      draftVersion += 1;
      emit({
        ...createEmptyState(reqRoleId),
        loadStatus: "ready",
        serverRecord: checked.data,
        draft: strategyToDraft(checked.data.strategy),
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
        ...createEmptyState(reqRoleId),
        loadStatus: "error",
        loadError: formatCampStrategyError(errForFormat, "load"),
      });
      return false;
    }
  };

  const updateDraft = (
    updater: (draft: CampStrategyDraft) => CampStrategyDraft
  ) => {
    if (disposed || state.loadStatus !== "ready" || !state.draft) return;
    const nextDraft = updater(state.draft);
    draftVersion += 1;
    // Always abort slow preview & clear old preview candidates on any edit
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

  const resetDraftToServer = () => {
    if (disposed || !state.serverRecord) return;
    if (state.conflict) {
      const latest = state.conflict.latestRecord;
      if (latest && latest.roleId === activeRoleId) {
        draftVersion += 1;
        abortPreview();
        patchState({
          serverRecord: latest,
          draft: strategyToDraft(latest.strategy),
          conflict: null,
          saveError: null,
          saveSuccess: "已载入服务端最新营地策略配置。",
          previewLoading: false,
          previewData: null,
          previewError: null,
          validationErrors: {},
        });
        return;
      }
      // Conflict details are missing or invalid: never revert to stale serverRecord or clear conflict!
      patchState({
        saveError:
          "当前本地记录已过期且未能核实服务端最新版本，请先点击「重新读取服务器配置」同步后再操作。",
        saveSuccess: null,
      });
      return;
    }
    draftVersion += 1;
    abortPreview();
    patchState({
      draft: strategyToDraft(state.serverRecord.strategy),
      saveError: null,
      saveSuccess: null,
      previewLoading: false,
      previewData: null,
      previewError: null,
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
      draft: strategyToDraft(latest.strategy),
      conflict: null,
      saveError: null,
      saveSuccess: "已载入服务端最新营地策略配置。",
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

    const validated = validateCampStrategyDraft(state.draft);
    if (!validated.ok) {
      patchState({
        validationErrors: validated.fieldErrors,
        saveError: validated.errors[0] ?? "策略参数校验未通过，请检查输入。",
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
      const saved = await options.saveStrategy(
        reqRoleId,
        {
          strategy: validated.strategy,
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
      const checked = CampStrategyRecordSchema.safeParse(saved);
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
          ? { draft: strategyToDraft(checked.data.strategy) }
          : {}),
        conflict: null,
        saveError: null,
        saveSuccess: "营地策略已保存。保存不会连接游戏、启动任务或修改排程。",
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
        const conflict = extractCampStrategyConflict(error, reqRoleId);
        if (conflict) {
          // Preserve user's draft untouched on 409!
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
        saveError: formatCampStrategyError(errForFormat, "save"),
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

    const validated = validateCampStrategyDraft(state.draft);
    if (!validated.ok) {
      // Clear any old preview candidates on invalid input, zero requests
      abortPreview();
      patchState({
        validationErrors: validated.fieldErrors,
        previewLoading: false,
        previewData: null,
        previewError: validated.errors[0] ?? "策略参数无效，无法发起试算。",
      });
      return false;
    }

    const reqRoleId = activeRoleId;
    const reqStrategy = validated.strategy;
    const reqDraftVersion = draftVersion;
    const reqSeq = ++previewSeq;
    const { controller, didTimeout, cleanup } = createAbortWithTimeout(
      options.previewTimeoutMs ?? 45_000
    );
    previewAbort = controller;

    // Immediately clear old candidates while querying
    patchState({
      validationErrors: {},
      previewLoading: true,
      previewData: null,
      previewError: null,
    });

    try {
      const result = await options.previewStrategy(
        reqRoleId,
        { strategy: reqStrategy },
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
          previewError: "营地策略试算响应与当前角色不匹配，已丢弃过期结果。",
        });
        return false;
      }
      if (!campStrategyEquals(result.strategy, reqStrategy)) {
        previewAbort = null;
        patchState({
          previewLoading: false,
          previewData: null,
          previewError: "营地策略试算响应与当前草稿不匹配，已丢弃过期结果。",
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
        previewError: formatCampStrategyError(errForFormat, "preview"),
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

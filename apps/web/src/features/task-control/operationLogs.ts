import {
  gameOperationCatalog,
  OperationLogsQuerySchema,
  OperationLogsSchema,
  type GameOperationKind,
  type OperationLogs,
  type OperationLogsQuery,
  type ResourceKey,
} from "@xyzw/contracts";
import { ApiClientError } from "@/lib/api-client";
import { isAbortError } from "@/features/game/campPreview";
import { RESOURCE_META_MAP } from "@/features/tokens/resourceRefreshDiff";

export type OperationEntry = OperationLogs["items"][number];
export type OperationSource = OperationEntry["source"];
export type CommandReceipt = OperationEntry["receipt"];
export type ReceiptItem = NonNullable<CommandReceipt["rewards"]>[number];
export type OperationLogsPagination = OperationLogs["pagination"];
export { OperationLogsQuerySchema, OperationLogsSchema };
export type { OperationLogs, OperationLogsQuery };

export const OPERATION_LOGS_UNCONFIRMED_TEXT = "执行结果未确认，请先核对";
export const OPERATION_LOGS_DISCLAIMER =
  "按执行批次关联指令回执（仅记录受支持指令，不保存原始回包）。responded 仅代表收到回包，不可凭请求数量、任务成功或余额差额推算实扣；分页可能拆开同一批，单页明细不代表整批总计。查看与翻页不连接游戏服。";

export const OPERATION_SOURCE_META: Record<
  OperationSource,
  { label: string; tone: "accent" | "ok" | "neutral" }
> = {
  action: { label: "站内手动操作", tone: "accent" },
  manual: { label: "手动任务", tone: "ok" },
  schedule: { label: "定时任务", tone: "neutral" },
};

const GAME_OPERATION_ACTION_LABELS: Record<string, string> = Object.fromEntries(
  (Object.keys(gameOperationCatalog) as GameOperationKind[]).map((kind) => [
    kind,
    gameOperationCatalog[kind][0],
  ])
);

const ACTION_LABELS: Record<string, string> = {
  ...GAME_OPERATION_ACTION_LABELS,
  chest: "批量开箱",
  "chest.claim": "领取宝箱积分奖",
  fish: "批量钓鱼",
  recruit: "批量招募",
  "recruit.claim": "领取招募周奖品",
  arena: "竞技场挑战",
  "monthly.fill": "月度补齐",
  "hangup.claim": "领取挂机收益",
  "daily-tasks": "日常任务",
  "tower-push": "爬塔/推图",
  "arena-battle": "竞技场任务",
  "guild-boss": "俱乐部 Boss",
  "camp-challenge": "营地挑战",
};

export function formatOperationActionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

export function formatRequestedResourceLabel(
  key: ResourceKey | null
): string | null {
  if (!key) return null;
  return RESOURCE_META_MAP.get(key)?.label ?? key;
}

/**
 * Formats a receipt item label cleanly.
 * Known resource keys show their Chinese label alongside type/itemId;
 * unknown items (`key === null`) explicitly identify by `type` and `itemId` without guessing.
 */
export function formatReceiptItemLabel(item: ReceiptItem): string {
  if (item.key !== null) {
    const label = RESOURCE_META_MAP.get(item.key)?.label ?? item.key;
    return `${label} (type ${item.type} / ID ${item.itemId})`;
  }
  return `未知物品 (type ${item.type} / itemId ${item.itemId})`;
}

/**
 * Strictly preserves arbitrary-precision decimal strings (up to 40 digits, e.g. 9007199254740993).
 * NEVER converts quantity to JS Number.
 */
export function formatReceiptQuantity(quantity: string): string {
  return quantity;
}

export interface OperationBatchGroup {
  groupKey: string;
  batchId: string;
  runId: string | null;
  source: OperationSource;
  action: string;
  latestCreatedAt: string;
  entries: OperationEntry[];
}

/**
 * Groups consecutive operation entries sharing the same `batchId` while keeping exact server order.
 * Each entry retains its actual in-batch `sequence`.
 */
export function groupOperationEntriesByBatch(
  items: readonly OperationEntry[]
): OperationBatchGroup[] {
  const groups: OperationBatchGroup[] = [];
  for (const entry of items) {
    const prev = groups[groups.length - 1];
    if (prev && prev.batchId === entry.batchId) {
      prev.entries.push(entry);
    } else {
      groups.push({
        groupKey: `batch-${entry.batchId}-${entry.id}`,
        batchId: entry.batchId,
        runId: entry.runId,
        source: entry.source,
        action: entry.action,
        latestCreatedAt: entry.createdAt,
        entries: [entry],
      });
    }
  }
  return groups;
}

export function isPartialBatchView(
  pagination: OperationLogsPagination | null,
  loadedCount: number
): boolean {
  if (!pagination) return false;
  return pagination.hasMore || loadedCount < pagination.total || pagination.page > 1;
}

export function buildOperationLogsQuery(options: {
  date?: string;
  runId?: string;
  batchId?: string;
  page: number;
  pageSize: number;
  anchor: number | null;
}): OperationLogsQuery {
  const raw: Record<string, string> = {
    page: String(options.page),
    pageSize: String(options.pageSize),
  };
  if (options.date?.trim()) raw.date = options.date.trim();
  if (options.runId?.trim()) raw.runId = options.runId.trim();
  if (options.batchId?.trim()) raw.batchId = options.batchId.trim();
  // Page 1 must omit anchor; page 2+ reuses page 1's anchor.
  if (options.page > 1 && options.anchor !== null) {
    raw.anchor = String(options.anchor);
  }
  return OperationLogsQuerySchema.parse(raw);
}

export function validateOperationLogsResponse(
  raw: unknown,
  expected: {
    roleId: string;
    date: string | null;
    runId: string | null;
    batchId: string | null;
    page: number;
    pageSize?: number;
    anchor: number | null;
    total?: number | null;
  }
): { ok: true; data: OperationLogs } | { ok: false; error: string } {
  const parsed = OperationLogsSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "操作回执日志响应不符合共享契约，已拒绝展示。",
    };
  }
  const data = parsed.data;
  if (data.roleId !== expected.roleId) {
    return {
      ok: false,
      error: "操作回执日志角色 ID 与当前角色不匹配，已丢弃。",
    };
  }
  if (data.date !== expected.date) {
    return {
      ok: false,
      error: "操作回执日志日期筛选与请求不一致，已丢弃。",
    };
  }
  if (data.runId !== expected.runId) {
    return {
      ok: false,
      error: "操作回执日志 runId 筛选与请求不一致，已丢弃。",
    };
  }
  if (data.batchId !== expected.batchId) {
    return {
      ok: false,
      error: "操作回执日志 batchId 筛选与请求不一致，已丢弃。",
    };
  }
  if (data.pagination.page !== expected.page) {
    return {
      ok: false,
      error: `操作回执日志页码不匹配（期望第 ${expected.page} 页，收到第 ${data.pagination.page} 页）。`,
    };
  }
  if (
    expected.pageSize !== undefined &&
    data.pagination.pageSize !== expected.pageSize
  ) {
    return {
      ok: false,
      error: `操作回执日志每页条数不匹配（期望 ${expected.pageSize} 条，收到 ${data.pagination.pageSize} 条），已拒绝合并。`,
    };
  }
  if (expected.page > 1 && expected.anchor !== null && data.anchor !== expected.anchor) {
    return {
      ok: false,
      error: "操作回执日志分页锚点不一致，已丢弃过期翻页结果。",
    };
  }
  if (
    expected.page > 1 &&
    expected.total !== undefined &&
    expected.total !== null &&
    data.pagination.total !== expected.total
  ) {
    return {
      ok: false,
      error: `操作回执日志同锚点总条数不一致（期望 ${expected.total} 条，收到 ${data.pagination.total} 条），已拒绝合并。`,
    };
  }
  return { ok: true, data };
}

export function formatOperationLogsError(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.status === 400) return `参数校验失败（400）：${error.message}`;
    if (error.status === 401) return "登录已失效（401），请重新登录后再查看操作回执。";
    if (error.status === 404) return "目标角色或运行批次不可见（404），已清空旧批次结果。";
    if (error.status === 429) return "请求过于频繁（429），请稍后再试。";
    return error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return "读取操作回执日志失败。";
}

export interface OperationLogsViewState {
  roleId: string;
  date: string;
  runId: string;
  batchId: string;
  pageSize: number;
  anchor: number | null;
  pagination: OperationLogsPagination | null;
  items: OperationEntry[];
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  errorStatus: number | null;
}

export function createInitialOperationLogsState(
  roleId: string,
  options?: { date?: string; runId?: string; batchId?: string; pageSize?: number }
): OperationLogsViewState {
  return {
    roleId,
    date: options?.date ?? "",
    runId: options?.runId ?? "",
    batchId: options?.batchId ?? "",
    pageSize: options?.pageSize ?? 20,
    anchor: null,
    pagination: null,
    items: [],
    loading: false,
    loadingMore: false,
    error: null,
    errorStatus: null,
  };
}

export interface OperationLogsController {
  getState: () => OperationLogsViewState;
  setRole: (
    roleId: string,
    filters?: { date?: string; runId?: string; batchId?: string }
  ) => Promise<boolean>;
  setFilters: (filters: {
    date?: string;
    runId?: string;
    batchId?: string;
  }) => Promise<boolean>;
  resetFilters: () => Promise<boolean>;
  refresh: () => Promise<boolean>;
  loadMore: () => Promise<boolean>;
  dispose: () => void;
}

export function createOperationLogsController(options: {
  initialRoleId: string;
  initialDate?: string;
  initialRunId?: string;
  initialBatchId?: string;
  pageSize?: number;
  fetchPage: (
    roleId: string,
    query: OperationLogsQuery,
    signal: AbortSignal
  ) => Promise<unknown>;
  onStateChange: (state: OperationLogsViewState) => void;
}): OperationLogsController {
  const defaultPageSize = options.pageSize ?? 20;
  let disposed = false;
  let seq = 0;
  let inFlight: AbortController | null = null;
  let state = createInitialOperationLogsState(options.initialRoleId, {
    date: options.initialDate,
    runId: options.initialRunId,
    batchId: options.initialBatchId,
    pageSize: defaultPageSize,
  });

  const emit = (next: OperationLogsViewState) => {
    state = next;
    if (!disposed) options.onStateChange(next);
  };

  const abortInFlight = () => {
    seq += 1;
    if (inFlight) {
      inFlight.abort();
      inFlight = null;
    }
  };

  const fetchTargetPage = async (targetPage: number): Promise<boolean> => {
    if (disposed || !state.roleId) return false;
    const isFirstPage = targetPage === 1;
    const reqRoleId = state.roleId;
    const reqDate = state.date.trim() || null;
    const reqRunId = state.runId.trim() || null;
    const reqBatchId = state.batchId.trim() || null;
    const reqAnchor = isFirstPage ? null : state.anchor;
    const reqTotal = isFirstPage ? null : (state.pagination?.total ?? null);

    if (!isFirstPage && (reqAnchor === null || !state.pagination?.hasMore)) {
      return false;
    }

    let query: OperationLogsQuery;
    try {
      query = buildOperationLogsQuery({
        date: reqDate ?? undefined,
        runId: reqRunId ?? undefined,
        batchId: reqBatchId ?? undefined,
        page: targetPage,
        pageSize: state.pageSize,
        anchor: reqAnchor,
      });
    } catch (error) {
      emit({
        ...state,
        items: [],
        anchor: null,
        pagination: null,
        loading: false,
        loadingMore: false,
        error: formatOperationLogsError(error),
        errorStatus: 400,
      });
      return false;
    }

    abortInFlight();
    const mySeq = seq;
    const controller = new AbortController();
    inFlight = controller;

    emit({
      ...state,
      items: isFirstPage ? [] : state.items,
      anchor: isFirstPage ? null : state.anchor,
      pagination: isFirstPage ? null : state.pagination,
      loading: isFirstPage,
      loadingMore: !isFirstPage,
      error: null,
      errorStatus: null,
    });

    try {
      const raw = await options.fetchPage(reqRoleId, query, controller.signal);
      if (disposed || seq !== mySeq || state.roleId !== reqRoleId) {
        return false;
      }
      inFlight = null;

      const validated = validateOperationLogsResponse(raw, {
        roleId: reqRoleId,
        date: reqDate,
        runId: reqRunId,
        batchId: reqBatchId,
        page: targetPage,
        pageSize: state.pageSize,
        anchor: reqAnchor,
        total: reqTotal,
      });
      if (!validated.ok) {
        emit({
          ...state,
          items: isFirstPage ? [] : state.items,
          anchor: isFirstPage ? null : state.anchor,
          pagination: isFirstPage ? null : state.pagination,
          loading: false,
          loadingMore: false,
          error: validated.error,
          errorStatus: null,
        });
        return false;
      }

      const data = validated.data;
      const mergedItems = isFirstPage
        ? data.items
        : [
            ...state.items,
            ...data.items.filter(
              (entry) => !state.items.some((existing) => existing.id === entry.id)
            ),
          ];

      emit({
        ...state,
        anchor: isFirstPage ? data.anchor : state.anchor,
        pagination: data.pagination,
        items: mergedItems,
        loading: false,
        loadingMore: false,
        error: null,
        errorStatus: null,
      });
      return true;
    } catch (error) {
      if (disposed || seq !== mySeq || state.roleId !== reqRoleId) {
        return false;
      }
      inFlight = null;
      if (isAbortError(error)) return false;
      const status = error instanceof ApiClientError ? error.status : null;
      // On 400/401/404 or page-1 errors, always clear old role/batch results
      const shouldClear =
        isFirstPage || status === 400 || status === 401 || status === 404;
      emit({
        ...state,
        items: shouldClear ? [] : state.items,
        anchor: shouldClear ? null : state.anchor,
        pagination: shouldClear ? null : state.pagination,
        loading: false,
        loadingMore: false,
        error: formatOperationLogsError(error),
        errorStatus: status,
      });
      return false;
    }
  };

  return {
    getState: () => state,
    setRole: async (nextRoleId, filters) => {
      if (disposed) return false;
      abortInFlight();
      emit(
        createInitialOperationLogsState(nextRoleId, {
          date: filters?.date ?? "",
          runId: filters?.runId ?? "",
          batchId: filters?.batchId ?? "",
          pageSize: state.pageSize,
        })
      );
      if (!nextRoleId) return false;
      return fetchTargetPage(1);
    },
    setFilters: async (filters) => {
      if (disposed) return false;
      abortInFlight();
      const nextDate =
        filters.date !== undefined ? filters.date.trim() : state.date;
      const nextRunId =
        filters.runId !== undefined ? filters.runId.trim() : state.runId;
      const nextBatchId =
        filters.batchId !== undefined ? filters.batchId.trim() : state.batchId;
      emit(
        createInitialOperationLogsState(state.roleId, {
          date: nextDate,
          runId: nextRunId,
          batchId: nextBatchId,
          pageSize: state.pageSize,
        })
      );
      if (!state.roleId) return false;
      return fetchTargetPage(1);
    },
    resetFilters: async () => {
      if (disposed) return false;
      abortInFlight();
      emit(
        createInitialOperationLogsState(state.roleId, {
          pageSize: state.pageSize,
        })
      );
      if (!state.roleId) return false;
      return fetchTargetPage(1);
    },
    refresh: async () => {
      if (disposed || !state.roleId) return false;
      return fetchTargetPage(1);
    },
    loadMore: async () => {
      if (disposed || !state.roleId || state.loading || state.loadingMore) {
        return false;
      }
      if (!state.pagination?.hasMore || state.anchor === null) {
        return false;
      }
      return fetchTargetPage(state.pagination.page + 1);
    },
    dispose: () => {
      disposed = true;
      abortInFlight();
      state = createInitialOperationLogsState(state.roleId, {
        pageSize: defaultPageSize,
      });
    },
  };
}

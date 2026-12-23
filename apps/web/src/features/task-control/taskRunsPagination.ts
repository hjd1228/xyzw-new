import {
  onShanghaiDate,
  TaskLogListSchema,
  TaskLogsQuerySchema,
  TaskRunListSchema,
  TaskRunsQuerySchema,
  type TaskLogEntry,
  type TaskRunSummary,
} from "@xyzw/contracts";
import type { z } from "zod";
import { ApiClientError } from "@/lib/api-client";
import { isAbortError } from "@/features/game/campPreview";

export type TaskRunsQuery = z.infer<typeof TaskRunsQuerySchema>;
export type TaskRunListResponse = z.infer<typeof TaskRunListSchema>;
export type TaskLogsQuery = z.infer<typeof TaskLogsQuerySchema>;
export type TaskLogListResponse = z.infer<typeof TaskLogListSchema>;
export type TaskListPagination = NonNullable<TaskRunListResponse["pagination"]>;
type TaskStatusFilter = "all" | TaskRunSummary["status"];

export function formatTaskQueryError(
  error: unknown,
  fallback: string
): string {
  if (error instanceof ApiClientError) {
    if (error.status === 400) return `参数校验失败（400）：${error.message}`;
    if (error.status === 401) return "登录状态已失效（401），请重新登录后再查看。";
    if (error.status === 404) return "目标角色或运行记录不可见（404），已清空旧结果。";
    if (error.status === 429) return "请求过于频繁（429），请稍后再试。";
    return error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

/* ==================== Paginated Task Runs ==================== */

export interface TaskRunsViewState {
  roleId: string;
  /** Empty string means all dates; YYYY-MM-DD filters by startedAt in Shanghai timezone. */
  date: string;
  status: TaskStatusFilter;
  pageSize: number;
  pagination: TaskListPagination | null;
  items: TaskRunSummary[];
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  errorStatus: number | null;
}

export function createInitialTaskRunsState(
  roleId = "",
  pageSize = 20
): TaskRunsViewState {
  return {
    roleId,
    date: "",
    status: "all",
    pageSize,
    pagination: null,
    items: [],
    loading: false,
    loadingMore: false,
    error: null,
    errorStatus: null,
  };
}

export function buildTaskRunsQuery(options: {
  roleId?: string;
  date?: string;
  status?: TaskStatusFilter;
  page: number;
  pageSize: number;
}): TaskRunsQuery {
  const raw: Record<string, string> = {
    page: String(options.page),
    pageSize: String(options.pageSize),
  };
  if (options.roleId?.trim()) raw.roleId = options.roleId.trim();
  if (options.date?.trim()) raw.date = options.date.trim();
  if (options.status && options.status !== "all") raw.status = options.status;
  return TaskRunsQuerySchema.parse(raw);
}

export interface TaskRunWsLogEntry extends TaskLogEntry {
  roleId?: string;
  position?: number;
}

export interface RunSelectionContext {
  runs: readonly TaskRunSummary[];
  statusFilter: TaskStatusFilter;
  selectedRunId: string | null;
  receiptRunIdFilter: string;
}

export function filterTaskRunsByStatus(
  runs: readonly TaskRunSummary[],
  statusFilter: TaskStatusFilter
): TaskRunSummary[] {
  if (statusFilter === "all") return [...runs];
  return runs.filter((run) => run.status === statusFilter);
}

/**
 * Resolves the active run strictly within the currently filtered run list (never falls back to
 * hidden runs outside the active filter) and keeps receipt runId filtering synchronized so stale
 * receipts or cross-role mixed requests can never be rendered or issued.
 */
export function resolveSyncedRunSelection(ctx: RunSelectionContext): {
  filteredRuns: TaskRunSummary[];
  selectedRun: TaskRunSummary | null;
  effectiveReceiptRunId: string;
} {
  const filteredRuns = filterTaskRunsByStatus(ctx.runs, ctx.statusFilter);
  const selectedRun =
    ctx.selectedRunId !== null
      ? (filteredRuns.find((run) => run.id === ctx.selectedRunId) ?? null)
      : null;
  const effectiveReceiptRunId =
    ctx.receiptRunIdFilter && selectedRun ? selectedRun.id : "";
  return { filteredRuns, selectedRun, effectiveReceiptRunId };
}

export function validateTaskRunsResponse(
  raw: unknown,
  expected: {
    roleId: string | null;
    date: string | null;
    status?: TaskRunSummary["status"];
    page: number;
    pageSize?: number;
    minTotal?: number | null;
    /** Explicit paginated requests MUST include pagination, roleId, and date metadata. */
    explicitPagination?: boolean;
  }
): { ok: true; data: TaskRunListResponse } | { ok: false; error: string } {
  const parsed = TaskRunListSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "任务运行列表响应不符合共享契约，已拒绝展示。" };
  }
  const data = parsed.data;
  const explicit = expected.explicitPagination ?? true;

  if (explicit) {
    if (!data.pagination) {
      return {
        ok: false,
        error: "显式分页任务运行列表响应缺少 pagination 元数据，已拒绝展示。",
      };
    }
    if (data.roleId === undefined || data.date === undefined) {
      return {
        ok: false,
        error: "显式分页任务运行列表响应缺少角色或日期身份元数据，已拒绝展示。",
      };
    }
  }

  if (data.roleId !== undefined && data.roleId !== expected.roleId) {
    return { ok: false, error: "任务运行列表角色筛选不匹配，已丢弃过期结果。" };
  }
  if (data.date !== undefined && data.date !== expected.date) {
    return { ok: false, error: "任务运行列表日期筛选不匹配，已丢弃过期结果。" };
  }
  if (data.status !== expected.status) {
    return { ok: false, error: "任务运行列表状态筛选不匹配，已丢弃过期结果。" };
  }
  if (data.pagination) {
    if (data.pagination.page !== expected.page) {
      return {
        ok: false,
        error: `任务运行列表页码不匹配（期望第 ${expected.page} 页，收到第 ${data.pagination.page} 页）。`,
      };
    }
    if (
      expected.pageSize !== undefined &&
      data.pagination.pageSize !== expected.pageSize
    ) {
      return {
        ok: false,
        error: `任务运行列表每页条数不匹配（期望 ${expected.pageSize} 条，收到 ${data.pagination.pageSize} 条），已拒绝合并。`,
      };
    }
    if (
      expected.page > 1 &&
      expected.minTotal !== undefined &&
      expected.minTotal !== null &&
      data.pagination.total < expected.minTotal
    ) {
      return {
        ok: false,
        error: `任务运行列表总条数异常回退（先前至少 ${expected.minTotal} 条，收到 ${data.pagination.total} 条），已拒绝合并。`,
      };
    }
  }

  for (const row of data.items) {
    if (expected.roleId !== null && row.roleId !== expected.roleId) {
      return {
        ok: false,
        error: "任务运行列表包含不匹配当前角色筛选的记录，已拒绝展示。",
      };
    }
    if (expected.date !== null && !onShanghaiDate(row.startedAt, expected.date)) {
      return {
        ok: false,
        error: "任务运行列表包含不匹配当前上海日期筛选的记录，已拒绝展示。",
      };
    }
  }
  return { ok: true, data };
}

export interface TaskRunsController {
  getState: () => TaskRunsViewState;
  setFilters: (filters: {
    roleId?: string;
    date?: string;
    status?: TaskStatusFilter;
  }) => Promise<boolean>;
  refresh: () => Promise<boolean>;
  loadMore: () => Promise<boolean>;
  dispose: () => void;
}

export function createTaskRunsController(options: {
  initialRoleId?: string;
  pageSize?: number;
  fetchPage: (query: TaskRunsQuery, signal: AbortSignal) => Promise<unknown>;
  onStateChange: (state: TaskRunsViewState) => void;
}): TaskRunsController {
  const defaultPageSize = options.pageSize ?? 20;
  let disposed = false;
  let seq = 0;
  let inFlight: AbortController | null = null;
  let state = createInitialTaskRunsState(
    options.initialRoleId ?? "",
    defaultPageSize
  );

  const emit = (next: TaskRunsViewState) => {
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
    if (disposed) return false;
    const isFirstPage = targetPage === 1;
    const reqRoleId = state.roleId.trim() || null;
    const reqDate = state.date.trim() || null;
    const reqMinTotal = isFirstPage ? null : (state.pagination?.total ?? null);

    if (!isFirstPage && !state.pagination?.hasMore) {
      return false;
    }

    let query: TaskRunsQuery;
    try {
      query = buildTaskRunsQuery({
        roleId: reqRoleId ?? undefined,
        date: reqDate ?? undefined,
        status: state.status,
        page: targetPage,
        pageSize: state.pageSize,
      });
    } catch (error) {
      emit({
        ...state,
        items: [],
        pagination: null,
        loading: false,
        loadingMore: false,
        error: formatTaskQueryError(error, "运行记录筛选参数无效。"),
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
      pagination: isFirstPage ? null : state.pagination,
      loading: isFirstPage,
      loadingMore: !isFirstPage,
      error: null,
      errorStatus: null,
    });

    try {
      const raw = await options.fetchPage(query, controller.signal);
      if (disposed || seq !== mySeq) return false;
      inFlight = null;

      const validated = validateTaskRunsResponse(raw, {
        roleId: reqRoleId,
        date: reqDate,
        status: query.status,
        page: targetPage,
        pageSize: state.pageSize,
        minTotal: reqMinTotal,
        explicitPagination: true,
      });
      if (!validated.ok) {
        emit({
          ...state,
          items: isFirstPage ? [] : state.items,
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
              (item) => !state.items.some((existing) => existing.id === item.id)
            ),
          ];

      emit({
        ...state,
        items: mergedItems,
        pagination: data.pagination ?? {
          page: targetPage,
          pageSize: state.pageSize,
          total: mergedItems.length,
          hasMore: false,
        },
        loading: false,
        loadingMore: false,
        error: null,
        errorStatus: null,
      });
      return true;
    } catch (error) {
      if (disposed || seq !== mySeq) return false;
      inFlight = null;
      if (isAbortError(error)) return false;
      const status = error instanceof ApiClientError ? error.status : null;
      const shouldClear =
        isFirstPage || status === 400 || status === 401 || status === 404;
      emit({
        ...state,
        items: shouldClear ? [] : state.items,
        pagination: shouldClear ? null : state.pagination,
        loading: false,
        loadingMore: false,
        error: formatTaskQueryError(error, "读取任务运行记录失败。"),
        errorStatus: status,
      });
      return false;
    }
  };

  return {
    getState: () => state,
    setFilters: async (filters) => {
      if (disposed) return false;
      abortInFlight();
      const nextRoleId =
        filters.roleId !== undefined ? filters.roleId.trim() : state.roleId;
      const nextDate =
        filters.date !== undefined ? filters.date.trim() : state.date;
      emit({
        ...createInitialTaskRunsState(nextRoleId, state.pageSize),
        date: nextDate,
        status: filters.status ?? state.status,
      });
      return fetchTargetPage(1);
    },
    refresh: async () => fetchTargetPage(1),
    loadMore: async () => {
      if (disposed || state.loading || state.loadingMore) return false;
      if (!state.pagination?.hasMore) return false;
      return fetchTargetPage(state.pagination.page + 1);
    },
    dispose: () => {
      disposed = true;
      abortInFlight();
      state = createInitialTaskRunsState(state.roleId, defaultPageSize);
    },
  };
}

/* ==================== Paginated Task Run Logs ==================== */

export interface TaskRunLogsViewState {
  runId: string | null;
  roleId: string;
  /** Empty string shows complete cross-midnight logs; YYYY-MM-DD filters by log createdAt. */
  date: string;
  pageSize: number;
  pagination: TaskListPagination | null;
  /** Persisted entries loaded via paginated HTTP requests in exact server order. */
  pagedItems: TaskLogEntry[];
  /** Real-time WS entries not yet present in `pagedItems`, ordered by server position. */
  liveItems: TaskRunWsLogEntry[];
  /** Combined view (`[...pagedItems, ...liveItems]`), deduplicated by log ID. */
  items: TaskLogEntry[];
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  errorStatus: number | null;
}

export function createInitialTaskRunLogsState(
  runId: string | null = null,
  roleId = "",
  pageSize = 50
): TaskRunLogsViewState {
  return {
    runId,
    roleId,
    date: "",
    pageSize,
    pagination: null,
    pagedItems: [],
    liveItems: [],
    items: [],
    loading: false,
    loadingMore: false,
    error: null,
    errorStatus: null,
  };
}

export function buildTaskLogsQuery(options: {
  roleId?: string;
  date?: string;
  page: number;
  pageSize: number;
}): TaskLogsQuery {
  const raw: Record<string, string> = {
    page: String(options.page),
    pageSize: String(options.pageSize),
  };
  if (options.roleId?.trim()) raw.roleId = options.roleId.trim();
  if (options.date?.trim()) raw.date = options.date.trim();
  return TaskLogsQuerySchema.parse(raw);
}

export function validateTaskLogsResponse(
  raw: unknown,
  expected: {
    runId: string;
    roleId: string | null;
    date: string | null;
    page: number;
    pageSize?: number;
    minTotal?: number | null;
    /** Explicit paginated requests MUST include pagination, runId, roleId, and date metadata. */
    explicitPagination?: boolean;
  }
): { ok: true; data: TaskLogListResponse } | { ok: false; error: string } {
  const parsed = TaskLogListSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "任务运行日志响应不符合共享契约，已拒绝展示。" };
  }
  const data = parsed.data;
  const explicit = expected.explicitPagination ?? true;

  if (explicit) {
    if (!data.pagination) {
      return {
        ok: false,
        error: "显式分页任务日志响应缺少 pagination 元数据，已拒绝展示。",
      };
    }
    if (
      data.runId === undefined ||
      data.roleId === undefined ||
      data.date === undefined
    ) {
      return {
        ok: false,
        error: "显式分页任务日志响应缺少批次、角色或日期身份元数据，已拒绝展示。",
      };
    }
  }

  if (data.runId !== undefined && data.runId !== expected.runId) {
    return { ok: false, error: "任务日志批次 ID 不匹配，已丢弃过期结果。" };
  }
  if (expected.roleId && data.roleId !== undefined && data.roleId !== expected.roleId) {
    return { ok: false, error: "任务日志角色 ID 不匹配，已丢弃过期结果。" };
  }
  if (data.date !== undefined && data.date !== expected.date) {
    return { ok: false, error: "任务日志日期筛选不匹配，已丢弃过期结果。" };
  }
  if (data.pagination) {
    if (data.pagination.page !== expected.page) {
      return {
        ok: false,
        error: `任务日志页码不匹配（期望第 ${expected.page} 页，收到第 ${data.pagination.page} 页）。`,
      };
    }
    if (
      expected.pageSize !== undefined &&
      data.pagination.pageSize !== expected.pageSize
    ) {
      return {
        ok: false,
        error: `任务日志每页条数不匹配（期望 ${expected.pageSize} 条，收到 ${data.pagination.pageSize} 条），已拒绝合并。`,
      };
    }
    if (
      expected.page > 1 &&
      expected.minTotal !== undefined &&
      expected.minTotal !== null &&
      data.pagination.total < expected.minTotal
    ) {
      return {
        ok: false,
        error: `任务日志总条数异常回退（先前至少 ${expected.minTotal} 条，收到 ${data.pagination.total} 条），已拒绝合并。`,
      };
    }
  }

  for (const row of data.items) {
    if (row.runId !== expected.runId) {
      return {
        ok: false,
        error: "任务日志明细包含来自其他运行批次的记录，已拒绝展示。",
      };
    }
    if (expected.date !== null && !onShanghaiDate(row.createdAt, expected.date)) {
      return {
        ok: false,
        error: "任务日志明细包含不匹配所选上海日期的记录，已拒绝展示。",
      };
    }
  }
  return { ok: true, data };
}

export function mergeTaskLogEntriesDedup(
  existing: readonly TaskLogEntry[],
  incoming: readonly TaskLogEntry[]
): TaskLogEntry[] {
  const seen = new Set(existing.map((e) => e.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

function insertLiveLogEntrySorted(
  existing: readonly TaskRunWsLogEntry[],
  incoming: TaskRunWsLogEntry
): TaskRunWsLogEntry[] {
  const next = [...existing, incoming];
  if (incoming.position === undefined) {
    return next;
  }
  // Keep positioned WS entries sorted by server position ascending; unpositioned entries remain after positioned ones.
  const indexed = next.map((entry, idx) => ({ entry, idx }));
  indexed.sort((a, b) => {
    const posA = a.entry.position;
    const posB = b.entry.position;
    if (posA !== undefined && posB !== undefined) {
      return posA !== posB ? posA - posB : a.idx - b.idx;
    }
    if (posA !== undefined) return -1;
    if (posB !== undefined) return 1;
    return a.idx - b.idx;
  });
  return indexed.map((item) => item.entry);
}

function pruneLiveLogEntries(
  pagedItems: readonly TaskLogEntry[],
  liveItems: readonly TaskRunWsLogEntry[]
): TaskRunWsLogEntry[] {
  if (liveItems.length === 0) return [];
  const pagedIds = new Set(pagedItems.map((entry) => entry.id));
  return liveItems.filter((entry) => !pagedIds.has(entry.id));
}

export interface TaskRunLogsController {
  getState: () => TaskRunLogsViewState;
  setTarget: (
    runId: string | null,
    roleId?: string,
    date?: string
  ) => Promise<boolean>;
  setDate: (date: string) => Promise<boolean>;
  clearDate: () => Promise<boolean>;
  refresh: () => Promise<boolean>;
  loadMore: () => Promise<boolean>;
  appendWsEntry: (entry: TaskRunWsLogEntry) => void;
  dispose: () => void;
}

export function createTaskRunLogsController(options: {
  pageSize?: number;
  fetchPage: (
    runId: string,
    query: TaskLogsQuery,
    signal: AbortSignal
  ) => Promise<unknown>;
  onStateChange: (state: TaskRunLogsViewState) => void;
}): TaskRunLogsController {
  const defaultPageSize = options.pageSize ?? 50;
  let disposed = false;
  let seq = 0;
  let inFlight: AbortController | null = null;
  let state = createInitialTaskRunLogsState(null, "", defaultPageSize);

  const emit = (next: TaskRunLogsViewState) => {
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
    if (disposed || !state.runId) return false;
    const isFirstPage = targetPage === 1;
    const reqRunId = state.runId;
    const reqRoleId = state.roleId.trim() || null;
    const reqDate = state.date.trim() || null;
    const reqMinTotal = isFirstPage ? null : (state.pagination?.total ?? null);

    if (!isFirstPage && !state.pagination?.hasMore) {
      return false;
    }

    let query: TaskLogsQuery;
    try {
      query = buildTaskLogsQuery({
        roleId: reqRoleId ?? undefined,
        date: reqDate ?? undefined,
        page: targetPage,
        pageSize: state.pageSize,
      });
    } catch (error) {
      emit({
        ...state,
        pagedItems: [],
        liveItems: [],
        items: [],
        pagination: null,
        loading: false,
        loadingMore: false,
        error: formatTaskQueryError(error, "日志筛选参数无效。"),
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
      pagedItems: isFirstPage ? [] : state.pagedItems,
      liveItems: isFirstPage ? [] : state.liveItems,
      items: isFirstPage ? [] : state.items,
      pagination: isFirstPage ? null : state.pagination,
      loading: isFirstPage,
      loadingMore: !isFirstPage,
      error: null,
      errorStatus: null,
    });

    try {
      const raw = await options.fetchPage(reqRunId, query, controller.signal);
      if (disposed || seq !== mySeq || state.runId !== reqRunId) return false;
      inFlight = null;

      const validated = validateTaskLogsResponse(raw, {
        runId: reqRunId,
        roleId: reqRoleId,
        date: reqDate,
        page: targetPage,
        pageSize: state.pageSize,
        minTotal: reqMinTotal,
        explicitPagination: true,
      });
      if (!validated.ok) {
        emit({
          ...state,
          pagedItems: isFirstPage ? [] : state.pagedItems,
          liveItems: isFirstPage ? [] : state.liveItems,
          items: isFirstPage ? [] : state.items,
          pagination: isFirstPage ? null : state.pagination,
          loading: false,
          loadingMore: false,
          error: validated.error,
          errorStatus: null,
        });
        return false;
      }

      const data = validated.data;
      const nextPagedItems = isFirstPage
        ? data.items
        : mergeTaskLogEntriesDedup(state.pagedItems, data.items);
      const nextLiveItems = pruneLiveLogEntries(nextPagedItems, state.liveItems);
      const mergedItems: TaskLogEntry[] = [...nextPagedItems, ...nextLiveItems];

      emit({
        ...state,
        pagedItems: nextPagedItems,
        liveItems: nextLiveItems,
        items: mergedItems,
        pagination: data.pagination ?? {
          page: targetPage,
          pageSize: state.pageSize,
          total: nextPagedItems.length,
          hasMore: false,
        },
        loading: false,
        loadingMore: false,
        error: null,
        errorStatus: null,
      });
      return true;
    } catch (error) {
      if (disposed || seq !== mySeq || state.runId !== reqRunId) return false;
      inFlight = null;
      if (isAbortError(error)) return false;
      const status = error instanceof ApiClientError ? error.status : null;
      const shouldClear =
        isFirstPage || status === 400 || status === 401 || status === 404;
      emit({
        ...state,
        pagedItems: shouldClear ? [] : state.pagedItems,
        liveItems: shouldClear ? [] : state.liveItems,
        items: shouldClear ? [] : state.items,
        pagination: shouldClear ? null : state.pagination,
        loading: false,
        loadingMore: false,
        error: formatTaskQueryError(error, "读取任务日志明细失败。"),
        errorStatus: status,
      });
      return false;
    }
  };

  return {
    getState: () => state,
    setTarget: async (runId, roleId = "", date = "") => {
      if (disposed) return false;
      abortInFlight();
      emit({
        ...createInitialTaskRunLogsState(runId, roleId.trim(), state.pageSize),
        date: date.trim(),
      });
      if (!runId) return false;
      return fetchTargetPage(1);
    },
    setDate: async (date) => {
      if (disposed) return false;
      abortInFlight();
      emit({
        ...createInitialTaskRunLogsState(
          state.runId,
          state.roleId,
          state.pageSize
        ),
        date: date.trim(),
      });
      if (!state.runId) return false;
      return fetchTargetPage(1);
    },
    clearDate: async () => {
      if (disposed) return false;
      abortInFlight();
      emit({
        ...createInitialTaskRunLogsState(
          state.runId,
          state.roleId,
          state.pageSize
        ),
        date: "",
      });
      if (!state.runId) return false;
      return fetchTargetPage(1);
    },
    refresh: async () => {
      if (disposed || !state.runId) return false;
      return fetchTargetPage(1);
    },
    loadMore: async () => {
      if (disposed || !state.runId || state.loading || state.loadingMore) {
        return false;
      }
      if (!state.pagination?.hasMore) return false;
      return fetchTargetPage(state.pagination.page + 1);
    },
    appendWsEntry: (entry) => {
      if (disposed || !state.runId || entry.runId !== state.runId) return;
      if (state.roleId && entry.roleId && entry.roleId !== state.roleId) return;
      // Only append directly into view when user isn't filtering to a specific date
      if (state.date) return;
      if (
        state.pagedItems.some((existing) => existing.id === entry.id) ||
        state.liveItems.some((existing) => existing.id === entry.id)
      ) {
        return;
      }
      const nextLiveItems = insertLiveLogEntrySorted(state.liveItems, entry);
      emit({
        ...state,
        liveItems: nextLiveItems,
        items: [...state.pagedItems, ...nextLiveItems],
      });
    },
    dispose: () => {
      disposed = true;
      abortInFlight();
      state = createInitialTaskRunLogsState(null, "", defaultPageSize);
    },
  };
}

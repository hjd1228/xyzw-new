import {
  ResourceLogsQuerySchema,
  ResourceLogsSchema,
  type ResourceKey,
  type ResourceLogsQuery,
} from "@xyzw/contracts";
import type { z } from "zod";
import { ApiClientError } from "@/lib/api-client";
import { isAbortError } from "./campPreview";

export type ResourceLogsResponse = z.infer<typeof ResourceLogsSchema>;
export type ResourceLogEntry = ResourceLogsResponse["items"][number];
export type ResourceLogsPagination = ResourceLogsResponse["pagination"];
export { ResourceLogsQuerySchema, ResourceLogsSchema };
export type { ResourceKey, ResourceLogsQuery };

export const RESOURCE_LOGS_DISCLAIMER =
  "库存变动仅表示相邻有效采样之间的余额增减（按首次有效基准计算累计，差额可能跨日），不归因于单次任务收益或消耗；查看历史与翻页仅查站内记录，不连接游戏服。";

export interface ResourceLogSampleGroup {
  /** Unique React/render key; legacy null-sampleId rows NEVER merge with neighbors. */
  groupKey: string;
  sampleId: string | null;
  createdAt: string;
  rows: ResourceLogEntry[];
}

/**
 * Groups consecutive resource log rows that share the SAME non-null `sampleId`.
 * Legacy rows (`sampleId === null`) are NEVER merged even if timestamps match.
 */
export function groupResourceLogRows(
  items: readonly ResourceLogEntry[]
): ResourceLogSampleGroup[] {
  const groups: ResourceLogSampleGroup[] = [];
  for (const row of items) {
    const prev = groups[groups.length - 1];
    if (row.sampleId !== null && prev && prev.sampleId === row.sampleId) {
      prev.rows.push(row);
    } else {
      groups.push({
        groupKey:
          row.sampleId !== null
            ? `sample-${row.sampleId}-${row.id}`
            : `legacy-${row.id}`,
        sampleId: row.sampleId,
        createdAt: row.createdAt,
        rows: [row],
      });
    }
  }
  return groups;
}

export function buildResourceLogsQuery(options: {
  date?: string;
  key?: ResourceKey | "";
  page: number;
  pageSize: number;
  anchor: number | null;
}): ResourceLogsQuery {
  const raw: Record<string, string> = {
    page: String(options.page),
    pageSize: String(options.pageSize),
  };
  const trimmedDate = options.date?.trim();
  if (trimmedDate) {
    raw.date = trimmedDate;
  }
  if (options.key) {
    raw.key = options.key;
  }
  // Page 1 must never send anchor; subsequent pages reuse page 1 anchor.
  if (options.page > 1 && options.anchor !== null) {
    raw.anchor = String(options.anchor);
  }
  return ResourceLogsQuerySchema.parse(raw);
}

export function validateResourceLogsResponse(
  raw: unknown,
  expected: {
    roleId: string;
    date: string | null;
    key: ResourceKey | null;
    page: number;
    pageSize?: number;
    anchor: number | null;
    total?: number | null;
  }
): { ok: true; data: ResourceLogsResponse } | { ok: false; error: string } {
  const parsed = ResourceLogsSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "资源变动日志响应不符合共享契约，已拒绝展示。",
    };
  }
  const data = parsed.data;
  if (data.roleId !== expected.roleId) {
    return {
      ok: false,
      error: "资源变动日志角色 ID 与当前角色不匹配，已丢弃。",
    };
  }
  if (data.date !== expected.date) {
    return {
      ok: false,
      error: "资源变动日志日期筛选与请求不一致，已丢弃。",
    };
  }
  if (data.key !== expected.key) {
    return {
      ok: false,
      error: "资源变动日志物品筛选与请求不一致，已丢弃。",
    };
  }
  if (data.pagination.page !== expected.page) {
    return {
      ok: false,
      error: `资源变动日志页码不匹配（期望第 ${expected.page} 页，收到第 ${data.pagination.page} 页）。`,
    };
  }
  if (
    expected.pageSize !== undefined &&
    data.pagination.pageSize !== expected.pageSize
  ) {
    return {
      ok: false,
      error: `资源变动日志每页条数不匹配（期望 ${expected.pageSize} 条，收到 ${data.pagination.pageSize} 条），已拒绝合并。`,
    };
  }
  if (expected.page > 1 && expected.anchor !== null && data.anchor !== expected.anchor) {
    return {
      ok: false,
      error: "资源变动日志分页锚点不一致，已丢弃过期翻页结果。",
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
      error: `资源变动日志同锚点总条数不一致（期望 ${expected.total} 条，收到 ${data.pagination.total} 条），已拒绝合并。`,
    };
  }
  return { ok: true, data };
}

export function formatResourceLogsError(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.status === 400) return `参数错误（400）：${error.message}`;
    if (error.status === 401) return "登录已失效（401），请重新登录后再查看。";
    if (error.status === 404) return "目标角色不可见或不存在（404），已清空旧记录。";
    if (error.status === 429) return "请求过于频繁（429），请稍后再试。";
    return error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return "读取资源变动日志失败。";
}

export interface ResourceLogsViewState {
  roleId: string;
  date: string;
  key: ResourceKey | "";
  pageSize: number;
  anchor: number | null;
  pagination: ResourceLogsPagination | null;
  items: ResourceLogEntry[];
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  errorStatus: number | null;
}

export function createInitialResourceLogsState(
  roleId: string,
  pageSize = 20
): ResourceLogsViewState {
  return {
    roleId,
    date: "",
    key: "",
    pageSize,
    anchor: null,
    pagination: null,
    items: [],
    loading: false,
    loadingMore: false,
    error: null,
    errorStatus: null,
  };
}

export interface ResourceLogsController {
  getState: () => ResourceLogsViewState;
  setRole: (roleId: string) => Promise<boolean>;
  setFilters: (filters: { date?: string; key?: ResourceKey | "" }) => Promise<boolean>;
  resetFilters: () => Promise<boolean>;
  refresh: () => Promise<boolean>;
  loadMore: () => Promise<boolean>;
  dispose: () => void;
}

export function createResourceLogsController(options: {
  initialRoleId: string;
  pageSize?: number;
  fetchPage: (
    roleId: string,
    query: ResourceLogsQuery,
    signal: AbortSignal
  ) => Promise<unknown>;
  onStateChange: (state: ResourceLogsViewState) => void;
}): ResourceLogsController {
  const defaultPageSize = options.pageSize ?? 20;
  let disposed = false;
  let seq = 0;
  let inFlight: AbortController | null = null;
  let state: ResourceLogsViewState = createInitialResourceLogsState(
    options.initialRoleId,
    defaultPageSize
  );

  const emit = (next: ResourceLogsViewState) => {
    state = next;
    if (!disposed) {
      options.onStateChange(next);
    }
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
    const reqKey = state.key || null;
    const reqAnchor = isFirstPage ? null : state.anchor;
    const reqTotal = isFirstPage ? null : (state.pagination?.total ?? null);

    if (!isFirstPage && (reqAnchor === null || !state.pagination?.hasMore)) {
      return false;
    }

    let query: ResourceLogsQuery;
    try {
      query = buildResourceLogsQuery({
        date: reqDate ?? undefined,
        key: reqKey ?? "",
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
        error: formatResourceLogsError(error),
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

      const validated = validateResourceLogsResponse(raw, {
        roleId: reqRoleId,
        date: reqDate,
        key: reqKey,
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
              (row) => !state.items.some((existing) => existing.id === row.id)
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
      if (isAbortError(error)) {
        return false;
      }
      const status = error instanceof ApiClientError ? error.status : null;
      const shouldClear =
        isFirstPage || status === 400 || status === 401 || status === 404;
      emit({
        ...state,
        items: shouldClear ? [] : state.items,
        anchor: shouldClear ? null : state.anchor,
        pagination: shouldClear ? null : state.pagination,
        loading: false,
        loadingMore: false,
        error: formatResourceLogsError(error),
        errorStatus: status,
      });
      return false;
    }
  };

  const setRole = async (nextRoleId: string): Promise<boolean> => {
    if (disposed) return false;
    abortInFlight();
    emit(createInitialResourceLogsState(nextRoleId, defaultPageSize));
    if (!nextRoleId) return false;
    return fetchTargetPage(1);
  };

  const setFilters = async (filters: {
    date?: string;
    key?: ResourceKey | "";
  }): Promise<boolean> => {
    if (disposed) return false;
    abortInFlight();
    const nextDate =
      filters.date !== undefined ? filters.date.trim() : state.date;
    const nextKey = filters.key !== undefined ? filters.key : state.key;
    emit({
      ...createInitialResourceLogsState(state.roleId, state.pageSize),
      date: nextDate,
      key: nextKey,
    });
    if (!state.roleId) return false;
    return fetchTargetPage(1);
  };

  const resetFilters = async (): Promise<boolean> =>
    setFilters({ date: "", key: "" });

  const refresh = async (): Promise<boolean> => {
    if (disposed || !state.roleId) return false;
    return fetchTargetPage(1);
  };

  const loadMore = async (): Promise<boolean> => {
    if (disposed || !state.roleId || state.loading || state.loadingMore) {
      return false;
    }
    if (!state.pagination?.hasMore || state.anchor === null) {
      return false;
    }
    return fetchTargetPage(state.pagination.page + 1);
  };

  const dispose = () => {
    disposed = true;
    abortInFlight();
    state = createInitialResourceLogsState(state.roleId, defaultPageSize);
  };

  return {
    getState: () => state,
    setRole,
    setFilters,
    resetFilters,
    refresh,
    loadMore,
    dispose,
  };
}

import type { QueryClient } from "@tanstack/react-query";
import type {
  BatchImportRolesResponse,
  BinListSchema,
  RoleSummary,
} from "@xyzw/contracts";
import type { z } from "zod";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import { fetchBinFilesList, fetchRolesList } from "@/features/tokens/api";
import {
  formatWxImportFeedback,
  resolveImportedRolesBinSummary,
  resolveWxImportFeedbackTone,
  type WxImportFeedbackOptions,
} from "@/features/tokens/binDisplay";

export type BinListData = z.infer<typeof BinListSchema>;

export interface PostImportRefreshSuccess {
  ok: true;
  roles: { items: RoleSummary[] };
  bins: BinListData;
}

export interface PostImportRefreshFailure {
  ok: false;
  rolesFailed: boolean;
  binsFailed: boolean;
  errorMessage: string;
}

export type PostImportRefreshResult =
  | PostImportRefreshSuccess
  | PostImportRefreshFailure;

function describeRefreshError(err: unknown): string {
  if (err instanceof ApiClientError) {
    return err.status > 0 && !err.message.includes(String(err.status))
      ? `${err.message}（HTTP ${err.status}）`
      : err.message;
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message.trim();
  }
  return "列表同步异常";
}

async function refetchExactQuery<T>(
  queryClient: QueryClient,
  queryKey: readonly unknown[],
  fallbackQueryFn: () => Promise<T>
): Promise<T> {
  const existing = queryClient.getQueryCache().find({
    queryKey,
    exact: true,
  });

  if (
    existing &&
    existing.options.queryFn &&
    !existing.isDisabled() &&
    !existing.isStatic()
  ) {
    // Pass { throwOnError: true } so TanStack Query surfaces 5xx / network errors
    // instead of silently swallowing them and leaving callers reading stale cache.
    await queryClient.refetchQueries(
      { queryKey, exact: true },
      { throwOnError: true }
    );
    const state = queryClient.getQueryState<T>(queryKey);
    if (!state || state.fetchStatus === "paused") {
      throw new Error("网络暂不可用，未能刷新最新列表");
    }
    if (state.status !== "success" || state.data === undefined) {
      throw state.error ?? new Error("列表刷新未返回最新数据");
    }
    return state.data;
  }

  return queryClient.fetchQuery<T>({
    queryKey,
    queryFn: fallbackQueryFn,
    retry: false,
    staleTime: 0,
  });
}

/**
 * Refresh both `/api/v1/roles` and `/api/v1/bins` after an import succeeds.
 * Explicitly throws on error for each query and inspects both outcomes so a 502
 * on either endpoint is never masked by cached data.
 */
export async function refreshRolesAndBins(
  queryClient: QueryClient
): Promise<PostImportRefreshResult> {
  const [rolesOutcome, binsOutcome] = await Promise.allSettled([
    refetchExactQuery(queryClient, queryKeys.roles, () => fetchRolesList()),
    refetchExactQuery(queryClient, queryKeys.bins, () => fetchBinFilesList()),
  ]);

  const rolesFailed = rolesOutcome.status === "rejected";
  const binsFailed = binsOutcome.status === "rejected";

  if (rolesFailed || binsFailed) {
    const rolesErr = rolesFailed
      ? describeRefreshError(rolesOutcome.reason)
      : "";
    const binsErr = binsFailed ? describeRefreshError(binsOutcome.reason) : "";
    let errorMessage: string;
    if (rolesFailed && binsFailed) {
      errorMessage =
        rolesErr === binsErr
          ? `角色与 BIN 列表刷新失败：${rolesErr}`
          : `角色列表刷新失败（${rolesErr}），BIN 列表刷新失败（${binsErr}）`;
    } else if (rolesFailed) {
      errorMessage = `角色列表刷新失败：${rolesErr}`;
    } else {
      errorMessage = `BIN 列表刷新失败：${binsErr}`;
    }
    return {
      ok: false,
      rolesFailed,
      binsFailed,
      errorMessage,
    };
  }

  void queryClient.invalidateQueries({ queryKey: queryKeys.roleOrder });
  void queryClient.invalidateQueries({ queryKey: ["game"] });
  for (const role of rolesOutcome.value.items) {
    void queryClient.invalidateQueries({
      queryKey: queryKeys.roleAutomation(role.id),
    });
  }

  return {
    ok: true,
    roles: rolesOutcome.value,
    bins: binsOutcome.value,
  };
}

/**
 * Build post-import feedback options strictly from fresh refresh output.
 * When refresh fails, omits `binSummary` so stale cache is never used to infer
 * BIN association or H5 launch readiness.
 */
export function buildImportFeedbackOptions(params: {
  source: "wx_scan" | "bin_import";
  result: BatchImportRolesResponse;
  refresh: PostImportRefreshResult;
}): WxImportFeedbackOptions {
  const { source, result, refresh } = params;
  if (!refresh.ok) {
    return {
      source,
      refreshFailed: true,
      refreshError: refresh.errorMessage,
    };
  }

  return {
    source,
    binSummary:
      source === "wx_scan"
        ? resolveImportedRolesBinSummary({
            result,
            bins: refresh.bins,
          })
        : undefined,
  };
}

export async function runWxScanImportAndRefresh(params: {
  queryClient: QueryClient;
  scanId: string;
  payload: { ids: string[]; template: string };
}): Promise<{
  response: BatchImportRolesResponse;
  feedbackOptions: WxImportFeedbackOptions;
}> {
  const { queryClient, scanId, payload } = params;
  const response = await apiFetch<BatchImportRolesResponse>(
    `/api/v1/wechat-proxy/${encodeURIComponent(scanId)}/import`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
  const refresh = await refreshRolesAndBins(queryClient);
  const feedbackOptions = buildImportFeedbackOptions({
    source: "wx_scan",
    result: response,
    refresh,
  });
  return { response, feedbackOptions };
}

export interface PostImportFeedbackBanner {
  tone: "info" | "ok" | "warn" | "danger";
  message: string;
  actionLabel: string;
  actionDisabled?: boolean;
  onAction: () => void;
}

/**
 * Create the feedback banner model for TokensPage after a WeChat scan or BIN import.
 * Clicking "立即刷新" retries ONLY `/api/v1/roles` and `/api/v1/bins` and never
 * re-submits the import endpoint.
 */
export function createPostImportFeedbackBanner(params: {
  queryClient: QueryClient;
  result: BatchImportRolesResponse;
  options?: WxImportFeedbackOptions;
  onOpenBins: () => void;
  onUpdateBanner: (banner: PostImportFeedbackBanner) => void;
}): PostImportFeedbackBanner {
  const { queryClient, result, options, onOpenBins, onUpdateBanner } = params;
  const source = options?.source ?? "wx_scan";

  const makeBanner = (
    currentOptions: WxImportFeedbackOptions | undefined,
    retrying = false
  ): PostImportFeedbackBanner => {
    const tone = resolveWxImportFeedbackTone(currentOptions);
    const message = formatWxImportFeedback(result, currentOptions);
    if (currentOptions?.refreshFailed) {
      return {
        tone,
        message,
        actionLabel: retrying ? "刷新中..." : "立即刷新",
        actionDisabled: retrying,
        onAction: () => {
          if (retrying) return;
          onUpdateBanner(makeBanner(currentOptions, true));
          void refreshRolesAndBins(queryClient).then((refresh) => {
            const nextOptions = buildImportFeedbackOptions({
              source,
              result,
              refresh,
            });
            onUpdateBanner(makeBanner(nextOptions, false));
          });
        },
      };
    }

    return {
      tone,
      message,
      actionLabel: "查看 BIN 仓库",
      actionDisabled: false,
      onAction: onOpenBins,
    };
  };

  return makeBanner(options, false);
}

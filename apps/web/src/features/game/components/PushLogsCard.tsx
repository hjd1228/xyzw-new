import { useEffect, useRef, useState } from "react";
import {
  ArrowDownUp,
  Download,
  FileText,
  RefreshCw,
  Search,
} from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { fetchPushLogs } from "@/features/game/api";
import {
  PUSH_LOG_CATEGORY_META,
  PUSH_LOG_CATEGORY_OPTIONS,
  PUSH_TERMINAL_RUN_STATUS_LABELS,
  buildPushLogsCsvFilename,
  canExportPushLogsCsv,
  createPushLogsController,
  defaultPushLogsFilter,
  downloadPushLogsCsv,
  formatPushLogStage,
  resolvePushLogsViewState,
  type PushLogsCategoryFilter,
  type PushLogsController,
  type PushLogsRunSnapshot,
  type PushLogsState,
} from "@/features/game/pushSpecial";

interface PushLogsCardProps {
  roleId: string;
  roleName?: string;
  compact?: boolean;
  refreshToken?: number;
  runSnapshot?: PushLogsRunSnapshot | null;
}

const LOG_LEVEL_TONE: Record<
  "info" | "warn" | "error",
  "neutral" | "warn" | "danger"
> = {
  info: "neutral",
  warn: "warn",
  error: "danger",
};

function formatLogTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
}

export function PushLogsCard({
  roleId,
  roleName,
  compact = false,
  refreshToken,
  runSnapshot = null,
}: PushLogsCardProps) {
  const [state, setState] = useState<PushLogsState>({
    roleId,
    filter: defaultPushLogsFilter(),
    committedFilter: defaultPushLogsFilter(),
    filterDirty: false,
    loading: true,
    data: null,
    error: null,
    pendingRunUpdate: null,
  });

  const controllerRef = useRef<PushLogsController | null>(null);
  const lastRefreshTokenRef = useRef<number | undefined>(refreshToken);
  const runRoleId = runSnapshot?.roleId ?? null;
  const runRunning = runSnapshot?.running ?? null;
  const runId = runSnapshot?.runId ?? null;
  const runStatus = runSnapshot?.status ?? null;
  const runFinishedAt = runSnapshot?.finishedAt ?? null;
  const runLastLogId = runSnapshot?.lastLogId ?? null;

  useEffect(() => {
    const ctrl = createPushLogsController({
      initialRoleId: roleId,
      fetchLogs: fetchPushLogs,
      onStateChange: setState,
    });
    controllerRef.current = ctrl;
    void ctrl.load();
    return () => {
      ctrl.dispose();
      if (controllerRef.current === ctrl) {
        controllerRef.current = null;
      }
    };
  }, [roleId]);

  useEffect(() => {
    const ctrl = controllerRef.current;
    if (!ctrl || !runRoleId || runRunning === null) return;
    void ctrl.syncRunSnapshot({
      roleId: runRoleId,
      running: runRunning,
      runId,
      status: runStatus,
      finishedAt: runFinishedAt,
      lastLogId: runLastLogId,
    });
  }, [
    roleId,
    runRoleId,
    runRunning,
    runId,
    runStatus,
    runFinishedAt,
    runLastLogId,
  ]);

  useEffect(() => {
    if (
      refreshToken !== undefined &&
      refreshToken !== lastRefreshTokenRef.current
    ) {
      lastRefreshTokenRef.current = refreshToken;
      void controllerRef.current?.syncExternalRefresh();
    }
  }, [refreshToken]);

  const exportable = canExportPushLogsCsv(state);
  const viewState = resolvePushLogsViewState(state);
  const data = state.data;
  const items = data?.items ?? [];
  const hasFilterApplied =
    state.filter.category !== "all" ||
    state.filter.detail ||
    state.filter.keyword.trim() !== "" ||
    state.filter.runId.trim() !== "" ||
    state.filter.order !== "desc";

  const handleExport = () => {
    if (!exportable || !data?.csv) return;
    const filename = buildPushLogsCsvFilename(roleName, roleId);
    downloadPushLogsCsv(data.csv, filename);
  };

  return (
    <div className="min-w-0 max-w-full space-y-3 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <FileText className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
            <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
              推图分类日志与导出
            </span>
            {viewState === "error" ? (
              <Badge tone="danger">查询失败</Badge>
            ) : viewState === "loading" ? (
              <Badge tone="neutral">查询中...</Badge>
            ) : data ? (
              <Badge tone="neutral" className="font-mono tabular-nums">
                {items.length} 条
              </Badge>
            ) : null}
            {viewState !== "error" && data?.runId && (
              <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                运行 #{data.runId.slice(0, 8)}
              </span>
            )}
          </div>
          <p className="text-[11px] leading-[16px] text-[var(--ink-secondary)]">
            仅查询站内本地日志，不连接游戏服。导出 CSV 直接使用当前筛选结果（与列表逐行一致，无需额外请求）。
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!exportable}
            onClick={handleExport}
          >
            <Download className="h-3.5 w-3.5" />
            导出 CSV
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={state.loading}
            onClick={() =>
              void (state.filterDirty
                ? controllerRef.current?.refreshCommitted()
                : controllerRef.current?.load())
            }
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${state.loading ? "animate-spin" : ""}`}
            />
            刷新
          </Button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <form
        className="space-y-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          void controllerRef.current?.load();
        }}
      >
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="min-w-0 space-y-1">
            <span className="block text-[11px] text-[var(--ink-muted)]">
              日志类别
            </span>
            <select
              aria-label="推图日志类别"
              value={state.filter.category}
              onChange={(e) => {
                const nextCategory = e.target.value as PushLogsCategoryFilter;
                controllerRef.current?.updateFilter(
                  (prev) => ({ ...prev, category: nextCategory }),
                  { autoLoad: true }
                );
              }}
              className="h-8 w-full rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 text-[12px] text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
            >
              {PUSH_LOG_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="min-w-0 space-y-1">
            <span className="block text-[11px] text-[var(--ink-muted)]">
              关键词（匹配内容/类别/时间/关卡，最多 100 字）
            </span>
            <Input
              type="text"
              autoComplete="off"
              spellCheck={false}
              aria-label="推图日志关键词"
              placeholder="如：290、华佗、卡槽"
              value={state.filter.keyword}
              onChange={(e) => {
                const nextKeyword = e.target.value;
                controllerRef.current?.updateFilter((prev) => ({
                  ...prev,
                  keyword: nextKeyword,
                }));
              }}
              className="h-8 text-xs"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] text-[var(--ink-primary)]">
              <input
                type="checkbox"
                aria-label="包含协议明细"
                checked={
                  state.filter.category === "detail" || state.filter.detail
                }
                disabled={state.filter.category === "detail"}
                onChange={(e) => {
                  const nextDetail = e.target.checked;
                  controllerRef.current?.updateFilter(
                    (prev) => ({ ...prev, detail: nextDetail }),
                    { autoLoad: true }
                  );
                }}
                className="h-3.5 w-3.5 rounded accent-[var(--accent-primary)]"
              />
              <span>包含协议明细</span>
            </label>

            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() =>
                controllerRef.current?.updateFilter(
                  (prev) => ({
                    ...prev,
                    order: prev.order === "desc" ? "asc" : "desc",
                  }),
                  { autoLoad: true }
                )
              }
            >
              <ArrowDownUp className="h-3.5 w-3.5" />
              {state.filter.order === "desc" ? "最新优先" : "最早优先"}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button type="submit" size="sm" disabled={state.loading}>
              <Search className="h-3.5 w-3.5" />
              筛选
            </Button>
            {hasFilterApplied && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={state.loading}
                onClick={() =>
                  controllerRef.current?.updateFilter(
                    () => defaultPushLogsFilter(),
                    { autoLoad: true }
                  )
                }
              >
                重置筛选
              </Button>
            )}
          </div>
        </div>

        <label className="block min-w-0 space-y-1">
          <span className="block text-[10px] text-[var(--ink-muted)]">
            指定推图运行 ID（可选 UUID，留空默认查询最近一次推图）
          </span>
          <Input
            type="text"
            autoComplete="off"
            spellCheck={false}
            aria-label="指定推图运行 ID"
            placeholder="留空查最近一次推图"
            value={state.filter.runId}
            onChange={(e) => {
              const nextRunId = e.target.value;
              controllerRef.current?.updateFilter((prev) => ({
                ...prev,
                runId: nextRunId,
              }));
            }}
            className="h-7 font-mono text-[11px]"
          />
        </label>
      </form>

      {state.pendingRunUpdate && !state.loading && (
        <Alert tone="info">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              本次推图已结束（
              {PUSH_TERMINAL_RUN_STATUS_LABELS[state.pendingRunUpdate.status]}
              ，运行 #{state.pendingRunUpdate.runId.slice(0, 8)}
              ），本地日志已更新。已保留当前未提交的筛选草稿，未自动提交。
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => void controllerRef.current?.refreshCommitted()}
            >
              按原条件更新
            </Button>
          </div>
        </Alert>
      )}

      {state.filterDirty && !state.loading && !state.error && (
        <p className="text-[11px] text-[var(--ink-muted)]">
          筛选条件已变更，点击「筛选」更新列表后方可导出对应 CSV。
        </p>
      )}

      {viewState !== "error" && data?.truncated && (
        <Alert tone="info">
          当前仅对最近 100 条推图相关记录进行筛选与导出，更早的日志未包含在内。
        </Alert>
      )}

      {/* Logs List / Error State */}
      {viewState === "error" ? (
        <Alert tone="danger" title="推图日志查询失败">
          <div className="space-y-2">
            <p>{state.error ?? "推图日志加载失败，请重试。"}</p>
            <p className="text-[11px] opacity-90">
              已保留当前筛选条件并禁用 CSV 导出，可核对条件后重试，或重置筛选查询最近一次推图。
            </p>
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={state.loading}
                onClick={() => void controllerRef.current?.load()}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                重试查询
              </Button>
              {hasFilterApplied && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={state.loading}
                  onClick={() =>
                    controllerRef.current?.updateFilter(
                      () => defaultPushLogsFilter(),
                      { autoLoad: true }
                    )
                  }
                >
                  重置筛选
                </Button>
              )}
            </div>
          </div>
        </Alert>
      ) : (
        <div className="overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)]">
          <div
            className={`${compact ? "max-h-56" : "max-h-72"} divide-y divide-[var(--border-subtle)] overflow-y-auto text-[12px]`}
          >
            {viewState === "loading" ? (
              <div className="p-5 text-center text-[var(--ink-muted)]">
                正在查询推图日志...
              </div>
            ) : viewState === "pending_filter" ? (
              <div className="p-5 text-center text-[var(--ink-secondary)]">
                筛选条件已变更，请点击「筛选」重新查询推图日志。
              </div>
            ) : viewState === "empty_no_runs" ? (
              <div className="p-5 text-center text-[var(--ink-muted)]">
                暂无推图运行记录。启动后台推图后，将在此展示分类日志并支持导出。
              </div>
            ) : viewState === "empty_no_matches" ? (
              <div className="p-5 text-center text-[var(--ink-secondary)]">
                当前筛选条件下无匹配日志，请尝试调整类别、清空关键词或勾选「包含协议明细」。
              </div>
            ) : (
              items.map((entry) => {
                const catMeta = PUSH_LOG_CATEGORY_META[entry.category];
                return (
                  <div
                    key={entry.id}
                    className="min-w-0 space-y-1 px-3 py-2 font-mono text-[11px]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5 font-sans">
                        <Badge
                          tone={LOG_LEVEL_TONE[entry.level]}
                          className="text-[10px]"
                        >
                          {entry.level.toUpperCase()}
                        </Badge>
                        <Badge tone={catMeta.tone} className="text-[10px]">
                          {catMeta.label}
                        </Badge>
                        <span className="rounded bg-[var(--surface-fill)] px-1.5 py-0.2 font-mono text-[10px] text-[var(--ink-secondary)] tabular-nums">
                          关卡：{formatPushLogStage(entry.stage)}
                        </span>
                      </div>
                      <span className="shrink-0 text-[10px] text-[var(--ink-muted)] tabular-nums">
                        {formatLogTime(entry.createdAt)}
                      </span>
                    </div>
                    <div className="min-w-0 break-all text-[12px] leading-[17px] text-[var(--ink-primary)]">
                      {entry.message}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AlertTriangle, Layers, ReceiptText, RefreshCw, X } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { fetchOperationLogsPageRaw } from "@/features/task-control/api";
import {
  createInitialOperationLogsState,
  createOperationLogsController,
  formatOperationActionLabel,
  formatReceiptItemLabel,
  formatReceiptQuantity,
  formatRequestedResourceLabel,
  groupOperationEntriesByBatch,
  isPartialBatchView,
  OPERATION_LOGS_UNCONFIRMED_TEXT,
  OPERATION_SOURCE_META,
  type OperationLogsController,
  type OperationLogsViewState,
  type ReceiptItem,
} from "@/features/task-control/operationLogs";
import { getTodayShanghaiDate } from "@/features/game/reportCanvasExport";
import { formatShanghaiDateTime } from "@/features/game/warAnalytics";

export interface OperationLogsSectionProps {
  roleId: string;
  /** Optional external date filter (YYYY-MM-DD in Asia/Shanghai) synced from parent view. */
  dateFilter?: string;
  /** Optional external batchId filter (e.g. from /actions response). */
  batchIdFilter?: string;
  /** Optional external runId filter (e.g. from selected TaskRunSummary). */
  runIdFilter?: string;
  /** Optional callback when user clears external batch/run filters. */
  onClearExternalFilter?: () => void;
  /** Incrementing this clears only the date filter (useful when jumping to a cross-day batch). */
  clearDateToken?: number;
  /** Incrementing this triggers a fresh page-1 local reload. */
  refreshToken?: number;
  compact?: boolean;
  pageSize?: number;
  title?: string;
  /** Optional preloaded state for SSR / component unit tests. */
  initialState?: OperationLogsViewState;
  todayShanghai?: string;
}

function ReceiptItemsList({
  title,
  items,
  tone,
}: {
  title: string;
  items: ReceiptItem[] | null;
  tone: "reward" | "cost";
}) {
  return (
    <div className="min-w-0 rounded-[8px] bg-[var(--surface-panel)] px-2.5 py-1.5 text-[11px]">
      <div className="mb-1 text-[10px] font-medium text-[var(--ink-muted)]">
        {title}
      </div>
      {items === null ? (
        <span className="text-[var(--ink-muted)]">
          未知（缺少可信{tone === "reward" ? "奖励" : "消耗"}明细）
        </span>
      ) : items.length === 0 ? (
        <span className="text-[var(--ink-secondary)]">
          回包明确为空（无{tone === "reward" ? "奖励" : "消耗"}明细）
        </span>
      ) : (
        <ul className="flex flex-wrap gap-1.5 font-mono tabular-nums">
          {items.map((item, idx) => (
            <li
              key={`${item.type}-${item.itemId}-${idx}`}
              className={`inline-flex items-center gap-1 rounded-[7px] border px-2 py-0.5 text-[11px] ${
                tone === "cost"
                  ? "border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] text-[var(--status-danger)] dark:border-[var(--status-danger)]/35 dark:bg-[var(--status-danger-soft)]/30 dark:text-[var(--status-danger)]"
                  : "border-[var(--border-strong)] bg-[var(--accent-primary-soft)] text-[var(--ink-primary)] dark:border-[var(--accent-primary)]/35 dark:bg-[var(--accent-primary-soft)]/30 dark:text-[var(--ink-primary)]"
              }`}
            >
              <span>{formatReceiptItemLabel(item)}</span>
              <span
                className={`font-semibold ${
                  tone === "cost"
                    ? "text-[var(--status-danger)] dark:text-[var(--status-danger)]"
                    : "text-[var(--accent-primary)] dark:text-[var(--accent-primary)]"
                }`}
              >
                {tone === "cost" ? "−" : "+"}
                {formatReceiptQuantity(item.quantity)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function OperationLogsSection({
  roleId,
  dateFilter,
  batchIdFilter = "",
  runIdFilter = "",
  onClearExternalFilter,
  clearDateToken = 0,
  refreshToken = 0,
  compact = false,
  pageSize = 20,
  title = "操作回执与奖励/消耗明细",
  initialState,
  todayShanghai,
}: OperationLogsSectionProps) {
  const dateInputId = useId();
  const batchInputId = useId();
  const effectiveToday = todayShanghai ?? getTodayShanghaiDate();
  const [batchLookupInput, setBatchLookupInput] = useState(batchIdFilter);
  const [viewState, setViewState] = useState<OperationLogsViewState>(
    () =>
      initialState ??
      createInitialOperationLogsState(roleId, {
        date: dateFilter ?? "",
        batchId: batchIdFilter,
        runId: runIdFilter,
        pageSize,
      })
  );
  const controllerRef = useRef<OperationLogsController | null>(null);
  const prevDateFilterRef = useRef<string | undefined>(dateFilter);
  const prevClearDateTokenRef = useRef<number>(clearDateToken);
  const prevRefreshTokenRef = useRef<number>(refreshToken);

  useEffect(() => {
    if (initialState) return;
    prevDateFilterRef.current = dateFilter;
    const controller = createOperationLogsController({
      initialRoleId: roleId,
      initialDate: dateFilter ?? "",
      initialBatchId: batchIdFilter,
      initialRunId: runIdFilter,
      pageSize,
      fetchPage: fetchOperationLogsPageRaw,
      onStateChange: setViewState,
    });
    controllerRef.current = controller;
    setViewState(controller.getState());
    if (roleId) {
      void controller.refresh();
    }
    return () => {
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [roleId, pageSize, initialState]);

  useEffect(() => {
    if (initialState || !controllerRef.current) return;
    const current = controllerRef.current.getState();
    const dateChanged =
      dateFilter !== undefined && dateFilter !== prevDateFilterRef.current;
    const clearDateRequested = clearDateToken !== prevClearDateTokenRef.current;
    const refreshRequested = refreshToken !== prevRefreshTokenRef.current;
    prevDateFilterRef.current = dateFilter;
    prevClearDateTokenRef.current = clearDateToken;
    prevRefreshTokenRef.current = refreshToken;

    const nextBatch = batchIdFilter.trim();
    setBatchLookupInput(nextBatch);
    const nextRun = runIdFilter.trim();
    const nextDate = clearDateRequested
      ? ""
      : dateChanged
        ? dateFilter.trim()
        : current.date;

    if (
      current.batchId !== nextBatch ||
      current.runId !== nextRun ||
      current.date !== nextDate
    ) {
      void controllerRef.current.setFilters({
        date: nextDate,
        batchId: nextBatch,
        runId: nextRun,
      });
    } else if (refreshRequested && refreshToken > 0) {
      void controllerRef.current.refresh();
    }
  }, [batchIdFilter, runIdFilter, dateFilter, clearDateToken, refreshToken, initialState]);

  const items = viewState.roleId === roleId ? viewState.items : [];
  const pagination = viewState.roleId === roleId ? viewState.pagination : null;
  const groups = useMemo(() => groupOperationEntriesByBatch(items), [items]);
  const partialView = isPartialBatchView(pagination, items.length);
  const hasFilters = Boolean(
    viewState.date || viewState.batchId || viewState.runId
  );

  const Wrapper = compact ? "div" : Panel;
  const wrapperClass = compact
    ? "min-w-0 max-w-full overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)]"
    : "min-w-0 max-w-full overflow-hidden";

  return (
    <Wrapper className={wrapperClass}>
      <div className="space-y-2 border-b border-[var(--border-subtle)] px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold text-[var(--ink-primary)]">
            <ReceiptText className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
            <span>{title}</span>
            {pagination && (
              <Badge tone="neutral" className="font-mono text-[10px] tabular-nums">
                本页已载 {items.length} / 共 {pagination.total} 条
              </Badge>
            )}
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={viewState.loading || viewState.loadingMore}
            onClick={() => void controllerRef.current?.refresh()}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${viewState.loading ? "animate-spin" : ""}`}
            />
            刷新回执
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <label htmlFor={dateInputId} className="sr-only">
            按上海日期筛选操作回执
          </label>
          <input
            id={dateInputId}
            type="date"
            aria-label="按上海日期筛选操作回执"
            value={viewState.date}
            max={effectiveToday}
            onChange={(e) =>
              void controllerRef.current?.setFilters({ date: e.target.value })
            }
            className="h-8 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-fill)] px-2 font-mono text-[11px] text-[var(--ink-primary)]"
          />

          {viewState.date && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => void controllerRef.current?.setFilters({ date: "" })}
            >
              不限日期
            </Button>
          )}

          <label htmlFor={batchInputId} className="sr-only">
            按原请求号或批次号筛选
          </label>
          <input
            id={batchInputId}
            type="text"
            aria-label="按原请求号或批次号筛选"
            value={batchLookupInput}
            onChange={(e) => setBatchLookupInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void controllerRef.current?.setFilters({
                  batchId: batchLookupInput.trim(),
                });
              }
            }}
            placeholder="输入原请求号 UUID 筛选"
            className="h-8 w-44 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-fill)] px-2 font-mono text-[11px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={viewState.loading}
            onClick={() =>
              void controllerRef.current?.setFilters({
                batchId: batchLookupInput.trim(),
              })
            }
          >
            按号查
          </Button>

          {viewState.batchId && (
            <Badge tone="accent" className="font-mono text-[10px]">
              批次 {viewState.batchId.slice(0, 8)}
            </Badge>
          )}
          {viewState.runId && (
            <Badge tone="ok" className="font-mono text-[10px]">
              运行 {viewState.runId.slice(0, 8)}
            </Badge>
          )}

          {hasFilters && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                onClearExternalFilter?.();
                setBatchLookupInput("");
                void controllerRef.current?.resetFilters();
              }}
            >
              <X className="h-3.5 w-3.5" />
              清空筛选
            </Button>
          )}
        </div>

      </div>

      {viewState.error && (
        <div className="border-b border-[var(--border-subtle)] px-3.5 py-2.5">
          <Alert tone="danger">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{viewState.error}</span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => void controllerRef.current?.refresh()}
              >
                重试
              </Button>
            </div>
          </Alert>
        </div>
      )}

      {partialView && items.length > 0 && (
        <div className="border-b border-[var(--border-subtle)] bg-[var(--status-warn-soft)]/50 px-3.5 py-1.5 text-[11px] text-[var(--status-warn)]">
          当前仅展示已加载分片（{items.length} / {pagination?.total ?? items.length} 条）；分页可能拆开同一批次，本页明细不代表整批总计。
        </div>
      )}

      <div
        className={`${
          compact ? "max-h-72" : "max-h-96"
        } overflow-y-auto divide-y divide-[var(--border-subtle)] text-[12px]`}
      >
        {viewState.loading ? (
          <div className="p-5 text-center text-[var(--ink-muted)]">
            正在读取站内操作回执记录...
          </div>
        ) : groups.length === 0 ? (
          <div className="p-5 text-center text-[var(--ink-secondary)]">
            {viewState.batchId
              ? "该批次当前筛选条件下暂无操作回执记录（空回执不代表未执行；如跨日可点击「不限日期」并结合批次状态与回读核对判断）。"
              : hasFilters
                ? "当前日期、批次或运行筛选条件下暂无操作回执记录。"
                : "暂无操作回执记录（旧日志不反推回执；执行受支持的手动操作或任务后将按批次记录于此）。"}
          </div>
        ) : (
          groups.map((group) => {
            const sourceMeta = OPERATION_SOURCE_META[group.source];
            return (
              <div key={group.groupKey} className="p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Layers className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
                    <Badge tone={sourceMeta.tone} className="text-[10px]">
                      {sourceMeta.label}
                    </Badge>
                    <span className="text-[12px] font-semibold text-[var(--ink-primary)]">
                      {formatOperationActionLabel(group.action)}
                    </span>
                    <span
                      className="font-mono text-[10px] text-[var(--ink-muted)]"
                      title={`batchId: ${group.batchId}`}
                    >
                      批次 #{group.batchId.slice(0, 8)}
                    </span>
                    {group.runId && (
                      <span
                        className="font-mono text-[10px] text-[var(--ink-muted)]"
                        title={`runId: ${group.runId}`}
                      >
                        · 运行 #{group.runId.slice(0, 8)}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!viewState.batchId && (
                      <button
                        type="button"
                        onClick={() =>
                          void controllerRef.current?.setFilters({
                            batchId: group.batchId,
                            runId: group.runId ?? "",
                          })
                        }
                        className="cursor-pointer text-[10px] font-medium text-[var(--accent-primary)] hover:underline"
                      >
                        仅看此批
                      </button>
                    )}
                    <span className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
                      {formatShanghaiDateTime(group.latestCreatedAt)}
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  {group.entries.map((entry) => {
                    const { receipt } = entry;
                    const reqResourceLabel = formatRequestedResourceLabel(
                      receipt.requestedResource
                    );
                    const isUnconfirmed = receipt.status === "unconfirmed";
                    return (
                      <div
                        key={entry.id}
                        className="min-w-0 rounded-[10px] border border-[var(--border-subtle)]/80 bg-[var(--surface-fill)]/45 p-2.5 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              tone="neutral"
                              className="font-mono text-[10px] tabular-nums"
                            >
                              序号 #{entry.sequence}
                            </Badge>
                            <span className="font-mono text-[11px] font-semibold text-[var(--ink-primary)]">
                              {receipt.command}
                            </span>
                            {isUnconfirmed ? (
                              <Badge tone="danger" className="text-[10px]">
                                未确认
                              </Badge>
                            ) : (
                              <Badge tone="ok" className="text-[10px]">
                                已收到回包（非核对成功）
                              </Badge>
                            )}
                          </div>
                          <span className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
                            {formatShanghaiDateTime(entry.createdAt)}
                          </span>
                        </div>

                        {isUnconfirmed && (
                          <div className="flex items-start gap-1.5 rounded-[8px] bg-[var(--status-danger-soft)]/60 px-2.5 py-1.5 text-[11px] font-medium text-[var(--status-danger)]">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>
                              {OPERATION_LOGS_UNCONFIRMED_TEXT}（切勿自动重发，请先核对游戏内背包或刷新库存）
                            </span>
                          </div>
                        )}

                        {(receipt.requestedCount !== null ||
                          reqResourceLabel !== null) && (
                          <div className="flex flex-wrap items-center gap-1.5 rounded-[8px] bg-[var(--surface-panel)] px-2.5 py-1 text-[11px] text-[var(--ink-secondary)]">
                            <span className="font-medium text-[var(--ink-primary)]">
                              请求数量：
                            </span>
                            <span className="font-mono tabular-nums">
                              {reqResourceLabel ? `${reqResourceLabel} ` : ""}
                              {receipt.requestedCount !== null
                                ? `× ${receipt.requestedCount}`
                                : "未指定"}
                            </span>
                            <span className="text-[10px] text-[var(--ink-muted)]">
                              （仅为请求参数，不代表已确认实扣）
                            </span>
                          </div>
                        )}

                        <div className="grid gap-1.5 sm:grid-cols-2">
                          <ReceiptItemsList
                            title="回包奖励明细"
                            items={receipt.rewards}
                            tone="reward"
                          />
                          <ReceiptItemsList
                            title="回包消耗明细"
                            items={receipt.costs}
                            tone="cost"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>

      {pagination && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-fill)]/35 px-3.5 py-2 text-[11px]">
          <span className="font-mono text-[var(--ink-muted)] tabular-nums">
            第 {pagination.page} 页 · 本视图已加载 {items.length} /{" "}
            {pagination.total} 条
            {viewState.anchor !== null ? ` · 锚点 #${viewState.anchor}` : ""}
          </span>
          {pagination.hasMore ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={viewState.loadingMore}
              onClick={() => void controllerRef.current?.loadMore()}
            >
              <RefreshCw
                className={`h-3 w-3 ${viewState.loadingMore ? "animate-spin" : ""}`}
              />
              {viewState.loadingMore ? "加载中..." : "加载更多"}
            </Button>
          ) : (
            <span className="text-[var(--ink-muted)]">已加载全部匹配回执</span>
          )}
        </div>
      )}
    </Wrapper>
  );
}

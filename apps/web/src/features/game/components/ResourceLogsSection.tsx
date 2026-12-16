import { useEffect, useId, useMemo, useRef, useState } from "react";
import { RefreshCw, TrendingUp, X } from "lucide-react";
import type { ResourceKey } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { fetchRoleResourceLogsPageRaw } from "@/features/game/api";
import {
  createInitialResourceLogsState,
  createResourceLogsController,
  groupResourceLogRows,
  RESOURCE_LOGS_DISCLAIMER,
  type ResourceLogsController,
  type ResourceLogsViewState,
} from "@/features/game/resourceLogs";
import { getTodayShanghaiDate } from "@/features/game/reportCanvasExport";
import { formatShanghaiDateTime } from "@/features/game/warAnalytics";
import {
  ALL_RESOURCE_METAS,
  formatResourceNumber,
  formatResourceSampleId,
  formatSignedResourceDelta,
  RESOURCE_META_MAP,
} from "@/features/tokens/resourceRefreshDiff";
import { ExactResourceNumber } from "@/features/tokens/components/ResourceRefreshSummaryBar";

export interface ResourceLogsSectionProps {
  roleId: string;
  compact?: boolean;
  pageSize?: number;
  /** Incrementing this token triggers a fresh page-1 local reload without connecting game server. */
  refreshToken?: number;
  /** Optional preloaded state for SSR / component unit tests. */
  initialState?: ResourceLogsViewState;
  todayShanghai?: string;
}

export function ResourceLogsSection({
  roleId,
  compact = false,
  pageSize = 20,
  refreshToken = 0,
  initialState,
  todayShanghai,
}: ResourceLogsSectionProps) {
  const dateInputId = useId();
  const keySelectId = useId();
  const effectiveToday = todayShanghai ?? getTodayShanghaiDate();
  const [viewState, setViewState] = useState<ResourceLogsViewState>(
    () => initialState ?? createInitialResourceLogsState(roleId, pageSize)
  );
  const controllerRef = useRef<ResourceLogsController | null>(null);

  useEffect(() => {
    if (initialState) return;
    const controller = createResourceLogsController({
      initialRoleId: roleId,
      pageSize,
      fetchPage: fetchRoleResourceLogsPageRaw,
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
    if (initialState || refreshToken === 0) return;
    void controllerRef.current?.refresh();
  }, [refreshToken, initialState]);

  const items = viewState.roleId === roleId ? viewState.items : [];
  const pagination = viewState.roleId === roleId ? viewState.pagination : null;
  const groups = useMemo(() => groupResourceLogRows(items), [items]);
  const hasFilters = Boolean(viewState.date || viewState.key);

  const Wrapper = compact ? "div" : Panel;
  const wrapperClass = compact
    ? "min-w-0 max-w-full overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)]"
    : "min-w-0 max-w-full overflow-hidden";

  return (
    <Wrapper className={wrapperClass}>
      <div className="space-y-2 border-b border-[var(--border-subtle)] px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold text-[var(--ink-primary)]">
            <TrendingUp className="h-4 w-4 shrink-0 text-[var(--status-ok)]" />
            <span>库存变动日志</span>
            {pagination && (
              <Badge tone="neutral" className="font-mono text-[10px] tabular-nums">
                已载 {items.length} / 共 {pagination.total} 条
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
            刷新列表
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <label htmlFor={dateInputId} className="sr-only">
            按上海日期筛选库存变动
          </label>
          <input
            id={dateInputId}
            type="date"
            aria-label="按上海日期筛选库存变动"
            value={viewState.date}
            max={effectiveToday}
            onChange={(e) =>
              void controllerRef.current?.setFilters({ date: e.target.value })
            }
            className="h-8 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-fill)] px-2 font-mono text-[11px] text-[var(--ink-primary)]"
          />

          <label htmlFor={keySelectId} className="sr-only">
            按资源项筛选库存变动
          </label>
          <select
            id={keySelectId}
            aria-label="按资源项筛选库存变动"
            value={viewState.key}
            onChange={(e) =>
              void controllerRef.current?.setFilters({
                key: e.target.value as ResourceKey | "",
              })
            }
            className="h-8 min-w-[112px] rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-fill)] px-2 text-[11px] text-[var(--ink-primary)]"
          >
            <option value="">全部 23 项资源</option>
            {ALL_RESOURCE_METAS.map((meta) => (
              <option key={meta.key} value={meta.key}>
                {meta.label}
              </option>
            ))}
          </select>

          {hasFilters && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => void controllerRef.current?.resetFilters()}
            >
              <X className="h-3.5 w-3.5" />
              清空筛选
            </Button>
          )}
        </div>

        <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
          {RESOURCE_LOGS_DISCLAIMER}
        </p>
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

      <div
        className={`${
          compact ? "max-h-60" : "max-h-72"
        } overflow-y-auto divide-y divide-[var(--border-subtle)] text-[12px]`}
      >
        {viewState.loading ? (
          <div className="p-5 text-center text-[var(--ink-muted)]">
            正在读取站内库存变动记录...
          </div>
        ) : groups.length === 0 ? (
          <div className="p-5 text-center text-[var(--ink-secondary)]">
            {hasFilters
              ? "当前日期或资源筛选条件下暂无库存变动记录。"
              : "暂无库存变动记录；多次采样资源后服务端会自动对比上次有效值并记录增减。"}
          </div>
        ) : (
          groups.map((group) => {
            const sampleTag = formatResourceSampleId(group.sampleId);
            return (
              <div key={group.groupKey} className="px-3.5 py-2 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {sampleTag ? (
                      <Badge
                        tone="accent"
                        className="font-mono text-[10px]"
                        title={`采样 ID：${group.sampleId}`}
                      >
                        同次采样 #{sampleTag}（{group.rows.length} 项）
                      </Badge>
                    ) : (
                      <Badge tone="neutral" className="text-[10px]">
                        旧记录（无采样 ID · 独立展示）
                      </Badge>
                    )}
                  </div>
                  <span className="font-mono text-[var(--ink-muted)] tabular-nums">
                    {formatShanghaiDateTime(group.createdAt)}
                  </span>
                </div>

                <div className="space-y-1">
                  {group.rows.map((row) => {
                    const meta = RESOURCE_META_MAP.get(row.key);
                    const signedDelta = formatSignedResourceDelta(row.delta);
                    return (
                      <div
                        key={row.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] bg-[var(--surface-fill)]/45 px-2.5 py-1.5"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          {meta && (
                            <img
                              src={meta.icon}
                              alt={meta.label}
                              className="h-4 w-4 shrink-0 object-contain"
                            />
                          )}
                          <span className="font-medium text-[var(--ink-primary)]">
                            {meta?.label ?? row.key}
                          </span>
                          <ExactResourceNumber
                            formatted={formatResourceNumber(row.value)}
                            label={`${meta?.label ?? row.key}采样余额`}
                            prefix="余额 "
                            className="text-[11px] text-[var(--ink-secondary)]"
                          />
                        </div>

                        <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                          {signedDelta ? (
                            <ExactResourceNumber
                              formatted={signedDelta}
                              label={`${meta?.label ?? row.key}库存增减`}
                              className={
                                row.delta < 0
                                  ? "font-semibold text-[var(--status-danger)]"
                                  : "font-semibold text-[var(--status-ok)]"
                              }
                            />
                          ) : (
                            <span className="text-[var(--ink-muted)]">0</span>
                          )}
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
            第 {pagination.page} 页 · 已加载 {items.length} / {pagination.total} 条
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
            <span className="text-[var(--ink-muted)]">已加载全部匹配记录</span>
          )}
        </div>
      )}
    </Wrapper>
  );
}

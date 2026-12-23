import { useEffect, useRef, useState } from "react";
import { Clock, RefreshCw } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { fetchPushLogs } from "@/features/game/api";
import {
  PUSH_LOG_CATEGORY_META,
  PUSH_TERMINAL_RUN_STATUS_LABELS,
  createPushLogsController,
  defaultPushLogsFilter,
  formatPushLogStage,
  resolvePushLogsViewState,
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

function formatLogDateParts(iso: string): { date: string; time: string } {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { date: iso, time: "" };
  const formatted = date.toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const [datePart = iso, timePart = ""] = formatted
    .replace(/\//g, "-")
    .split(" ");
  return { date: datePart, time: timePart };
}

function formatUpdatedAt(iso: string | undefined): string {
  if (!iso) return "";
  const { date, time } = formatLogDateParts(iso);
  return `${date} ${time}`.trim();
}

export function PushLogsCard({
  roleId,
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

  const viewState = resolvePushLogsViewState(state);
  const data = state.data;
  const items = data?.items ?? [];
  const latestItem = items[0] ?? null;

  return (
    <div className="min-w-0 max-w-full bg-white text-[var(--ink-primary)] dark:bg-transparent dark:text-[var(--ink-primary)]">
      {/* 1:1 Monster campaign-log-heading */}
      <div className="mb-[11px] flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <h2 className="m-0 text-[15px] font-semibold leading-[1.5] text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
            推图日志
          </h2>
          <small className="font-mono text-[11px] font-normal text-[var(--ink-muted)] tabular-nums">
            {items.length} 条
          </small>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-[5px] whitespace-nowrap text-[11px] text-[var(--ink-muted)] select-none">
          <input
            type="checkbox"
            checked={state.filter.detail}
            disabled={state.loading}
            onChange={(e) => {
              const checked = e.target.checked;
              controllerRef.current?.updateFilter(
                (prev) => ({ ...prev, detail: checked }),
                { autoLoad: true }
              );
            }}
            className="m-0 h-3.5 w-3.5 accent-[var(--accent-primary)] cursor-pointer"
          />
          <span>详细日志</span>
        </label>
      </div>

      {/* 1:1 Monster campaign-log-current */}
      {latestItem && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-[11px] text-[11px] text-[var(--ink-secondary)] dark:border-[var(--border-subtle)]">
          <span className="inline-flex min-w-0 items-center gap-[4px]">
            <Clock className="h-[13px] w-[13px] shrink-0" />
            <span className="truncate">{latestItem.message}</span>
          </span>
          <span className="shrink-0 font-mono tabular-nums">
            {formatPushLogStage(latestItem.stage)}
          </span>
        </div>
      )}

      {state.pendingRunUpdate && !state.loading && (
        <div className="my-2">
          <Alert tone="info">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                推图已更新（
                {PUSH_TERMINAL_RUN_STATUS_LABELS[state.pendingRunUpdate.status]}
                ）
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => void controllerRef.current?.refreshCommitted()}
              >
                刷新日志
              </Button>
            </div>
          </Alert>
        </div>
      )}

      {/* Logs Content */}
      {viewState === "error" ? (
        <div className="my-3 rounded-[6px] border border-[var(--status-danger)]/30 bg-white p-3 text-[12px] text-[var(--status-danger)]">
          <div className="mb-2">{state.error ?? "推图日志加载失败，请重试。"}</div>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={state.loading}
            onClick={() => void controllerRef.current?.load()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            重试
          </Button>
        </div>
      ) : viewState === "loading" ? (
        <div className="py-8 text-center text-[12px] text-[var(--ink-muted)]">
          正在加载推图日志...
        </div>
      ) : items.length === 0 ? (
        <div className="py-8 text-center text-[12px] text-[var(--ink-muted)]">
          暂无推图运行日志
        </div>
      ) : (
        <ul
          className={`m-0 list-none divide-y divide-[var(--border-subtle)] p-0 dark:divide-[var(--border-subtle)] ${
            compact ? "max-h-[340px] overflow-y-auto" : "max-h-[460px] overflow-y-auto"
          }`}
        >
          {items.map((entry) => {
            const catMeta = PUSH_LOG_CATEGORY_META[entry.category];
            const { date, time } = formatLogDateParts(entry.createdAt);
            const isDanger = entry.level === "error";
            const isWarn =
              !isDanger &&
              (entry.level === "warn" ||
                entry.message.includes("未通过") ||
                entry.message.includes("失败") ||
                entry.message.includes("异常"));
            const isSuccess =
              !isDanger &&
              !isWarn &&
              (entry.message.includes("通过") ||
                entry.message.includes("胜利") ||
                entry.message.includes("通关"));

            return (
              <li
                key={entry.id}
                className="grid grid-cols-[64px_minmax(0,1fr)] gap-[12px] py-[13px] text-[12px] leading-[1.7]"
              >
                <div className="flex flex-col gap-[2px] whitespace-nowrap font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
                  <span>{date}</span>
                  <span className="text-[11px] text-[var(--ink-muted)]">{time}</span>
                </div>
                <div className="min-w-0 break-words">
                  <span
                    className={`block ${
                      isDanger
                        ? "text-[var(--status-danger)]"
                        : isWarn
                          ? "text-[var(--status-warn)]"
                          : isSuccess
                            ? "text-[var(--accent-primary)]"
                            : "text-[var(--ink-secondary)] dark:text-[var(--ink-primary)]"
                    }`}
                  >
                    {entry.message}
                  </span>
                  <span className="mt-[3px] block text-[10px] text-[var(--ink-muted)]">
                    {formatPushLogStage(entry.stage)} · {catMeta.label}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {latestItem && (
        <div className="mt-[13px] text-right font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
          更新于 {formatUpdatedAt(latestItem.createdAt)}
        </div>
      )}
    </div>
  );
}

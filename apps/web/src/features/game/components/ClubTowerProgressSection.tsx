import { useEffect, useRef, useState } from "react";
import { RefreshCw, Users } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Panel } from "@/components/ui/Panel";
import { fetchRanking } from "@/features/game/api";
import { useAutoFetch } from "@/lib/useAutoFetch";
import {
  buildRankingScopeKey,
  createEmptyRankingQueryState,
  createRankingQueryController,
  formatPowerCompact,
  formatPowerDisplay,
  formatTowerProgress,
  type RankingQueryController,
  type RankingQueryState,
  type TowerRanking,
} from "@/features/game/rankings";
import { formatShanghaiDateTime } from "@/features/game/warAnalytics";
import { WarMemberAvatar } from "./war/WarMemberAvatar";

export interface ClubTowerProgressSectionProps {
  roleId: string;
  compact?: boolean;
  autoLoad?: boolean;
  /** Optional preloaded state for unit/SSR component tests. */
  initialState?: RankingQueryState;
}

export function ClubTowerProgressSection({
  roleId,
  compact = false,
  autoLoad = false,
  initialState,
}: ClubTowerProgressSectionProps) {
  const towerRequest = { board: "tower" } as const;
  const scopeKey = buildRankingScopeKey(roleId, towerRequest);

  const [state, setState] = useState<RankingQueryState>(
    () => initialState ?? createEmptyRankingQueryState(roleId, scopeKey)
  );
  const controllerRef = useRef<RankingQueryController | null>(null);

  useEffect(() => {
    const controller = createRankingQueryController({
      initialRoleId: roleId,
      initialRequest: towerRequest,
      fetchRanking,
      onStateChange: setState,
    });
    controllerRef.current = controller;
    if (!initialState) {
      setState(controller.getState());
    }
    return () => {
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [roleId]);

  const handleQuery = () => {
    void controllerRef.current?.query({ board: "tower" });
  };

  useAutoFetch(autoLoad && !initialState ? roleId : null, handleQuery);

  const data: TowerRanking | null =
    state.status === "success" &&
    state.data &&
    state.data.board === "tower" &&
    state.data.roleId === roleId
      ? state.data
      : null;

  const matchedCount = data
    ? data.items.filter((row) => row.progress !== null).length
    : 0;
  const topProgressLabel =
    data?.items[0]?.progress ? formatTowerProgress(data.items[0].progress) : "—";
  const hasServer = Boolean(data?.items.some((row) => Boolean(row.serverId)));

  const content = (
    <div className="min-w-0 max-w-full space-y-[14px]">
      {/* 1:1 Monster weird-tower-club-hero */}
      <div className="relative overflow-hidden rounded-[16px] border border-white/20 bg-gradient-to-r from-[var(--accent-hero-from)] via-[var(--accent-hero-via)] to-[var(--accent-hero-to)] p-[18px] text-white shadow-[0_12px_28px_rgba(20,87,64,0.16)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] font-bold tracking-[0.16em] text-white/70 uppercase">
              CLUB TOWER REPORT
            </div>
            <h3 className="m-0 mt-1 text-[20px] font-bold tracking-[-0.02em] text-white">
              {data ? (data.clubName ?? "未命名俱乐部") : "本俱乐部怪异塔推进榜"}
            </h3>
            <p className="m-0 mt-1 text-[11px] text-white/75">
              {data
                ? `俱乐部 ID ${data.clubId} · 更新于 ${formatShanghaiDateTime(data.checkedAt)}`
                : "点击右侧按钮读取成员进度"}
            </p>
          </div>

          <button
            type="button"
            disabled={state.status === "loading"}
            onClick={handleQuery}
            className="inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-[9px] border border-white/55 bg-white/10 px-3 text-[12px] font-semibold text-white backdrop-blur-xs transition-colors hover:border-white hover:bg-white/20 disabled:opacity-45 cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${state.status === "loading" ? "animate-spin" : ""}`}
            />
            <span>
              {state.status === "loading" ? "查询中..." : "查询俱乐部推进"}
            </span>
          </button>
        </div>

        {data && (
          <div className="mt-[16px] grid grid-cols-2 gap-[10px] sm:grid-cols-4">
            <div className="rounded-[12px] border border-white/25 bg-white/12 px-3 py-2.5 backdrop-blur-xs">
              <div className="text-[10px] text-white/70">名册成员</div>
              <div className="mt-0.5 font-mono text-[16px] font-bold text-white tabular-nums">
                {data.items.length} 人
              </div>
            </div>
            <div className="rounded-[12px] border border-white/25 bg-white/12 px-3 py-2.5 backdrop-blur-xs">
              <div className="text-[10px] text-white/70">已匹配成绩</div>
              <div className="mt-0.5 font-mono text-[16px] font-bold text-white tabular-nums">
                {matchedCount} 人
              </div>
            </div>
            <div className="rounded-[12px] border border-white/25 bg-white/12 px-3 py-2.5 backdrop-blur-xs">
              <div className="text-[10px] text-white/70">最高推进</div>
              <div className="mt-0.5 truncate font-mono text-[13px] font-bold text-white tabular-nums">
                {topProgressLabel}
              </div>
            </div>
            <div className="rounded-[12px] border border-white/25 bg-white/12 px-3 py-2.5 backdrop-blur-xs">
              <div className="text-[10px] text-white/70">未匹配记录</div>
              <div className="mt-0.5 font-mono text-[16px] font-bold text-white tabular-nums">
                {data.unmatchedCount} 条
              </div>
            </div>
          </div>
        )}
      </div>

      {state.status === "error" && state.error && (
        <Alert tone="danger">{state.error}</Alert>
      )}

      {state.status === "loading" && (
        <div className="rounded-[14px] border border-[var(--border-subtle)] bg-white p-6 text-center text-[12px] text-[var(--ink-muted)]">
          正在连接游戏服核对本俱乐部名册与怪异塔推进...
        </div>
      )}

      {state.status === "idle" && (
        <div className="rounded-[14px] border border-[var(--border-subtle)] bg-white p-6 text-center text-[12px] text-[var(--ink-muted)]">
          点击「查询俱乐部推进」读取本俱乐部成员进度。
        </div>
      )}

      {data && (
        <div className="space-y-3">
          {data.unmatchedCount > 0 && (
            <Alert tone="info">
              另有 {data.unmatchedCount} 条怪异塔成绩未匹配当前俱乐部名册。
            </Alert>
          )}

          {data.items.length === 0 ? (
            <div className="rounded-[14px] border border-[var(--border-subtle)] bg-white p-6 text-center text-[12px] text-[var(--ink-muted)]">
              当前俱乐部名册为空（0 人）。
            </div>
          ) : (
            <div className="overflow-hidden rounded-[14px] border border-[var(--border-subtle)] bg-white shadow-[0_6px_18px_rgba(31,76,58,0.05)] dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)]">
              <div className="border-b border-[var(--border-subtle)] px-4 py-3">
                <div className="flex items-center gap-2 text-[15px] font-semibold text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
                  <Users className="h-4 w-4 text-[var(--accent-primary)]" />
                  <span>成员推进明细</span>
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                  按进度降序排列（无匹配成绩不推断未参与）
                </div>
              </div>
              <div
                tabIndex={0}
                role="region"
                aria-label="本俱乐部怪异塔推进列表"
                className="max-h-[390px] overflow-auto"
              >
                <table className="w-full min-w-[540px] border-collapse text-left text-[12px] text-[var(--ink-secondary)] dark:text-[var(--ink-primary)]">
                  <thead className="sticky top-0 z-10 bg-[var(--surface-canvas)] text-[11px] font-semibold text-[var(--ink-muted)] dark:bg-[var(--surface-canvas)]">
                    <tr>
                      <th scope="col" className="px-3.5 py-2.5">
                        序号
                      </th>
                      <th scope="col" className="px-3.5 py-2.5">
                        成员（ID）
                      </th>
                      {hasServer && (
                        <th scope="col" className="px-3.5 py-2.5">
                          区服
                        </th>
                      )}
                      <th scope="col" className="px-3.5 py-2.5 text-right">
                        战力
                      </th>
                      <th scope="col" className="px-3.5 py-2.5 text-right">
                        怪异塔进度
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] dark:divide-[var(--border-subtle)]">
                    {data.items.map((row, index) => {
                      const isPodium = index < 3;
                      return (
                        <tr
                          key={row.playerId}
                          className={
                            isPodium
                              ? "bg-gradient-to-r from-[var(--status-warn-soft)] to-[var(--surface-tinted)] dark:from-amber-500/10 dark:to-transparent"
                              : "hover:bg-[var(--surface-canvas)]/60"
                          }
                        >
                          <td className="px-3.5 py-2.5">
                            <span
                              className={`inline-grid h-[28px] w-[28px] place-items-center rounded-[9px] font-mono text-[11px] font-bold tabular-nums ${
                                isPodium
                                  ? "bg-[var(--status-warn-soft)] text-[var(--status-warn)]"
                                  : "bg-[var(--surface-tinted)] text-[var(--ink-muted)]"
                              }`}
                            >
                              {index + 1}
                            </span>
                          </td>
                          <th scope="row" className="px-3.5 py-2.5 font-normal">
                            <div className="flex items-center gap-2">
                              <WarMemberAvatar
                                avatarUrl={row.avatarUrl}
                                name={row.name ?? row.playerId}
                                size="md"
                              />
                              <div className="min-w-0">
                                <div className="truncate font-semibold text-[var(--ink-secondary)] dark:text-[var(--ink-primary)]">
                                  {row.name ?? "未知成员"}
                                </div>
                                <div className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
                                  ID {row.playerId}
                                </div>
                              </div>
                            </div>
                          </th>
                          {hasServer && (
                            <td className="px-3.5 py-2.5 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                              {row.serverId ? `区服 ${row.serverId}` : "—"}
                            </td>
                          )}
                          <td
                            title={formatPowerDisplay(row.power)}
                            className="px-3.5 py-2.5 text-right font-mono text-[11px] font-semibold text-[var(--accent-primary)] tabular-nums"
                          >
                            {formatPowerCompact(row.power)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono text-[11px] tabular-nums">
                            {row.progress ? (
                              <Badge tone="accent" className="font-mono tabular-nums">
                                {formatTowerProgress(row.progress)}
                              </Badge>
                            ) : (
                              <span className="text-[var(--ink-muted)]">无匹配成绩</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );

  if (compact) {
    return (
      <div className="min-w-0 max-w-full rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5">
        {content}
      </div>
    );
  }

  return <Panel className="p-4">{content}</Panel>;
}

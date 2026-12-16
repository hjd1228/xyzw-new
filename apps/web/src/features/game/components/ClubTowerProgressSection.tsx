import { useEffect, useRef, useState } from "react";
import { RefreshCw, Users } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { fetchRanking } from "@/features/game/api";
import {
  buildRankingScopeKey,
  createEmptyRankingQueryState,
  createRankingQueryController,
  formatPowerDisplay,
  formatTowerProgress,
  type RankingQueryController,
  type RankingQueryState,
  type TowerRanking,
} from "@/features/game/rankings";
import { formatShanghaiDateTime } from "@/features/game/warAnalytics";

export interface ClubTowerProgressSectionProps {
  roleId: string;
  compact?: boolean;
  /** Optional preloaded state for unit/SSR component tests. */
  initialState?: RankingQueryState;
}

export function ClubTowerProgressSection({
  roleId,
  compact = false,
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

  const data: TowerRanking | null =
    state.status === "success" &&
    state.data &&
    state.data.board === "tower" &&
    state.data.roleId === roleId
      ? state.data
      : null;

  const content = (
    <div className="min-w-0 max-w-full space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-[var(--ink-primary)]">
            <Users className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
            <span>本俱乐部怪异塔推进榜</span>
          </div>
          <p className="text-[11px] leading-4 text-[var(--ink-muted)]">
            查询将连接游戏服并可能顶号；仅主动点击时读取本俱乐部名册与推进成绩，不触发挑战、合成、领奖或任务设置变更。
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={state.status === "loading"}
          onClick={handleQuery}
          className="shrink-0"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${state.status === "loading" ? "animate-spin" : ""}`}
          />
          {state.status === "loading" ? "查询中..." : "查询俱乐部推进"}
        </Button>
      </div>

      {state.status === "error" && state.error && (
        <Alert tone="danger">{state.error}</Alert>
      )}

      {state.status === "loading" && (
        <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-5 text-center text-[12px] text-[var(--ink-muted)]">
          正在连接游戏服核对本俱乐部名册与怪异塔推进...
        </div>
      )}

      {state.status === "idle" && (
        <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-5 text-center text-[12px] text-[var(--ink-secondary)]">
          尚未查询。点击「查询俱乐部推进」按服务端顺序查看当前名册成员进度（0 表示第 1 章第 1 层，42 表示第 5 章第 3 层；无匹配成绩不推断未参与）。
        </div>
      )}

      {data && (
        <div className="space-y-2.5">
          {/* Club Metadata Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2 text-[12px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-[var(--ink-primary)]">
                {data.clubName ?? "未命名俱乐部"}
              </span>
              <Badge tone="neutral" className="font-mono tabular-nums">
                俱乐部 ID {data.clubId}
              </Badge>
              <Badge tone="accent" className="font-mono tabular-nums">
                名册 {data.items.length} 人
              </Badge>
            </div>
            <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
              核对时间：{formatShanghaiDateTime(data.checkedAt)}
            </span>
          </div>

          {data.unmatchedCount > 0 && (
            <Alert tone="info">
              另有 {data.unmatchedCount} 条怪异塔成绩未匹配当前俱乐部名册，已仅作数量提示，未把未知人员补入当前团名单。
            </Alert>
          )}

          {data.items.length === 0 ? (
            <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-5 text-center text-[12px] text-[var(--ink-muted)]">
              当前俱乐部名册为空（0 人）。
            </div>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-label="本俱乐部怪异塔推进列表"
              className="max-h-80 overflow-auto rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)]"
            >
              <table className="w-full min-w-[540px] border-collapse text-left text-[12px]">
                <thead className="sticky top-0 z-10 border-b border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[11px] text-[var(--ink-muted)]">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">
                      序号
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      成员（ID）
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      区服
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      战力
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      怪异塔进度
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {data.items.map((row, index) => (
                    <tr
                      key={row.playerId}
                      className="transition-colors hover:bg-[var(--surface-fill)]/35"
                    >
                      <td className="px-3 py-2 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                        {index + 1}
                      </td>
                      <th scope="row" className="px-3 py-2 font-normal">
                        <div className="font-medium text-[var(--ink-primary)]">
                          {row.name ?? "未知成员"}
                        </div>
                        <div className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
                          ID {row.playerId}
                        </div>
                      </th>
                      <td className="px-3 py-2 font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
                        {row.serverId ? `区服 ${row.serverId}` : "未知"}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-[11px] font-medium text-[var(--ink-primary)] tabular-nums">
                        {formatPowerDisplay(row.power)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-[11px] tabular-nums">
                        {row.progress ? (
                          <Badge tone="accent" className="font-mono tabular-nums">
                            {formatTowerProgress(row.progress)}
                          </Badge>
                        ) : (
                          <span className="text-[var(--ink-muted)]">
                            无匹配成绩
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <p className="text-[11px] leading-4 text-[var(--ink-muted)]">
            按服务端返回顺序展示（进度降序、同进度按战力与 ID 排序，行号仅作序号；同名成员按玩家 ID 独立区分；「无匹配成绩」不推断未参与）。
          </p>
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

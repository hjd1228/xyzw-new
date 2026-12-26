import { useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw, Search, Swords } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Tabs } from "@/components/ui/Tabs";
import { fetchRanking } from "@/features/game/api";
import { useAutoFetch } from "@/lib/useAutoFetch";
import {
  buildRankingRequest,
  buildRankingScopeKey,
  createEmptyRankingQueryState,
  createRankingQueryController,
  formatPowerCompact,
  formatPowerDisplay,
  formatRankDisplay,
  formatScoreDisplay,
  GOLD_GROUPS,
  parseSafeDuelTargetId,
  RANKING_BOARD_LABELS,
  RANKING_CONNECT_WARNING,
  type ClubRanking,
  type GoldGroup,
  type PlayerRanking,
  type RankingQueryController,
  type RankingQueryState,
} from "@/features/game/rankings";
import {
  ALLIANCE_BADGE_CLASS,
  ALLIANCE_INFERENCE_DISCLAIMER,
  formatAllianceHint,
  formatShanghaiDateTime,
} from "@/features/game/warAnalytics";

export type RankingBoardTab = "peak" | "server" | "club" | "gold";

export interface RankingBoardsSectionProps {
  roleId: string;
  board: RankingBoardTab;
  onBoardChange?: (board: RankingBoardTab) => void;
  /** Shows internal Peak / Server / Club / Gold segmented selector when true. */
  showBoardSelector?: boolean;
  /** Called ONLY for valid player rows with lossless safe integer playerId. Must NOT auto-start a duel. */
  onFillDuelTarget?: (targetId: string, playerName: string | null) => void;
  compact?: boolean;
  autoLoad?: boolean;
  /** Optional preloaded state for unit/SSR component tests. */
  initialState?: RankingQueryState;
  initialGoldGroup?: GoldGroup;
}

export function RankingBoardsSection({
  roleId,
  board,
  onBoardChange,
  showBoardSelector = false,
  onFillDuelTarget,
  compact = false,
  autoLoad = false,
  initialState,
  initialGoldGroup = 1,
}: RankingBoardsSectionProps) {
  const [goldGroup, setGoldGroup] = useState<GoldGroup>(initialGoldGroup);
  const [keyword, setKeyword] = useState("");

  const activeRequest = useMemo(
    () => buildRankingRequest(board, goldGroup),
    [board, goldGroup]
  );
  const scopeKey = useMemo(
    () => buildRankingScopeKey(roleId, activeRequest),
    [roleId, activeRequest]
  );

  const [state, setState] = useState<RankingQueryState>(
    () => initialState ?? createEmptyRankingQueryState(roleId, scopeKey)
  );
  const controllerRef = useRef<RankingQueryController | null>(null);

  useEffect(() => {
    const controller = createRankingQueryController({
      initialRoleId: roleId,
      initialRequest: activeRequest,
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

  useEffect(() => {
    setKeyword("");
    if (!controllerRef.current) return;
    controllerRef.current.setScope(roleId, activeRequest);
  }, [roleId, activeRequest]);

  const handleQuery = () => {
    void controllerRef.current?.query(activeRequest);
  };

  useAutoFetch(autoLoad && !initialState ? scopeKey : null, handleQuery);

  const matchedData =
    state.status === "success" &&
    state.data &&
    state.data.roleId === roleId &&
    state.data.board === board &&
    (board !== "gold" ||
      (state.data.board === "gold" && state.data.group === goldGroup))
      ? state.data
      : null;

  const playerData: PlayerRanking | null =
    matchedData && (matchedData.board === "peak" || matchedData.board === "server")
      ? matchedData
      : null;

  const clubData: ClubRanking | null =
    matchedData && (matchedData.board === "club" || matchedData.board === "gold")
      ? matchedData
      : null;

  const normalizedKeyword = keyword.trim().toLowerCase();

  const filteredPlayerRows = useMemo(() => {
    if (!playerData) return [];
    if (!normalizedKeyword) return playerData.items;
    return playerData.items.filter(
      (row) =>
        (row.name?.toLowerCase().includes(normalizedKeyword) ?? false) ||
        row.playerId.toLowerCase().includes(normalizedKeyword) ||
        (row.serverId?.toLowerCase().includes(normalizedKeyword) ?? false)
    );
  }, [playerData, normalizedKeyword]);

  const filteredClubRows = useMemo(() => {
    if (!clubData) return [];
    if (!normalizedKeyword) return clubData.items;
    return clubData.items.filter(
      (row) =>
        (row.name?.toLowerCase().includes(normalizedKeyword) ?? false) ||
        row.clubId.toLowerCase().includes(normalizedKeyword) ||
        (row.serverId?.toLowerCase().includes(normalizedKeyword) ?? false) ||
        formatAllianceHint(row.alliance)
          .label.toLowerCase()
          .includes(normalizedKeyword)
    );
  }, [clubData, normalizedKeyword]);

  const activeGoldMeta =
    GOLD_GROUPS.find((g) => g.group === goldGroup) ?? GOLD_GROUPS[0]!;

  return (
    <div className="min-w-0 max-w-full space-y-3">
      {showBoardSelector && onBoardChange && (
        <Tabs<RankingBoardTab>
          value={board}
          onValueChange={onBoardChange}
          items={[
            { value: "peak", label: "巅峰榜" },
            { value: "server", label: "区服榜" },
            { value: "club", label: "俱乐部区域榜" },
            { value: "gold", label: "黄金积分榜" },
          ]}
        />
      )}

      {/* Gold Group Picker (single group query only, 1-5) */}
      {board === "gold" && (
        <div className="space-y-1.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
            <span className="font-medium text-[var(--ink-primary)]">
              选择黄金月度积分榜名次分组（每次仅查所选 100 名）
            </span>
            <span className="font-mono text-[var(--ink-muted)] tabular-nums">
              当前选择：{activeGoldMeta.startRank}–{activeGoldMeta.endRank} 名
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {GOLD_GROUPS.map((item) => {
              const selected = item.group === goldGroup;
              return (
                <button
                  key={item.group}
                  type="button"
                  onClick={() => setGoldGroup(item.group)}
                  aria-pressed={selected}
                  className={`cursor-pointer rounded-full px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                    selected
                      ? "bg-[var(--accent-primary)] text-white"
                      : "bg-[var(--surface-panel)] text-[var(--ink-secondary)] ring-1 ring-[var(--border-subtle)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  {item.startRank}–{item.endRank}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Action & Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative min-w-[160px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
          <Input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={
              board === "peak" || board === "server"
                ? "在当前结果中筛选玩家 / ID / 区服..."
                : "在当前结果中筛选俱乐部 / ID / 联盟..."
            }
            className="h-8 pl-8 text-[12px]"
          />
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
          {state.status === "loading"
            ? "查询中..."
            : board === "gold"
              ? `查询第 ${goldGroup} 组`
              : `查询${RANKING_BOARD_LABELS[board]}`}
        </Button>
      </div>

      {/* Scope & Safety Disclaimer */}
      <div className="space-y-1 text-[11px] leading-4 text-[var(--ink-muted)]">
        <p>{RANKING_CONNECT_WARNING}</p>
        {board === "club" && (
          <p>
            俱乐部区域榜仅反映当前区域榜单，尚无覆盖全服的依据；仅使用榜内公告按关键词推测联盟，不逐团补查。俱乐部 ID 不允许发起切磋。
          </p>
        )}
        {board === "gold" && (
          <p>
            黄金积分榜按所选分组单独查询（1–100 至 401–500），不跨组重排；金鱼榜与全服俱乐部总榜暂未开放。俱乐部 ID 不允许发起切磋。
          </p>
        )}
        {(board === "peak" || board === "server") && (
          <p>
            仅保留回包明确名次（保留并列、跳号与未知，不用行序或分数补排名）；玩家行点击「填入切磋」仅回填对手 ID，须手动确认发起切磋。
          </p>
        )}
      </div>

      {/* Error State */}
      {state.status === "error" && state.error && (
        <Alert tone="danger">{state.error}</Alert>
      )}

      {/* Loading State */}
      {state.status === "loading" && (
        <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-6 text-center text-[12px] text-[var(--ink-muted)]">
          正在连接游戏服查询{RANKING_BOARD_LABELS[board]}
          {board === "gold" ? `（第 ${goldGroup} 组）` : ""}...
        </div>
      )}

      {/* Idle State */}
      {state.status === "idle" && (
        <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-6 text-center text-[12px] text-[var(--ink-secondary)]">
          尚未查询。点击「
          {board === "gold"
            ? `查询第 ${goldGroup} 组`
            : `查询${RANKING_BOARD_LABELS[board]}`}
          」从游戏服读取最新榜单。
        </div>
      )}

      {/* Loaded Metadata Header */}
      {matchedData && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="accent">{RANKING_BOARD_LABELS[matchedData.board]}</Badge>
            {matchedData.board === "gold" && (
              <Badge tone="neutral" className="font-mono tabular-nums">
                第 {matchedData.group} 组 · 名次 {matchedData.startRank}–
                {matchedData.endRank}
              </Badge>
            )}
            <span className="font-mono text-[var(--ink-secondary)] tabular-nums">
              共 {matchedData.items.length} 条
              {normalizedKeyword
                ? `（筛选后 ${
                    playerData
                      ? filteredPlayerRows.length
                      : filteredClubRows.length
                  } 条）`
                : ""}
            </span>
          </div>
          <span className="font-mono text-[var(--ink-muted)] tabular-nums">
            核对时间：{formatShanghaiDateTime(matchedData.checkedAt)}
          </span>
        </div>
      )}

      {/* Player Boards: peak / server */}
      {playerData &&
        (playerData.items.length === 0 ? (
          <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-6 text-center text-[12px] text-[var(--ink-muted)]">
            当前{RANKING_BOARD_LABELS[playerData.board]}暂无上榜数据（空列表）。
          </div>
        ) : filteredPlayerRows.length === 0 ? (
          <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-6 text-center text-[12px] text-[var(--ink-muted)]">
            没有匹配「{keyword}」的玩家条目。
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-label={`${RANKING_BOARD_LABELS[playerData.board]}玩家列表`}
            className={`${
              compact ? "max-h-72" : "max-h-96"
            } overflow-auto rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)]`}
          >
            <table className="w-full min-w-[560px] border-collapse text-left text-[12px]">
              <thead className="sticky top-0 z-10 border-b border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[11px] text-[var(--ink-muted)]">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">
                    名次
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    玩家（ID）
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    区服
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    战力
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    积分
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    红淬
                  </th>
                  {onFillDuelTarget && (
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      切磋对象
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filteredPlayerRows.map((row) => {
                  const safeTargetId = parseSafeDuelTargetId(row.playerId);
                  return (
                    <tr
                      key={row.playerId}
                      className="transition-colors hover:bg-[var(--surface-fill)]/35"
                    >
                      <td className="px-3 py-2">
                        <Badge
                          tone={
                            row.rank !== null && row.rank <= 3
                              ? "accent"
                              : "neutral"
                          }
                          className="font-mono tabular-nums"
                        >
                          {formatRankDisplay(row.rank)}
                        </Badge>
                      </td>
                      <th scope="row" className="px-3 py-2 font-normal">
                        <div className="flex items-center gap-2">
                          {row.avatarUrl ? <img src={row.avatarUrl} alt={row.name ?? row.playerId} referrerPolicy="no-referrer" loading="lazy" className="h-7 w-7 shrink-0 rounded-full border border-[var(--border-subtle)] object-cover" /> : <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-fill)] text-[10px] font-semibold text-[var(--ink-secondary)]">{(row.name ?? row.playerId).slice(0, 1)}</div>}
                          <div className="min-w-0">
                            <div className="truncate font-medium text-[var(--ink-primary)]">{row.name ?? "未知玩家"}</div>
                            <div className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">ID {row.playerId}</div>
                          </div>
                        </div>
                      </th>
                      <td className="px-3 py-2 font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
                        {row.serverId ? `区服 ${row.serverId}` : "未知"}
                      </td>
                      <td
                        title={formatPowerDisplay(row.power)}
                        className="px-3 py-2 text-right font-mono text-[11px] font-semibold text-[var(--accent-primary)] tabular-nums dark:text-[var(--accent-primary)]"
                      >
                        {formatPowerCompact(row.power)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
                        {formatScoreDisplay(row.score)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
                        {formatScoreDisplay(row.redQuench)}
                      </td>
                      {onFillDuelTarget && (
                        <td className="px-3 py-2 text-right">
                          {safeTargetId !== null ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                onFillDuelTarget(
                                  String(safeTargetId),
                                  row.name
                                )
                              }
                            >
                              <Swords className="h-3 w-3" />
                              填入切磋
                            </Button>
                          ) : (
                            <span className="text-[11px] text-[var(--ink-muted)]">
                              不可切磋
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}

      {/* Club Boards: club / gold (NEVER renders duel action buttons) */}
      {clubData &&
        (clubData.items.length === 0 ? (
          <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-6 text-center text-[12px] text-[var(--ink-muted)]">
            当前{RANKING_BOARD_LABELS[clubData.board]}
            {clubData.board === "gold"
              ? `（第 ${clubData.group} 组 ${clubData.startRank}–${clubData.endRank} 名）`
              : ""}
            暂无上榜俱乐部（空列表）。
          </div>
        ) : filteredClubRows.length === 0 ? (
          <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-6 text-center text-[12px] text-[var(--ink-muted)]">
            没有匹配「{keyword}」的俱乐部条目。
          </div>
        ) : (
          <div className="space-y-2">
            <div
              tabIndex={0}
              role="region"
              aria-label={`${RANKING_BOARD_LABELS[clubData.board]}俱乐部列表`}
              className={`${
                compact ? "max-h-72" : "max-h-96"
              } overflow-auto rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)]`}
            >
              <table className="w-full min-w-[600px] border-collapse text-left text-[12px]">
                <thead className="sticky top-0 z-10 border-b border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[11px] text-[var(--ink-muted)]">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">
                      名次
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      俱乐部（ID）
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      区服
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      战力
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      积分
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      红淬
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      联盟推测
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {filteredClubRows.map((row) => {
                    const allianceMeta = formatAllianceHint(row.alliance);
                    return (
                      <tr
                        key={row.clubId}
                        className="transition-colors hover:bg-[var(--surface-fill)]/35"
                      >
                        <td className="px-3 py-2">
                          <Badge
                            tone={
                              row.rank !== null && row.rank <= 3
                                ? "accent"
                                : "neutral"
                            }
                            className="font-mono tabular-nums"
                          >
                            {formatRankDisplay(row.rank)}
                          </Badge>
                        </td>
                        <th scope="row" className="px-3 py-2 font-normal">
                          <div className="font-medium text-[var(--ink-primary)]">
                            {row.name ?? "未知俱乐部"}
                          </div>
                          <div className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
                            俱乐部 ID {row.clubId}
                          </div>
                        </th>
                        <td className="px-3 py-2 font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
                          {row.serverId ? `区服 ${row.serverId}` : "未知"}
                        </td>
                        <td
                          title={formatPowerDisplay(row.power)}
                          className="px-3 py-2 text-right font-mono text-[11px] font-semibold text-[var(--accent-primary)] tabular-nums dark:text-[var(--accent-primary)]"
                        >
                          {formatPowerCompact(row.power)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
                          {formatScoreDisplay(row.score)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
                          {formatScoreDisplay(row.redQuench)}
                        </td>
                        <td className="max-w-[220px] px-3 py-2">
                          <Badge
                            tone={allianceMeta.tone}
                            className={ALLIANCE_BADGE_CLASS}
                          >
                            {allianceMeta.label}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] leading-4 text-[var(--ink-muted)]">
              {ALLIANCE_INFERENCE_DISCLAIMER}
            </p>
          </div>
        ))}
    </div>
  );
}

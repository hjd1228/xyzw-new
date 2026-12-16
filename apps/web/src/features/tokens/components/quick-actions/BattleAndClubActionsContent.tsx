import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Mountain, RefreshCw, Search, Swords } from "lucide-react";
import type { RoleSummary } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Tabs } from "@/components/ui/Tabs";
import { ApiClientError } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import {
  executeRoleActionRaw,
  fetchBattleReportDetailRaw,
  useBattleReportDetailQuery,
  useBattleReportsQuery,
  useRoleActionMutation,
  type ActionResponse,
  type BattleReportDetailExpectation,
  type ReportListItem,
  type ReportMode,
} from "@/features/game/api";
import { CampPreviewCard } from "@/features/game/components/CampPreviewCard";
import { CampStrategyCard } from "@/features/game/components/CampStrategyCard";
import { ClubTowerProgressSection } from "@/features/game/components/ClubTowerProgressSection";
import { DuelReportDetailCard } from "@/features/game/components/DuelReportDetailCard";
import {
  RankingBoardsSection,
  type RankingBoardTab,
} from "@/features/game/components/RankingBoardsSection";
import { WarMonthlyReportView } from "@/features/game/components/WarMonthlyReportView";
import { WarStandingsDetail } from "@/features/game/components/WarStandingsDetail";
import {
  createDuelFlowController,
  createEmptyDuelFlowState,
  createEmptyOpponentQueryState,
  createOpponentQueryController,
  formatDuelResult,
  parseSafeDuelTargetId,
  type DuelFlowController,
  type DuelFlowState,
  type OpponentQueryController,
  type OpponentQueryState,
} from "@/features/game/rankings";
import {
  getRecentShanghaiWeekdays,
  getTodayShanghaiDate,
} from "@/features/game/reportCanvasExport";
import {
  ALLIANCE_BADGE_CLASS,
  ANNOUNCEMENT_SYNC_WARNING,
  formatAllianceHint,
  formatWarOutcome,
  formatWarSyncNotice,
  validateBattleReportDetail,
} from "@/features/game/warAnalytics";

interface ActionProps {
  role: RoleSummary;
  onClose: () => void;
}

interface SelectedQuickReport {
  id: string;
  date?: string;
  expectedTargetId?: string;
}

function ReportListSection({
  roleId,
  mode,
  emptyText,
  selectedReport: controlledSelectedReport,
  onSelectedReportChange,
}: {
  roleId: string;
  mode: ReportMode;
  emptyText: string;
  selectedReport?: SelectedQuickReport | null;
  onSelectedReportChange?: (target: SelectedQuickReport | null) => void;
}) {
  const reportsQuery = useBattleReportsQuery({ roleId, mode }, true);
  const [internalSelected, setInternalSelected] =
    useState<SelectedQuickReport | null>(null);
  const selected =
    controlledSelectedReport !== undefined
      ? controlledSelectedReport
      : internalSelected;
  const setSelected = (next: SelectedQuickReport | null) => {
    if (onSelectedReportChange) {
      onSelectedReportChange(next);
    } else {
      setInternalSelected(next);
    }
  };

  useEffect(() => {
    setInternalSelected(null);
  }, [roleId, mode]);

  const items = reportsQuery.data?.items ?? [];

  const detailExpectation: BattleReportDetailExpectation | null =
    useMemo(() => {
      if (!selected?.id) return null;
      const matchedRow = items.find((row) => row.id === selected.id);
      const knownDate =
        selected.date ??
        (matchedRow && "kind" in matchedRow ? matchedRow.date : undefined);
      const knownTargetId =
        selected.expectedTargetId ??
        (matchedRow && !("kind" in matchedRow) && matchedRow.mode === "duel"
          ? matchedRow.duel?.targetId
          : undefined);
      return {
        id: selected.id,
        roleId,
        mode,
        date: knownDate,
        expectedTargetId: knownTargetId,
      };
    }, [selected, items, roleId, mode]);

  const detailQuery = useBattleReportDetailQuery(detailExpectation);
  const detailCheck = useMemo(() => {
    if (!detailExpectation || !detailQuery.data) return null;
    return validateBattleReportDetail(detailQuery.data, detailExpectation);
  }, [detailExpectation, detailQuery.data]);
  const detail = detailCheck?.ok ? detailCheck.data : null;
  const detailErrorMessage = detailQuery.isError
    ? detailQuery.error instanceof Error && detailQuery.error.message
      ? detailQuery.error.message
      : "加载战报详情失败"
    : detailCheck && !detailCheck.ok
      ? detailCheck.error
      : null;

  return (
    <div className="min-w-0 max-w-full space-y-3">
      {reportsQuery.isError && (
        <Alert tone="danger">
          {reportsQuery.error instanceof Error && reportsQuery.error.message
            ? reportsQuery.error.message
            : "读取战报列表失败"}
        </Alert>
      )}

      {reportsQuery.isPending ? (
        <div className="rounded-[12px] border border-[var(--border-subtle)] p-5 text-center text-[12px] text-[var(--ink-muted)]">
          正在加载战报记录...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-[12px] border border-[var(--border-subtle)] p-5 text-center text-[12px] text-[var(--ink-secondary)]">
          {emptyText}
        </div>
      ) : (
        <div className="max-h-56 overflow-y-auto divide-y divide-[var(--border-subtle)] rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)]">
          {items.map((item: ReportListItem) => {
            const isSelected = selected?.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() =>
                  setSelected(
                    selected?.id === item.id
                      ? null
                      : {
                          id: item.id,
                          date: "kind" in item ? item.date : undefined,
                          expectedTargetId:
                            !("kind" in item) && item.mode === "duel"
                              ? item.duel?.targetId
                              : undefined,
                        }
                  )
                }
                className={`flex w-full min-w-0 items-start justify-between gap-2 px-3.5 py-2.5 text-left text-[12px] transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-[var(--accent-primary-soft)]/45"
                    : "hover:bg-[var(--surface-fill)]/50"
                }`}
              >
                {"kind" in item ? (
                  <>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[var(--ink-primary)]">
                        <Badge tone="accent">{item.date}</Badge>
                        {item.mode === "peach" && (
                          <Badge tone={formatWarOutcome(item.outcome).tone}>
                            本方{formatWarOutcome(item.outcome).label}
                          </Badge>
                        )}
                        <span className="break-words">
                          {item.own.name ?? "本方俱乐部"} vs{" "}
                          {item.opponent?.name ?? "缺少可确认的对手数据"}
                        </span>
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center gap-1">
                        <Badge
                          tone={formatAllianceHint(item.own.alliance).tone}
                          className={ALLIANCE_BADGE_CLASS}
                        >
                          本方：{formatAllianceHint(item.own.alliance).label}
                        </Badge>
                        {item.opponent && (
                          <Badge
                            tone={
                              formatAllianceHint(item.opponent.alliance).tone
                            }
                            className={ALLIANCE_BADGE_CLASS}
                          >
                            对手：
                            {formatAllianceHint(item.opponent.alliance).label}
                          </Badge>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
                        本方 {item.own.memberCount} 人 · 击杀 {item.own.kills}
                        {item.mode === "club_war" &&
                        item.own.pills !== undefined
                          ? ` · 用丹 ${item.own.pills}`
                          : ""}
                        {item.opponent
                          ? ` ｜ 对手 ${item.opponent.memberCount} 人 · 击杀 ${item.opponent.kills}`
                          : " ｜ 缺少可确认的对手数据"}
                      </div>
                    </div>
                    <Badge tone="neutral" className="shrink-0">
                      查看成员
                    </Badge>
                  </>
                ) : (
                  <>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.mode === "duel" ? (
                          <Badge tone={formatDuelResult(item.result).tone}>
                            {formatDuelResult(item.result).label}
                          </Badge>
                        ) : (
                          <Badge
                            tone={
                              item.result === "win"
                                ? "ok"
                                : item.result === "loss"
                                  ? "danger"
                                  : "neutral"
                            }
                          >
                            {item.result === "win"
                              ? "胜"
                              : item.result === "loss"
                                ? "负"
                                : "记录"}
                          </Badge>
                        )}
                        <span className="break-words font-semibold text-[var(--ink-primary)]">
                          {item.opponentName ?? "未知对手"}
                        </span>
                        {item.opponentServer && (
                          <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                            区服 {item.opponentServer}
                          </span>
                        )}
                        {item.duel && (
                          <Badge tone="neutral" className="font-mono text-[10px]">
                            {item.duel.targetVerified
                              ? `已核对 ID ${item.duel.targetId}`
                              : `请求目标 ID ${item.duel.targetId}`}
                          </Badge>
                        )}
                        {item.direction && (
                          <Badge tone="neutral">
                            {item.direction === "attack" ? "进攻" : "防守"}
                          </Badge>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                        {new Date(item.foughtAt).toLocaleString()}
                        {item.rounds ? ` · ${item.rounds} 回合` : ""}
                        {item.powerOpponent ? ` · 对手战力 ${item.powerOpponent}` : ""}
                      </div>
                    </div>
                  </>
                )}
              </button>
            );
          })}
        </div>
      )}

      {selected?.id &&
        (detailQuery.isPending || (detailQuery.isFetching && !detail)) && (
          <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 text-center text-[12px] text-[var(--ink-muted)]">
            正在加载战报明细...
          </div>
        )}

      {selected?.id && !detailQuery.isFetching && detailErrorMessage && (
        <Alert tone="danger">{detailErrorMessage}</Alert>
      )}

      {selected?.id &&
        !detailErrorMessage &&
        detail &&
        "kind" in detail &&
        detail.kind === "standings" && (
          <WarStandingsDetail
            key={`${detail.roleId}:${detail.id}:${detail.updatedAt}`}
            report={detail}
            expectedRoleId={roleId}
            onRefreshReport={() => void detailQuery.refetch()}
          />
        )}

      {selected?.id &&
        !detailErrorMessage &&
        detail &&
        !("kind" in detail) &&
        detail.mode === "duel" && (
          <DuelReportDetailCard
            key={`${detail.roleId}:${detail.id}:${detailExpectation?.expectedTargetId ?? ""}`}
            report={detail}
            expectedRoleId={roleId}
            expectedReportId={selected.id}
            expectedTargetId={detailExpectation?.expectedTargetId}
            compact
          />
        )}

      {selected?.id &&
        !detailErrorMessage &&
        detail &&
        !("kind" in detail) &&
        detail.mode !== "duel" && (
        <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5 space-y-2 text-[12px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[var(--ink-primary)]">
              对阵详情 · vs {detail.opponentName ?? "未知对手"}
              {detail.opponentServer ? ` (${detail.opponentServer})` : ""}
            </span>
            <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
              {new Date(detail.foughtAt).toLocaleString()}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 font-mono text-[11px] tabular-nums">
            <div className="rounded-[8px] bg-[var(--surface-fill)]/55 px-2.5 py-1.5">
              <div className="text-[10px] text-[var(--ink-muted)]">结果</div>
              <div className="font-semibold text-[var(--ink-primary)]">
                {detail.result === "win"
                  ? "胜利"
                  : detail.result === "loss"
                    ? "战败"
                    : "未知"}
              </div>
            </div>
            <div className="rounded-[8px] bg-[var(--surface-fill)]/55 px-2.5 py-1.5">
              <div className="text-[10px] text-[var(--ink-muted)]">回合</div>
              <div className="font-semibold text-[var(--ink-primary)]">
                {detail.rounds ?? "—"}
              </div>
            </div>
            <div className="rounded-[8px] bg-[var(--surface-fill)]/55 px-2.5 py-1.5">
              <div className="text-[10px] text-[var(--ink-muted)]">我方战力</div>
              <div className="font-semibold text-[var(--ink-primary)]">
                {detail.powerSelf ?? "—"}
              </div>
            </div>
            <div className="rounded-[8px] bg-[var(--surface-fill)]/55 px-2.5 py-1.5">
              <div className="text-[10px] text-[var(--ink-muted)]">对手战力</div>
              <div className="font-semibold text-[var(--ink-primary)]">
                {detail.powerOpponent ?? "—"}
              </div>
            </div>
          </div>
          {detail.notes && (
            <p className="text-[12px] text-[var(--ink-secondary)]">
              {detail.notes}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/* ================= 1. 切磋 / 竞技场 / 俱乐部 ================= */
export interface ClubPvpContentProps extends ActionProps {
  initialTargetId?: string;
  initialOpponentState?: OpponentQueryState;
  initialDuelState?: DuelFlowState;
}

export function ClubPvpContent({
  role,
  onClose,
  initialTargetId = "",
  initialOpponentState,
  initialDuelState,
}: ClubPvpContentProps) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<
    "duel" | "arena" | "rankings" | "greatRoute" | "friends" | "club"
  >("duel");
  const [rankingBoard, setRankingBoard] = useState<RankingBoardTab>("peak");
  const [targetId, setTargetId] = useState(initialTargetId);
  const [listKeyword, setListKeyword] = useState("");
  const [actionResult, setActionResult] = useState<ActionResponse | null>(null);
  const [opponentState, setOpponentState] = useState<OpponentQueryState>(
    () =>
      initialOpponentState ??
      createEmptyOpponentQueryState(role.id, initialTargetId)
  );
  const [duelState, setDuelState] = useState<DuelFlowState>(
    () =>
      initialDuelState ?? createEmptyDuelFlowState(role.id, initialTargetId)
  );
  const [notice, setNotice] = useState<{
    tone: "ok" | "info" | "warn" | "danger";
    message: string;
  } | null>(null);

  const actionMutation = useRoleActionMutation(role.id);
  const opponentControllerRef = useRef<OpponentQueryController | null>(null);
  const duelControllerRef = useRef<DuelFlowController | null>(null);

  useEffect(() => {
    setTargetId(initialTargetId);
    setActionResult(null);
    setNotice(null);

    const opponentController = createOpponentQueryController({
      initialRoleId: role.id,
      initialTargetInput: initialTargetId,
      fetchOpponent: (reqRoleId, reqTargetId, signal) =>
        executeRoleActionRaw(
          reqRoleId,
          { actionId: "opponent", targetId: reqTargetId },
          signal
        ),
      onStateChange: setOpponentState,
    });
    const duelController = createDuelFlowController({
      initialRoleId: role.id,
      initialTargetInput: initialTargetId,
      submitDuel: (reqRoleId, reqTargetId) =>
        executeRoleActionRaw(reqRoleId, {
          actionId: "duel",
          targetId: reqTargetId,
        }),
      fetchDuelDetail: (reportId, signal) =>
        fetchBattleReportDetailRaw(reportId, signal),
      onDuelSubmitted: (reqRoleId, meta) => {
        const refetchType = meta.stale ? "none" : "active";
        for (const queryKey of [
          queryKeys.gameBattleReports(reqRoleId, "duel"),
          queryKeys.gameBattleReports(reqRoleId, undefined),
          queryKeys.gameBattleReports(undefined, "duel"),
          queryKeys.gameBattleReports(undefined, undefined),
        ]) {
          void queryClient.invalidateQueries({ queryKey, refetchType });
        }
      },
      onStateChange: setDuelState,
    });

    opponentControllerRef.current = opponentController;
    duelControllerRef.current = duelController;
    if (!initialOpponentState) {
      setOpponentState(opponentController.getState());
    }
    if (!initialDuelState) {
      setDuelState(duelController.getState());
    }

    return () => {
      opponentController.dispose();
      duelController.dispose();
      if (opponentControllerRef.current === opponentController) {
        opponentControllerRef.current = null;
      }
      if (duelControllerRef.current === duelController) {
        duelControllerRef.current = null;
      }
    };
  }, [role.id, queryClient]);

  const duelBusy =
    duelState.actionInFlight ||
    duelState.phase === "submitting" ||
    duelState.phase === "loading_detail";
  const opponentLoading =
    opponentState.status === "loading" &&
    opponentState.roleId === role.id &&
    opponentState.targetInput === targetId;
  const currentSafeTargetId = parseSafeDuelTargetId(targetId);
  const isOpponentScopeCurrent =
    opponentState.roleId === role.id && opponentState.targetInput === targetId;
  const matchedOpponent =
    isOpponentScopeCurrent &&
    opponentState.status === "success" &&
    opponentState.data &&
    opponentState.data.roleId === role.id &&
    currentSafeTargetId !== null &&
    opponentState.data.targetId === currentSafeTargetId
      ? opponentState.data
      : null;
  const isDuelScopeCurrent =
    duelState.roleId === role.id && duelState.targetInput === targetId;
  const matchedDuel =
    isDuelScopeCurrent &&
    duelState.phase === "success" &&
    duelState.data &&
    duelState.data.roleId === role.id &&
    currentSafeTargetId !== null &&
    duelState.data.expectedTargetId === String(currentSafeTargetId)
      ? duelState.data
      : null;

  const filteredListItems = useMemo(() => {
    const raw = actionResult?.items ?? [];
    const q = listKeyword.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        String(item.id).toLowerCase().includes(q) ||
        (item.server?.toLowerCase().includes(q) ?? false)
    );
  }, [actionResult?.items, listKeyword]);

  const handleTargetInputChange = (nextValue: string) => {
    setTargetId(nextValue);
    opponentControllerRef.current?.setScope(role.id, nextValue);
    duelControllerRef.current?.setScope(role.id, nextValue);
    setNotice(null);
  };

  const handleFillDuelTarget = (
    nextTargetId: string,
    playerName: string | null
  ) => {
    const safeId = parseSafeDuelTargetId(nextTargetId);
    if (safeId === null) {
      setNotice({
        tone: "warn",
        message: "该玩家 ID 无法无损转换为正安全整数，不允许填入切磋对象。",
      });
      return;
    }
    const nextValue = String(safeId);
    setTargetId(nextValue);
    setActionResult(null);
    opponentControllerRef.current?.setScope(role.id, nextValue);
    opponentControllerRef.current?.invalidate();
    duelControllerRef.current?.setScope(role.id, nextValue);
    duelControllerRef.current?.invalidate();
    setTab("duel");
    setNotice({
      tone: "info",
      message: `已将玩家${playerName ? `「${playerName}」` : ""}（ID ${safeId}）填入切磋对象，请核对后手动点击「发起切磋」。`,
    });
  };

  const handleQueryOpponent = () => {
    setNotice(null);
    void opponentControllerRef.current?.query(targetId);
  };

  const handleSubmitDuel = () => {
    setNotice(null);
    void duelControllerRef.current?.submit(targetId);
  };

  const handleClose = () => {
    opponentControllerRef.current?.dispose();
    duelControllerRef.current?.dispose();
    onClose();
  };

  const runSimpleAction = async (
    actionId: "friends" | "club" | "arena.records" | "rank.greatRoute",
    label: string
  ) => {
    setNotice(null);
    setActionResult(null);
    try {
      const res = await actionMutation.mutateAsync({ actionId });
      setActionResult(res);
      const count =
        actionId === "rank.greatRoute"
          ? (res.greatRoute?.items.length ?? 0)
          : (res.items?.length ?? res.count ?? 0);
      setNotice({
        tone: "ok",
        message:
          actionId === "rank.greatRoute" && res.greatRoute
            ? `已同步伟大航路积分榜（${res.greatRoute.date} · 岛屿类型 ${res.greatRoute.warType} · 共 ${count} 条）。`
            : `已同步${label}（共 ${count} 条）。`,
      });
    } catch (error) {
      setActionResult(null);
      if (
        actionId === "rank.greatRoute" &&
        error instanceof ApiClientError &&
        error.status === 409
      ) {
        setNotice({
          tone: "warn",
          message:
            "尚未到本月首个周六或当前岛屿类型超出范围（18–25），暂无法查询伟大航路积分榜。",
        });
      } else {
        setNotice({
          tone: "danger",
          message:
            error instanceof ApiClientError ? error.message : `同步${label}失败`,
        });
      }
    }
  };

  const greatRoute = actionResult?.greatRoute;

  return (
    <div className="min-w-0 max-w-full space-y-4">
      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

      <Tabs
        value={tab}
        onValueChange={(v) => {
          setTab(v as typeof tab);
          setActionResult(null);
          setListKeyword("");
          setNotice(null);
          opponentControllerRef.current?.invalidate();
          duelControllerRef.current?.invalidate();
        }}
        items={[
          { value: "duel", label: "指定切磋" },
          { value: "arena", label: "竞技场历史" },
          { value: "rankings", label: "榜单查询" },
          { value: "greatRoute", label: "伟大航路" },
          { value: "friends", label: "好友列表" },
          { value: "club", label: "俱乐部成员" },
        ]}
      />

      {tab === "arena" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] text-[var(--ink-secondary)]">
              同步竞技场攻守历史记录（直连 actionId: arena.records）
            </span>
            <Button
              size="sm"
              disabled={actionMutation.isPending || duelBusy}
              onClick={() =>
                void runSimpleAction("arena.records", "竞技场历史战报")
              }
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${actionMutation.isPending ? "animate-spin" : ""}`}
              />
              同步竞技场战报
            </Button>
          </div>
          <ReportListSection
            roleId={role.id}
            mode="arena"
            emptyText="暂无竞技场历史战报，点击「同步竞技场战报」从游戏服拉取。"
          />
        </div>
      )}

      {tab === "duel" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              inputMode="numeric"
              value={targetId}
              onChange={(e) => handleTargetInputChange(e.target.value)}
              placeholder="输入对手正整数玩家 ID"
              className="min-w-[160px] flex-1 font-mono"
            />
            <Button
              size="sm"
              variant="secondary"
              disabled={duelBusy || opponentLoading}
              onClick={handleQueryOpponent}
            >
              <Search className="h-3.5 w-3.5" />
              {opponentLoading ? "查询中..." : "查对手阵容"}
            </Button>
            <Button size="sm" disabled={duelBusy} onClick={handleSubmitDuel}>
              <Swords className="h-3.5 w-3.5" />
              {duelBusy ? "切磋中..." : "发起切磋"}
            </Button>
          </div>

          <p className="text-[11px] leading-4 text-[var(--ink-muted)]">
            每次确认仅发起 1 场切磋，失败不自动重发；俱乐部 ID 与榜单行号不允许作为切磋对象。
          </p>

          {opponentLoading && (
            <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-3 text-center text-[12px] text-[var(--ink-muted)]">
              正在查询对手 ID {opponentState.targetId} 阵容...
            </div>
          )}

          {isOpponentScopeCurrent &&
            opponentState.status === "error" &&
            opponentState.error && (
              <Alert tone="danger">{opponentState.error}</Alert>
            )}

          {matchedOpponent && (
            <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-fill)]/55 p-3 space-y-2 text-[12px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-[var(--ink-primary)]">
                  对手 ID{" "}
                  <code className="font-mono tabular-nums">
                    {matchedOpponent.targetId}
                  </code>{" "}
                  出战阵容
                </div>
                {matchedOpponent.verified ? (
                  <Badge tone="ok" className="font-mono text-[10px]">
                    已核实目标 ID {matchedOpponent.targetId}
                  </Badge>
                ) : (
                  <Badge tone="warn" className="font-mono text-[10px]">
                    未核实目标身份
                  </Badge>
                )}
              </div>
              {!matchedOpponent.verified && (
                <p className="text-[11px] leading-4 text-[var(--status-warn)]">
                  游戏回包未提供目标身份字段，目标 ID{" "}
                  {matchedOpponent.targetId} 未核实，阵容结果仅供参考。
                </p>
              )}
              {matchedOpponent.heroes.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 font-mono">
                  {matchedOpponent.heroes.map((h) => (
                    <Badge key={h.slot} tone="accent">
                      #{h.slot} {h.name ?? `武将 ${h.heroId}`}
                      {h.level !== undefined ? ` Lv.${h.level}` : ""}
                    </Badge>
                  ))}
                </div>
              ) : (
                <div className="text-[11px] text-[var(--ink-muted)]">
                  对手 ID {matchedOpponent.targetId} 当前未返回出战武将。
                </div>
              )}
            </div>
          )}

          {isDuelScopeCurrent && duelState.phase === "loading_detail" && (
            <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-3 text-center text-[12px] text-[var(--ink-muted)]">
              {duelState.notice ?? "正在核对并加载切磋战报详情..."}
            </div>
          )}

          {isDuelScopeCurrent &&
            duelState.phase === "warning" &&
            duelState.notice && <Alert tone="warn">{duelState.notice}</Alert>}

          {isDuelScopeCurrent &&
            duelState.phase === "error" &&
            duelState.error && <Alert tone="danger">{duelState.error}</Alert>}

          {matchedDuel && (
            <div className="space-y-2.5">
              {duelState.notice && <Alert tone="ok">{duelState.notice}</Alert>}
              <DuelReportDetailCard
                key={`${matchedDuel.roleId}:${matchedDuel.report.id}:${matchedDuel.expectedTargetId}`}
                report={matchedDuel.report}
                expectedRoleId={role.id}
                expectedReportId={matchedDuel.report.id}
                expectedTargetId={matchedDuel.expectedTargetId}
                compact
              />
            </div>
          )}

          <ReportListSection
            roleId={role.id}
            mode="duel"
            emptyText="暂无切磋战报记录，输入对手玩家 ID 发起切磋后自动入库。"
          />
        </div>
      )}

      {tab === "rankings" && (
        <RankingBoardsSection
          roleId={role.id}
          board={rankingBoard}
          onBoardChange={setRankingBoard}
          showBoardSelector
          onFillDuelTarget={handleFillDuelTarget}
          compact
        />
      )}

      {tab === "greatRoute" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] text-[var(--ink-secondary)]">
              本月伟大航路积分榜（按本月首个周六定岛、第四个周日计榜）
            </span>
            <Button
              size="sm"
              variant="secondary"
              disabled={actionMutation.isPending || duelBusy}
              onClick={() =>
                void runSimpleAction("rank.greatRoute", "伟大航路积分榜")
              }
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${actionMutation.isPending ? "animate-spin" : ""}`}
              />
              查询伟大航路
            </Button>
          </div>

          {greatRoute ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2 text-[11px] font-mono">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone="accent">日期 {greatRoute.date}</Badge>
                  <Badge tone="neutral">岛屿类型 {greatRoute.warType}</Badge>
                </div>
                <span className="text-[var(--ink-muted)] tabular-nums">
                  共 {greatRoute.items.length} 条
                </span>
              </div>
              {greatRoute.items.length === 0 ? (
                <div className="rounded-[12px] border border-[var(--border-subtle)] p-5 text-center text-[12px] text-[var(--ink-muted)]">
                  当前伟大航路积分榜暂无上榜数据。
                </div>
              ) : (
                <div className="max-h-60 overflow-y-auto divide-y divide-[var(--border-subtle)] rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[12px]">
                  {greatRoute.items.map((row) => (
                    <div
                      key={`${row.id}-${row.rank}`}
                      className="flex items-center justify-between gap-2 px-3.5 py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <Badge
                          tone={row.rank <= 3 ? "accent" : "neutral"}
                          className="font-mono tabular-nums"
                        >
                          #{row.rank}
                        </Badge>
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[var(--ink-primary)]">
                            {row.name}
                          </div>
                          <div className="font-mono text-[10px] text-[var(--ink-muted)]">
                            {row.serverId ? `区服 ${row.serverId} · ` : ""}
                            ID {row.id}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] font-semibold text-[var(--accent-primary)] tabular-nums">
                        积分 {row.score.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-[12px] border border-[var(--border-subtle)] p-5 text-center text-[12px] text-[var(--ink-muted)]">
              点击右上角「查询伟大航路」读取本月积分榜。
            </div>
          )}
        </div>
      )}

      {(tab === "friends" || tab === "club") && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative min-w-[160px] flex-1 max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
              <Input
                value={listKeyword}
                onChange={(e) => setListKeyword(e.target.value)}
                placeholder="筛选昵称 / ID / 区服..."
                className="h-8 pl-8 text-[12px]"
              />
            </div>
            <Button
              size="sm"
              variant="secondary"
              disabled={actionMutation.isPending || duelBusy}
              onClick={() =>
                void runSimpleAction(
                  tab,
                  tab === "friends" ? "好友列表" : "本俱乐部成员"
                )
              }
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${actionMutation.isPending ? "animate-spin" : ""}`}
              />
              从游戏服同步
            </Button>
          </div>

          {actionResult?.items && actionResult.items.length > 0 ? (
            filteredListItems.length === 0 ? (
              <div className="rounded-[12px] border border-[var(--border-subtle)] p-5 text-center text-[12px] text-[var(--ink-muted)]">
                没有匹配「{listKeyword}」的条目。
              </div>
            ) : (
              <div className="max-h-60 overflow-y-auto divide-y divide-[var(--border-subtle)] rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[12px]">
                {filteredListItems.map((item) => {
                  const safeTargetId = parseSafeDuelTargetId(item.id);
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 px-3.5 py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        {item.rank !== undefined && item.rank > 0 && (
                          <Badge tone="accent" className="font-mono">
                            #{item.rank}
                          </Badge>
                        )}
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[var(--ink-primary)]">
                            {item.name}
                          </div>
                          <div className="font-mono text-[10px] text-[var(--ink-muted)]">
                            {item.server ? `区服 ${item.server} · ` : ""}
                            ID {item.id}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
                          {item.power ??
                            (item.score !== undefined
                              ? `积分 ${item.score}`
                              : `ID ${item.id}`)}
                        </span>
                        {safeTargetId !== null && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              handleFillDuelTarget(
                                String(safeTargetId),
                                item.name
                              )
                            }
                          >
                            <Swords className="h-3 w-3" />
                            填入切磋
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="rounded-[12px] border border-[var(--border-subtle)] p-5 text-center text-[12px] text-[var(--ink-muted)]">
              点击右上角「从游戏服同步」拉取最新
              {tab === "friends" ? "好友列表" : "本俱乐部成员名册"}。
            </div>
          )}
        </div>
      )}

      <div className="flex justify-end border-t border-[var(--border-subtle)] pt-3">
        <Button variant="secondary" onClick={handleClose}>
          关闭
        </Button>
      </div>
    </div>
  );
}

/* ================= 2. 盐场战报 ================= */
export function SaltWarReportContent({ role, onClose }: ActionProps) {
  const [viewTab, setViewTab] = useState<"list" | "monthly">("list");
  const [date, setDate] = useState("");
  const [includeAnnouncements, setIncludeAnnouncements] = useState(false);
  const [monthlyMonth, setMonthlyMonth] = useState<string>(() =>
    getTodayShanghaiDate().slice(0, 7)
  );
  const [selectedReport, setSelectedReport] =
    useState<SelectedQuickReport | null>(null);
  const [notice, setNotice] = useState<{
    tone: "ok" | "danger";
    message: string;
  } | null>(null);
  const actionMutation = useRoleActionMutation(role.id);

  const handleSync = async () => {
    setNotice(null);
    try {
      const res = await actionMutation.mutateAsync({
        actionId: "salt",
        date: date.trim() || undefined,
        ...(includeAnnouncements ? { includeAnnouncements: true } : {}),
      });
      const count = res.count ?? 0;
      setNotice({
        tone: "ok",
        message: formatWarSyncNotice({
          label: "盐场战报",
          count,
          includeAnnouncements,
        }),
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "同步盐场战报失败",
      });
    }
  };

  return (
    <div className="min-w-0 max-w-full space-y-4">
      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="date"
              max={getTodayShanghaiDate()}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              aria-label="选择盐场日期（留空默认最近周六）"
              className="w-40 font-mono text-xs"
            />
            <span className="text-[11px] text-[var(--ink-muted)]">
              留空默认同步最近周六
            </span>
          </div>
          <Button
            size="sm"
            disabled={actionMutation.isPending}
            onClick={() => void handleSync()}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${actionMutation.isPending ? "animate-spin" : ""}`}
            />
            同步盐场战报
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-1 text-[11px]">
          <span className="text-[var(--ink-muted)]">最近周六：</span>
          {getRecentShanghaiWeekdays(6, 4).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDate(d)}
              className={`cursor-pointer rounded-full px-2 py-0.5 font-mono transition-colors ${
                date === d
                  ? "bg-[var(--accent-primary)] text-white"
                  : "bg-[var(--surface-fill)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              }`}
            >
              {d.slice(5)}
            </button>
          ))}
        </div>
        <div className="space-y-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-2.5 py-2">
          <label className="inline-flex cursor-pointer items-center gap-2 text-[12px] font-medium text-[var(--ink-primary)]">
            <input
              type="checkbox"
              aria-label="同步时查询俱乐部公告"
              checked={includeAnnouncements}
              onChange={(e) => setIncludeAnnouncements(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-[var(--accent-primary)]"
            />
            <span>同步时查询俱乐部公告（可能顶号）</span>
          </label>
          <p className="text-[10px] leading-4 text-[var(--ink-muted)]">
            {ANNOUNCEMENT_SYNC_WARNING}
          </p>
        </div>
      </div>

      <Tabs<"list" | "monthly">
        value={viewTab}
        onValueChange={setViewTab}
        items={[
          { value: "list", label: "单场明细" },
          { value: "monthly", label: "赛程与月报" },
        ]}
      />

      {viewTab === "monthly" ? (
        <WarMonthlyReportView
          roleId={role.id}
          roleName={role.name}
          mode="club_war"
          month={monthlyMonth}
          onMonthChange={setMonthlyMonth}
          compact
          enabled={viewTab === "monthly"}
          onOpenReport={(reportId, meta) => {
            setSelectedReport({ id: reportId, date: meta.date });
            setViewTab("list");
          }}
          onSelectSyncDate={(d) => setDate(d)}
        />
      ) : (
        <ReportListSection
          roleId={role.id}
          mode="club_war"
          emptyText="暂无盐场结构化战报，点击「同步盐场战报」拉取。"
          selectedReport={selectedReport}
          onSelectedReportChange={setSelectedReport}
        />
      )}

      <div className="flex justify-end border-t border-[var(--border-subtle)] pt-3">
        <Button variant="secondary" onClick={onClose}>
          关闭
        </Button>
      </div>
    </div>
  );
}

/* ================= 3. 营地挑战 ================= */
export function CampChallengeContent({ role, onClose }: ActionProps) {
  const [notice, setNotice] = useState<{
    tone: "ok" | "danger";
    message: string;
  } | null>(null);
  const actionMutation = useRoleActionMutation(role.id);

  const handleSync = async () => {
    setNotice(null);
    try {
      const res = await actionMutation.mutateAsync({ actionId: "camp" });
      setNotice({
        tone: "ok",
        message: `营地战报同步完成（${res.count ?? 0} 条记录）。`,
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "同步营地战报失败",
      });
    }
  };

  return (
    <div className="space-y-4">
      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}
      <CampStrategyCard roleId={role.id} roleName={role.name} compact />
      <CampPreviewCard roleId={role.id} roleName={role.name} compact />

      <div className="space-y-3 border-t border-[var(--border-subtle)] pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12px] text-[var(--ink-secondary)]">
            战报同步与预览相互独立；自动挑战与领奖请在「任务设置 → 俱乐部 → 营地」开启并由调度器执行
          </span>
          <Button
            size="sm"
            disabled={actionMutation.isPending}
            onClick={() => void handleSync()}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${actionMutation.isPending ? "animate-spin" : ""}`}
            />
            同步营地战报
          </Button>
        </div>

        <ReportListSection
          roleId={role.id}
          mode="camp"
          emptyText="暂无营地挑战战报记录。"
        />
      </div>

      <div className="flex justify-end border-t border-[var(--border-subtle)] pt-3">
        <Button variant="secondary" onClick={onClose}>
          关闭
        </Button>
      </div>
    </div>
  );
}

/* ================= 4. 蟠桃园 ================= */
export function PeachGardenContent({ role, onClose }: ActionProps) {
  const [viewTab, setViewTab] = useState<"list" | "monthly">("list");
  const [date, setDate] = useState("");
  const [includeAnnouncements, setIncludeAnnouncements] = useState(false);
  const [monthlyMonth, setMonthlyMonth] = useState<string>(() =>
    getTodayShanghaiDate().slice(0, 7)
  );
  const [selectedReport, setSelectedReport] =
    useState<SelectedQuickReport | null>(null);
  const [notice, setNotice] = useState<{
    tone: "ok" | "danger";
    message: string;
  } | null>(null);
  const actionMutation = useRoleActionMutation(role.id);

  const handleSync = async () => {
    setNotice(null);
    try {
      const res = await actionMutation.mutateAsync({
        actionId: "peach",
        date: date.trim() || undefined,
        ...(includeAnnouncements ? { includeAnnouncements: true } : {}),
      });
      const count = res.count ?? 0;
      setNotice({
        tone: "ok",
        message: formatWarSyncNotice({
          label: "蟠桃园战报",
          count,
          includeAnnouncements,
        }),
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "同步蟠桃战报失败",
      });
    }
  };

  return (
    <div className="min-w-0 max-w-full space-y-4">
      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="date"
              max={getTodayShanghaiDate()}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              aria-label="选择蟠桃日期（留空默认最近周日）"
              className="w-40 font-mono text-xs"
            />
            <span className="text-[11px] text-[var(--ink-muted)]">
              留空默认同步最近周日
            </span>
          </div>
          <Button
            size="sm"
            disabled={actionMutation.isPending}
            onClick={() => void handleSync()}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${actionMutation.isPending ? "animate-spin" : ""}`}
            />
            同步蟠桃战报
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-1 text-[11px]">
          <span className="text-[var(--ink-muted)]">最近周日：</span>
          {getRecentShanghaiWeekdays(0, 4).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDate(d)}
              className={`cursor-pointer rounded-full px-2 py-0.5 font-mono transition-colors ${
                date === d
                  ? "bg-[var(--accent-primary)] text-white"
                  : "bg-[var(--surface-fill)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              }`}
            >
              {d.slice(5)}
            </button>
          ))}
        </div>
        <div className="space-y-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-2.5 py-2">
          <label className="inline-flex cursor-pointer items-center gap-2 text-[12px] font-medium text-[var(--ink-primary)]">
            <input
              type="checkbox"
              aria-label="同步时查询俱乐部公告"
              checked={includeAnnouncements}
              onChange={(e) => setIncludeAnnouncements(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-[var(--accent-primary)]"
            />
            <span>同步时查询俱乐部公告（可能顶号）</span>
          </label>
          <p className="text-[10px] leading-4 text-[var(--ink-muted)]">
            {ANNOUNCEMENT_SYNC_WARNING}
          </p>
        </div>
      </div>

      <Tabs<"list" | "monthly">
        value={viewTab}
        onValueChange={setViewTab}
        items={[
          { value: "list", label: "单场明细" },
          { value: "monthly", label: "赛程与月报" },
        ]}
      />

      {viewTab === "monthly" ? (
        <WarMonthlyReportView
          roleId={role.id}
          roleName={role.name}
          mode="peach"
          month={monthlyMonth}
          onMonthChange={setMonthlyMonth}
          compact
          enabled={viewTab === "monthly"}
          onOpenReport={(reportId, meta) => {
            setSelectedReport({ id: reportId, date: meta.date });
            setViewTab("list");
          }}
          onSelectSyncDate={(d) => setDate(d)}
        />
      ) : (
        <ReportListSection
          roleId={role.id}
          mode="peach"
          emptyText="暂无蟠桃园结构化战报，点击「同步蟠桃战报」拉取。"
          selectedReport={selectedReport}
          onSelectedReportChange={setSelectedReport}
        />
      )}

      <div className="flex justify-end border-t border-[var(--border-subtle)] pt-3">
        <Button variant="secondary" onClick={onClose}>
          关闭
        </Button>
      </div>
    </div>
  );
}

/* ================= 5. 怪异塔 ================= */
export function WeirdTowerContent({ role, onClose }: ActionProps) {
  const [towerResult, setTowerResult] = useState<ActionResponse | null>(null);
  const [notice, setNotice] = useState<{
    tone: "ok" | "danger";
    message: string;
  } | null>(null);
  const actionMutation = useRoleActionMutation(role.id);

  const handleQuery = async () => {
    setNotice(null);
    try {
      const res = await actionMutation.mutateAsync({ actionId: "tower" });
      setTowerResult(res);
      setNotice({
        tone: "ok",
        message: res.tower
          ? `已同步怪异塔进度：第 ${res.tower.chapter} 章 第 ${res.tower.floor} 层。`
          : `已同步塔层信息（level: ${res.level ?? "未知"}）。`,
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "查询怪异塔失败",
      });
    }
  };

  return (
    <div className="min-w-0 max-w-full space-y-4">
      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[12px] text-[var(--ink-secondary)]">
          自动爬塔、合成与领奖开关可在「任务设置 → 咸鱼副本 → 怪异塔」中配置
        </div>
        <Button
          size="sm"
          disabled={actionMutation.isPending}
          onClick={() => void handleQuery()}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${actionMutation.isPending ? "animate-spin" : ""}`}
          />
          查询当前层数
        </Button>
      </div>

      {towerResult?.tower && (
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-[12px] bg-[var(--surface-fill)]/65 px-3 py-2.5 text-center">
            <div className="text-[11px] text-[var(--ink-muted)]">塔 ID</div>
            <div className="mt-0.5 font-mono text-[15px] font-semibold text-[var(--ink-primary)] tabular-nums">
              {towerResult.tower.towerId}
            </div>
          </div>
          <div className="rounded-[12px] bg-[var(--surface-fill)]/65 px-3 py-2.5 text-center">
            <div className="text-[11px] text-[var(--ink-muted)]">章节</div>
            <div className="mt-0.5 font-mono text-[15px] font-semibold text-[var(--ink-primary)] tabular-nums">
              第 {towerResult.tower.chapter} 章
            </div>
          </div>
          <div className="rounded-[12px] bg-[var(--surface-fill)]/65 px-3 py-2.5 text-center">
            <div className="text-[11px] text-[var(--ink-muted)]">当前层</div>
            <div className="mt-0.5 font-mono text-[15px] font-semibold text-[var(--accent-primary)] tabular-nums">
              第 {towerResult.tower.floor} 层
            </div>
          </div>
        </div>
      )}

      <ClubTowerProgressSection roleId={role.id} compact />

      <ReportListSection
        roleId={role.id}
        mode="tower"
        emptyText="暂无爬塔战报记录。"
      />

      <div className="flex justify-end border-t border-[var(--border-subtle)] pt-3">
        <Button variant="secondary" onClick={onClose}>
          关闭
        </Button>
      </div>
    </div>
  );
}

/* ================= 6. 逐鹿盐山进度 ================= */
export function ApexProgressContent({ role, onClose }: ActionProps) {
  const [apexResult, setApexResult] = useState<ActionResponse | null>(null);
  const [notice, setNotice] = useState<{
    tone: "ok" | "danger";
    message: string;
  } | null>(null);
  const actionMutation = useRoleActionMutation(role.id);

  const rounds = apexResult?.apex?.rounds ?? [];
  const totalPicks = rounds.reduce((sum, r) => sum + r.picks, 0);

  const handleQuery = async () => {
    setNotice(null);
    try {
      const res = await actionMutation.mutateAsync({ actionId: "apex" });
      setApexResult(res);
      const list = res.apex?.rounds ?? [];
      const picks = list.reduce((sum, r) => sum + r.picks, 0);
      setNotice({
        tone: "ok",
        message: `逐鹿盐山进度已同步：共 ${list.length} 个阶段，累计已选队伍 ${picks} 支。`,
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "查询逐鹿盐山进度失败",
      });
    }
  };

  return (
    <div className="space-y-4">
      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[12px] text-[var(--ink-secondary)]">
          直连 <code className="font-mono">actionId: apex</code> 查询各阶段已选竞猜队伍数；自动竞猜/助威需在排程开启「逐鹿盐山」模块。
        </div>
        <Button
          size="sm"
          disabled={actionMutation.isPending}
          onClick={() => void handleQuery()}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${actionMutation.isPending ? "animate-spin" : ""}`}
          />
          查询盐山进度
        </Button>
      </div>

      {apexResult?.apex ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-[12px] bg-[var(--surface-fill)]/65 px-3 py-2.5 text-center">
              <div className="text-[11px] text-[var(--ink-muted)]">涉及阶段数</div>
              <div className="mt-0.5 font-mono text-[16px] font-semibold text-[var(--ink-primary)] tabular-nums">
                {rounds.length}
              </div>
            </div>
            <div className="rounded-[12px] bg-[var(--surface-fill)]/65 px-3 py-2.5 text-center">
              <div className="text-[11px] text-[var(--ink-muted)]">累计已选队伍</div>
              <div className="mt-0.5 font-mono text-[16px] font-semibold text-[var(--accent-primary)] tabular-nums">
                {totalPicks} 支
              </div>
            </div>
          </div>

          {rounds.length === 0 ? (
            <div className="rounded-[12px] border border-[var(--border-subtle)] p-4 text-center text-[12px] text-[var(--ink-muted)]">
              当前赛季暂无已选队伍记录。
            </div>
          ) : (
            <div className="max-h-52 overflow-y-auto divide-y divide-[var(--border-subtle)] rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[12px]">
              {rounds.map((r) => (
                <div
                  key={r.scheduleId}
                  className="flex items-center justify-between px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-2">
                    <Mountain className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                    <span className="font-mono font-medium text-[var(--ink-primary)]">
                      阶段 #{r.scheduleId}
                    </span>
                  </div>
                  <Badge tone={r.picks > 0 ? "accent" : "neutral"} className="font-mono tabular-nums">
                    已选 {r.picks} 支
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-[12px] border border-[var(--border-subtle)] p-5 text-center text-[12px] text-[var(--ink-muted)]">
          点击右上角「查询盐山进度」读取服务端实时阶段与已选队伍统计。
        </div>
      )}

      <ReportListSection
        roleId={role.id}
        mode="apex"
        emptyText="暂无逐鹿盐山战报记录。"
      />

      <div className="flex justify-end border-t border-[var(--border-subtle)] pt-3">
        <Button variant="secondary" onClick={onClose}>
          关闭
        </Button>
      </div>
    </div>
  );
}

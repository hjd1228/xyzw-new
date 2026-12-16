import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronUp,
  Filter,
  RefreshCw,
  Search,
  Swords,
  Trophy,
} from "lucide-react";
import type { RoleSummary } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Panel } from "@/components/ui/Panel";
import { Tabs } from "@/components/ui/Tabs";
import { ApiClientError } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import {
  executeRoleActionRaw,
  fetchBattleReportDetailRaw,
  useBattleReportsQuery,
  useRoleActionMutation,
  type ActionResponse,
} from "@/features/game/api";
import {
  buildArenaAvoid,
  PRESET_LINEUP_TYPES,
  summarizeArenaAvoidInput,
} from "@/features/game/arenaAvoid";
import { DuelReportDetailCard } from "@/features/game/components/DuelReportDetailCard";
import {
  RankingBoardsSection,
  type RankingBoardTab,
} from "@/features/game/components/RankingBoardsSection";
import {
  createDuelFlowController,
  createEmptyDuelFlowState,
  createEmptyOpponentQueryState,
  createOpponentQueryController,
  parseSafeDuelTargetId,
  type DuelFlowController,
  type DuelFlowState,
  type OpponentQueryController,
  type OpponentQueryState,
} from "@/features/game/rankings";

type SocialTab =
  | RankingBoardTab
  | "rank.greatRoute"
  | "friends"
  | "club.members";

function isRankingBoardTab(tab: SocialTab): tab is RankingBoardTab {
  return (
    tab === "peak" || tab === "server" || tab === "club" || tab === "gold"
  );
}

interface PvpAndRanksPanelProps {
  role: RoleSummary;
  initialTargetId?: string;
  initialOpponentState?: OpponentQueryState;
  initialDuelState?: DuelFlowState;
}

export function PvpAndRanksPanel({
  role,
  initialTargetId = "",
  initialOpponentState,
  initialDuelState,
}: PvpAndRanksPanelProps) {
  const queryClient = useQueryClient();
  const actionMutation = useRoleActionMutation(role.id);
  const arenaReportsQuery = useBattleReportsQuery(
    { roleId: role.id, mode: "arena" },
    true
  );

  const [arenaCount, setArenaCount] = useState("1");
  const [avoidOpen, setAvoidOpen] = useState(false);
  const [avoidRoleIdsText, setAvoidRoleIdsText] = useState("");
  const [avoidHeroIdsText, setAvoidHeroIdsText] = useState("");
  const [selectedLineupTypes, setSelectedLineupTypes] = useState<string[]>([]);
  const [customLineupTypesText, setCustomLineupTypesText] = useState("");

  const [duelTargetId, setDuelTargetId] = useState(initialTargetId);
  const [opponentState, setOpponentState] = useState<OpponentQueryState>(
    () =>
      initialOpponentState ??
      createEmptyOpponentQueryState(role.id, initialTargetId)
  );
  const [duelState, setDuelState] = useState<DuelFlowState>(
    () =>
      initialDuelState ?? createEmptyDuelFlowState(role.id, initialTargetId)
  );
  const [socialTab, setSocialTab] = useState<SocialTab>("peak");
  const [socialRes, setSocialRes] = useState<ActionResponse | null>(null);
  const [notice, setNotice] = useState<{
    tone: "ok" | "info" | "warn" | "danger";
    message: string;
  } | null>(null);

  const opponentControllerRef = useRef<OpponentQueryController | null>(null);
  const duelControllerRef = useRef<DuelFlowController | null>(null);
  const duelFormRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    setDuelTargetId(initialTargetId);
    setSocialRes(null);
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
    opponentState.targetInput === duelTargetId;
  const currentSafeTargetId = parseSafeDuelTargetId(duelTargetId);
  const isOpponentScopeCurrent =
    opponentState.roleId === role.id &&
    opponentState.targetInput === duelTargetId;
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
    duelState.roleId === role.id && duelState.targetInput === duelTargetId;
  const matchedDuel =
    isDuelScopeCurrent &&
    duelState.phase === "success" &&
    duelState.data &&
    duelState.data.roleId === role.id &&
    currentSafeTargetId !== null &&
    duelState.data.expectedTargetId === String(currentSafeTargetId)
      ? duelState.data
      : null;

  const handleTargetInputChange = (nextValue: string) => {
    setDuelTargetId(nextValue);
    opponentControllerRef.current?.setScope(role.id, nextValue);
    duelControllerRef.current?.setScope(role.id, nextValue);
    setNotice(null);
  };

  const activeAvoidSummary = useMemo(
    () =>
      summarizeArenaAvoidInput({
        roleIdsText: avoidRoleIdsText,
        heroIdsText: avoidHeroIdsText,
        selectedLineupTypes,
        customLineupTypesText,
      }),
    [
      avoidRoleIdsText,
      avoidHeroIdsText,
      selectedLineupTypes,
      customLineupTypesText,
    ]
  );

  const toggleLineupType = (type: string) => {
    setSelectedLineupTypes((prev) =>
      prev.includes(type) ? prev.filter((item) => item !== type) : [...prev, type]
    );
  };

  const handleFillDuelTarget = (
    targetId: string,
    playerName: string | null
  ) => {
    const safeId = parseSafeDuelTargetId(targetId);
    if (safeId === null) {
      setNotice({
        tone: "warn",
        message: "该目标 ID 无法无损转换为正安全整数，不允许作为切磋对象。",
      });
      return;
    }
    const nextValue = String(safeId);
    setDuelTargetId(nextValue);
    opponentControllerRef.current?.setScope(role.id, nextValue);
    opponentControllerRef.current?.invalidate();
    duelControllerRef.current?.setScope(role.id, nextValue);
    duelControllerRef.current?.invalidate();
    setNotice({
      tone: "info",
      message: `已将玩家${playerName ? `「${playerName}」` : ""}（ID ${safeId}）填入切磋对象，请核对后手动点击「发起切磋」。`,
    });
    duelFormRef.current?.querySelector<HTMLInputElement>("input")?.focus();
  };

  const handleArenaChallenge = async () => {
    setNotice(null);
    const count = Math.max(1, Math.min(100, Number(arenaCount) || 1));
    const { avoid, error } = buildArenaAvoid({
      roleIdsText: avoidRoleIdsText,
      heroIdsText: avoidHeroIdsText,
      selectedLineupTypes,
      customLineupTypesText,
    });
    if (error) {
      setNotice({ tone: "danger", message: error });
      return;
    }

    try {
      const res = await actionMutation.mutateAsync({
        actionId: "arena",
        count,
        ...(avoid ? { avoid } : {}),
      });
      const executed = res.count ?? 0;
      if (res.arenaStopped === "no_eligible_target") {
        setNotice({
          tone: "warn",
          message: `实际完成竞技场挑战 ${executed} 次；当前候选对手均命中避战过滤条件或缺少必要资料，已安全停止。`,
        });
      } else {
        setNotice({
          tone: "ok",
          message: `竞技场挑战已执行确认 ${executed} 次${avoid ? "（已启用避战过滤）" : ""}。`,
        });
      }
    } catch (err) {
      setNotice({
        tone: "danger",
        message:
          err instanceof ApiClientError ? err.message : "竞技场挑战失败",
      });
    }
  };

  const handleSyncArenaRecords = async () => {
    setNotice(null);
    try {
      const res = await actionMutation.mutateAsync({ actionId: "arena.records" });
      void arenaReportsQuery.refetch();
      setNotice({
        tone: "ok",
        message: `已同步竞技场历史战报（更新 ${res.count ?? 0} 条）。`,
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "同步竞技场战报失败",
      });
    }
  };

  const handleQueryOpponent = () => {
    setNotice(null);
    void opponentControllerRef.current?.query(duelTargetId);
  };

  const handleDuelSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setNotice(null);
    void duelControllerRef.current?.submit(duelTargetId);
  };

  const handleSyncSocial = async (
    kind: "rank.greatRoute" | "friends" | "club.members"
  ) => {
    setNotice(null);
    setSocialRes(null);
    const actionId = kind === "club.members" ? "club" : kind;
    const label =
      kind === "rank.greatRoute"
        ? "伟大航路积分榜"
        : kind === "friends"
          ? "好友列表"
          : "本俱乐部成员";
    try {
      const res = await actionMutation.mutateAsync({ actionId });
      setSocialRes(res);
      const count =
        kind === "rank.greatRoute"
          ? (res.greatRoute?.items.length ?? 0)
          : (res.items?.length ?? 0);
      setNotice({
        tone: "ok",
        message:
          kind === "rank.greatRoute" && res.greatRoute
            ? `已同步伟大航路积分榜（${res.greatRoute.date} · 岛屿类型 ${res.greatRoute.warType} · 共 ${count} 条）。`
            : `已同步${label}（共 ${count} 条）。`,
      });
    } catch (error) {
      setSocialRes(null);
      if (
        kind === "rank.greatRoute" &&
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

  const arenaReports = arenaReportsQuery.data?.items ?? [];
  const greatRoute = socialRes?.greatRoute;

  return (
    <div className="min-w-0 max-w-full space-y-5">
      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* 1. 竞技场挑战（含避战过滤）与历史战报 */}
        <Panel className="flex flex-col justify-between p-4 gap-4">
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[15px] font-semibold text-[var(--ink-primary)]">
                <Swords className="h-4 w-4 text-[var(--accent-primary)]" />
                <span>竞技场挑战与避战过滤</span>
              </div>
              <Badge tone="neutral">开放 06:00–22:00</Badge>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="number"
                min={1}
                max={100}
                value={arenaCount}
                onChange={(e) => setArenaCount(e.target.value)}
                aria-label="竞技场挑战次数"
                className="w-24 font-mono"
              />
              <Button
                size="sm"
                disabled={actionMutation.isPending || duelBusy}
                onClick={() => void handleArenaChallenge()}
              >
                执行挑战 ({Math.max(1, Math.min(100, Number(arenaCount) || 1))} 次)
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={actionMutation.isPending || duelBusy}
                onClick={() => void handleSyncArenaRecords()}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${actionMutation.isPending ? "animate-spin" : ""}`}
                />
                同步战报
              </Button>
            </div>

            {/* Arena Avoid Filter Collapsible */}
            <div className="overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-fill)]/35">
              <button
                type="button"
                onClick={() => setAvoidOpen((v) => !v)}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12px] cursor-pointer hover:bg-[var(--surface-fill)]/45"
              >
                <div className="flex items-center gap-1.5 font-medium text-[var(--ink-primary)]">
                  <Filter className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  <span>避战过滤条件</span>
                  {activeAvoidSummary.total > 0 && (
                    <Badge tone="accent" className="tabular-nums">
                      已设 {activeAvoidSummary.total} 项
                    </Badge>
                  )}
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-secondary)]">
                  {avoidOpen ? "收起" : "展开配置"}
                  {avoidOpen ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </span>
              </button>

              {avoidOpen && (
                <div className="space-y-3 border-t border-[var(--border-subtle)] p-3 text-[12px]">
                  <div className="space-y-1">
                    <label className="text-[11px] text-[var(--ink-secondary)]">
                      避战对手数字 ID（逗号或空格分隔，最多 100 个）
                    </label>
                    <Input
                      value={avoidRoleIdsText}
                      onChange={(e) => setAvoidRoleIdsText(e.target.value)}
                      placeholder="例如：123456, 789012"
                      className="h-8 font-mono text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] text-[var(--ink-secondary)]">
                      避战武将 ID（101–599，逗号或空格分隔，最多 50 个）
                    </label>
                    <Input
                      value={avoidHeroIdsText}
                      onChange={(e) => setAvoidHeroIdsText(e.target.value)}
                      placeholder="例如：101, 204, 305"
                      className="h-8 font-mono text-xs"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] text-[var(--ink-secondary)]">
                      避战阵容流派（点击快捷勾选或自定义输入，最多 32 项）
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {PRESET_LINEUP_TYPES.map((type) => {
                        const active = selectedLineupTypes.includes(type);
                        return (
                          <button
                            key={type}
                            type="button"
                            onClick={() => toggleLineupType(type)}
                            className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                              active
                                ? "bg-[var(--accent-primary)] text-white"
                                : "bg-[var(--surface-panel)] text-[var(--ink-secondary)] ring-1 ring-[var(--border-subtle)] hover:text-[var(--ink-primary)]"
                            }`}
                          >
                            {type}
                          </button>
                        );
                      })}
                    </div>
                    <Input
                      value={customLineupTypesText}
                      onChange={(e) => setCustomLineupTypesText(e.target.value)}
                      placeholder="自定义流派名，逗号分隔（如：吴国灼烧, 魏国冰冻）"
                      className="h-8 text-xs"
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
                    <span>命中任一条件或缺少候选资料时自动跳过；无可选对手即提前结束。</span>
                    {activeAvoidSummary.total > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setAvoidRoleIdsText("");
                          setAvoidHeroIdsText("");
                          setSelectedLineupTypes([]);
                          setCustomLineupTypesText("");
                        }}
                        className="shrink-0 text-[var(--accent-primary)] hover:underline cursor-pointer"
                      >
                        清空
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Recent Arena History */}
            <div className="max-h-44 overflow-y-auto divide-y divide-[var(--border-subtle)] rounded-[12px] border border-[var(--border-subtle)] text-[12px]">
              {arenaReportsQuery.isPending ? (
                <div className="p-4 text-center text-[var(--ink-muted)]">
                  正在加载竞技场历史记录...
                </div>
              ) : arenaReports.length === 0 ? (
                <div className="p-4 text-center text-[var(--ink-muted)]">
                  暂无竞技场历史战报，点击「同步战报」拉取。
                </div>
              ) : (
                arenaReports.slice(0, 15).map((item) =>
                  "kind" in item ? null : (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 px-3 py-2"
                    >
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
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
                        <span className="truncate font-medium text-[var(--ink-primary)]">
                          {item.opponentName ?? "未知对手"}
                        </span>
                        {item.direction && (
                          <Badge tone="neutral">
                            {item.direction === "attack" ? "进攻" : "防守"}
                          </Badge>
                        )}
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                        {new Date(item.foughtAt).toLocaleString()}
                      </span>
                    </div>
                  )
                )
              )}
            </div>
          </div>
        </Panel>

        {/* 2. 指定角色切磋与对手阵容查询 */}
        <Panel className="p-4">
          <form
            ref={duelFormRef}
            onSubmit={handleDuelSubmit}
            className="flex h-full flex-col justify-between gap-4"
          >
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[15px] font-semibold text-[var(--ink-primary)]">
                  <Swords className="h-4 w-4 text-[var(--accent-primary)]" />
                  <span>指定单场切磋与对手阵容</span>
                </div>
                <Badge tone="neutral">仅单场 · 禁止连续循环</Badge>
              </div>

              <div className="space-y-1.5">
                <label className="text-[12px] text-[var(--ink-secondary)]">
                  目标玩家数字 ID（仅正安全整数，可从下方玩家榜/好友/俱乐部成员回填）
                </label>
                <Input
                  inputMode="numeric"
                  className="font-mono"
                  placeholder="输入对手正整数玩家 ID"
                  value={duelTargetId}
                  onChange={(e) => handleTargetInputChange(e.target.value)}
                  required
                />
              </div>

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
                      当前出战阵容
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
                duelState.notice && (
                  <Alert tone="warn">{duelState.notice}</Alert>
                )}

              {isDuelScopeCurrent &&
                duelState.phase === "error" &&
                duelState.error && (
                  <Alert tone="danger">{duelState.error}</Alert>
                )}

              {matchedDuel && (
                <div className="space-y-2.5">
                  {duelState.notice && (
                    <Alert tone="ok">{duelState.notice}</Alert>
                  )}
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

              <p className="text-[12px] leading-[18px] text-[var(--ink-secondary)]">
                单次确认后仅发起 1 场切磋，失败不自动重发；成功后自动核对战报并支持下载 SVG 摘要图（不含批量切磋与逐帧回放）。
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={duelBusy || opponentLoading}
                onClick={handleQueryOpponent}
              >
                <Search className="h-3.5 w-3.5" />
                {opponentLoading ? "查询中..." : "查对手阵容"}
              </Button>
              <Button type="submit" size="sm" disabled={duelBusy}>
                <Swords className="h-3.5 w-3.5" />
                {duelBusy ? "切磋中..." : "发起单场切磋"}
              </Button>
            </div>
          </form>
        </Panel>
      </div>

      {/* 3. 巅峰榜 / 区服榜 / 俱乐部区域榜 / 黄金积分榜 / 伟大航路 / 好友 / 本俱乐部成员 */}
      <Panel className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-[var(--ink-primary)]">
              <Trophy className="h-4 w-4 text-[var(--accent-primary)]" />
              <span>榜单与社交查询</span>
              <span className="text-[11px] font-normal text-[var(--ink-muted)]">
                （金鱼榜、全服俱乐部总榜、批量切磋与逐帧回放暂未开放）
              </span>
            </div>

            {!isRankingBoardTab(socialTab) && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={actionMutation.isPending || duelBusy}
                onClick={() => void handleSyncSocial(socialTab)}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${actionMutation.isPending ? "animate-spin" : ""}`}
                />
                同步数据
              </Button>
            )}
          </div>

          <Tabs<SocialTab>
            value={socialTab}
            onValueChange={(v) => {
              setSocialTab(v);
              setSocialRes(null);
            }}
            items={[
              { value: "peak", label: "巅峰榜" },
              { value: "server", label: "区服榜" },
              { value: "club", label: "俱乐部区域榜" },
              { value: "gold", label: "黄金积分榜" },
              { value: "rank.greatRoute", label: "伟大航路" },
              { value: "friends", label: "好友" },
              { value: "club.members", label: "本俱乐部成员" },
            ]}
          />
        </div>

        {isRankingBoardTab(socialTab) ? (
          <div className="p-4">
            <RankingBoardsSection
              roleId={role.id}
              board={socialTab}
              onFillDuelTarget={handleFillDuelTarget}
            />
          </div>
        ) : (
          <>
            {socialTab === "rank.greatRoute" && greatRoute && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-fill)]/40 px-4 py-2 text-[12px]">
                <div className="flex items-center gap-2 font-mono">
                  <Badge tone="accent">日期 {greatRoute.date}</Badge>
                  <Badge tone="neutral">岛屿类型 {greatRoute.warType}</Badge>
                </div>
                <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                  共 {greatRoute.items.length} 名
                </span>
              </div>
            )}

            <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border-subtle)] text-[13px]">
              {socialTab === "rank.greatRoute" ? (
                greatRoute && greatRoute.items.length > 0 ? (
                  greatRoute.items.map((row) => (
                    <div
                      key={`${row.id}-${row.rank}`}
                      className="flex items-center justify-between gap-2 px-4 py-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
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
                          <div className="font-mono text-[11px] text-[var(--ink-muted)]">
                            {row.serverId ? `区服 ${row.serverId} · ` : ""}
                            ID {row.id}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[12px] font-semibold text-[var(--accent-primary)] tabular-nums">
                        积分 {row.score.toLocaleString()}
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="p-6 text-center text-xs text-[var(--ink-muted)]">
                    {greatRoute
                      ? "当前伟大航路积分榜暂无上榜数据。"
                      : "点击右上角「同步数据」查询本月伟大航路积分榜（按本月首个周六定岛、第四个周日计榜）。"}
                  </div>
                )
              ) : socialRes?.items && socialRes.items.length > 0 ? (
                socialRes.items.map((row) => {
                  const safeTargetId = parseSafeDuelTargetId(row.id);
                  return (
                    <div
                      key={row.id}
                      className="flex items-center justify-between gap-2 px-4 py-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {row.rank !== undefined && row.rank > 0 && (
                          <Badge
                            tone={row.rank <= 3 ? "accent" : "neutral"}
                            className="font-mono"
                          >
                            #{row.rank}
                          </Badge>
                        )}
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[var(--ink-primary)]">
                            {row.name}
                          </div>
                          <div className="font-mono text-[11px] text-[var(--ink-muted)]">
                            {row.server ? `区服 ${row.server} · ` : ""}
                            ID {row.id}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-mono text-[12px] font-semibold text-[var(--ink-secondary)] tabular-nums">
                          {row.power ??
                            (row.score !== undefined
                              ? `积分 ${row.score}`
                              : `ID ${row.id}`)}
                        </span>
                        {safeTargetId !== null && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              handleFillDuelTarget(
                                String(safeTargetId),
                                row.name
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
                })
              ) : (
                <div className="p-6 text-center text-xs text-[var(--ink-muted)]">
                  点击右上角「同步数据」从游戏服读取最新
                  {socialTab === "friends" ? "好友列表" : "本俱乐部成员名册"}
                  （仅返回已核对成员）。
                </div>
              )}
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}

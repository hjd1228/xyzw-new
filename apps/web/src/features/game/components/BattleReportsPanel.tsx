import { useEffect, useMemo, useState } from "react";
import { Copy, Eye, RefreshCw, Search } from "lucide-react";
import type { RoleSummary } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { Panel } from "@/components/ui/Panel";
import { Tabs } from "@/components/ui/Tabs";
import { ApiClientError } from "@/lib/api-client";
import {
  useBattleReportDetailQuery,
  useBattleReportsQuery,
  useRoleActionMutation,
  type BattleReportDetailExpectation,
  type ReportListItem,
  type ReportMode,
} from "@/features/game/api";
import { DuelReportDetailCard } from "@/features/game/components/DuelReportDetailCard";
import { PeachLiveCard } from "@/features/game/components/GameReadQueriesPanel";
import { WarMonthlyReportView } from "@/features/game/components/WarMonthlyReportView";
import { WarStandingsDetail } from "@/features/game/components/WarStandingsDetail";
import {
  formatDefeatedCount,
  formatDuelResult,
  formatPowerCompact,
  formatPowerDisplay,
} from "@/features/game/rankings";
import { getTodayShanghaiDate } from "@/features/game/reportCanvasExport";
import {
  ALLIANCE_BADGE_CLASS,
  ANNOUNCEMENT_SYNC_WARNING,
  createEmptySyncDateBinding,
  formatAllianceHint,
  formatWarOutcome,
  formatWarSyncNotice,
  resolveMonthlySyncDateFill,
  validateBattleReportDetail,
  validateSyncDateForAction,
  type SyncDateBinding,
} from "@/features/game/warAnalytics";

const MODE_LABELS: Record<ReportMode, string> = {
  arena: "竞技场",
  club_war: "盐场军团战",
  peach: "蟠桃园",
  camp: "营地挑战",
  duel: "指定切磋",
  apex: "逐鹿盐山",
  tower: "咸将/怪异塔",
};

interface BattleReportsPanelProps {
  role: RoleSummary;
  roles: RoleSummary[];
  onSelectRole?: (roleId: string) => void;
}

export function BattleReportsPanel({
  role,
  roles,
  onSelectRole,
}: BattleReportsPanelProps) {
  const [scopeRoleId, setScopeRoleId] = useState<string>(role.id);
  const [viewMode, setViewMode] = useState<"list" | "monthly">("list");
  const [monthlyMode, setMonthlyMode] = useState<"club_war" | "peach">(
    "club_war"
  );
  const [monthlyMonth, setMonthlyMonth] = useState<string>(() =>
    getTodayShanghaiDate().slice(0, 7)
  );
  const [syncDateBinding, setSyncDateBinding] = useState<SyncDateBinding>(() =>
    createEmptySyncDateBinding(role.id)
  );
  const [includeAnnouncements, setIncludeAnnouncements] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [modeFilter, setModeFilter] = useState<"all" | ReportMode>("all");
  const [selectedReport, setSelectedReport] =
    useState<BattleReportDetailExpectation | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: "ok" | "warn" | "danger";
    message: string;
  } | null>(null);

  useEffect(() => {
    setScopeRoleId(role.id);
    setSelectedReport(null);
    setSyncDateBinding(createEmptySyncDateBinding(role.id));
    setNotice(null);
  }, [role.id]);

  const effectiveRoleId = scopeRoleId || undefined;
  const monthlyTargetRoleId = scopeRoleId || role.id;
  const monthlyTargetRole =
    roles.find((r) => r.id === monthlyTargetRoleId) ?? role;
  const isMonthlyRoleMismatch = monthlyTargetRoleId !== role.id;
  const syncDateDisabledReason = isMonthlyRoleMismatch
    ? `当前顶部同步目标角色为「${role.name}」，与月报角色「${monthlyTargetRole.name}」不一致，请先切换顶部角色后再填入同步日期`
    : null;

  const reportsQuery = useBattleReportsQuery(
    {
      roleId: effectiveRoleId,
      mode: modeFilter === "all" ? undefined : modeFilter,
    },
    true
  );
  const detailQuery = useBattleReportDetailQuery(selectedReport);
  const actionMutation = useRoleActionMutation(role.id);

  const items = reportsQuery.data?.items ?? [];

  const roleNameMap = useMemo(
    () => new Map(roles.map((r) => [r.id, `${r.name} (${r.server})`])),
    [roles]
  );

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => {
      if ("kind" in item) {
        return (
          item.date.includes(q) ||
          (item.own.name?.toLowerCase().includes(q) ?? false) ||
          (item.opponent?.name?.toLowerCase().includes(q) ?? false)
        );
      }
      return (
        (item.opponentName?.toLowerCase().includes(q) ?? false) ||
        (item.opponentServer?.toLowerCase().includes(q) ?? false) ||
        (item.notes?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [items, keyword]);

  const handleSync = async (
    actionId: "arena.records" | "salt" | "peach" | "camp",
    label: string
  ) => {
    setNotice(null);
    let syncDateForPayload: string | undefined;
    if (actionId === "salt" || actionId === "peach") {
      const checkedDate = validateSyncDateForAction({
        binding: syncDateBinding,
        activeRoleId: role.id,
        actionId,
      });
      if (!checkedDate.ok) {
        setNotice({ tone: "warn", message: checkedDate.error });
        return;
      }
      syncDateForPayload = checkedDate.date;
    }

    try {
      const payload =
        actionId === "salt" || actionId === "peach"
          ? {
              actionId,
              date: syncDateForPayload,
              ...(includeAnnouncements ? { includeAnnouncements: true } : {}),
            }
          : { actionId };
      const res = await actionMutation.mutateAsync(payload);
      void reportsQuery.refetch();
      const count = res.count ?? 0;
      setNotice({
        tone: "ok",
        message: formatWarSyncNotice({
          label,
          roleName: role.name,
          count,
          includeAnnouncements:
            (actionId === "salt" || actionId === "peach") &&
            includeAnnouncements,
        }),
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : `同步${label}失败`,
      });
    }
  };

  const handleMonthlySelectSyncDate = (date: string) => {
    const filled = resolveMonthlySyncDateFill({
      date,
      activeRoleId: role.id,
      activeRoleName: role.name,
      monthlyRoleId: monthlyTargetRoleId,
      monthlyRoleName: monthlyTargetRole.name,
      mode: monthlyMode,
    });
    if (!filled.ok) {
      setNotice({ tone: "warn", message: filled.error });
      return;
    }
    setSyncDateBinding(filled.binding);
    setNotice(null);
  };

  const copySummary = async (item: ReportListItem) => {
    const text =
      "kind" in item
        ? `[${MODE_LABELS[item.mode]} ${item.date}] ${item.own.name ?? "本方"}(${item.own.memberCount}人/${item.own.kills}杀) vs ${item.opponent ? `${item.opponent.name ?? "对手"}(${item.opponent.memberCount}人/${item.opponent.kills}杀)` : "缺少可确认的对手数据"}`
        : `[${MODE_LABELS[item.mode]}] vs ${item.opponentName ?? "未知对手"}${item.opponentServer ? `(${item.opponentServer})` : ""} | ${
            item.mode === "duel"
              ? formatDuelResult(item.result).label
              : item.result === "win"
                ? "胜"
                : item.result === "loss"
                  ? "负"
                  : "记录"
          }${item.rounds ? ` | ${item.rounds}回合` : ""}`;
    await navigator.clipboard.writeText(text);
    setCopiedId(item.id);
    window.setTimeout(() => setCopiedId(null), 1800);
  };

  const detailCheck = useMemo(() => {
    if (!selectedReport || !detailQuery.data) return null;
    return validateBattleReportDetail(detailQuery.data, selectedReport);
  }, [selectedReport, detailQuery.data]);
  const detail = detailCheck?.ok ? detailCheck.data : null;
  const detailErrorMessage = detailQuery.isError
    ? detailQuery.error instanceof Error && detailQuery.error.message
      ? detailQuery.error.message
      : "读取战报详情失败"
    : detailCheck && !detailCheck.ok
      ? detailCheck.error
      : null;

  return (
    <div className="space-y-4">
      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

      {reportsQuery.isError && (
        <Alert tone="danger">
          {reportsQuery.error instanceof Error && reportsQuery.error.message
            ? reportsQuery.error.message
            : "读取战报列表失败"}
        </Alert>
      )}

      {/* Sync Shortcuts */}
      <Panel className="space-y-2.5 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--ink-secondary)]">
            <span>
              当前同步目标角色：
              <strong className="font-semibold text-[var(--ink-primary)]">
                {role.name} ({role.server})
              </strong>
            </span>
            <Input
              type="date"
              max={getTodayShanghaiDate()}
              value={syncDateBinding.date}
              onChange={(e) =>
                setSyncDateBinding({
                  date: e.target.value,
                  roleId: role.id,
                  mode: null,
                })
              }
              aria-label="盐场或蟠桃同步指定日期（留空默认最近场次）"
              className="h-8 w-40 font-mono text-xs"
            />
            {syncDateBinding.date && syncDateBinding.mode && (
              <Badge tone="accent" className="text-[10px]">
                仅限 {MODE_LABELS[syncDateBinding.mode]}
              </Badge>
            )}
            {syncDateBinding.date && (
              <button
                type="button"
                onClick={() =>
                  setSyncDateBinding(createEmptySyncDateBinding(role.id))
                }
                className="text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
              >
                清除日期
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              disabled={actionMutation.isPending}
              onClick={() => void handleSync("arena.records", "竞技场历史")}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              同步竞技场
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={actionMutation.isPending}
              onClick={() => void handleSync("salt", "盐场战报")}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              同步盐场
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={actionMutation.isPending}
              onClick={() => void handleSync("peach", "蟠桃战报")}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              同步蟠桃
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={actionMutation.isPending}
              onClick={() => void handleSync("camp", "营地战报")}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              同步营地
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2">
          <label
            title={ANNOUNCEMENT_SYNC_WARNING}
            className="inline-flex cursor-pointer items-center gap-2 text-[12px] font-medium text-[var(--ink-primary)]"
          >
            <input
              type="checkbox"
              aria-label="同步时查询俱乐部公告"
              checked={includeAnnouncements}
              onChange={(e) => setIncludeAnnouncements(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-[var(--accent-primary)]"
            />
            <span>同步时含俱乐部公告</span>
          </label>
        </div>
      </Panel>

      {/* 蟠桃实时态势（独立于下方历史战报与月报，不覆盖旧战报） */}
      <PeachLiveCard roleId={role.id} />

      <Panel className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]" />
              <Input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜索对手、俱乐部或日期..."
                className="pl-9"
              />
            </div>

            <select
              aria-label="按角色筛选战报"
              value={scopeRoleId}
              onChange={(e) => {
                setScopeRoleId(e.target.value);
                setSelectedReport(null);
                setSyncDateBinding(createEmptySyncDateBinding(role.id));
              }}
              className="h-9 rounded-[10px] border border-transparent bg-[var(--surface-fill)] px-3 text-xs text-[var(--ink-primary)]"
            >
              <option value="">全部角色</option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.server})
                </option>
              ))}
            </select>

            <select
              aria-label="筛选战斗模式"
              value={modeFilter}
              onChange={(e) =>
                setModeFilter(e.target.value as "all" | ReportMode)
              }
              className="h-9 rounded-[10px] border border-transparent bg-[var(--surface-fill)] px-3 text-xs text-[var(--ink-primary)]"
            >
              <option value="all">全部模式</option>
              {Object.entries(MODE_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <Tabs<"list" | "monthly">
              value={viewMode}
              onValueChange={setViewMode}
              items={[
                { value: "list", label: "明细", count: filtered.length },
                { value: "monthly", label: "赛程与月报" },
              ]}
            />
            <Button
              variant="ghost"
              size="icon"
              aria-label="刷新战报"
              onClick={() => void reportsQuery.refetch()}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${reportsQuery.isFetching ? "animate-spin" : ""}`}
              />
            </Button>
          </div>
        </div>

        {viewMode === "monthly" ? (
          <div className="space-y-3 p-4">
            {isMonthlyRoleMismatch && (
              <Alert tone="warn" title="当前月报角色与顶部同步目标不一致">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    顶部同步目标为「{role.name} ({role.server})」，下方月报正在查看「
                    {monthlyTargetRole.name} ({monthlyTargetRole.server})」。已禁止直接填入同步日期，避免误覆盖「
                    {role.name}」的战报与公告。
                  </span>
                  {onSelectRole && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => onSelectRole(monthlyTargetRole.id)}
                    >
                      切换顶部角色为「{monthlyTargetRole.name}」
                    </Button>
                  )}
                </div>
              </Alert>
            )}
            <WarMonthlyReportView
              roleId={monthlyTargetRoleId}
              roleName={monthlyTargetRole.name}
              mode={monthlyMode}
              onModeChange={(nextMode) => {
                setMonthlyMode(nextMode);
                setSyncDateBinding(createEmptySyncDateBinding(role.id));
              }}
              month={monthlyMonth}
              onMonthChange={setMonthlyMonth}
              onOpenReport={(reportId, meta) =>
                setSelectedReport({
                  id: reportId,
                  roleId: meta.roleId,
                  mode: meta.mode,
                  date: meta.date,
                })
              }
              onSelectSyncDate={handleMonthlySelectSyncDate}
              syncDateDisabledReason={syncDateDisabledReason}
              enabled={viewMode === "monthly"}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--surface-fill)]/40 text-xs font-medium text-[var(--ink-secondary)]">
                  <th className="px-4 py-2.5">模式</th>
                  <th className="px-4 py-2.5">对阵 / 俱乐部</th>
                  <th className="px-4 py-2.5">核心数据</th>
                  <th className="px-4 py-2.5">时间 / 日期</th>
                  <th className="px-4 py-2.5 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {reportsQuery.isPending ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-8 text-center text-xs text-[var(--ink-muted)]"
                    >
                      正在加载服务端结构化战报...
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-8 text-center text-xs text-[var(--ink-secondary)]"
                    >
                      暂无已入库战报，点击上方同步按钮从游戏服拉取结构化战报。
                    </td>
                  </tr>
                ) : (
                  filtered.map((item) => (
                    <tr
                      key={item.id}
                      className="transition-colors hover:bg-[var(--surface-fill)]/35"
                    >
                      <td className="px-4 py-3 text-xs">
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge tone="accent">{MODE_LABELS[item.mode]}</Badge>
                          {"kind" in item && item.mode === "peach" && (
                            <Badge tone={formatWarOutcome(item.outcome).tone}>
                              {formatWarOutcome(item.outcome).label}
                            </Badge>
                          )}
                        </div>
                        {!effectiveRoleId && (
                          <div className="mt-1 text-[11px] text-[var(--ink-muted)]">
                            {roleNameMap.get(item.roleId) ??
                              item.roleId.slice(0, 8)}
                          </div>
                        )}
                      </td>

                      {"kind" in item ? (
                        <>
                          <td className="px-4 py-3">
                            <div className="text-[13px] font-semibold text-[var(--ink-primary)]">
                              {item.own.name ?? "本方俱乐部"}
                              {item.opponent ? ` vs ${item.opponent.name ?? "对手俱乐部"}` : ""}
                            </div>
                            <div className="mt-1 flex min-w-0 max-w-[360px] flex-wrap items-center gap-1 text-[11px]">
                              <Badge
                                tone={formatAllianceHint(item.own.alliance).tone}
                                className={ALLIANCE_BADGE_CLASS}
                              >
                                本方：
                                {formatAllianceHint(item.own.alliance).label}
                              </Badge>
                              {item.opponent && (
                                <Badge
                                  tone={
                                    formatAllianceHint(item.opponent.alliance)
                                      .tone
                                  }
                                  className={ALLIANCE_BADGE_CLASS}
                                >
                                  对手：
                                  {
                                    formatAllianceHint(item.opponent.alliance)
                                      .label
                                  }
                                </Badge>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-[var(--ink-secondary)] tabular-nums">
                            <div>
                              本方 {item.own.memberCount} 人 / {item.own.kills}{" "}
                              杀
                              {item.mode === "club_war" &&
                              item.own.pills !== undefined
                                ? ` / 用丹 ${item.own.pills}`
                                : ""}
                              {item.own.revives !== undefined
                                ? ` / 复活 ${item.own.revives}`
                                : ""}
                            </div>
                            {item.opponent && (
                              <div>
                                对手 {item.opponent.memberCount} 人 /{" "}
                                {item.opponent.kills} 杀
                                {item.mode === "club_war" &&
                                item.opponent.pills !== undefined
                                  ? ` / 用丹 ${item.opponent.pills}`
                                  : ""}
                                {item.opponent.revives !== undefined
                                  ? ` / 复活 ${item.opponent.revives}`
                                  : ""}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-[var(--ink-muted)] tabular-nums">
                            {item.date}
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="px-4 py-3">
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
                              <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
                                {item.opponentName ?? "未知对手"}
                              </span>
                              {item.direction && (
                                <Badge tone="neutral">
                                  {item.direction === "attack" ? "进攻" : "防守"}
                                </Badge>
                              )}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-[var(--ink-muted)]">
                              {item.opponentServer && (
                                <span>区服 {item.opponentServer}</span>
                              )}
                              {item.duel && (
                                <span>
                                  {item.duel.targetVerified
                                    ? `已核对 ID ${item.duel.targetId}`
                                    : `请求目标 ID ${item.duel.targetId}`}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-[var(--ink-secondary)] tabular-nums">
                            <div
                              title={
                                item.powerSelf || item.powerOpponent
                                  ? `${formatPowerDisplay(item.powerSelf)} vs ${formatPowerDisplay(item.powerOpponent)}`
                                  : undefined
                              }
                            >
                              {item.powerSelf || item.powerOpponent
                                ? `${formatPowerCompact(item.powerSelf)} vs ${formatPowerCompact(item.powerOpponent)}`
                                : "—"}
                              {item.rounds ? ` · ${item.rounds} 回合` : ""}
                            </div>
                            {item.duel && (
                              <div className="text-[11px] text-[var(--ink-muted)]">
                                倒下：本方 {formatDefeatedCount(item.duel.selfDefeated)} / 对手{" "}
                                {formatDefeatedCount(item.duel.opponentDefeated)}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                            {new Date(item.foughtAt).toLocaleString()}
                          </td>
                        </>
                      )}

                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void copySummary(item)}
                          >
                            <Copy className="h-3.5 w-3.5" />
                            {copiedId === item.id ? "已复制" : "摘要"}
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              setSelectedReport({
                                id: item.id,
                                roleId: effectiveRoleId ?? item.roleId,
                                mode: item.mode,
                                date: "kind" in item ? item.date : undefined,
                                expectedTargetId:
                                  !("kind" in item) && item.mode === "duel"
                                    ? item.duel?.targetId
                                    : undefined,
                              })
                            }
                          >
                            <Eye className="h-3.5 w-3.5" />
                            详情
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Dialog
        open={Boolean(selectedReport)}
        onOpenChange={(open) => {
          if (!open) setSelectedReport(null);
        }}
        title="战报详情"
        description="来自服务端 /api/v1/game/battle-reports/:id 的结构化战报数据。"
        maxWidthClassName="sm:max-w-[860px]"
      >
        {detailQuery.isPending || (detailQuery.isFetching && !detail) ? (
          <div className="py-8 text-center text-xs text-[var(--ink-muted)]">
            正在加载战报详情...
          </div>
        ) : detailErrorMessage ? (
          <Alert tone="danger">{detailErrorMessage}</Alert>
        ) : detail && "kind" in detail && detail.kind === "standings" ? (
          <WarStandingsDetail
            key={`${detail.roleId}:${detail.id}:${detail.updatedAt}`}
            report={detail}
            expectedRoleId={selectedReport?.roleId}
            onRefreshReport={() => void detailQuery.refetch()}
          />
        ) : detail && !("kind" in detail) && detail.mode === "duel" ? (
          <DuelReportDetailCard
            key={`${detail.roleId}:${detail.id}:${selectedReport?.expectedTargetId ?? ""}`}
            report={detail}
            expectedRoleId={selectedReport?.roleId}
            expectedReportId={selectedReport?.id}
            expectedTargetId={selectedReport?.expectedTargetId}
          />
        ) : detail && !("kind" in detail) ? (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-[10px] bg-[var(--surface-fill)]/55 p-3">
                <div className="text-[var(--ink-muted)]">模式</div>
                <div className="mt-1 font-semibold text-[var(--ink-primary)]">
                  {MODE_LABELS[detail.mode]}
                </div>
              </div>
              <div className="rounded-[10px] bg-[var(--surface-fill)]/55 p-3">
                <div className="text-[var(--ink-muted)]">结果</div>
                <div className="mt-1 font-semibold text-[var(--ink-primary)]">
                  {detail.result === "win"
                    ? "胜利"
                    : detail.result === "loss"
                      ? "战败"
                      : "未知"}
                </div>
              </div>
              <div className="rounded-[10px] bg-[var(--surface-fill)]/55 p-3">
                <div className="text-[var(--ink-muted)]">回合数</div>
                <div className="mt-1 font-mono font-semibold text-[var(--ink-primary)] tabular-nums">
                  {detail.rounds ?? "—"}
                </div>
              </div>
              <div className="rounded-[10px] bg-[var(--surface-fill)]/55 p-3">
                <div className="text-[var(--ink-muted)]">对手</div>
                <div className="mt-1 font-semibold text-[var(--ink-primary)]">
                  {detail.opponentName ?? "未知对手"}
                  {detail.opponentServer ? ` (${detail.opponentServer})` : ""}
                </div>
              </div>
            </div>
            <div className="rounded-[10px] bg-[var(--surface-fill)]/55 p-3 font-mono tabular-nums space-y-1">
              <div>我方战力：{detail.powerSelf ?? "—"}</div>
              <div>对手战力：{detail.powerOpponent ?? "—"}</div>
              <div>时间：{new Date(detail.foughtAt).toLocaleString()}</div>
            </div>
            {detail.notes && (
              <div className="rounded-[10px] border border-[var(--border-subtle)] p-3 text-[var(--ink-secondary)]">
                {detail.notes}
              </div>
            )}
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}

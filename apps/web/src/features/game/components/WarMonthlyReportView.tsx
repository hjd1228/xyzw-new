import { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  RefreshCw,
  Search,
  Trophy,
  Users,
} from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Tabs } from "@/components/ui/Tabs";
import {
  useMonthlyBattleReportsQuery,
  type WarDate,
} from "@/features/game/api";
import {
  ALLIANCE_BADGE_CLASS,
  buildMonthlyCsvFilename,
  canExportMonthlyCsv,
  downloadMonthlyCsv,
  formatAllianceHint,
  formatNullableCount,
  formatKillDeathRatio,
  formatSaltMatchType,
  formatWarDateSource,
  formatWarDateStatus,
  formatWarError,
  formatWarOutcome,
  isValidWarMonth,
} from "@/features/game/warAnalytics";

export interface MonthlyReportOpenMeta {
  roleId: string;
  mode: "club_war" | "peach";
  date: string;
}

interface WarMonthlyReportViewProps {
  roleId: string;
  roleName?: string;
  mode: "club_war" | "peach";
  onModeChange?: (mode: "club_war" | "peach") => void;
  month: string;
  onMonthChange: (month: string) => void;
  onOpenReport: (reportId: string, meta: MonthlyReportOpenMeta) => void;
  onSelectSyncDate?: (date: string) => void;
  syncDateDisabledReason?: string | null;
  compact?: boolean;
  enabled?: boolean;
}

const MODE_LABELS: Record<"club_war" | "peach", string> = {
  club_war: "盐场军团战",
  peach: "蟠桃园",
};

const PAGE_SIZE = 25;

function CalendarDateCard({
  entry,
  roleId,
  mode,
  isLegacy,
  onOpenReport,
  onSelectSyncDate,
  syncDateDisabledReason,
}: {
  entry: WarDate;
  roleId: string;
  mode: "club_war" | "peach";
  isLegacy: boolean;
  onOpenReport: (reportId: string, meta: MonthlyReportOpenMeta) => void;
  onSelectSyncDate?: (date: string) => void;
  syncDateDisabledReason?: string | null;
}) {
  const statusMeta = formatWarDateStatus(entry.status);
  const sourceLabel = formatWarDateSource(entry.source);
  const matchTypeLabel =
    mode === "club_war" ? formatSaltMatchType(entry.type) : null;
  const ownAlliance = formatAllianceHint(entry.ownAlliance);
  const oppAlliance = formatAllianceHint(entry.opponentAlliance);
  const outcomeMeta =
    mode === "peach" && entry.status === "synced"
      ? formatWarOutcome(entry.outcome)
      : null;

  return (
    <div className="min-w-0 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3 space-y-2 text-[12px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono font-semibold text-[var(--ink-primary)] tabular-nums">
            {entry.date}
          </span>
          <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
          <Badge tone="neutral">{sourceLabel}</Badge>
          {mode === "club_war" && entry.season !== null && (
            <Badge tone="neutral" className="font-mono tabular-nums">
              第 {entry.season} 赛季
            </Badge>
          )}
          {matchTypeLabel && <Badge tone="neutral">{matchTypeLabel}</Badge>}
          {mode === "club_war" && entry.freeRevives !== null && (
            <Badge tone="neutral" className="font-mono tabular-nums">
              每人免费复活 {entry.freeRevives} 次
            </Badge>
          )}
          {outcomeMeta && (
            <Badge tone={outcomeMeta.tone}>本方{outcomeMeta.label}</Badge>
          )}
          {isLegacy && <Badge tone="warn">旧战报待核实</Badge>}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {entry.status === "synced" && entry.reportId && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() =>
                onOpenReport(entry.reportId!, {
                  roleId,
                  mode,
                  date: entry.date,
                })
              }
            >
              <Eye className="h-3.5 w-3.5" />
              查看详情
            </Button>
          )}
          {entry.status === "missing" && onSelectSyncDate && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={Boolean(syncDateDisabledReason)}
              title={syncDateDisabledReason ?? undefined}
              onClick={() => {
                if (syncDateDisabledReason) return;
                onSelectSyncDate(entry.date);
              }}
            >
              填入同步日期
            </Button>
          )}
        </div>
      </div>

      {entry.status === "synced" && (
        <div className="grid min-w-0 gap-2 sm:grid-cols-2">
          <div className="min-w-0 rounded-[10px] bg-[var(--surface-fill)]/45 p-2.5 space-y-1">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-1">
              <span className="min-w-0 truncate font-medium text-[var(--ink-primary)]">
                本方：{entry.ownClubName ?? "未命名俱乐部"}
                {entry.ownClubId && (
                  <span className="ml-1 font-mono text-[10px] text-[var(--ink-muted)]">
                    #{entry.ownClubId}
                  </span>
                )}
              </span>
              <Badge tone={ownAlliance.tone} className={ALLIANCE_BADGE_CLASS}>
                {ownAlliance.label}
              </Badge>
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
              <span>击杀 {formatNullableCount(entry.ownKills)}</span>
              <span>复活 {formatNullableCount(entry.ownRevives)}</span>
              {mode === "club_war" && (
                <>
                  <span>参考用丹 {formatNullableCount(entry.ownPills)}</span>
                  <span>历史总分 {formatNullableCount(entry.ownBattleScore)}</span>
                </>
              )}
            </div>
          </div>

          <div className="min-w-0 rounded-[10px] bg-[var(--surface-fill)]/35 p-2.5 space-y-1">
            {entry.opponentClubName ||
            entry.opponentClubId ||
            entry.opponentKills !== null ? (
              <>
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-1">
                  <span className="min-w-0 truncate font-medium text-[var(--ink-primary)]">
                    对手：{entry.opponentClubName ?? "未命名俱乐部"}
                    {entry.opponentClubId && (
                      <span className="ml-1 font-mono text-[10px] text-[var(--ink-muted)]">
                        #{entry.opponentClubId}
                      </span>
                    )}
                  </span>
                  <Badge
                    tone={oppAlliance.tone}
                    className={ALLIANCE_BADGE_CLASS}
                  >
                    {oppAlliance.label}
                  </Badge>
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
                  <span>击杀 {formatNullableCount(entry.opponentKills)}</span>
                  <span>复活 {formatNullableCount(entry.opponentRevives)}</span>
                  {mode === "club_war" && (
                    <>
                      <span>参考用丹 {formatNullableCount(entry.opponentPills)}</span>
                      <span>历史总分 {formatNullableCount(entry.opponentBattleScore)}</span>
                    </>
                  )}
                </div>
              </>
            ) : (
              <div className="text-[11px] text-[var(--ink-muted)]">
                对手：缺少可确认的对手数据
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function WarMonthlyReportView({
  roleId,
  roleName,
  mode,
  onModeChange,
  month,
  onMonthChange,
  onOpenReport,
  onSelectSyncDate,
  syncDateDisabledReason = null,
  compact = false,
  enabled = true,
}: WarMonthlyReportViewProps) {
  const [memberKeyword, setMemberKeyword] = useState("");
  const [memberPage, setMemberPage] = useState(1);
  const [showAllMembers, setShowAllMembers] = useState(false);

  const hasValidMonth = isValidWarMonth(month);

  const query = useMonthlyBattleReportsQuery(
    {
      roleId,
      mode,
      month,
      includeCsv: true,
    },
    enabled && hasValidMonth
  );

  useEffect(() => {
    setMemberKeyword("");
    setMemberPage(1);
    setShowAllMembers(false);
  }, [roleId, mode, month]);

  const rawData = query.data;
  // Strictly guard against displaying stale data during role/mode/month transitions
  const data =
    hasValidMonth &&
    rawData &&
    rawData.roleId === roleId &&
    rawData.mode === mode &&
    rawData.month === month
      ? rawData
      : null;

  const exportable = canExportMonthlyCsv({
    loading: query.isFetching,
    error: query.isError ? query.error : null,
    data,
    expectedRoleId: roleId,
    expectedMode: mode,
    expectedMonth: month,
  });

  const legacyDateSet = useMemo(
    () => new Set(data?.legacyDates ?? []),
    [data?.legacyDates]
  );

  const filteredMembers = useMemo(() => {
    const list = data?.memberRankings ?? [];
    const q = memberKeyword.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (m) =>
        (m.name?.toLowerCase().includes(q) ?? false) ||
        (m.id?.toLowerCase().includes(q) ?? false) ||
        (m.clubId?.toLowerCase().includes(q) ?? false)
    );
  }, [data?.memberRankings, memberKeyword]);

  const totalPages = Math.max(1, Math.ceil(filteredMembers.length / PAGE_SIZE));
  const safePage = Math.min(memberPage, totalPages);
  const pagedMembers = showAllMembers
    ? filteredMembers
    : filteredMembers.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleDownloadCsv = () => {
    if (!exportable || !data?.csv) return;
    const filename = buildMonthlyCsvFilename(mode, month, roleName, roleId);
    downloadMonthlyCsv(data.csv, filename);
  };

  return (
    <div className="min-w-0 max-w-full space-y-4">
      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {onModeChange && (
            <Tabs<"club_war" | "peach">
              value={mode}
              onValueChange={onModeChange}
              items={[
                { value: "club_war", label: "盐场军团战" },
                { value: "peach", label: "蟠桃园" },
              ]}
            />
          )}
          <Input
            type="month"
            aria-label="选择统计月份"
            value={month}
            onChange={(e) => onMonthChange(e.target.value)}
            className="h-9 w-40 font-mono text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!exportable}
            onClick={handleDownloadCsv}
          >
            <Download className="h-3.5 w-3.5" />
            导出完整月报 CSV
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={!hasValidMonth || query.isFetching}
            onClick={() => {
              if (!hasValidMonth) return;
              void query.refetch();
            }}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${query.isFetching ? "animate-spin" : ""}`}
            />
            刷新月报
          </Button>
        </div>
      </div>

      {!hasValidMonth ? (
        <div className="rounded-[12px] border border-dashed border-[var(--border-subtle)] p-6 text-center text-xs text-[var(--ink-secondary)]">
          请先选择要查看的统计月份（格式 YYYY-MM），选择合法月份后将自动加载月报统计。
        </div>
      ) : query.isError ? (
        <Alert tone="danger" title="读取月报统计失败">
          <div className="space-y-2">
            <p>{formatWarError(query.error, "monthly")}</p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => void query.refetch()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重试
            </Button>
          </div>
        </Alert>
      ) : query.isPending || !data ? (
        <div className="rounded-[12px] border border-[var(--border-subtle)] p-6 text-center text-xs text-[var(--ink-muted)]">
          正在加载 {month} {MODE_LABELS[mode]}月报统计...
        </div>
      ) : (
        <div className="space-y-4">
          {/* Summary badges */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <Badge tone="accent" className="font-mono">
              {data.month} · {MODE_LABELS[data.mode]}
            </Badge>
            <Badge tone="ok" className="tabular-nums">
              已同步 {data.matchCount} 场
            </Badge>
            <Badge tone="warn" className="tabular-nums">
              未同步 {data.missingDates.length} 场
            </Badge>
            <Badge tone="neutral" className="tabular-nums">
              成员 {data.memberRankings.length} 人
            </Badge>
            <Badge tone="neutral" className="font-mono tabular-nums">
              截至 {data.asOf}
            </Badge>
            {data.scheduleVersion ? (
              <Badge tone="neutral" className="font-mono">
                参考赛程 {data.scheduleVersion}
              </Badge>
            ) : (
              <Badge tone="warn">暂无参考赛程</Badge>
            )}
          </div>

          {data.scheduleVersion === null && (
            <Alert tone="warn">
              当前月份暂无参考赛程表（不擅自生成场次，也不代表该月全勤），仅展示该月实际已同步的战报记录。
            </Alert>
          )}

          {data.legacyDates.length > 0 && (
            <Alert tone="warn" title="包含旧版入库战报">
              以下日期为旧版战报，部分计数待核实（未区分补齐 0 与真实 0），重新同步后可消除该提示：
              <span className="ml-1 font-mono">{data.legacyDates.join("、")}</span>
            </Alert>
          )}

          {/* 1. Calendar (always shown even when matchCount=0) */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <div className="flex items-center gap-1.5 font-semibold text-[var(--ink-primary)]">
                <CalendarDays className="h-4 w-4 text-[var(--accent-primary)]" />
                <span>月度参考赛程与同步日历（上海日期升序）</span>
              </div>
              <span className="text-[11px] text-[var(--ink-muted)]">
                共 {data.calendar.length} 个日期
                {mode === "club_war"
                  ? " · 免费复活为每人该场参考额度，用丹与回包复活分列"
                  : " · 胜负严格取本方 outcome"}
              </span>
            </div>

            {data.calendar.length === 0 ? (
              <div className="rounded-[12px] border border-[var(--border-subtle)] p-5 text-center text-xs text-[var(--ink-secondary)]">
                {data.month} 暂无参考赛程且无已同步的{MODE_LABELS[data.mode]}战报。
              </div>
            ) : (
              <div className="space-y-2">
                {data.calendar.map((entry) => (
                  <CalendarDateCard
                    key={entry.date}
                    entry={entry}
                    roleId={data.roleId}
                    mode={data.mode}
                    isLegacy={legacyDateSet.has(entry.date)}
                    onOpenReport={onOpenReport}
                    onSelectSyncDate={onSelectSyncDate}
                    syncDateDisabledReason={syncDateDisabledReason}
                  />
                ))}
              </div>
            )}
          </div>

          {data.matchCount === 0 ? (
            <div className="rounded-[12px] border border-dashed border-[var(--border-subtle)] p-4 text-center text-xs text-[var(--ink-muted)]">
              本月已同步 0 场，暂无俱乐部、成员与联盟统计；同步对应日期后将自动汇总并开放完整 CSV 导出。
            </div>
          ) : (
            <>
              {/* 2. Alliance Monthly Leaderboard */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                  <div className="flex items-center gap-1.5 font-semibold text-[var(--ink-primary)]">
                    <Trophy className="h-4 w-4 text-[var(--accent-primary)]" />
                    <span>联盟月度排行（仅按各场唯一公告推测汇总）</span>
                  </div>
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    待确认与未知不计入；同一天两队可计两次俱乐部场次，全月已同步场次仍计一天
                  </span>
                </div>

                {data.alliances.length === 0 ? (
                  <div className="rounded-[12px] border border-[var(--border-subtle)] p-4 text-center text-xs text-[var(--ink-muted)]">
                    本月已同步场次中暂无唯一公告推测命中的联盟（待确认与未知不进入推测榜）。
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-[12px] border border-[var(--border-subtle)]">
                    <table className="w-full min-w-[540px] border-collapse text-left text-xs font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-[var(--border-subtle)] bg-[var(--surface-fill)]/45 text-[11px] text-[var(--ink-secondary)]">
                          <th className="px-3 py-2">#</th>
                          <th className="px-3 py-2 font-sans">联盟（公告推测）</th>
                          <th className="px-2.5 py-2 text-right font-sans">俱乐部场次</th>
                          <th className="px-2.5 py-2 text-right font-sans">不同俱乐部数</th>
                          <th className="px-2.5 py-2 text-right font-sans">击杀</th>
                          {data.mode === "club_war" && (
                            <>
                              <th className="px-2.5 py-2 text-right font-sans">阵亡</th>
                              <th className="px-2.5 py-2 text-right font-sans">K/D</th>
                              <th className="px-2.5 py-2 text-right font-sans">攻城</th>
                            </>
                          )}
                          <th className="px-2.5 py-2 text-right font-sans">复活</th>
                          {data.mode === "club_war" && (
                            <>
                              <th className="px-2.5 py-2 text-right font-sans">参考用丹</th>
                              <th className="px-2.5 py-2 text-right font-sans">历史总分</th>
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {data.alliances.map((a, idx) => (
                          <tr key={a.name}>
                            <td className="px-3 py-2 text-[var(--ink-muted)]">
                              {idx + 1}
                            </td>
                            <td className="px-3 py-2 font-sans">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-[var(--ink-primary)]">
                                  {a.name}
                                </span>
                                <Badge tone="accent" className="text-[10px]">
                                  公告推测
                                </Badge>
                              </div>
                            </td>
                            <td className="px-2.5 py-2 text-right">{a.matches}</td>
                            <td className="px-2.5 py-2 text-right">
                              {a.clubCount}
                            </td>
                            <td className="px-2.5 py-2 text-right font-semibold text-[var(--accent-primary)]">
                              {formatNullableCount(a.kills)}
                            </td>
                            {data.mode === "club_war" && (
                              <>
                                <td className="px-2.5 py-2 text-right">
                                  {formatNullableCount(a.deaths)}
                                </td>
                                <td className="px-2.5 py-2 text-right">
                                  {formatKillDeathRatio(a.killDeathRatio)}
                                </td>
                                <td className="px-2.5 py-2 text-right">
                                  {formatNullableCount(a.buildings)}
                                </td>
                              </>
                            )}
                            <td className="px-2.5 py-2 text-right">
                              {formatNullableCount(a.revives)}
                            </td>
                            {data.mode === "club_war" && (
                              <>
                                <td className="px-2.5 py-2 text-right font-semibold text-[var(--ink-primary)]">
                                  {formatNullableCount(a.pills)}
                                </td>
                                <td className="px-2.5 py-2 text-right">
                                  {formatNullableCount(a.battleScore)}
                                </td>
                              </>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* 3. Club Totals */}
              {data.clubTotals.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[12px] font-semibold text-[var(--ink-primary)]">
                    俱乐部月度累计（未知指标明确标注「未知」，不按 0 兜底）
                  </div>
                  <div
                    className={`grid gap-2.5 ${compact ? "grid-cols-1" : "sm:grid-cols-2"}`}
                  >
                    {data.clubTotals.map((club, idx) => (
                      <div
                        key={`${club.id ?? "club"}-${idx}`}
                        className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-fill)]/35 p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[13px] font-semibold text-[var(--ink-primary)]">
                            {club.name ?? "未命名俱乐部"}
                            {club.id && (
                              <span className="ml-1.5 font-mono text-[10px] font-normal text-[var(--ink-muted)]">
                                #{club.id}
                              </span>
                            )}
                          </span>
                          <Badge tone="neutral" className="tabular-nums">
                            {club.matches} 场
                          </Badge>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 font-mono text-[11px] tabular-nums">
                          <div className="rounded-[8px] bg-[var(--surface-panel)] px-2 py-1.5 text-center">
                            <div className="text-[10px] text-[var(--ink-muted)]">
                              总击杀
                            </div>
                            <div className="font-semibold text-[var(--ink-primary)]">
                              {formatNullableCount(club.kills)}
                            </div>
                          </div>
                          {data.mode === "club_war" && (
                            <>
                              <div className="rounded-[8px] bg-[var(--surface-panel)] px-2 py-1.5 text-center">
                                <div className="text-[10px] text-[var(--ink-muted)]">
                                  总阵亡
                                </div>
                                <div className="font-semibold text-[var(--ink-primary)]">
                                  {formatNullableCount(club.deaths)}
                                </div>
                              </div>
                              <div className="rounded-[8px] bg-[var(--surface-panel)] px-2 py-1.5 text-center">
                                <div className="text-[10px] text-[var(--ink-muted)]">K/D</div>
                                <div className="font-semibold text-[var(--ink-primary)]">
                                  {formatKillDeathRatio(club.killDeathRatio)}
                                </div>
                              </div>
                              <div className="rounded-[8px] bg-[var(--surface-panel)] px-2 py-1.5 text-center">
                                <div className="text-[10px] text-[var(--ink-muted)]">
                                  总攻城
                                </div>
                                <div className="font-semibold text-[var(--ink-primary)]">
                                  {formatNullableCount(club.buildings)}
                                </div>
                              </div>
                              <div className="rounded-[8px] bg-[var(--surface-panel)] px-2 py-1.5 text-center">
                                <div className="text-[10px] text-[var(--ink-muted)]">
                                  历史总分
                                </div>
                                <div className="font-semibold text-[var(--ink-primary)]">
                                  {formatNullableCount(club.battleScore)}
                                </div>
                              </div>
                            </>
                          )}
                          <div className="rounded-[8px] bg-[var(--surface-panel)] px-2 py-1.5 text-center">
                            <div className="text-[10px] text-[var(--ink-muted)]">
                              总复活
                            </div>
                            <div className="font-semibold text-[var(--ink-primary)]">
                              {formatNullableCount(club.revives)}
                            </div>
                          </div>
                          {data.mode === "club_war" && (
                            <div className="rounded-[8px] bg-[var(--surface-panel)] px-2 py-1.5 text-center">
                              <div className="text-[10px] text-[var(--ink-muted)]">
                                参考用丹
                              </div>
                              <div className="font-semibold text-[var(--accent-primary)]">
                                {formatNullableCount(club.pills)}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 4. Full Member Rankings (paginated + view-all toggle, never capped at 50) */}
              {data.memberRankings.length > 0 && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--ink-primary)]">
                      <Users className="h-4 w-4 text-[var(--accent-primary)]" />
                      <span>
                        成员月度排行（共 {data.memberRankings.length} 人）
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <div className="relative w-44">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
                        <Input
                          value={memberKeyword}
                          onChange={(e) => {
                            setMemberKeyword(e.target.value);
                            setMemberPage(1);
                          }}
                          placeholder="搜索成员名 / ID / 团ID"
                          className="h-8 pl-8 text-[12px]"
                        />
                      </div>
                      {filteredMembers.length > PAGE_SIZE && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setShowAllMembers((v) => !v)}
                        >
                          {showAllMembers ? "恢复分页" : "展开全部"}
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-[12px] border border-[var(--border-subtle)]">
                    <table className="w-full min-w-[580px] border-collapse text-left text-xs font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-[var(--border-subtle)] bg-[var(--surface-fill)]/45 text-[11px] text-[var(--ink-secondary)]">
                          <th className="px-3 py-2">#</th>
                          <th className="px-3 py-2 font-sans">成员</th>
                          <th className="px-2.5 py-2 text-right font-sans">场次</th>
                          <th className="px-2.5 py-2 text-right font-sans">击杀</th>
                          {data.mode === "club_war" && (
                            <>
                              <th className="px-2.5 py-2 text-right font-sans">阵亡</th>
                              <th className="px-2.5 py-2 text-right font-sans">K/D</th>
                              <th className="px-2.5 py-2 text-right font-sans">攻城</th>
                            </>
                          )}
                          <th className="px-2.5 py-2 text-right font-sans">复活</th>
                          {data.mode === "club_war" && (
                            <th className="px-2.5 py-2 text-right font-sans">参考用丹</th>
                          )}
                          <th className="px-2.5 py-2 text-right font-sans">最大连击</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {pagedMembers.length === 0 ? (
                          <tr>
                            <td
                              colSpan={data.mode === "club_war" ? 10 : 6}
                              className="px-4 py-6 text-center font-sans text-xs text-[var(--ink-muted)]"
                            >
                              没有匹配的成员记录
                            </td>
                          </tr>
                        ) : (
                          pagedMembers.map((m, idx) => {
                            const rank = showAllMembers
                              ? idx + 1
                              : (safePage - 1) * PAGE_SIZE + idx + 1;
                            return (
                              <tr
                                key={`${m.id ?? "anon"}-${m.name ?? "member"}-${rank}`}
                              >
                                <td className="px-3 py-2 text-[var(--ink-muted)]">
                                  {rank}
                                </td>
                                <td className="px-3 py-2 font-sans font-medium text-[var(--ink-primary)]">
                                  <span>{m.name ?? "匿名成员"}</span>
                                  {m.id && (
                                    <span className="ml-1.5 font-mono text-[10px] font-normal text-[var(--ink-muted)]">
                                      #{m.id}
                                    </span>
                                  )}
                                  {m.clubId && (
                                    <span className="ml-1.5 font-mono text-[10px] font-normal text-[var(--ink-muted)]">
                                      团 {m.clubId}
                                    </span>
                                  )}
                                </td>
                                <td className="px-2.5 py-2 text-right">
                                  {m.matches}
                                </td>
                                <td className="px-2.5 py-2 text-right font-semibold text-[var(--accent-primary)]">
                                  {formatNullableCount(m.kills)}
                                </td>
                                {data.mode === "club_war" && (
                                  <>
                                    <td className="px-2.5 py-2 text-right">
                                      {formatNullableCount(m.deaths)}
                                    </td>
                                    <td className="px-2.5 py-2 text-right">
                                      {formatKillDeathRatio(m.killDeathRatio)}
                                    </td>
                                    <td className="px-2.5 py-2 text-right">
                                      {formatNullableCount(m.buildings)}
                                    </td>
                                  </>
                                )}
                                <td className="px-2.5 py-2 text-right">
                                  {formatNullableCount(m.revives)}
                                </td>
                                {data.mode === "club_war" && (
                                  <td className="px-2.5 py-2 text-right font-semibold text-[var(--ink-primary)]">
                                    {formatNullableCount(m.pills)}
                                  </td>
                                )}
                                <td className="px-2.5 py-2 text-right">
                                  {formatNullableCount(m.streak)}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  {!showAllMembers && filteredMembers.length > PAGE_SIZE && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
                      <span className="font-mono tabular-nums">
                        第 {safePage} / {totalPages} 页 · 共 {filteredMembers.length} 人
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={safePage <= 1}
                          onClick={() => setMemberPage((p) => Math.max(1, p - 1))}
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                          上一页
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={safePage >= totalPages}
                          onClick={() =>
                            setMemberPage((p) => Math.min(totalPages, p + 1))
                          }
                        >
                          下一页
                          <ChevronRight className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

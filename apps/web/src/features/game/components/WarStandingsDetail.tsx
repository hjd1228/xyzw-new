import { useEffect, useMemo, useRef, useState } from "react";
import { ImageDown, RefreshCw, Search, Shield, Users } from "lucide-react";
import type { z } from "zod";
import type { WarReportSchema } from "@xyzw/contracts";
import { UnorderedHeroGrid } from "@/features/game/components/LineupFormationBoard";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Tabs } from "@/components/ui/Tabs";
import { fetchPeachLineup } from "@/features/game/api";
import { exportWarReportPng } from "@/features/game/reportCanvasExport";
import { PeachDuelSeries } from "./DuelSeriesControls";
import { WarMemberAvatar } from "./war/WarMemberAvatar";
import { WarTopRankComparisonPanel } from "./war/WarTopRankComparisonPanel";
import {
  ALLIANCE_BADGE_CLASS,
  createEmptyPeachLineupState,
  createPeachLineupController,
  formatAllianceHint,
  formatKillDeathRatio,
  formatLosslessPower,
  formatShanghaiDateTime,
  formatWarAnnouncementSummary,
  formatWarOutcome,
  isLineupStateForReport,
  isValidPeachOpponentMemberId,
  type PeachLineupController,
  type PeachLineupState,
} from "@/features/game/warAnalytics";

export type WarReportDetail = z.infer<typeof WarReportSchema>;
type ClubDetail = WarReportDetail["own"];
type MemberRow = ClubDetail["members"][number];
type SideView = "own" | "opponent" | "both";
type SortField =
  | "kills"
  | "deaths"
  | "buildings"
  | "revives"
  | "pills"
  | "streak";

function SummaryStatCard({
  title,
  side,
  mode,
  tone,
}: {
  title: string;
  side: ClubDetail | null;
  mode: WarReportDetail["mode"];
  tone: "accent" | "neutral";
}) {
  if (!side) {
    return (
      <div className="rounded-[12px] border border-dashed border-[var(--border-subtle)] bg-[var(--surface-fill)]/35 p-3 space-y-1">
        <div className="flex items-center justify-between text-[12px]">
          <span className="font-semibold text-[var(--ink-secondary)]">
            {title}
          </span>
          <Badge tone="neutral">暂无数据</Badge>
        </div>
        <p className="text-[11px] leading-4 text-[var(--ink-muted)]">
          缺少可确认的对手数据（仅在两队对战且己方成员 ID 匹配唯一场次时返回对方明细）。
        </p>
      </div>
    );
  }

  const allianceMeta = formatAllianceHint(side.alliance);
  const isOwn = tone === "accent";

  return (
    <div
      className={`min-w-0 space-y-2 rounded-[12px] border p-3 ${
        isOwn
          ? "border-[var(--border-strong)] bg-[var(--accent-primary-soft)] dark:border-[var(--border-subtle)] dark:bg-[var(--surface-fill)]/45"
          : "border-[var(--status-warn)]/35 bg-[var(--status-warn-soft)] dark:border-[var(--border-subtle)] dark:bg-[var(--surface-fill)]/45"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-1.5">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="text-[11px] text-[var(--ink-muted)]">{title}</div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`truncate text-[14px] font-bold ${
                isOwn
                  ? "text-[var(--accent-primary)] dark:text-[var(--ink-primary)]"
                  : "text-[var(--status-warn)] dark:text-[var(--ink-primary)]"
              }`}
            >
              {side.name ?? "未命名俱乐部"}
            </span>
            {side.id && (
              <span className="font-mono text-[10px] text-[var(--ink-muted)]">
                ID {side.id}
              </span>
            )}
          </div>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white tabular-nums ${
            isOwn ? "bg-[var(--accent-primary)]" : "bg-[var(--status-warn)]"
          }`}
        >
          参战 {side.memberCount} 人
        </span>
      </div>

      {/* Alliance inference & announcement plain text */}
      <div className="min-w-0 space-y-1.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-panel)]/85 p-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="shrink-0 text-[10px] text-[var(--ink-muted)]">
            联盟推测：
          </span>
          <Badge tone={allianceMeta.tone} className={ALLIANCE_BADGE_CLASS}>
            {allianceMeta.label}
          </Badge>
        </div>
        {side.announcement ? (
          <div className="space-y-0.5">
            <div className="text-[10px] text-[var(--ink-muted)]">
              同步时俱乐部公告（纯文本）
            </div>
            <p className="whitespace-pre-wrap break-words rounded-[6px] bg-[var(--surface-fill)]/55 px-2 py-1.5 text-[11px] leading-[16px] text-[var(--ink-primary)]">
              {side.announcement}
            </p>
          </div>
        ) : side.announcement === "" ? (
          <div className="text-[10px] text-[var(--ink-muted)]">
            同步时公告：已查询（公告为空）
          </div>
        ) : !side.id ? (
          <div className="text-[10px] text-[var(--ink-muted)]">
            同步时公告：缺少俱乐部 ID，未查询公告
          </div>
        ) : (
          <div className="text-[10px] text-[var(--ink-muted)]">
            同步时公告：未同步公告或无法获取
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px] tabular-nums sm:grid-cols-4">
        <div className="rounded-[8px] bg-[var(--surface-panel)] px-2 py-1.5 text-center">
          <div className="text-[10px] text-[var(--ink-muted)]">击杀</div>
          <div className="font-semibold text-[var(--ink-primary)]">
            {side.kills}
          </div>
        </div>
        {side.deaths !== undefined && (
          <div className="rounded-[8px] bg-[var(--surface-panel)] px-2 py-1.5 text-center">
            <div className="text-[10px] text-[var(--ink-muted)]">阵亡</div>
            <div className="font-semibold text-[var(--ink-primary)]">
              {side.deaths}
            </div>
          </div>
        )}
        {mode === "club_war" && (
          <div className="rounded-[8px] bg-[var(--surface-panel)] px-2 py-1.5 text-center">
            <div className="text-[10px] text-[var(--ink-muted)]">K/D</div>
            <div className="font-semibold text-[var(--ink-primary)]">
              {formatKillDeathRatio(side.killDeathRatio)}
            </div>
          </div>
        )}
        {side.buildings !== undefined && (
          <div className="rounded-[8px] bg-[var(--surface-panel)] px-2 py-1.5 text-center">
            <div className="text-[10px] text-[var(--ink-muted)]">攻城</div>
            <div className="font-semibold text-[var(--ink-primary)]">
              {side.buildings}
            </div>
          </div>
        )}
        {side.revives !== undefined && (
          <div className="rounded-[8px] bg-[var(--surface-panel)] px-2 py-1.5 text-center">
            <div className="text-[10px] text-[var(--ink-muted)]">复活</div>
            <div className="font-semibold text-[var(--ink-primary)]">
              {side.revives}
            </div>
          </div>
        )}
        {mode === "club_war" && side.pills !== undefined && (
          <div className="rounded-[8px] bg-[var(--surface-panel)] px-2 py-1.5 text-center">
            <div className="text-[10px] text-[var(--ink-muted)]">参考用丹</div>
            <div className="font-semibold text-[var(--accent-primary)]">
              {side.pills}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function MemberTable({
  label,
  members,
  keyword,
  sortBy,
  mode,
  allowPeachLineupQuery,
  lineupLoading,
  activeLineupMemberId,
  onQueryPeachLineup,
}: {
  label: string;
  members: MemberRow[];
  keyword: string;
  sortBy: SortField;
  mode: WarReportDetail["mode"];
  allowPeachLineupQuery: boolean;
  lineupLoading: boolean;
  activeLineupMemberId: string | null;
  onQueryPeachLineup?: (member: MemberRow) => void;
}) {
  const hasDeaths = members.some((m) => m.deaths !== undefined);
  const hasBuildings = members.some((m) => m.buildings !== undefined);
  const hasRevives = members.some((m) => m.revives !== undefined);
  const hasPills =
    mode === "club_war" && members.some((m) => m.pills !== undefined);
  const hasStreak = members.some((m) => m.streak !== undefined);

  const sorted = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    const filtered = q
      ? members.filter(
          (m) =>
            (m.name?.toLowerCase().includes(q) ?? false) ||
            (m.id?.toLowerCase().includes(q) ?? false)
        )
      : members;
    return [...filtered].sort((a, b) => {
      const av = a[sortBy] ?? -1;
      const bv = b[sortBy] ?? -1;
      if (bv !== av) return bv - av;
      return b.kills - a.kills;
    });
  }, [members, keyword, sortBy]);

  return (
    <div className="overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)]">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--surface-fill)]/45 px-3 py-2 text-[12px]">
        <span className="font-semibold text-[var(--ink-primary)]">{label}</span>
        <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
          {sorted.length} / {members.length} 人
        </span>
      </div>

      {sorted.length === 0 ? (
        <div className="p-4 text-center text-[12px] text-[var(--ink-muted)]">
          {members.length === 0 ? "暂无成员明细数据" : "没有匹配的成员"}
        </div>
      ) : (
        <div className="max-h-64 overflow-auto">
          <table className="w-full border-collapse text-left text-[12px]">
            <thead className="sticky top-0 bg-[var(--surface-panel)] text-[11px] text-[var(--ink-muted)]">
              <tr className="border-b border-[var(--border-subtle)]">
                <th className="px-3 py-2 font-medium">#</th>
                <th className="px-3 py-2 font-medium">成员</th>
                <th className="px-2.5 py-2 text-right font-medium">击杀</th>
                {hasDeaths && (
                  <th className="px-2.5 py-2 text-right font-medium">阵亡</th>
                )}
                {mode === "club_war" && (
                  <th className="px-2.5 py-2 text-right font-medium">K/D</th>
                )}
                {hasBuildings && (
                  <th className="px-2.5 py-2 text-right font-medium">攻城</th>
                )}
                {hasRevives && (
                  <th className="px-2.5 py-2 text-right font-medium">复活</th>
                )}
                {hasPills && (
                  <th className="px-2.5 py-2 text-right font-medium">参考用丹</th>
                )}
                {hasStreak && (
                  <th className="px-2.5 py-2 text-right font-medium">连杀</th>
                )}
                {allowPeachLineupQuery && (
                  <th className="px-2.5 py-2 text-right font-medium">
                    当前阵容
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] font-mono tabular-nums">
              {sorted.map((m, idx) => {
                const canQueryThisMember =
                  allowPeachLineupQuery && isValidPeachOpponentMemberId(m.id);
                const isActiveMember =
                  activeLineupMemberId !== null && m.id === activeLineupMemberId;
                return (
                  <tr
                    key={`${m.id ?? m.name ?? "member"}-${idx}`}
                    className={
                      isActiveMember
                        ? "bg-[var(--accent-primary-soft)]/30"
                        : "hover:bg-[var(--surface-fill)]/35"
                    }
                  >
                    <td className="px-3 py-2 text-[11px] text-[var(--ink-muted)]">
                      {idx + 1}
                    </td>
                    <td className="px-3 py-2 font-sans">
                      <div className="flex items-center gap-2">
                        <WarMemberAvatar avatarUrl={m.avatarUrl} name={m.name ?? m.id ?? `成员 ${idx + 1}`} size="md" />
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[var(--ink-primary)]">{m.name ?? m.id ?? `成员 ${idx + 1}`}</div>
                          {m.name && m.id && <div className="font-mono text-[10px] text-[var(--ink-muted)]">ID {m.id}</div>}
                        </div>
                      </div>
                    </td>
                    <td className="px-2.5 py-2 text-right font-semibold text-[var(--ink-primary)]">
                      {m.kills}
                    </td>
                    {hasDeaths && (
                      <td className="px-2.5 py-2 text-right text-[var(--ink-secondary)]">
                        {m.deaths ?? "—"}
                      </td>
                    )}
                    {mode === "club_war" && (
                      <td className="px-2.5 py-2 text-right text-[var(--ink-secondary)]">
                        {formatKillDeathRatio(m.killDeathRatio)}
                      </td>
                    )}
                    {hasBuildings && (
                      <td className="px-2.5 py-2 text-right text-[var(--ink-secondary)]">
                        {m.buildings ?? "—"}
                      </td>
                    )}
                    {hasRevives && (
                      <td className="px-2.5 py-2 text-right text-[var(--ink-secondary)]">
                        {m.revives ?? "—"}
                      </td>
                    )}
                    {hasPills && (
                      <td className="px-2.5 py-2 text-right font-semibold text-[var(--accent-primary)]">
                        {m.pills ?? "—"}
                      </td>
                    )}
                    {hasStreak && (
                      <td className="px-2.5 py-2 text-right text-[var(--accent-primary)]">
                        {m.streak ?? "—"}
                      </td>
                    )}
                    {allowPeachLineupQuery && (
                      <td className="px-2.5 py-2 text-right font-sans">
                        {canQueryThisMember ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={lineupLoading}
                            onClick={() => onQueryPeachLineup?.(m)}
                          >
                            <Users className="h-3 w-3" />
                            {lineupLoading && isActiveMember
                              ? "查询中..."
                              : "查询当前阵容"}
                          </Button>
                        ) : (
                          <span className="text-[10px] text-[var(--ink-muted)]">
                            不可查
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
      )}
    </div>
  );
}

export function WarStandingsDetail({
  report,
  expectedRoleId,
  onRefreshReport,
}: {
  report: WarReportDetail;
  expectedRoleId?: string;
  onRefreshReport?: () => void;
}) {
  const roleMismatch = Boolean(expectedRoleId && report.roleId !== expectedRoleId);
  const hasOpponent = Boolean(report.opponent);
  const [side, setSide] = useState<SideView>(hasOpponent ? "both" : "own");
  const [keyword, setKeyword] = useState("");
  const [sortBy, setSortBy] = useState<SortField>("kills");
  const [queriedMemberName, setQueriedMemberName] = useState<string | null>(
    null
  );
  const [lineupState, setLineupState] = useState<PeachLineupState>(() =>
    createEmptyPeachLineupState(report.roleId, report.id, report.updatedAt)
  );

  const lineupCtrlRef = useRef<PeachLineupController | null>(null);

  useEffect(() => {
    const emptyState = createEmptyPeachLineupState(
      report.roleId,
      report.id,
      report.updatedAt
    );
    setLineupState(emptyState);
    setQueriedMemberName(null);

    if (roleMismatch) {
      lineupCtrlRef.current = null;
      return;
    }

    const ctrl = createPeachLineupController({
      initialRoleId: report.roleId,
      initialReportId: report.id,
      initialReportUpdatedAt: report.updatedAt,
      fetchLineup: fetchPeachLineup,
      onStateChange: (next) => {
        if (isLineupStateForReport(next, report)) {
          setLineupState(next);
        }
      },
    });
    lineupCtrlRef.current = ctrl;
    return () => {
      ctrl.dispose();
      if (lineupCtrlRef.current === ctrl) {
        lineupCtrlRef.current = null;
      }
    };
  }, [report.roleId, report.id, report.updatedAt, roleMismatch]);

  if (roleMismatch) {
    return (
      <Alert tone="danger">
        战报详情所属角色与当前预期角色不一致，已拦截错位结果，禁止后续阵容查询。
      </Alert>
    );
  }

  const isCurrentLineupState = isLineupStateForReport(lineupState, report);
  const effectiveLineupState: PeachLineupState = isCurrentLineupState
    ? lineupState
    : createEmptyPeachLineupState(report.roleId, report.id, report.updatedAt);
  const effectiveQueriedMemberName = isCurrentLineupState
    ? queriedMemberName
    : null;

  const effectiveSide: SideView = !hasOpponent && side !== "own" ? "own" : side;
  const allowPeachLineupQuery =
    report.mode === "peach" && Boolean(report.opponent);
  const outcomeMeta =
    report.mode === "peach" ? formatWarOutcome(report.outcome) : null;
  const announcementSummary = formatWarAnnouncementSummary(report);

  const handleSideChange = (nextSide: SideView) => {
    setSide(nextSide);
    lineupCtrlRef.current?.clear();
    setQueriedMemberName(null);
  };

  const handleRefreshReport = () => {
    lineupCtrlRef.current?.clear();
    setQueriedMemberName(null);
    onRefreshReport?.();
  };

  const handleQueryPeachLineup = (member: MemberRow) => {
    if (
      roleMismatch ||
      !allowPeachLineupQuery ||
      !isValidPeachOpponentMemberId(member.id)
    ) {
      return;
    }
    setQueriedMemberName(member.name ?? member.id);
    void lineupCtrlRef.current?.query({
      reportId: report.id,
      expectedUpdatedAt: report.updatedAt,
      memberId: member.id,
    });
  };

  return (
    <div className="min-w-0 max-w-full space-y-3 rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] p-3.5 text-[12px] dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[var(--accent-primary)] pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="accent">
            {report.mode === "peach" ? "蟠桃园" : "盐场军团战"}
          </Badge>
          {outcomeMeta && (
            <Badge tone={outcomeMeta.tone}>本方{outcomeMeta.label}</Badge>
          )}
          <Badge tone={announcementSummary.tone}>
            {announcementSummary.label}
          </Badge>
          <span className="font-semibold text-[var(--ink-primary)]">
            双方战报与成员详情（{report.date}）
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => exportWarReportPng(report, "landscape")}
          >
            <ImageDown className="h-3.5 w-3.5" />
            横版图片
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => exportWarReportPng(report, "portrait")}
          >
            <ImageDown className="h-3.5 w-3.5" />
            竖版图片
          </Button>
          <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
            同步于 {formatShanghaiDateTime(report.updatedAt)}
          </span>
        </div>
      </div>

      {report.mode === "peach" && report.opponent && (
        <PeachDuelSeries roleId={report.roleId} date={report.date} reportId={report.id} opponent={report.opponent} />
      )}
      {/* Both sides aggregate scoreboard */}
      <div className={report.opponent ? "grid gap-2.5 sm:grid-cols-2" : "grid gap-2.5"}>
        <SummaryStatCard
          title="本方俱乐部"
          side={report.own}
          mode={report.mode}
          tone="accent"
        />
        {report.opponent && (
          <SummaryStatCard
            title="对手俱乐部"
            side={report.opponent}
            mode={report.mode}
            tone="neutral"
          />
        )}
      </div>

      {/* Peach opponent current lineup result / error box */}
      {allowPeachLineupQuery &&
        (effectiveLineupState.loading ||
          effectiveLineupState.error ||
          effectiveLineupState.data) && (
          <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Shield className="h-4 w-4 text-[var(--accent-primary)]" />
                <span className="font-semibold text-[var(--ink-primary)]">
                  对手当前阵容
                </span>
                <Badge tone="accent">当前阵容（实时）</Badge>
                {effectiveLineupState.activeMemberId && (
                  <span className="font-mono text-[11px] text-[var(--ink-secondary)]">
                    {effectiveQueriedMemberName ??
                      effectiveLineupState.activeMemberId}{" "}
                    (#
                    {effectiveLineupState.activeMemberId})
                  </span>
                )}
              </div>
              {!effectiveLineupState.loading && (
                <button
                  type="button"
                  onClick={() => {
                    lineupCtrlRef.current?.clear();
                    setQueriedMemberName(null);
                  }}
                  className="text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                >
                  清除结果
                </button>
              )}
            </div>

            {effectiveLineupState.loading ? (
              <div className="py-2 text-xs text-[var(--ink-muted)]">
                正在连接游戏服查询该对手当前阵容（可能顶号，请勿重复点击）...
              </div>
            ) : effectiveLineupState.error ? (
              <Alert tone="danger">
                <div className="space-y-2">
                  <p>{effectiveLineupState.error}</p>
                  {effectiveLineupState.staleReport && onRefreshReport && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={handleRefreshReport}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      重新读取战报
                    </Button>
                  )}
                </div>
              </Alert>
            ) : effectiveLineupState.data ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                  <span>
                    查询时间：
                    {formatShanghaiDateTime(
                      effectiveLineupState.data.checkedAt
                    )}
                  </span>
                  <span>来源：实时当前阵容（非比赛当日历史）</span>
                </div>
                {effectiveLineupState.data.team === null ? (
                  <Alert tone="warn">
                    无法确认该对手的当前阵容（服务端返回空或未核实到可用阵容数据）。
                  </Alert>
                ) : (
                  <div className="space-y-2 rounded-[10px] bg-[var(--surface-panel)] p-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-[var(--ink-secondary)]">
                        阵容战力（无损十进制）：
                      </span>
                      <span className="font-mono text-[13px] font-semibold text-[var(--accent-primary)] tabular-nums">
                        {formatLosslessPower(
                          effectiveLineupState.data.team.teamPower
                        )}
                      </span>
                    </div>
                    <UnorderedHeroGrid
                      heroIds={effectiveLineupState.data.team.heroes}
                    />
                  </div>
                )}
              </div>
            ) : null}
          </div>
        )}

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {hasOpponent ? (
          <Tabs<SideView>
            value={effectiveSide}
            onValueChange={handleSideChange}
            items={[
              { value: "both", label: "双方对比" },
              {
                value: "own",
                label: "本方成员",
                count: report.own.members.length,
              },
              {
                value: "opponent",
                label: "对手成员",
                count: report.opponent?.members.length ?? 0,
              },
            ]}
          />
        ) : (
          <Badge tone="neutral">
            本方成员共 {report.own.members.length} 人
          </Badge>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-40">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
            <Input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索成员名/ID"
              className="h-8 pl-8 text-[12px]"
            />
          </div>
          <select aria-label="成员排序方式" value={sortBy} onChange={(e) => setSortBy(e.target.value as SortField)} className="h-8 rounded-[8px] border border-transparent bg-[var(--surface-fill)] px-2.5 text-[12px] text-[var(--ink-primary)]">
            <option value="kills">按击杀排序</option>
            {report.mode === "club_war" && (
              <>
                <option value="buildings">按攻城排序</option>
                <option value="deaths">按阵亡排序</option>
                <option value="pills">按参考用丹排序</option>
              </>
            )}
            <option value="revives">按复活排序</option>
            <option value="streak">按连杀排序</option>
          </select>
        </div>
      </div>

      <WarTopRankComparisonPanel own={report.own} opponent={report.opponent} mode={report.mode} />
      {effectiveSide === "both" && report.opponent ? (
        <div className="grid gap-3 lg:grid-cols-2">
          <MemberTable
            label={`本方 · ${report.own.name ?? "本方俱乐部"}`}
            members={report.own.members}
            keyword={keyword}
            sortBy={sortBy}
            mode={report.mode}
            allowPeachLineupQuery={false}
            lineupLoading={false}
            activeLineupMemberId={null}
          />
          <MemberTable
            label={`对手 · ${report.opponent.name ?? "对手俱乐部"}`}
            members={report.opponent.members}
            keyword={keyword}
            sortBy={sortBy}
            mode={report.mode}
            allowPeachLineupQuery={allowPeachLineupQuery}
            lineupLoading={effectiveLineupState.loading}
            activeLineupMemberId={effectiveLineupState.activeMemberId}
            onQueryPeachLineup={handleQueryPeachLineup}
          />
        </div>
      ) : effectiveSide === "opponent" && report.opponent ? (
        <MemberTable
          label={`对手 · ${report.opponent.name ?? "对手俱乐部"}`}
          members={report.opponent.members}
          keyword={keyword}
          sortBy={sortBy}
          mode={report.mode}
          allowPeachLineupQuery={allowPeachLineupQuery}
          lineupLoading={effectiveLineupState.loading}
          activeLineupMemberId={effectiveLineupState.activeMemberId}
          onQueryPeachLineup={handleQueryPeachLineup}
        />
      ) : (
        <MemberTable
          label={`本方 · ${report.own.name ?? "本方俱乐部"}`}
          members={report.own.members}
          keyword={keyword}
          sortBy={sortBy}
          mode={report.mode}
          allowPeachLineupQuery={false}
          lineupLoading={false}
          activeLineupMemberId={null}
        />
      )}
    </div>
  );
}

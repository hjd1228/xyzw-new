import { useEffect, useMemo, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import {
  useBattleReportDetailQuery,
  useBattleReportsQuery,
  type BattleReportDetailExpectation,
  type ReportListItem,
  type ReportMode,
} from "@/features/game/api";
import { DuelReportDetailCard } from "@/features/game/components/DuelReportDetailCard";
import { WarStandingsDetail } from "@/features/game/components/WarStandingsDetail";
import {
  formatDuelResult,
  formatPowerCompact,
} from "@/features/game/rankings";
import {
  ALLIANCE_BADGE_CLASS,
  formatAllianceHint,
  formatWarOutcome,
  validateBattleReportDetail,
} from "@/features/game/warAnalytics";

export interface SelectedQuickReport {
  id: string;
  date?: string;
  expectedTargetId?: string;
}

export function ReportListSection({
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
                          {item.own.name ?? "本方俱乐部"}
                          {item.opponent ? ` vs ${item.opponent.name ?? "对手俱乐部"}` : ""}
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
                          : ""}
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
                        {item.powerOpponent
                          ? ` · 战力 ${formatPowerCompact(item.powerOpponent)}`
                          : ""}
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

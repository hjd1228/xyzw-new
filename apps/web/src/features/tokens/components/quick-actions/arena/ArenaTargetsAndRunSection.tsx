import {
  formatArenaScoreDelta,
  getArenaScoreDeltaTone,
  type ArenaBattleRunResultView,
  type ArenaTargetListView,
} from "@/features/game/arena/arenaLogic";
import { Badge } from "@/components/ui/Badge";
import {
  ArenaAvatar,
  ArenaDirectionPill,
  ArenaLineupPill,
} from "./ArenaSharedBadges";

export interface ArenaTargetsAndRunSectionProps {
  targetListView: ArenaTargetListView;
  latestRunView: ArenaBattleRunResultView;
}

export function ArenaTargetsAndRunSection({
  targetListView,
  latestRunView,
}: ArenaTargetsAndRunSectionProps) {
  const runWindowText = latestRunView.startedAt
    ? latestRunView.endedAt
      ? `${new Date(latestRunView.startedAt).toLocaleTimeString("zh-CN", { hour12: false })} - ${new Date(latestRunView.endedAt).toLocaleTimeString("zh-CN", { hour12: false })}`
      : `${new Date(latestRunView.startedAt).toLocaleTimeString("zh-CN", { hour12: false })} 进行中`
    : "";

  return (
    <div className="space-y-3.5">
      {/* 1. 推荐目标池与已跳过目标 */}
      <div className="space-y-2.5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-[13px] font-bold text-[var(--ink-primary)]">
              推荐挑战目标参考
            </h4>
            {targetListView.preferredThreshold !== null && (
              <Badge tone="accent">
                优先胜率 ≥ {targetListView.preferredThreshold}%
              </Badge>
            )}
          </div>
          {targetListView.skippedTotal > 0 && (
            <span className="text-[11px] font-medium text-[var(--status-warn)] tabular-nums">
              按规则跳过 {targetListView.skippedTotal} 名
            </span>
          )}
        </div>

        {targetListView.recommendedTargets.length > 0 ? (
          <div className="space-y-2">
            {targetListView.recommendedTargets.map((item) => (
              <div
                key={item.id}
                className="flex flex-col justify-between gap-2 rounded-[11px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-3 py-2.5 sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <ArenaAvatar
                    avatarUrl={item.avatarUrl}
                    name={item.name}
                    size="md"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-[13px] font-semibold text-[var(--ink-primary)]">
                        {item.name}
                      </span>
                      <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--ink-secondary)] tabular-nums">
                        {item.rankLabel}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                      <span>ID {item.roleId}</span>
                      <span>积分 {item.score ?? "—"}</span>
                      <span>战力 {item.powerText}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                  <ArenaLineupPill lineupType={item.lineupType} />
                  <Badge
                    tone={item.isPreferredRateMatched ? "ok" : "warn"}
                    className="font-mono tabular-nums"
                  >
                    胜率 {item.rateText}%
                  </Badge>
                  <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                    {item.isKnownRate
                      ? `${item.wins}胜/${item.total}场`
                      : "暂无交手"}
                  </span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-[10px] border border-dashed border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-4 py-6 text-center text-[12px] text-[var(--ink-muted)]">
            暂无可推荐目标，请先刷新数据或调整跳过流派规则。
          </div>
        )}

        {targetListView.skippedTargets.length > 0 && (
          <div className="border-t border-dashed border-[var(--border-subtle)] pt-2.5">
            <div className="mb-1.5 text-[11px] font-semibold text-[var(--ink-secondary)]">
              已避战目标预览
            </div>
            <div className="flex flex-wrap gap-1.5">
              {targetListView.skippedTargets.map((item) => (
                <div
                  key={`skipped-${item.id}`}
                  className="inline-flex items-center gap-1.5 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-1 text-[11px]"
                >
                  <span className="max-w-[110px] truncate font-medium text-[var(--ink-primary)]">
                    {item.name}
                  </span>
                  <ArenaLineupPill lineupType={item.lineupType} />
                  <span className="font-mono text-[10px] text-[var(--ink-muted)]">
                    {item.rankLabel}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 2. 本轮挑战战果摘要 */}
      <div className="space-y-2.5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-[13px] font-bold text-[var(--ink-primary)]">
            本轮挑战战果
          </h4>
          {runWindowText && (
            <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
              {runWindowText}
            </span>
          )}
        </div>

        {latestRunView.hasRunContext ? (
          <>
            <dl className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-2.5 py-2">
                <dt className="text-[10px] text-[var(--ink-muted)]">计划场次</dt>
                <dd className="mt-0.5 font-mono text-[15px] font-bold text-[var(--ink-primary)] tabular-nums">
                  {latestRunView.plannedCount}
                </dd>
              </div>
              <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-2.5 py-2">
                <dt className="text-[10px] text-[var(--ink-muted)]">已记场次</dt>
                <dd className="mt-0.5 font-mono text-[15px] font-bold text-[var(--ink-primary)] tabular-nums">
                  {latestRunView.executedCount}
                </dd>
              </div>
              <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-2.5 py-2">
                <dt className="text-[10px] text-[var(--ink-muted)]">胜场</dt>
                <dd className="mt-0.5 font-mono text-[15px] font-bold text-[var(--status-ok)] tabular-nums">
                  {latestRunView.wins}
                </dd>
              </div>
              <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-2.5 py-2">
                <dt className="text-[10px] text-[var(--ink-muted)]">负场</dt>
                <dd className="mt-0.5 font-mono text-[15px] font-bold text-[var(--status-danger)] tabular-nums">
                  {latestRunView.losses}
                </dd>
              </div>
              <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-2.5 py-2">
                <dt className="text-[10px] text-[var(--ink-muted)]">本轮胜率</dt>
                <dd className="mt-0.5 font-mono text-[15px] font-bold text-[var(--ink-primary)] tabular-nums">
                  {latestRunView.winRateText}%
                </dd>
              </div>
              <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-2.5 py-2">
                <dt className="text-[10px] text-[var(--ink-muted)]">积分变化</dt>
                <dd
                  className={`mt-0.5 font-mono text-[15px] font-bold tabular-nums ${
                    latestRunView.scoreDeltaTone === "ok"
                      ? "text-[var(--status-ok)]"
                      : latestRunView.scoreDeltaTone === "danger"
                        ? "text-[var(--status-danger)]"
                        : "text-[var(--ink-muted)]"
                  }`}
                >
                  {latestRunView.scoreDeltaText}
                </dd>
              </div>
            </dl>

            {latestRunView.recentRecords.length > 0 ? (
              <div className="space-y-1.5">
                {latestRunView.recentRecords.map((record) => {
                  const scoreTone = getArenaScoreDeltaTone(record.scoreDelta);
                  return (
                    <div
                      key={record.id}
                      className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-3 py-2 text-[12px]"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <ArenaAvatar
                          avatarUrl={record.opponentAvatarUrl}
                          name={record.opponentName}
                          size="sm"
                        />
                        <ArenaDirectionPill direction={record.direction} />
                        <span className="truncate font-semibold text-[var(--ink-primary)]">
                          {record.opponentName ?? "未知玩家"}
                        </span>
                        <ArenaLineupPill lineupType={record.detectedLineupType} />
                      </div>
                      <span
                        className={`shrink-0 font-mono text-[12px] font-bold tabular-nums ${
                          scoreTone === "ok"
                            ? "text-[var(--status-ok)]"
                            : scoreTone === "danger"
                              ? "text-[var(--status-danger)]"
                              : "text-[var(--ink-muted)]"
                        }`}
                      >
                        {formatArenaScoreDelta(
                          record.scoreDelta,
                          record.isWin === true
                            ? "胜"
                            : record.isWin === false
                              ? "负"
                              : "—"
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-center text-[12px] text-[var(--ink-muted)] py-2">
                本轮已触发，完成并同步对战记录后将自动汇总胜负与积分变化。
              </p>
            )}
          </>
        ) : (
          <div className="rounded-[10px] border border-dashed border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-4 py-5 text-center text-[12px] text-[var(--ink-muted)]">
            尚未发起本轮挑战，选择阵容与场次后点击「开始战斗」即可实时追踪。
          </div>
        )}
      </div>
    </div>
  );
}

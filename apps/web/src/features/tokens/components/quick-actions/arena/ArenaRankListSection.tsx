import { Tag } from "lucide-react";
import type { ArenaRankItem } from "@xyzw/contracts";
import { Badge } from "@/components/ui/Badge";
import {
  formatArenaPower,
  formatArenaRankLabel,
  resolveEffectiveLineupType,
} from "@/features/game/arena/arenaLogic";
import { ArenaAvatar, ArenaLineupPill } from "./ArenaSharedBadges";

export interface ArenaRankListSectionProps {
  rankList: readonly ArenaRankItem[];
  rankSource: "area_rank" | "peak_fallback" | null;
  manualLookup: ReadonlyMap<string, string>;
  onQuickClassify: (item: ArenaRankItem) => void;
}

function rankBadgeToneClass(rank: number | null): string {
  if (rank === 1) {
    return "border-[var(--status-warn)] bg-[var(--status-warn-soft)] text-[var(--status-warn)] font-bold";
  }
  if (rank === 2) {
    return "border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[var(--ink-primary)] font-bold";
  }
  if (rank === 3) {
    return "border-[var(--status-info)] bg-[var(--status-info-soft)] text-[var(--status-info)] font-bold";
  }
  return "border-[var(--border-subtle)] bg-[var(--surface-tinted)] text-[var(--ink-secondary)] font-semibold";
}

export function ArenaRankListSection({
  rankList,
  rankSource,
  manualLookup,
  onQuickClassify,
}: ArenaRankListSectionProps) {
  const topRows = rankList.slice(0, 20);

  return (
    <div className="space-y-2.5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h4 className="text-[13px] font-bold text-[var(--ink-primary)]">
            竞技场前 20 榜单
          </h4>
          {rankSource === "peak_fallback" && (
            <Badge tone="warn">巅峰榜兼容视图</Badge>
          )}
        </div>
        <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
          展示 {topRows.length} / {rankList.length} 名
        </span>
      </div>

      {topRows.length === 0 ? (
        <div className="rounded-[10px] border border-dashed border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-4 py-8 text-center text-[12px] text-[var(--ink-muted)]">
          暂无榜单数据，请点击上方「刷新数据」同步当前竞技场排名。
        </div>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-label="竞技场前 20 名排行榜"
          className="max-h-[400px] space-y-2 overflow-y-auto pr-0.5"
        >
          {topRows.map((item) => {
            const resolved = resolveEffectiveLineupType(
              item.lineupType,
              manualLookup,
              item.roleId,
              item.name
            );
            const displayName = item.name ?? `ID ${item.roleId}`;
            return (
              <div
                key={`${item.roleId}-${item.rank ?? "x"}`}
                className={`flex flex-col gap-2 rounded-[12px] border px-3 py-2.5 transition-colors sm:grid sm:grid-cols-[54px_minmax(0,1.4fr)_86px_minmax(96px,auto)_104px_auto] sm:items-center sm:gap-2.5 ${
                  item.isSelf
                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-panel)] hover:bg-[var(--surface-tinted)]"
                }`}
              >
                {/* Rank & Mobile top row */}
                <div className="flex items-center justify-between gap-2 sm:contents">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex min-w-[44px] items-center justify-center rounded-full border px-2 py-0.5 font-mono text-[12px] tabular-nums ${rankBadgeToneClass(
                        item.rank
                      )}`}
                    >
                      {formatArenaRankLabel(item.rank)}
                    </span>
                    <div className="flex min-w-0 items-center gap-2 sm:hidden">
                      <ArenaAvatar
                        avatarUrl={item.avatarUrl}
                        name={displayName}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[13px] font-semibold text-[var(--ink-primary)]">
                            {displayName}
                          </span>
                          {item.isSelf && <Badge tone="accent">本人</Badge>}
                        </div>
                        <div className="font-mono text-[10px] text-[var(--ink-muted)]">
                          ID {item.roleId}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Mobile quick classify */}
                  {!item.isSelf && (
                    <button
                      type="button"
                      onClick={() => onQuickClassify(item)}
                      className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-2 text-[11px] font-medium text-[var(--ink-secondary)] hover:text-[var(--accent-primary)] sm:hidden"
                    >
                      <Tag className="h-3 w-3" />
                      标记
                    </button>
                  )}
                </div>

                {/* Desktop Player Info */}
                <div className="hidden min-w-0 items-center gap-2.5 sm:flex">
                  <ArenaAvatar
                    avatarUrl={item.avatarUrl}
                    name={displayName}
                    size="md"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[13px] font-semibold text-[var(--ink-primary)]">
                        {displayName}
                      </span>
                      {item.isSelf && <Badge tone="accent">本人</Badge>}
                    </div>
                    <div className="font-mono text-[11px] text-[var(--ink-muted)]">
                      ID {item.roleId}
                    </div>
                  </div>
                </div>

                {/* Metrics row on mobile / Columns on desktop */}
                <div className="grid grid-cols-3 gap-2 border-t border-[var(--border-subtle)] pt-2 sm:contents sm:border-0 sm:pt-0">
                  <div className="flex flex-col sm:items-end">
                    <span className="text-[10px] text-[var(--ink-muted)] sm:hidden">
                      积分
                    </span>
                    <span className="font-mono text-[12px] font-semibold text-[var(--accent-primary)] tabular-nums">
                      {item.score !== null ? item.score : "—"}
                    </span>
                  </div>

                  <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center">
                    <span className="text-[10px] text-[var(--ink-muted)] sm:hidden">
                      阵容
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      <ArenaLineupPill lineupType={resolved.lineupType} />
                      {resolved.isManual && (
                        <span className="rounded-full bg-[var(--accent-primary-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent-primary)]">
                          手动
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col items-end">
                    <span className="text-[10px] text-[var(--ink-muted)] sm:hidden">
                      战力
                    </span>
                    <span className="font-mono text-[12px] font-semibold text-[var(--ink-primary)] tabular-nums">
                      {formatArenaPower(item.power)}
                    </span>
                  </div>
                </div>

                {/* Desktop quick classify */}
                <div className="hidden justify-end sm:flex">
                  {!item.isSelf ? (
                    <button
                      type="button"
                      title="手动标记对手流派"
                      onClick={() => onQuickClassify(item)}
                      className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-2 text-[11px] font-medium text-[var(--ink-secondary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                    >
                      <Tag className="h-3 w-3" />
                      标记
                    </button>
                  ) : (
                    <span className="text-[11px] text-[var(--ink-muted)]">—</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

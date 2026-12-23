import { Download, RefreshCw, Trash2 } from "lucide-react";
import type { ArenaRecordItem } from "@xyzw/contracts";
import { Button } from "@/components/ui/Button";
import {
  formatArenaScoreDelta,
  getArenaScoreDeltaTone,
  resolveCorrectedRecordLineupType,
  type ArenaOpponentWinRateView,
  type ArenaWinRateSummary,
} from "@/features/game/arena/arenaLogic";
import {
  ArenaAvatar,
  ArenaDirectionPill,
  ArenaLineupPill,
} from "./ArenaSharedBadges";

export interface ArenaRecordsSectionProps {
  records: readonly ArenaRecordItem[];
  winRateSummary: ArenaWinRateSummary;
  opponentWinRates: readonly ArenaOpponentWinRateView[];
  manualLookup: ReadonlyMap<string, string>;
  syncing: boolean;
  disabled: boolean;
  onPullRecords: () => void;
  onExportPng: () => void;
  onClearLocalRecords: () => void;
}

function sourceLabel(source: ArenaRecordItem["source"]): string {
  if (source === "game") return "游戏";
  if (source === "manual") return "手动";
  return "自动";
}

export function ArenaRecordsSection({
  records,
  winRateSummary,
  opponentWinRates,
  manualLookup,
  syncing,
  disabled,
  onPullRecords,
  onExportPng,
  onClearLocalRecords,
}: ArenaRecordsSectionProps) {
  return (
    <div className="space-y-3 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[13px] font-bold text-[var(--ink-primary)]">
          竞技场对战记录
        </h4>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            disabled={disabled || syncing}
            onClick={onPullRecords}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
            />
            拉取记录
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={records.length === 0}
            onClick={onExportPng}
          >
            <Download className="h-3.5 w-3.5" />
            导出图片
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={records.length === 0}
            onClick={onClearLocalRecords}
          >
            <Trash2 className="h-3.5 w-3.5" />
            清空视图
          </Button>
        </div>
      </div>

      {/* Overall Win Rate Bar */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-3 py-2 text-[12px]">
        <span className="font-semibold text-[var(--ink-primary)] tabular-nums">
          统计胜率 {winRateSummary.rate}%
        </span>
        <span className="text-[var(--ink-secondary)] tabular-nums">
          总场次 {winRateSummary.total}
        </span>
        <span className="font-semibold text-[var(--status-ok)] tabular-nums">
          胜 {winRateSummary.wins}
        </span>
        <span className="font-semibold text-[var(--status-danger)] tabular-nums">
          负 {winRateSummary.losses}
        </span>
      </div>

      {/* Per-Opponent Win Rates */}
      {opponentWinRates.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {opponentWinRates.map((opp) => (
            <div
              key={opp.name}
              className="flex items-center justify-between gap-1.5 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-2.5 py-1.5 text-[11px]"
            >
              <span className="min-w-0 truncate font-medium text-[var(--ink-primary)]">
                {opp.name}
              </span>
              <span className="shrink-0 font-mono font-bold text-[var(--status-ok)] tabular-nums">
                {opp.rate}%
              </span>
              <span className="shrink-0 font-mono text-[var(--ink-muted)] tabular-nums">
                {opp.wins}/{opp.total}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Records List */}
      {records.length > 0 ? (
        <div className="max-h-[360px] space-y-2 overflow-y-auto pr-0.5">
          {records.map((item) => {
            const corrected = resolveCorrectedRecordLineupType(
              item,
              manualLookup
            );
            const scoreTone = getArenaScoreDeltaTone(item.scoreDelta);
            const scoreDisplay = formatArenaScoreDelta(
              item.scoreDelta,
              item.isWin === true ? "胜" : item.isWin === false ? "负" : "—"
            );
            const timeDisplay = new Date(item.foughtAt).toLocaleString("zh-CN", {
              month: "2-digit",
              day: "2-digit",
              hour: "2-digit",
              minute: "2-digit",
              hour12: false,
            });
            return (
              <div
                key={item.id}
                className="flex flex-col gap-1.5 rounded-[11px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-3 py-2 sm:grid sm:grid-cols-[28px_32px_minmax(0,1fr)_64px_110px_42px] sm:items-center sm:gap-2"
              >
                <div className="flex items-center justify-between gap-2 sm:contents">
                  <div className="flex min-w-0 items-center gap-2 sm:contents">
                    <ArenaAvatar
                      avatarUrl={item.opponentAvatarUrl}
                      name={item.opponentName}
                      size="sm"
                    />
                    <ArenaDirectionPill direction={item.direction} />
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-semibold text-[var(--ink-primary)]">
                        {item.opponentName ?? "未知玩家"}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                        <ArenaLineupPill lineupType={item.detectedLineupType} />
                        {corrected && (
                          <span className="text-[11px] font-semibold text-[var(--status-warn)]">
                            修正: {corrected}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 font-mono text-[12px] font-bold tabular-nums sm:text-right ${
                      scoreTone === "ok"
                        ? "text-[var(--status-ok)]"
                        : scoreTone === "danger"
                          ? "text-[var(--status-danger)]"
                          : item.isWin === true
                            ? "text-[var(--status-ok)]"
                            : item.isWin === false
                              ? "text-[var(--status-danger)]"
                              : "text-[var(--ink-muted)]"
                    }`}
                  >
                    {scoreDisplay}
                  </span>
                </div>

                <div className="flex items-center justify-between text-[11px] text-[var(--ink-muted)] sm:contents">
                  <span className="font-mono tabular-nums">{timeDisplay}</span>
                  <span className="sm:text-right">{sourceLabel(item.source)}</span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-[10px] border border-dashed border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-4 py-7 text-center text-[12px] text-[var(--ink-muted)]">
          暂无竞技场对战记录，点击「拉取记录」同步最新战报。
        </div>
      )}
    </div>
  );
}

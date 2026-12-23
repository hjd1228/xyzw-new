import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { downloadDuelSummarySvg } from "@/features/game/api";
import { isAbortError } from "@/features/game/campPreview";
import {
  formatDefeatedCount,
  formatDuelResult,
  formatDuelTimeSource,
  formatPowerCompact,
  formatPowerDisplay,
  formatRankingError,
  isValidDuelReportForSvg,
  validateDuelDetailReport,
  type MatchReport,
} from "@/features/game/rankings";
import { formatShanghaiDateTime } from "@/features/game/warAnalytics";
import {
  SparringFormationArena,
  type SparringFormationHero,
} from "@/features/game/components/LineupFormationBoard";
import { resolveSafeAvatarUrl } from "@/features/tokens/roleResourceCache";

export interface DuelReportDetailCardProps {
  report: MatchReport;
  expectedRoleId?: string;
  expectedReportId?: string;
  expectedTargetId?: string;
  compact?: boolean;
  selfFallback?: {
    name?: string | null;
    server?: string | null;
    gameRoleId?: string | null;
    avatarUrl?: string | null;
  };
  opponentFallback?: {
    name?: string | null;
    server?: string | null;
    avatarUrl?: string | null;
  };
  selfHeroes?: readonly SparringFormationHero[];
  opponentHeroes?: readonly SparringFormationHero[];
}

export function DuelReportDetailCard({
  report,
  expectedRoleId,
  expectedReportId,
  expectedTargetId,
  compact = false,
  selfFallback,
  opponentFallback,
  selfHeroes,
  opponentHeroes,
}: DuelReportDetailCardProps) {
  const [downloading, setDownloading] = useState(false);
  const [downloadFeedback, setDownloadFeedback] = useState<{
    tone: "ok" | "danger";
    message: string;
  } | null>(null);
  const inFlightRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  const check = validateDuelDetailReport(report, {
    id: expectedReportId ?? report.id,
    roleId: expectedRoleId ?? report.roleId,
    expectedTargetId,
  });

  useEffect(() => {
    setDownloadFeedback(null);
    setDownloading(false);
    inFlightRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
      inFlightRef.current = false;
    };
  }, [report.id, report.roleId, expectedRoleId, expectedReportId, expectedTargetId]);

  if (!check.ok) {
    return <Alert tone="danger">{check.error}</Alert>;
  }

  const detail = check.data;
  const duel = detail.duel;
  const resultMeta = formatDuelResult(detail.result);
  const canDownloadSvg = isValidDuelReportForSvg(detail, {
    roleId: expectedRoleId ?? detail.roleId,
    reportId: expectedReportId ?? detail.id,
    expectedTargetId,
  });

  const handleDownloadSvg = async () => {
    if (!canDownloadSvg || inFlightRef.current) return;
    inFlightRef.current = true;
    setDownloading(true);
    setDownloadFeedback(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await downloadDuelSummarySvg(
        detail.roleId,
        detail.id,
        controller.signal
      );
      if (controller.signal.aborted) return;
      setDownloadFeedback({
        tone: "ok",
        message: `已下载切磋摘要图（${res.filename}）。`,
      });
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) return;
      setDownloadFeedback({
        tone: "danger",
        message: formatRankingError(error, "duelImage"),
      });
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      inFlightRef.current = false;
      setDownloading(false);
    }
  };

  const isWin = detail.result === "win";
  const isLoss = detail.result === "loss";
  const winCount = isWin ? 1 : 0;
  const lossCount = isLoss ? 1 : 0;
  const winRateText = isWin ? "100.00%" : isLoss ? "0.00%" : "—";
  const selfDropRateText =
    duel && duel.selfDefeated !== null
      ? `${Math.min(100, (duel.selfDefeated / 5) * 100).toFixed(2)}%`
      : "—";
  const oppDropRateText =
    duel && duel.opponentDefeated !== null
      ? `${Math.min(100, (duel.opponentDefeated / 5) * 100).toFixed(2)}%`
      : "—";

  const selfDisplayName = duel?.selfName ?? selfFallback?.name ?? "本方角色";
  const selfDisplayServer = duel?.selfServer
    ? `${duel.selfServer}服`
    : selfFallback?.server ?? "区服未知";
  const oppDisplayName =
    detail.opponentName ?? opponentFallback?.name ?? "未知对手";
  const oppDisplayServer = detail.opponentServer
    ? `${detail.opponentServer}服`
    : opponentFallback?.server ?? "区服未知";
  const selfSafeAvatar = resolveSafeAvatarUrl(selfFallback?.avatarUrl);
  const oppSafeAvatar = resolveSafeAvatarUrl(opponentFallback?.avatarUrl);
  const selfPowerRaw = formatPowerDisplay(detail.powerSelf);
  const selfPowerShort = formatPowerCompact(detail.powerSelf);
  const oppPowerRaw = formatPowerDisplay(detail.powerOpponent);
  const oppPowerShort = formatPowerCompact(detail.powerOpponent);

  return (
    <div
      className={`min-w-0 max-w-full space-y-3 ${
        compact ? "" : ""
      }`}
    >
      {/* 1:1 Monster Unified Arena Card (Self Emerald VS Opponent Crimson + 5v5 Formation) */}
      <div className="rounded-[14px] border border-[var(--border-strong)] bg-white p-3 space-y-2.5 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)]">
        <div className="grid grid-cols-1 items-stretch gap-2 sm:grid-cols-[minmax(0,1fr)_34px_minmax(0,1fr)]">
          {/* Self Side */}
          <div className="min-w-0 rounded-[12px] border border-[var(--border-strong)] bg-gradient-to-b from-[var(--accent-primary-soft)] to-white p-3 space-y-2 dark:border-[var(--accent-primary)]/30 dark:bg-[var(--accent-primary-soft)]/30">
            <div className="flex items-center gap-2.5">
              {selfSafeAvatar ? (
                <img
                  src={selfSafeAvatar}
                  alt={selfDisplayName}
                  className="h-9 w-9 shrink-0 rounded-full border border-[var(--border-strong)] object-cover"
                />
              ) : (
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary)] text-[13px] font-bold text-white">
                  {selfDisplayName.slice(0, 1)}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[10px] font-bold text-[var(--accent-primary)] dark:text-[var(--accent-primary)]">
                  <span>己方</span>
                  <span className="font-normal text-[var(--ink-secondary)] dark:text-[var(--ink-muted)]">
                    · {selfDisplayServer}
                  </span>
                </div>
                <div className="truncate text-[14px] font-bold text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
                  {selfDisplayName}
                </div>
                {selfFallback?.gameRoleId && (
                  <div className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
                    ID {selfFallback.gameRoleId}
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-[var(--border-strong)] pt-2 text-[11px] dark:border-[var(--border-subtle)]">
              <div title={selfPowerRaw}>
                <span className="text-[var(--ink-secondary)]">战力 </span>
                <span className="font-mono font-bold text-[var(--accent-primary)] tabular-nums dark:text-[var(--accent-primary)]">
                  {selfPowerShort}
                </span>
              </div>
              {duel && (
                <div className="text-right">
                  <span className="text-[var(--ink-secondary)]">掉将 </span>
                  <span className="font-mono font-bold text-[var(--ink-primary)] tabular-nums dark:text-[var(--ink-primary)]">
                    {formatDefeatedCount(duel.selfDefeated)}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Center VS */}
          <div className="flex items-center justify-center">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[var(--status-warn)] to-[var(--status-danger)] font-mono text-[11px] font-black text-white shadow-[0_4px_10px_rgba(216,79,97,0.28)] ring-2 ring-white dark:ring-[var(--surface-panel)]">
              VS
            </span>
          </div>

          {/* Opponent Side */}
          <div className="min-w-0 rounded-[12px] border border-[var(--status-danger)]/30 bg-gradient-to-b from-[var(--status-danger-soft)] to-white p-3 space-y-2 dark:border-[var(--status-danger)]/30 dark:bg-[var(--status-danger-soft)]/30">
            <div className="flex items-center justify-end gap-2.5 text-right">
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-end gap-1.5 text-[10px] font-bold text-[var(--status-danger)] dark:text-[var(--status-danger)]">
                  <span className="font-normal text-[var(--ink-muted)] dark:text-[var(--ink-muted)]">
                    {oppDisplayServer} ·
                  </span>
                  <span>敌方</span>
                </div>
                <div className="truncate text-[14px] font-bold text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
                  {oppDisplayName}
                </div>
                {duel?.targetId && (
                  <div className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
                    ID {duel.targetId}
                  </div>
                )}
              </div>
              {oppSafeAvatar ? (
                <img
                  src={oppSafeAvatar}
                  alt={oppDisplayName}
                  className="h-9 w-9 shrink-0 rounded-full border border-[var(--status-danger)]/30 object-cover"
                />
              ) : (
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--status-danger)] text-[13px] font-bold text-white">
                  {oppDisplayName.slice(0, 1)}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-[var(--status-danger)]/30 pt-2 text-[11px] dark:border-[var(--border-subtle)]">
              <div title={oppPowerRaw}>
                <span className="text-[var(--ink-muted)]">战力 </span>
                <span className="font-mono font-bold text-[var(--status-danger)] tabular-nums dark:text-[var(--status-danger)]">
                  {oppPowerShort}
                </span>
              </div>
              {duel && (
                <div className="text-right">
                  <span className="text-[var(--ink-muted)]">掉将 </span>
                  <span className="font-mono font-bold text-[var(--ink-primary)] tabular-nums dark:text-[var(--ink-primary)]">
                    {formatDefeatedCount(duel.opponentDefeated)}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Embedded 5v5 Formation Lanes inside the SAME Arena Card (1:1 Monster Screenshot 1 & 2) */}
        {((selfHeroes && selfHeroes.length > 0) ||
          (opponentHeroes && opponentHeroes.length > 0)) && (
          <SparringFormationArena
            selfHeroes={selfHeroes ?? []}
            opponentHeroes={opponentHeroes ?? []}
          />
        )}

        {/* Target Verification + Download Action */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2 text-[11px] dark:border-[var(--border-subtle)]">
          <div className="flex flex-wrap items-center gap-2">
            {duel ? (
              duel.targetVerified ? (
                <span className="font-medium text-[var(--accent-primary)] dark:text-[var(--accent-primary)]">
                  已核对对手 ID{" "}
                  <code className="font-mono tabular-nums">{duel.targetId}</code>
                </span>
              ) : (
                <span className="font-medium text-[var(--status-warn)]">
                  请求目标 ID{" "}
                  <code className="font-mono tabular-nums">{duel.targetId}</code>
                  （未核实目标身份）
                </span>
              )
            ) : (
              <span className="text-[var(--ink-secondary)]">旧版切磋记录</span>
            )}
            {duel && (
              <span className="text-[var(--ink-muted)]">
                · {formatDuelTimeSource(duel.timeSource)}{" "}
                {formatShanghaiDateTime(detail.foughtAt)}
              </span>
            )}
          </div>
          {canDownloadSvg && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={downloading}
              onClick={() => void handleDownloadSvg()}
              className="shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              {downloading ? "下载中..." : "下载切磋摘要图"}
            </Button>
          )}
        </div>

        {downloadFeedback && (
          <Alert tone={downloadFeedback.tone}>{downloadFeedback.message}</Alert>
        )}
      </div>

      {/* 1:1 Screenshot 2 — 切磋结果总结 (4 Metric Boxes) */}
      <div className="rounded-[12px] border border-[var(--border-subtle)] bg-white p-3.5 space-y-2.5 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <span className="text-[14px] font-bold text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
              切磋结果总结
            </span>
            <span className="text-[11px] text-[var(--ink-muted)]">共完成 1 场</span>
          </div>
          <span className="font-mono text-[12px] font-bold tabular-nums">
            <span className="text-[var(--accent-primary)]">{winCount} 胜</span>
            <span className="mx-1 text-[var(--ink-muted)]">·</span>
            <span className="text-[var(--status-danger)]">{lossCount} 负</span>
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-[10px] bg-[var(--surface-canvas)] px-2.5 py-2 text-center dark:bg-[var(--surface-fill)]">
            <div className="text-[10px] text-[var(--ink-muted)]">胜 / 负</div>
            <div className="mt-0.5 font-mono text-[14px] font-bold text-[var(--accent-primary)] tabular-nums dark:text-[var(--accent-primary)]">
              {winCount} / {lossCount}
            </div>
          </div>
          <div className="rounded-[10px] bg-[var(--surface-canvas)] px-2.5 py-2 text-center dark:bg-[var(--surface-fill)]">
            <div className="text-[10px] text-[var(--ink-muted)]">胜率</div>
            <div className="mt-0.5 font-mono text-[14px] font-bold text-[var(--accent-primary)] tabular-nums dark:text-[var(--accent-primary)]">
              {winRateText}
            </div>
          </div>
          <div className="rounded-[10px] bg-[var(--surface-canvas)] px-2.5 py-2 text-center dark:bg-[var(--surface-fill)]">
            <div className="text-[10px] text-[var(--ink-muted)]">我方掉将率</div>
            <div className="mt-0.5 font-mono text-[14px] font-bold text-[var(--accent-primary)] tabular-nums dark:text-[var(--accent-primary)]">
              {selfDropRateText}
            </div>
          </div>
          <div className="rounded-[10px] bg-[var(--surface-canvas)] px-2.5 py-2 text-center dark:bg-[var(--surface-fill)]">
            <div className="text-[10px] text-[var(--ink-muted)]">敌方掉将率</div>
            <div className="mt-0.5 font-mono text-[14px] font-bold text-[var(--accent-primary)] tabular-nums dark:text-[var(--accent-primary)]">
              {oppDropRateText}
            </div>
          </div>
        </div>
      </div>

      {/* 1:1 Screenshot 2 — 切磋完成进度条 + 战斗日志 */}
      <div className="rounded-[12px] border border-[var(--border-subtle)] bg-white p-3.5 space-y-2.5 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)]">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[12px]">
            <span className="font-bold text-[var(--accent-primary)] dark:text-[var(--accent-primary)]">
              切磋完成
            </span>
            <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
              1 / 1 场
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)] dark:bg-[var(--surface-fill)]">
            <div className="h-full w-full rounded-full bg-[var(--accent-primary)]" />
          </div>
        </div>

        <div className="flex items-center justify-between text-[12px]">
          <span className="font-semibold text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
            战斗日志
          </span>
          <span className="font-mono text-[11px] text-[var(--ink-muted)]">1 条</span>
        </div>

        <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-3 py-2.5 text-[12px] dark:border-[var(--border-subtle)] dark:bg-[var(--surface-elevated)]">
          <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
            <span className="text-[var(--ink-muted)]">#1</span>
            <span
              className={`font-sans font-bold ${
                isWin
                  ? "text-[var(--accent-primary)]"
                  : isLoss
                    ? "text-[var(--status-danger)]"
                    : "text-[var(--ink-secondary)]"
              }`}
            >
              {resultMeta.label}
            </span>
            {duel && (
              <span className="text-[var(--ink-secondary)] dark:text-[var(--ink-secondary)]">
                掉将 {duel.selfDefeated ?? "—"} : {duel.opponentDefeated ?? "—"}
              </span>
            )}
            <span className="text-[var(--ink-muted)]">
              {detail.rounds !== null ? `${detail.rounds} 回合` : "回合未知"}
            </span>
          </div>
          {detail.notes && (
            <div className="mt-1.5 text-[11px] text-[var(--ink-secondary)] break-words dark:text-[var(--ink-secondary)]">
              {detail.notes}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

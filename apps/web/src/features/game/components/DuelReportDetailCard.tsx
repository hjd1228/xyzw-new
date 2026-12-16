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
  formatPowerDisplay,
  formatRankingError,
  isValidDuelReportForSvg,
  validateDuelDetailReport,
  type MatchReport,
} from "@/features/game/rankings";
import { formatShanghaiDateTime } from "@/features/game/warAnalytics";

export interface DuelReportDetailCardProps {
  report: MatchReport;
  expectedRoleId?: string;
  expectedReportId?: string;
  expectedTargetId?: string;
  compact?: boolean;
}

export function DuelReportDetailCard({
  report,
  expectedRoleId,
  expectedReportId,
  expectedTargetId,
  compact = false,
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

  return (
    <div
      className={`min-w-0 max-w-full rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] ${
        compact ? "p-3 space-y-3" : "p-4 space-y-3.5"
      }`}
    >
      {/* Top Summary Bar */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={resultMeta.tone}>{resultMeta.label}</Badge>
            <Badge tone="neutral" className="font-mono tabular-nums">
              回合：{detail.rounds !== null ? `${detail.rounds} 回合` : "未知"}
            </Badge>
            {duel && (
              <Badge tone="neutral">
                {formatDuelTimeSource(duel.timeSource)}
              </Badge>
            )}
          </div>
          <div className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
            {formatShanghaiDateTime(detail.foughtAt)}
          </div>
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

      {/* Target Verification Banner */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2 text-[11px]">
        {duel ? (
          duel.targetVerified ? (
            <span className="font-medium text-[var(--ink-primary)]">
              已核对对手 ID{" "}
              <code className="font-mono tabular-nums">{duel.targetId}</code>
            </span>
          ) : (
            <span className="font-medium text-[var(--status-warn)]">
              请求目标 ID{" "}
              <code className="font-mono tabular-nums">{duel.targetId}</code>
              （回包未核实目标身份）
            </span>
          )
        ) : (
          <span className="text-[var(--ink-secondary)]">
            旧版切磋记录（无目标核对与倒下武将统计字段）
          </span>
        )}
        <span className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
          单场记录 / {detail.id.slice(0, 8)}
        </span>
      </div>

      {/* Self vs Opponent Side-by-Side Comparison */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="min-w-0 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-fill)]/45 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Badge tone="accent">本方</Badge>
            <span className="font-mono text-[11px] text-[var(--ink-muted)]">
              {duel?.selfServer ? `区服 ${duel.selfServer}` : "区服未知"}
            </span>
          </div>
          <div className="break-words text-[14px] font-semibold text-[var(--ink-primary)]">
            {duel?.selfName ?? "本方角色"}
          </div>
          <div className="space-y-1 border-t border-[var(--border-subtle)] pt-2 text-[12px]">
            <div className="flex items-baseline justify-between gap-2">
              <span className="shrink-0 text-[11px] text-[var(--ink-muted)]">
                战力
              </span>
              <span className="break-all text-right font-mono font-semibold text-[var(--ink-primary)] tabular-nums">
                {formatPowerDisplay(detail.powerSelf)}
              </span>
            </div>
            {duel && (
              <div className="flex items-baseline justify-between gap-2">
                <span className="shrink-0 text-[11px] text-[var(--ink-muted)]">
                  倒下武将
                </span>
                <span className="font-mono font-medium text-[var(--ink-secondary)] tabular-nums">
                  {formatDefeatedCount(duel.selfDefeated)}
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="min-w-0 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-fill)]/45 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Badge tone="neutral">对手</Badge>
            <span className="font-mono text-[11px] text-[var(--ink-muted)]">
              {detail.opponentServer
                ? `区服 ${detail.opponentServer}`
                : "区服未知"}
            </span>
          </div>
          <div className="break-words text-[14px] font-semibold text-[var(--ink-primary)]">
            {detail.opponentName ?? "未知对手"}
          </div>
          <div className="space-y-1 border-t border-[var(--border-subtle)] pt-2 text-[12px]">
            <div className="flex items-baseline justify-between gap-2">
              <span className="shrink-0 text-[11px] text-[var(--ink-muted)]">
                战力
              </span>
              <span className="break-all text-right font-mono font-semibold text-[var(--ink-primary)] tabular-nums">
                {formatPowerDisplay(detail.powerOpponent)}
              </span>
            </div>
            {duel && (
              <div className="flex items-baseline justify-between gap-2">
                <span className="shrink-0 text-[11px] text-[var(--ink-muted)]">
                  倒下武将
                </span>
                <span className="font-mono font-medium text-[var(--ink-secondary)] tabular-nums">
                  {formatDefeatedCount(duel.opponentDefeated)}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {detail.notes && (
        <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-2.5 text-[12px] text-[var(--ink-secondary)] break-words">
          {detail.notes}
        </div>
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { Eye, RefreshCw } from "lucide-react";
import { CAMP_DAILY_LIMIT, CAMP_ROUND_LIMIT } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { fetchCampPreview } from "@/features/game/api";
import { useAutoFetch } from "@/lib/useAutoFetch";
import {
  CAMP_PREVIEW_STATUS_META,
  CAMP_TARGET_REASON_META,
  createCampPreviewController,
  formatCampCount,
  formatCampWindowSource,
  parseCampReserveCountInput,
  type CampPreviewController,
  type CampPreviewState,
} from "@/features/game/campPreview";

interface CampPreviewCardProps {
  roleId: string;
  roleName?: string;
  compact?: boolean;
  autoLoad?: boolean;
}

function formatCheckedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
}

export function CampPreviewCard({
  roleId,
  roleName,
  compact = false,
  autoLoad = false,
}: CampPreviewCardProps) {
  const [reserveInput, setReserveInput] = useState("0");
  const [inputError, setInputError] = useState<string | null>(null);
  const [previewState, setPreviewState] = useState<CampPreviewState>({
    loading: false,
    data: null,
    error: null,
  });

  const controllerRef = useRef<CampPreviewController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = createCampPreviewController({
      initialRoleId: roleId,
      fetcher: fetchCampPreview,
      onStateChange: setPreviewState,
    });
  }

  useEffect(() => {
    controllerRef.current?.setRole(roleId);
    setInputError(null);
  }, [roleId]);

  useEffect(() => {
    return () => {
      controllerRef.current?.dispose();
    };
  }, []);

  const handlePreview = async () => {
    const parsed = parseCampReserveCountInput(reserveInput);
    if (!parsed.ok) {
      controllerRef.current?.clearResult();
      setInputError(parsed.error);
      return;
    }
    setInputError(null);
    await controllerRef.current?.run(parsed.request);
  };

  useAutoFetch(autoLoad ? roleId : null, handlePreview);

  const preview = previewState.data;
  const statusMeta = preview ? CAMP_PREVIEW_STATUS_META[preview.status] : null;
  const candidateCount = preview
    ? preview.targets.filter((t) => t.reason === "candidate").length
    : 0;

  return (
    <div className="space-y-3 rounded-[16px] border border-[var(--border-subtle)] bg-white p-4 shadow-[0_6px_18px_rgba(15,82,65,0.04)] dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Eye className="h-4 w-4 text-[var(--accent-primary)] dark:text-[var(--accent-primary)]" />
          <span className="text-[14px] font-semibold text-[var(--ink-primary)]">
            营地预览
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--surface-tinted)] px-2.5 py-1 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-fill)]">
            <span className="text-[11px] text-[var(--ink-muted)]">保留</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              placeholder="0"
              aria-label="本次试算保留次数"
              aria-invalid={Boolean(inputError)}
              value={reserveInput}
              disabled={previewState.loading}
              onChange={(e) => {
                setReserveInput(e.target.value);
                controllerRef.current?.clearResult();
                if (inputError) setInputError(null);
              }}
              className="w-10 bg-transparent text-center font-mono text-[12px] font-semibold text-[var(--ink-primary)] focus:outline-none tabular-nums"
            />
            <span className="text-[11px] text-[var(--ink-muted)]">/{CAMP_DAILY_LIMIT}</span>
          </div>
          <Button
            type="button"
            size="sm"
            disabled={previewState.loading}
            onClick={() => void handlePreview()}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${previewState.loading ? "animate-spin" : ""}`}
            />
            {previewState.loading ? "查询中..." : "查询预览"}
          </Button>
          {preview && !previewState.loading && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => controllerRef.current?.cancelAndClear()}
            >
              清空
            </Button>
          )}
        </div>
      </div>

      {inputError && <Alert tone="danger">{inputError}</Alert>}
      {previewState.error && <Alert tone="danger">{previewState.error}</Alert>}

      {preview && statusMeta ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-[var(--surface-canvas)] px-3 py-2 font-mono text-[11px] tabular-nums dark:bg-[var(--surface-elevated)]">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                tone={
                  statusMeta.alertTone === "ok"
                    ? "ok"
                    : statusMeta.alertTone === "danger"
                      ? "danger"
                      : "warn"
                }
              >
                {statusMeta.label}
              </Badge>
              <span>{preview.date}</span>
              <span>{formatCheckedAt(preview.checkedAt)}</span>
              <span>{formatCampWindowSource(preview.windowSource)}</span>
            </div>
            {roleName && <span className="text-[var(--ink-muted)]">{roleName}</span>}
          </div>

          <div className="grid grid-cols-4 gap-2 font-mono tabular-nums">
            <div className="rounded-[10px] bg-[var(--surface-tinted)] px-2.5 py-2 text-center dark:bg-[var(--surface-fill)]">
              <div className="text-[10px] text-[var(--ink-muted)]">已用</div>
              <div className="mt-0.5 text-[14px] font-semibold text-[var(--ink-primary)]">
                {formatCampCount(preview.used)}
              </div>
            </div>
            <div className="rounded-[10px] bg-[var(--surface-tinted)] px-2.5 py-2 text-center dark:bg-[var(--surface-fill)]">
              <div className="text-[10px] text-[var(--ink-muted)]">剩余</div>
              <div className="mt-0.5 text-[14px] font-semibold text-[var(--ink-primary)]">
                {formatCampCount(preview.remaining)}
              </div>
            </div>
            <div className="rounded-[10px] bg-[var(--surface-tinted)] px-2.5 py-2 text-center dark:bg-[var(--surface-fill)]">
              <div className="text-[10px] text-[var(--ink-muted)]">保留</div>
              <div className="mt-0.5 text-[14px] font-semibold text-[var(--ink-primary)]">
                {preview.reserveCount}
              </div>
            </div>
            <div className="rounded-[10px] bg-[var(--accent-primary-soft)] px-2.5 py-2 text-center dark:bg-[var(--accent-primary-soft)]">
              <div className="text-[10px] text-[var(--accent-primary)] dark:text-[var(--accent-primary)]">
                候选/{CAMP_ROUND_LIMIT}
              </div>
              <div className="mt-0.5 text-[14px] font-semibold text-[var(--accent-primary)] dark:text-[var(--accent-primary)]">
                {preview.plannedCount}
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-white dark:border-[var(--border-subtle)] dark:bg-[var(--surface-canvas)]">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-3 py-1.5 text-[11px] dark:border-[var(--border-subtle)] dark:bg-[var(--surface-elevated)]">
              <span className="font-semibold text-[var(--ink-primary)]">
                目标列表 ({preview.targets.length})
              </span>
              <span className="font-mono text-[var(--ink-muted)] tabular-nums">
                候选 {candidateCount}
              </span>
            </div>
            {preview.targets.length === 0 ? (
              <div className="p-4 text-center text-[12px] text-[var(--ink-muted)]">
                暂无目标明细
              </div>
            ) : (
              <div
                className={`${compact ? "max-h-44" : "max-h-56"} divide-y divide-[var(--border-subtle)] overflow-y-auto text-[12px] dark:divide-[var(--border-subtle)]`}
              >
                {preview.targets.map((target, idx) => {
                  const reasonMeta = CAMP_TARGET_REASON_META[target.reason];
                  return (
                    <div
                      key={`${target.nodeId}-${target.targetId}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 font-mono tabular-nums"
                    >
                      <span className="font-semibold text-[var(--ink-primary)]">
                        #{target.nodeId} · ID {target.targetId}
                      </span>
                      <Badge tone={reasonMeta.tone} className="font-sans">
                        {reasonMeta.label}
                      </Badge>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : previewState.loading ? (
        <div className="rounded-[10px] border border-dashed border-[var(--border-strong)] px-3 py-4 text-center text-[12px] text-[var(--ink-muted)] dark:border-[var(--border-subtle)]">
          正在查询营地预览...
        </div>
      ) : (
        <div className="rounded-[10px] border border-dashed border-[var(--border-strong)] px-3 py-4 text-center text-[12px] text-[var(--ink-muted)] dark:border-[var(--border-subtle)]">
          点击「查询预览」读取当日对手
        </div>
      )}
    </div>
  );
}

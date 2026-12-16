import { useEffect, useRef, useState } from "react";
import { Eye, RefreshCw } from "lucide-react";
import { CAMP_DAILY_LIMIT, CAMP_ROUND_LIMIT } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { fetchCampPreview } from "@/features/game/api";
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

  const preview = previewState.data;
  const statusMeta = preview ? CAMP_PREVIEW_STATUS_META[preview.status] : null;
  const candidateCount = preview
    ? preview.targets.filter((t) => t.reason === "candidate").length
    : 0;

  return (
    <div className="space-y-3 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Eye className="h-4 w-4 text-[var(--accent-primary)]" />
            <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
              营地只读预览（试算）
            </span>
            <Badge tone="neutral">预计时段 · 不执行挑战</Badge>
          </div>
          <p className="text-[11px] leading-[16px] text-[var(--ink-secondary)]">
            查询可能连接游戏，结果仅供试算，不会自动挑战或领奖；仅查当日对手，预计开放时段按参考界面估算（上海周二至周四
            10:00–22:00），不承诺与实服或自动调度选敌一致。
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <label className="space-y-1">
          <span className="block text-[11px] text-[var(--ink-muted)]">
            本次试算保留次数（0–{CAMP_DAILY_LIMIT}，仅影响本次试算）
          </span>
          <Input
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
            className="h-8 w-28 font-mono text-xs tabular-nums"
          />
        </label>
        <Button
          type="button"
          size="sm"
          disabled={previewState.loading}
          onClick={() => void handlePreview()}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${previewState.loading ? "animate-spin" : ""}`}
          />
          {previewState.loading
            ? "试算查询中..."
            : preview
              ? "重新试算"
              : "查询营地预览"}
        </Button>
        {preview && !previewState.loading && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => controllerRef.current?.cancelAndClear()}
          >
            清空结果
          </Button>
        )}
      </div>

      {inputError && <Alert tone="danger">{inputError}</Alert>}
      {previewState.error && <Alert tone="danger">{previewState.error}</Alert>}

      {preview && statusMeta ? (
        <div className="space-y-3">
          <Alert tone={statusMeta.alertTone} title={statusMeta.label}>
            <div className="space-y-1">
              <p>{statusMeta.description}</p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] opacity-90 tabular-nums">
                {roleName && <span>角色：{roleName}</span>}
                <span>上海日期：{preview.date}</span>
                <span>检查时间：{formatCheckedAt(preview.checkedAt)}</span>
                <span>{formatCampWindowSource(preview.windowSource)}</span>
              </div>
            </div>
          </Alert>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 font-mono tabular-nums">
            <div className="rounded-[10px] bg-[var(--surface-fill)]/60 px-3 py-2 text-center">
              <div className="text-[11px] text-[var(--ink-muted)]">今日已用</div>
              <div className="mt-0.5 text-[15px] font-semibold text-[var(--ink-primary)]">
                {formatCampCount(preview.used)}
              </div>
            </div>
            <div className="rounded-[10px] bg-[var(--surface-fill)]/60 px-3 py-2 text-center">
              <div className="text-[11px] text-[var(--ink-muted)]">
                今日剩余（上限 {CAMP_DAILY_LIMIT}）
              </div>
              <div className="mt-0.5 text-[15px] font-semibold text-[var(--ink-primary)]">
                {formatCampCount(preview.remaining)}
              </div>
            </div>
            <div className="rounded-[10px] bg-[var(--surface-fill)]/60 px-3 py-2 text-center">
              <div className="text-[11px] text-[var(--ink-muted)]">试算保留</div>
              <div className="mt-0.5 text-[15px] font-semibold text-[var(--ink-primary)]">
                {preview.reserveCount}
              </div>
            </div>
            <div className="rounded-[10px] bg-[var(--accent-primary-soft)]/50 px-3 py-2 text-center">
              <div className="text-[11px] text-[var(--ink-secondary)]">
                本轮候选（最多 {CAMP_ROUND_LIMIT}）
              </div>
              <div className="mt-0.5 text-[15px] font-semibold text-[var(--accent-primary)]">
                {preview.plannedCount}
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-fill)]/45 px-3 py-2 text-[12px]">
              <span className="font-semibold text-[var(--ink-primary)]">
                目标筛选明细（共 {preview.targets.length} 项）
              </span>
              <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                候选 {candidateCount} 项 · 仅当日试算
              </span>
            </div>
            {preview.targets.length === 0 ? (
              <div className="p-4 text-center text-[12px] text-[var(--ink-muted)]">
                本次试算无目标明细条目。
              </div>
            ) : (
              <div
                className={`${compact ? "max-h-44" : "max-h-56"} divide-y divide-[var(--border-subtle)] overflow-y-auto text-[12px]`}
              >
                {preview.targets.map((target, idx) => {
                  const reasonMeta = CAMP_TARGET_REASON_META[target.reason];
                  return (
                    <div
                      key={`${target.nodeId}-${target.targetId}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 font-mono tabular-nums"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-[var(--ink-primary)]">
                        <span className="font-semibold">节点 #{target.nodeId}</span>
                        <span className="text-[var(--ink-secondary)]">
                          目标 ID {target.targetId}
                        </span>
                      </div>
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
        <div className="rounded-[10px] border border-dashed border-[var(--border-subtle)] px-3 py-3 text-center text-[12px] text-[var(--ink-secondary)]">
          正在向服务端请求营地只读试算...
        </div>
      ) : (
        <div className="rounded-[10px] border border-dashed border-[var(--border-subtle)] px-3 py-3 text-center text-[12px] text-[var(--ink-muted)]">
          尚未查询。点击「查询营地预览」手动发起一次只读试算（不会自动轮询或重试）。
        </div>
      )}
    </div>
  );
}

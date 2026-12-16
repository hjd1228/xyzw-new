import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Download, Eye } from "lucide-react";
import type { RoleSettingValues } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { type RoleTaskSettingsValues } from "@/features/role-settings/catalog";
import {
  computeSettingsDiff,
  formatSettingValueDisplay,
  getSettingLabel,
} from "@/features/role-settings/dependencies";
import {
  parseSharedSettingsPatch,
  resolveShareImportOutcome,
  type ShareImportSubmitStatus,
} from "@/features/role-settings/shareImport";

interface ShareSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roleLabel: string;
  values: RoleTaskSettingsValues;
  isBatchMode?: boolean;
  applying?: boolean;
  resetEpoch?: number;
  onImport: (patch: Partial<RoleSettingValues>) => Promise<ShareImportSubmitStatus>;
}

export function ShareSettingsDialog({
  open,
  onOpenChange,
  roleLabel,
  values,
  isBatchMode = false,
  applying = false,
  resetEpoch = 0,
  onImport,
}: ShareSettingsDialogProps) {
  const [copied, setCopied] = useState(false);
  const [importText, setImportText] = useState("");
  const [previewState, setPreviewState] = useState<{
    patch: Partial<RoleSettingValues>;
    matchedCount: number;
    skippedCount: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setError(null);
      setPreviewState(null);
    }
  }, [open]);

  useEffect(() => {
    if (resetEpoch === 0) return;
    setImportText("");
    setPreviewState(null);
    setError(null);
  }, [resetEpoch]);

  const encoded = useMemo(
    () =>
      JSON.stringify({ version: "3.0", source: roleLabel, values }, null, 2),
    [roleLabel, values]
  );

  const previewDiffs = useMemo(
    () =>
      previewState
        ? computeSettingsDiff(
            values,
            previewState.patch as Partial<RoleTaskSettingsValues>
          )
        : [],
    [values, previewState]
  );

  const canConfirmImport = Boolean(
    previewState &&
      (isBatchMode ? previewState.matchedCount > 0 : previewDiffs.length > 0)
  );

  const handleCopy = async () => {
    await navigator.clipboard.writeText(encoded);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleCheckDiff = () => {
    setError(null);
    const res = parseSharedSettingsPatch(importText);
    if (res.error || !res.patch) {
      setPreviewState(null);
      setError(res.error ?? "解析失败");
      return;
    }
    setPreviewState({
      patch: res.patch,
      matchedCount: res.matchedCount,
      skippedCount: res.skippedCount,
    });
  };

  const handleConfirmImport = async () => {
    if (!previewState || applying) return;
    setError(null);
    const status = await onImport(previewState.patch);
    const action = resolveShareImportOutcome(status);
    if (action.clearImportText) {
      setImportText("");
    }
    if (action.clearPreview) {
      setPreviewState(null);
    }
    setError(action.errorMessage);
    if (action.closeDialog) {
      onOpenChange(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !applying) {
          setError(null);
          setPreviewState(null);
        }
        if (!applying) onOpenChange(next);
      }}
      title="分享与导入任务设置"
      description="复制当前角色的全部开关配置分享给其他账号，或粘贴他人的配置检查差异后再安全导入。"
      maxWidthClassName="sm:max-w-[620px]"
    >
      <div className="space-y-5">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
              导出当前配置（{roleLabel}）
            </span>
            <Button variant="secondary" size="sm" onClick={() => void handleCopy()}>
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" />
                  已复制配置
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  复制配置 JSON
                </>
              )}
            </Button>
          </div>
          <pre className="max-h-32 overflow-auto rounded-[10px] bg-[var(--surface-fill)] p-3 font-mono text-[11px] text-[var(--ink-secondary)]">
            {encoded}
          </pre>
        </div>

        <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
          <label className="block text-[13px] font-semibold text-[var(--ink-primary)]">
            粘贴配置 JSON 并检查差异
          </label>
          <textarea
            rows={4}
            value={importText}
            disabled={applying}
            onChange={(e) => {
              setImportText(e.target.value);
              setPreviewState(null);
              setError(null);
            }}
            placeholder="在此粘贴分享出来的任务设置 JSON..."
            className="w-full rounded-[10px] border border-transparent bg-[var(--surface-fill)] p-3 font-mono text-[12px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-primary)] focus:bg-[var(--surface-panel)] focus:outline-none"
          />

          {error && <Alert tone="danger">{error}</Alert>}

          {previewState && (
            <div className="space-y-2 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-fill)]/45 p-3 text-[12px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[var(--ink-primary)]">
                  {isBatchMode
                    ? `差异预览：仅导入明确指定的 ${previewState.matchedCount} 项（与首个基线角色差异 ${previewDiffs.length} 项`
                    : `差异预览：将修改 ${previewDiffs.length} 项（仅作用于明确导入的 ${previewState.matchedCount} 项`}
                  {previewState.skippedCount > 0
                    ? `，已跳过无效/未知项 ${previewState.skippedCount}`
                    : ""}
                  ）
                </span>
                <Badge
                  tone={
                    (isBatchMode ? previewState.matchedCount : previewDiffs.length) >
                    0
                      ? "accent"
                      : "neutral"
                  }
                >
                  {isBatchMode
                    ? `待暂存 ${previewState.matchedCount} 项`
                    : previewDiffs.length > 0
                      ? `${previewDiffs.length} 项变更`
                      : "与当前一致"}
                </Badge>
              </div>
              {previewDiffs.length === 0 ? (
                isBatchMode ? (
                  <div className="space-y-1.5">
                    <p className="text-[var(--ink-secondary)]">
                      以下明确导入的设置项与首个基线角色一致，但其他批量目标角色可能不同；确认后仅暂存这些项，未列出的其余配置保持不变：
                    </p>
                    <div className="max-h-40 space-y-1 overflow-y-auto rounded-[8px] bg-[var(--surface-panel)] p-2">
                      {Object.entries(previewState.patch).map(([key, val]) => (
                        <div
                          key={key}
                          className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-1 last:border-b-0 last:pb-0"
                        >
                          <span className="truncate font-medium text-[var(--ink-primary)]">
                            {getSettingLabel(key)}
                          </span>
                          <strong className="shrink-0 font-mono text-[11px] text-[var(--accent-primary)]">
                            {formatSettingValueDisplay(key, val)}
                          </strong>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-[var(--ink-secondary)]">
                    当前配置已与粘贴的 JSON 完全一致，无需覆盖写入。
                  </p>
                )
              ) : (
                <div className="max-h-40 space-y-1 overflow-y-auto rounded-[8px] bg-[var(--surface-panel)] p-2">
                  {previewDiffs.map((d) => (
                    <div
                      key={d.key}
                      className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-1 last:border-b-0 last:pb-0"
                    >
                      <span className="truncate font-medium text-[var(--ink-primary)]">
                        {d.label}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-[var(--ink-secondary)]">
                        {formatSettingValueDisplay(d.key, d.before)} →{" "}
                        <strong className="text-[var(--accent-primary)]">
                          {formatSettingValueDisplay(d.key, d.after)}
                        </strong>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="secondary"
              disabled={applying}
              onClick={() => onOpenChange(false)}
            >
              关闭
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={!importText.trim() || applying}
              onClick={handleCheckDiff}
            >
              <Eye className="h-3.5 w-3.5" />
              检查差异
            </Button>
            {canConfirmImport && previewState && (
              <Button
                type="button"
                disabled={applying}
                onClick={() => void handleConfirmImport()}
              >
                <Download className="h-3.5 w-3.5" />
                {applying
                  ? "写入中..."
                  : isBatchMode
                    ? `暂存 ${previewState.matchedCount} 项至批量预览`
                    : `确认应用 ${previewDiffs.length} 项变更`}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}

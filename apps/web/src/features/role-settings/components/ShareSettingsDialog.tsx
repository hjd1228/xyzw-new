import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Copy,
  Download,
  Eye,
  KeyRound,
  Link2Off,
  RefreshCw,
  Share2,
} from "lucide-react";
import {
  TASK_SHARE_LIMIT,
  TaskShareCodeSchema,
  type RoleSettingValues,
} from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { Tabs } from "@/components/ui/Tabs";
import { ApiClientError } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import { formatShanghaiDateTime } from "@/features/game/warAnalytics";
import {
  createTaskShare,
  fetchBatchSettingsPreview,
  previewTaskShare,
  revokeTaskShare,
  useTaskSharesQuery,
  type CreatedTaskShare,
} from "@/features/role-settings/api";
import {
  createDefaultRoleSettingsValues,
  ROLE_TASK_SETTINGS_CATALOG,
  type RoleTaskSettingsValues,
} from "@/features/role-settings/catalog";
import {
  computeSettingsDiff,
  formatSettingValueDisplay,
  getSettingLabel,
  type SettingDiffEntry,
} from "@/features/role-settings/dependencies";
import {
  parseSharedSettingsPatch,
  resolveShareImportOutcome,
  resolveSingleRoleServerPreview,
  type ShareImportSubmitStatus,
} from "@/features/role-settings/shareImport";
import { isAbortError } from "@/features/game/campPreview";

interface ShareSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roleLabel: string;
  targetRoleId?: string | null;
  values: RoleTaskSettingsValues;
  isBatchMode?: boolean;
  applying?: boolean;
  resetEpoch?: number;
  onImport: (
    patch: Partial<RoleSettingValues>,
    options?: { expectedUpdatedAt?: string }
  ) => Promise<ShareImportSubmitStatus>;
}

type ShareDialogTab = "shortcode" | "json";
type ShareScope = "non_default" | "all";
type ShareExpiryHours = 1 | 24 | 168;

const EXPIRY_OPTIONS: readonly { hours: ShareExpiryHours; label: string }[] = [
  { hours: 1, label: "1 小时" },
  { hours: 24, label: "24 小时（默认）" },
  { hours: 168, label: "7 天（168 小时）" },
];

export function ShareSettingsDialog({
  open,
  onOpenChange,
  roleLabel,
  targetRoleId = null,
  values,
  isBatchMode = false,
  applying = false,
  resetEpoch = 0,
  onImport,
}: ShareSettingsDialogProps) {
  const queryClient = useQueryClient();
  const sharesQuery = useTaskSharesQuery(open);

  const [tab, setTab] = useState<ShareDialogTab>("shortcode");
  const [copied, setCopied] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Short-code creation state
  const [shareScope, setShareScope] = useState<ShareScope>("non_default");
  const [expiresInHours, setExpiresInHours] = useState<ShareExpiryHours>(24);
  const [creatingShare, setCreatingShare] = useState(false);
  const [createdShare, setCreatedShare] = useState<CreatedTaskShare | null>(null);
  const [shareActionError, setShareActionError] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  // Short-code preview state
  const [shareCodeInput, setShareCodeInput] = useState("");
  const [previewingCode, setPreviewingCode] = useState(false);
  const [previewExpiresAt, setPreviewExpiresAt] = useState<string | null>(null);
  const previewAbortRef = useRef<AbortController | null>(null);
  const previewReqSeqRef = useRef(0);

  // Legacy JSON import state
  const [importText, setImportText] = useState("");

  // Shared preview diff state (used by both short-code preview and JSON check)
  const [previewState, setPreviewState] = useState<{
    source: "shortcode" | "json";
    patch: Partial<RoleSettingValues>;
    matchedCount: number;
    skippedCount: number;
    serverDiffs?: SettingDiffEntry[];
    serverVersion?: string;
    serverRoleId?: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cancelPreviewRequest = () => {
    previewReqSeqRef.current += 1;
    previewAbortRef.current?.abort();
    previewAbortRef.current = null;
  };

  useEffect(() => {
    if (!open) {
      cancelPreviewRequest();
      setPreviewingCode(false);
      setError(null);
      setShareActionError(null);
      setPreviewState(null);
      setPreviewExpiresAt(null);
      setCreatedShare(null);
    }
    return () => {
      cancelPreviewRequest();
    };
  }, [open]);

  useEffect(() => {
    cancelPreviewRequest();
    setPreviewingCode(false);
    setPreviewState(null);
    setPreviewExpiresAt(null);
  }, [targetRoleId, isBatchMode]);

  useEffect(() => {
    if (resetEpoch === 0) return;
    setImportText("");
    setShareCodeInput("");
    setPreviewState(null);
    setPreviewExpiresAt(null);
    setError(null);
  }, [resetEpoch]);

  const nonDefaultPatch = useMemo(() => {
    const defaults = createDefaultRoleSettingsValues();
    const patch: Partial<RoleSettingValues> = {};
    for (const item of ROLE_TASK_SETTINGS_CATALOG) {
      const currentVal = values[item.key];
      const defaultVal = defaults[item.key];
      if (currentVal !== undefined && currentVal !== defaultVal) {
        (patch as Record<string, unknown>)[item.key] = currentVal;
      }
    }
    return patch;
  }, [values]);

  const selectedSharePatch = useMemo(
    () =>
      shareScope === "non_default"
        ? nonDefaultPatch
        : (values as Partial<RoleSettingValues>),
    [shareScope, nonDefaultPatch, values]
  );

  const selectedShareKeyCount = Object.keys(selectedSharePatch).length;

  const encoded = useMemo(
    () =>
      JSON.stringify({ version: "3.0", source: roleLabel, values }, null, 2),
    [roleLabel, values]
  );

  const previewDiffs = useMemo(() => {
    if (!previewState) return [];
    if (previewState.serverDiffs) {
      return previewState.serverDiffs;
    }
    return computeSettingsDiff(
      values,
      previewState.patch as Partial<RoleTaskSettingsValues>
    );
  }, [values, previewState]);

  const canConfirmImport = Boolean(
    previewState &&
      (isBatchMode
        ? previewState.matchedCount > 0
        : previewDiffs.length > 0 &&
          (previewState.source !== "shortcode" ||
            (Boolean(previewState.serverVersion) &&
              previewState.serverRoleId === targetRoleId)))
  );

  const handleCopyJson = async () => {
    await navigator.clipboard.writeText(encoded);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleCopyShortCode = async (code: string) => {
    await navigator.clipboard.writeText(code);
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleCreateShortCode = async () => {
    setShareActionError(null);
    if (selectedShareKeyCount === 0) {
      setShareActionError(
        "当前所有设置均为默认值，请切换为「分享全部 155 项设置」或先修改至少 1 项配置后再生成短码。"
      );
      return;
    }
    setCreatingShare(true);
    try {
      const created = await createTaskShare({
        values: selectedSharePatch,
        expiresInHours,
      });
      setCreatedShare(created);
      void queryClient.invalidateQueries({ queryKey: queryKeys.taskShares });
    } catch (err) {
      setShareActionError(
        err instanceof ApiClientError
          ? err.message
          : "生成分享短码失败，请稍后重试。"
      );
    } finally {
      setCreatingShare(false);
    }
  };

  const handleRevokeShare = async (shareId: string) => {
    setShareActionError(null);
    setRevokingId(shareId);
    try {
      await revokeTaskShare(shareId);
      if (createdShare?.id === shareId) {
        setCreatedShare(null);
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.taskShares });
    } catch (err) {
      setShareActionError(
        err instanceof ApiClientError ? err.message : "撤销分享短码失败。"
      );
    } finally {
      setRevokingId(null);
    }
  };

  const handlePreviewShortCode = async () => {
    cancelPreviewRequest();
    setError(null);
    setPreviewState(null);
    setPreviewExpiresAt(null);
    const parsedCode = TaskShareCodeSchema.safeParse(shareCodeInput);
    if (!parsedCode.success) {
      setError(
        "请输入合法的 10 位分享短码（仅含大写字母与数字 2–9，不含 0/1/I/O）。"
      );
      return;
    }
    if (!isBatchMode && !targetRoleId) {
      setError("未选中目标角色，请先选择角色后再预览短码差异。");
      return;
    }
    const seq = previewReqSeqRef.current;
    const ctrl = new AbortController();
    previewAbortRef.current = ctrl;
    setPreviewingCode(true);
    try {
      const preview = await previewTaskShare(parsedCode.data, ctrl.signal);
      if (seq !== previewReqSeqRef.current || ctrl.signal.aborted) return;
      const matchedCount = Object.keys(preview.values).length;

      if (!isBatchMode && targetRoleId) {
        const serverPreview = await fetchBatchSettingsPreview(
          [targetRoleId],
          preview.values,
          ctrl.signal
        );
        if (seq !== previewReqSeqRef.current || ctrl.signal.aborted) return;
        const resolved = resolveSingleRoleServerPreview(
          targetRoleId,
          preview.values,
          serverPreview
        );
        if (!resolved.ok) {
          setError(resolved.error);
          return;
        }
        setPreviewExpiresAt(preview.expiresAt);
        setPreviewState({
          source: "shortcode",
          patch: preview.values,
          matchedCount,
          skippedCount: 0,
          serverDiffs: resolved.data.diffs,
          serverVersion: resolved.data.expectedUpdatedAt,
          serverRoleId: targetRoleId,
        });
      } else {
        setPreviewExpiresAt(preview.expiresAt);
        setPreviewState({
          source: "shortcode",
          patch: preview.values,
          matchedCount,
          skippedCount: 0,
        });
      }
    } catch (err) {
      if (
        seq !== previewReqSeqRef.current ||
        ctrl.signal.aborted ||
        isAbortError(err)
      ) {
        return;
      }
      setError(
        err instanceof ApiClientError
          ? err.status === 404
            ? "短码不存在、已到期或已被创建人撤销（404）。"
            : err.message
          : "预览分享短码或核对服务端差异失败，请核对后重试。"
      );
    } finally {
      if (seq === previewReqSeqRef.current) {
        previewAbortRef.current = null;
        setPreviewingCode(false);
      }
    }
  };

  const handleCheckJsonDiff = () => {
    setError(null);
    setPreviewExpiresAt(null);
    const res = parseSharedSettingsPatch(importText);
    if (res.error || !res.patch) {
      setPreviewState(null);
      setError(res.error ?? "解析失败");
      return;
    }
    setPreviewState({
      source: "json",
      patch: res.patch,
      matchedCount: res.matchedCount,
      skippedCount: res.skippedCount,
    });
  };

  const handleConfirmImport = async () => {
    if (!previewState || applying) return;
    setError(null);
    const status = await onImport(
      previewState.patch,
      previewState.serverVersion
        ? { expectedUpdatedAt: previewState.serverVersion }
        : undefined
    );
    const action = resolveShareImportOutcome(status);
    if (action.clearImportText) {
      setImportText("");
      setShareCodeInput("");
    }
    if (action.clearPreview) {
      setPreviewState(null);
      setPreviewExpiresAt(null);
    }
    setError(action.errorMessage);
    if (action.closeDialog) {
      onOpenChange(false);
    }
  };

  const activeShares = sharesQuery.data?.items ?? [];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !applying) {
          setError(null);
          setShareActionError(null);
          setPreviewState(null);
          setPreviewExpiresAt(null);
        }
        if (!applying) onOpenChange(next);
      }}
      title="分享与导入任务设置"
      description="支持生成限时 10 位安全短码（不泄露账号、排程或逐角色授权）或使用 JSON 差异导入。"
      maxWidthClassName="sm:max-w-[660px]"
    >
      <div className="space-y-4">
        <Tabs
          value={tab}
          onValueChange={(next) => {
            setTab(next);
            setError(null);
            setPreviewState(null);
            setPreviewExpiresAt(null);
          }}
          items={[
            {
              value: "shortcode",
              label: "限时短码分享",
              count: activeShares.length,
            },
            { value: "json", label: "JSON 导出/导入" },
          ]}
        />

        {tab === "shortcode" ? (
          <div className="space-y-4">
            {/* Generate temporary 10-char short code */}
            <div className="space-y-3 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-fill)]/35 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ink-primary)]">
                  <Share2 className="h-4 w-4 text-[var(--accent-primary)]" />
                  <span>生成 10 位限时分享短码（{roleLabel}）</span>
                </div>
                <Badge tone="neutral" className="font-mono text-[11px]">
                  已选 {selectedShareKeyCount} 项
                </Badge>
              </div>
              <p className="text-[11px] leading-relaxed text-[var(--ink-secondary)]">
                短码仅保存明确选择的设置补丁，不包含分享人、角色信息、定时排程、逐角色授权或扩展选项，且禁止拼接在
                URL 中传递。
              </p>

              <div className="grid gap-2.5 sm:grid-cols-2">
                <label className="space-y-1 text-[12px]">
                  <span className="font-medium text-[var(--ink-primary)]">
                    分享内容范围
                  </span>
                  <select
                    aria-label="短码分享范围"
                    value={shareScope}
                    disabled={creatingShare}
                    onChange={(e) => setShareScope(e.target.value as ShareScope)}
                    className="h-9 w-full rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 text-xs text-[var(--ink-primary)]"
                  >
                    <option value="non_default">
                      仅非默认设置（{Object.keys(nonDefaultPatch).length} 项）
                    </option>
                    <option value="all">
                      全部 155 项当前设置（{Object.keys(values).length} 项）
                    </option>
                  </select>
                </label>

                <label className="space-y-1 text-[12px]">
                  <span className="font-medium text-[var(--ink-primary)]">
                    有效期
                  </span>
                  <select
                    aria-label="短码有效期"
                    value={String(expiresInHours)}
                    disabled={creatingShare}
                    onChange={(e) =>
                      setExpiresInHours(Number(e.target.value) as ShareExpiryHours)
                    }
                    className="h-9 w-full rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 text-xs text-[var(--ink-primary)]"
                  >
                    {EXPIRY_OPTIONS.map((opt) => (
                      <option key={opt.hours} value={String(opt.hours)}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={creatingShare || selectedShareKeyCount === 0}
                  onClick={() => void handleCreateShortCode()}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {creatingShare ? "生成中..." : "生成限时短码"}
                </Button>
                <span className="text-[11px] text-[var(--ink-muted)]">
                  每账号最多同时保留 {TASK_SHARE_LIMIT} 份有效短码
                </span>
              </div>

              {shareActionError && (
                <Alert tone="danger">{shareActionError}</Alert>
              )}

              {createdShare && (
                <Alert tone="ok" title="限时分享短码已生成（明文仅展示一次）">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-[var(--surface-panel)] px-3 py-2">
                      <code className="font-mono text-[16px] font-bold tracking-[0.14em] text-[var(--ink-primary)]">
                        {createdShare.code}
                      </code>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => void handleCopyShortCode(createdShare.code)}
                      >
                        {copiedCode ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" />
                            已复制短码
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            复制短码
                          </>
                        )}
                      </Button>
                    </div>
                    <p className="text-[11px] text-[var(--ink-secondary)]">
                      含 {createdShare.keyCount} 项配置，有效期至{" "}
                      {formatShanghaiDateTime(createdShare.expiresAt)}
                      。关闭弹窗后无法再次查看明文，请立即复制发送（切勿放入 URL）。
                    </p>
                  </div>
                </Alert>
              )}

              {/* Active share list */}
              <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-2.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-medium text-[var(--ink-primary)]">
                    我的有效分享（{activeShares.length}/{TASK_SHARE_LIMIT}）
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={sharesQuery.isFetching}
                    onClick={() => void sharesQuery.refetch()}
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${sharesQuery.isFetching ? "animate-spin" : ""}`}
                    />
                    刷新
                  </Button>
                </div>
                {sharesQuery.isPending ? (
                  <p className="text-[11px] text-[var(--ink-muted)]">
                    正在加载有效短码列表...
                  </p>
                ) : activeShares.length === 0 ? (
                  <p className="text-[11px] text-[var(--ink-muted)]">
                    当前没有生效中的分享短码。
                  </p>
                ) : (
                  <div className="max-h-32 divide-y divide-[var(--border-subtle)] overflow-y-auto rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[11px]">
                    {activeShares.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5"
                      >
                        <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums text-[var(--ink-secondary)]">
                          <span className="text-[var(--ink-primary)]">
                            #{item.id.slice(0, 8)}
                          </span>
                          <Badge tone="neutral" className="font-sans text-[10px]">
                            {item.keyCount} 项
                          </Badge>
                          <span>
                            到期：{formatShanghaiDateTime(item.expiresAt)}
                          </span>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={revokingId === item.id}
                          onClick={() => void handleRevokeShare(item.id)}
                        >
                          <Link2Off className="h-3 w-3 text-[var(--status-danger)]" />
                          {revokingId === item.id ? "撤销中..." : "撤销"}
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Preview & import via short code */}
            <div className="space-y-3 border-t border-[var(--border-subtle)] pt-3.5">
              <div className="space-y-1">
                <label
                  htmlFor="share-short-code-input"
                  className="block text-[13px] font-semibold text-[var(--ink-primary)]"
                >
                  输入 10 位分享短码只读预览并导入
                </label>
                <p className="text-[11px] text-[var(--ink-muted)]">
                  预览不会修改任何设置、创建模板或连接游戏；确认后按当前单角色或批量预览流程安全写入。
                </p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="share-short-code-input"
                  value={shareCodeInput}
                  disabled={applying || previewingCode}
                  maxLength={10}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="输入 10 位短码（例如 A2B3C4D5E6）"
                  onChange={(e) => {
                    setShareCodeInput(e.target.value.toUpperCase());
                    setPreviewState(null);
                    setPreviewExpiresAt(null);
                    setError(null);
                  }}
                  className="font-mono uppercase tracking-[0.12em]"
                />
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!shareCodeInput.trim() || applying || previewingCode}
                  onClick={() => void handlePreviewShortCode()}
                >
                  <Eye className="h-3.5 w-3.5" />
                  {previewingCode ? "查询中..." : "只读预览短码"}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
                  导出当前配置（{roleLabel}）
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleCopyJson()}
                >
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
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={!importText.trim() || applying}
                  onClick={handleCheckJsonDiff}
                >
                  <Eye className="h-3.5 w-3.5" />
                  检查差异
                </Button>
              </div>
            </div>
          </div>
        )}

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
            {previewExpiresAt && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                <span>短码有效期至：{formatShanghaiDateTime(previewExpiresAt)}</span>
                {previewState.serverVersion && (
                  <span>
                    服务端差异核对版本：{formatShanghaiDateTime(previewState.serverVersion)}
                  </span>
                )}
              </div>
            )}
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
                  当前配置已与导入补丁完全一致，无需覆盖写入。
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
    </Dialog>
  );
}

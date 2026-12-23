import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { RefreshCw, RotateCcw, Save } from "lucide-react";
import type { AutomationApproval, TorchPreview } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import {
  fetchPushLineupPreview,
  fetchPushLineups,
  savePushLineups,
} from "@/features/game/api";
import { isAbortError } from "@/features/game/campPreview";
import {
  fetchRoleAutomationApproval,
  previewRoleTorch,
  saveRoleAutomationApproval,
  useRoleSettingsQuery,
  useUpdateRoleSettingsMutation,
} from "@/features/role-settings/api";
import {
  formatAutomationApiError,
  TORCH_OPTIONS,
  TORCH_STATUS_META,
} from "@/features/role-settings/automation";
import {
  PUSH_PREVIEW_STATUS_META,
  PUSH_SLOT_NUMBERS,
  PUSH_SLOT_STATUS_META,
  PUSH_TARGET_FIELDS,
  createPushLineupsController,
  diffPushLineupsDraftWithServer,
  formatPushBoss,
  formatPushHeroCount,
  formatPushLevel,
  formatPushSlotValue,
  isPushLineupsDraftDirty,
  type PushLineupsController,
  type PushLineupsState,
} from "@/features/game/pushSpecial";

interface PushLineupsCardProps {
  roleId: string;
  roleName?: string;
  pushRunning?: boolean;
  compact?: boolean;
  onNavigateAway?: () => void;
}

const RECONNECT_DELAY_OPTIONS = [
  { label: "1 分钟", value: "1" },
  { label: "3 分钟", value: "3" },
  { label: "5 分钟", value: "5" },
  { label: "10 分钟", value: "10" },
  { label: "15 分钟", value: "15" },
  { label: "20 分钟", value: "20" },
  { label: "30 分钟", value: "30" },
  { label: "60 分钟", value: "60" },
] as const;

function formatShanghaiTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date
    .toLocaleString("zh-CN", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    })
    .replace(/\//g, "-");
}

function formatTorchDuration(seconds: number | null): string {
  if (seconds === null) return "未知";
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h} 时 ${m} 分 ${sec} 秒`;
}

export function PushLineupsCard({
  roleId,
  roleName,
  pushRunning = false,
  onNavigateAway,
}: PushLineupsCardProps) {
  const settingsQuery = useRoleSettingsQuery(roleId, true);
  const updateSettingsMutation = useUpdateRoleSettingsMutation();

  const [state, setState] = useState<PushLineupsState>({
    roleId,
    loadStatus: "loading",
    loadError: null,
    serverRecord: null,
    draft: null,
    saving: false,
    saveError: null,
    saveSuccess: null,
    conflict: null,
    previewLoading: false,
    previewData: null,
    previewError: null,
    validationErrors: {},
  });

  const controllerRef = useRef<PushLineupsController | null>(null);
  const [torchApproval, setTorchApproval] = useState<AutomationApproval | null>(
    null
  );
  const [torchApprovalLoading, setTorchApprovalLoading] = useState(true);
  const [torchSaving, setTorchSaving] = useState(false);
  const [torchItemId, setTorchItemId] = useState<1008 | 1009 | 1010>(1008);
  const [torchPreviewLoading, setTorchPreviewLoading] = useState(false);
  const [torchPreview, setTorchPreview] = useState<TorchPreview | null>(null);
  const [torchError, setTorchError] = useState<string | null>(null);
  const [baseNotice, setBaseNotice] = useState<string | null>(null);
  const torchApprovalAbortRef = useRef<AbortController | null>(null);
  const torchApprovalReqSeqRef = useRef(0);
  const torchAbortRef = useRef<AbortController | null>(null);

  const loadTorchApproval = useCallback(async () => {
    torchApprovalReqSeqRef.current += 1;
    const seq = torchApprovalReqSeqRef.current;
    torchApprovalAbortRef.current?.abort();
    const ctrl = new AbortController();
    torchApprovalAbortRef.current = ctrl;

    setTorchApprovalLoading(true);
    setTorchError(null);
    try {
      const data = await fetchRoleAutomationApproval(roleId, ctrl.signal);
      if (seq !== torchApprovalReqSeqRef.current || ctrl.signal.aborted) return;
      setTorchApproval(data);
      if (data.options["push.torch"]) {
        setTorchItemId(data.options["push.torch"].itemId);
      }
    } catch (error) {
      if (
        seq !== torchApprovalReqSeqRef.current ||
        ctrl.signal.aborted ||
        isAbortError(error)
      ) {
        return;
      }
      setTorchApproval(null);
      setTorchError(formatAutomationApiError(error, "读取自动火把设置"));
    } finally {
      if (seq === torchApprovalReqSeqRef.current) {
        torchApprovalAbortRef.current = null;
        setTorchApprovalLoading(false);
      }
    }
  }, [roleId]);

  useEffect(() => {
    setTorchApproval(null);
    setTorchPreview(null);
    setTorchError(null);
    setBaseNotice(null);
    void loadTorchApproval();
    return () => {
      torchApprovalReqSeqRef.current += 1;
      torchApprovalAbortRef.current?.abort();
      torchApprovalAbortRef.current = null;
      torchAbortRef.current?.abort();
    };
  }, [roleId, loadTorchApproval]);

  useEffect(() => {
    const ctrl = createPushLineupsController({
      initialRoleId: roleId,
      loadLineups: fetchPushLineups,
      saveLineups: savePushLineups,
      previewLineups: fetchPushLineupPreview,
      onStateChange: setState,
    });
    controllerRef.current = ctrl;
    void ctrl.load();
    return () => {
      ctrl.dispose();
      if (controllerRef.current === ctrl) {
        controllerRef.current = null;
      }
    };
  }, [roleId]);

  const torchEnabled = Boolean(torchApproval?.options["push.torch"]);
  const settingsData = settingsQuery.data;
  const reconnectDelay = String(
    settingsData?.values["login.kickReconnectDelay"] ?? "5"
  ) as (typeof RECONNECT_DELAY_OPTIONS)[number]["value"];

  const handleReconnectDelayChange = async (
    nextMinutes: (typeof RECONNECT_DELAY_OPTIONS)[number]["value"]
  ) => {
    if (!settingsData) return;
    setBaseNotice(null);
    setTorchError(null);
    try {
      await updateSettingsMutation.mutateAsync({
        roleId,
        payload: {
          values: { "login.kickReconnectDelay": nextMinutes },
          expectedUpdatedAt: settingsData.updatedAt,
        },
      });
      setBaseNotice(`已更新顶号后重连间隔为 ${nextMinutes} 分钟`);
    } catch (error) {
      setTorchError(formatAutomationApiError(error, "保存顶号后重连间隔"));
    }
  };

  const handleSaveTorchSetting = async (
    nextEnabled: boolean,
    nextItemId: 1008 | 1009 | 1010
  ) => {
    if (!torchApproval || !settingsData) {
      setTorchError("角色配置尚未加载完成，请稍后重试。");
      return;
    }
    if (nextEnabled && !torchApproval.gameRoleId) {
      setTorchError("请先同步一次角色资料以绑定游戏 ID，再开启自动火把。");
      return;
    }
    setTorchSaving(true);
    setTorchError(null);
    setBaseNotice(null);
    try {
      const nextOptions = { ...torchApproval.options };
      if (nextEnabled) {
        nextOptions["push.torch"] = { itemId: nextItemId, maxPerDay: 1 };
      } else {
        delete nextOptions["push.torch"];
      }
      const saved = await saveRoleAutomationApproval(roleId, {
        expectedUpdatedAt: torchApproval.updatedAt,
        expectedSettingsUpdatedAt: settingsData.updatedAt,
        expectedGameRoleId: torchApproval.gameRoleId,
        grants: torchApproval.grants,
        options: nextOptions,
      });
      setTorchApproval(saved);
      setTorchItemId(saved.options["push.torch"]?.itemId ?? nextItemId);
      setBaseNotice(nextEnabled ? "已开启自动火把" : "已关闭自动火把");
    } catch (error) {
      setTorchError(formatAutomationApiError(error, "保存自动火把设置"));
    } finally {
      setTorchSaving(false);
    }
  };

  const handleTorchPreview = async () => {
    torchAbortRef.current?.abort();
    const ctrl = new AbortController();
    torchAbortRef.current = ctrl;
    setTorchPreviewLoading(true);
    setTorchError(null);
    try {
      const res = await previewRoleTorch(roleId, torchItemId, ctrl.signal);
      if (!ctrl.signal.aborted) {
        setTorchPreview(res);
      }
    } catch (error) {
      if (!ctrl.signal.aborted && !isAbortError(error)) {
        setTorchError(formatAutomationApiError(error, "查询火把库存与剩余时长"));
      }
    } finally {
      if (!ctrl.signal.aborted) {
        setTorchPreviewLoading(false);
      }
    }
  };

  const draft = state.draft;
  const serverRecord = state.serverRecord;
  const isDirty = useMemo(
    () => isPushLineupsDraftDirty(draft, serverRecord?.lineups ?? null),
    [draft, serverRecord]
  );

  const conflictDiffItems = useMemo(() => {
    if (!draft || !state.conflict?.latestRecord) return [];
    return diffPushLineupsDraftWithServer(
      draft,
      state.conflict.latestRecord.lineups
    );
  }, [draft, state.conflict]);

  const conflictChangedCount = useMemo(
    () => conflictDiffItems.filter((item) => item.changed).length,
    [conflictDiffItems]
  );

  const preview = state.previewData;
  const statusMeta = preview ? PUSH_PREVIEW_STATUS_META[preview.status] : null;
  const busy = state.saving || state.previewLoading;

  return (
    <div className="min-w-0 max-w-full space-y-5 bg-white text-[var(--ink-primary)] dark:bg-transparent dark:text-[var(--ink-primary)]">
      {pushRunning && (
        <Alert tone="warn" title="后台推图进行中">
          当前角色正在执行推图任务，请先停止推图再编辑保存卡槽配置。
        </Alert>
      )}

      {/* ==================== 1. 基础设置（1:1 Monster Screenshot 3） ==================== */}
      <section className="space-y-3">
        <div className="border-b border-[var(--border-subtle)] pb-[10px] dark:border-[var(--border-subtle)]">
          <h2 className="m-0 text-[15px] font-semibold leading-[1.5] text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
            基础设置
          </h2>
        </div>

        {/* 顶号后重连间隔 */}
        <div className="flex min-h-[46px] items-center justify-between gap-3">
          <label className="min-w-0 text-[14px] text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
            <span>顶号后重连间隔</span>
            <small className="mt-[3px] block text-[11px] text-[var(--ink-muted)]">
              仅用于推图与掉线重连
            </small>
          </label>
          <select
            aria-label="顶号后重连间隔"
            value={reconnectDelay}
            disabled={
              settingsQuery.isPending || updateSettingsMutation.isPending
            }
            onChange={(e) =>
              void handleReconnectDelayChange(
                e.target.value as (typeof RECONNECT_DELAY_OPTIONS)[number]["value"]
              )
            }
            className="h-[40px] w-[164px] shrink-0 rounded-[6px] border border-[var(--border-strong)] bg-white px-3 text-[13px] text-[var(--ink-secondary)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-50 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)] dark:text-[var(--ink-primary)]"
          >
            {RECONNECT_DELAY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* 下次执行 / 重连 */}
        <div className="flex items-center justify-between gap-2 pb-[6px] text-[11px] text-[var(--ink-muted)]">
          <span>下次执行 / 重连</span>
          <span className="font-mono text-[var(--ink-secondary)] tabular-nums dark:text-[var(--ink-secondary)]">
            {settingsData?.reconnectAfter
              ? formatShanghaiTime(settingsData.reconnectAfter)
              : "随时可执行"}
          </span>
        </div>

        {/* 自动火把 */}
        <div className="flex min-h-[44px] items-center justify-between gap-3">
          <label className="text-[14px] text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
            自动火把
          </label>
          <Switch
            checked={torchEnabled}
            disabled={torchApprovalLoading || torchSaving || !settingsData}
            label="自动火把"
            onCheckedChange={(checked) =>
              void handleSaveTorchSetting(checked, torchItemId)
            }
          />
        </div>

        {/* 火把类型 */}
        <div className="flex min-h-[44px] items-center justify-between gap-3">
          <label className="text-[14px] text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
            火把类型
          </label>
          <select
            aria-label="火把类型"
            value={String(torchItemId)}
            disabled={torchSaving || torchPreviewLoading}
            onChange={(e) => {
              const nextId = Number(e.target.value) as 1008 | 1009 | 1010;
              setTorchItemId(nextId);
              setTorchPreview(null);
              if (torchEnabled) {
                void handleSaveTorchSetting(true, nextId);
              }
            }}
            className="h-[40px] w-[164px] shrink-0 rounded-[6px] border border-[var(--border-strong)] bg-white px-3 text-[13px] text-[var(--ink-secondary)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-50 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)] dark:text-[var(--ink-primary)]"
          >
            {TORCH_OPTIONS.map((t) => (
              <option key={t.itemId} value={String(t.itemId)}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        {/* 生效剩余与库存 */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
          <span className="font-mono tabular-nums">
            {torchPreview
              ? `生效剩余 ${formatTorchDuration(torchPreview.activeSeconds)} · 库存 ${
                  torchPreview.stock === null ? "未知" : `${torchPreview.stock} 个`
                }（${TORCH_STATUS_META[torchPreview.status].label}）`
              : "点击右侧可读取当前火把剩余时长与库存"}
          </span>
          <button
            type="button"
            disabled={torchPreviewLoading}
            onClick={() => void handleTorchPreview()}
            className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline disabled:opacity-45 cursor-pointer"
          >
            {torchPreviewLoading ? "查询中..." : "读取火把状态"}
          </button>
        </div>

        {baseNotice && (
          <div className="text-[11px] font-medium text-[var(--accent-primary)]">
            {baseNotice}
          </div>
        )}
        {torchError && (
          <Alert tone="danger">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{torchError}</span>
              <Link
                to={`/workspace/settings/${encodeURIComponent(roleId)}`}
                onClick={onNavigateAway}
                className="text-[11px] font-semibold text-[var(--accent-primary)] underline"
              >
                前往角色设置
              </Link>
            </div>
          </Alert>
        )}
      </section>

      {/* ==================== 2. 游戏阵容（1:1 Monster Screenshot 3） ==================== */}
      <section className="space-y-3 border-t border-[var(--border-subtle)] pt-[16px] dark:border-[var(--border-subtle)]">
        <div className="flex items-center justify-between gap-2">
          <h2 className="m-0 text-[15px] font-semibold leading-[1.5] text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
            游戏阵容
          </h2>
          <button
            type="button"
            disabled={state.previewLoading || state.loadStatus !== "ready"}
            onClick={() => void controllerRef.current?.preview()}
            className="inline-flex h-[36px] shrink-0 items-center justify-center rounded-[6px] border border-[var(--border-strong)] bg-white px-3 text-[12px] text-[var(--ink-secondary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] disabled:opacity-45 cursor-pointer"
          >
            {state.previewLoading ? "读取中..." : "读取游戏卡槽"}
          </button>
        </div>

        {state.loadStatus === "loading" ? (
          <div className="py-4 text-center text-[12px] text-[var(--ink-muted)]">
            正在读取推图卡槽配置...
          </div>
        ) : state.loadStatus === "error" || !draft || !serverRecord ? (
          <Alert tone="danger" title="无法读取推图卡槽配置">
            <div className="space-y-2">
              <p>{state.loadError ?? "读取失败，请重新读取。"}</p>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => void controllerRef.current?.load()}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                重新读取
              </Button>
            </div>
          </Alert>
        ) : (
          <div className="space-y-2.5">
            {/* 启用专项卡槽切换 */}
            <div className="flex min-h-[40px] items-center justify-between gap-2">
              <span className="text-[13px] text-[var(--ink-secondary)] dark:text-[var(--ink-secondary)]">
                启用自动切换阵容
              </span>
              <Switch
                checked={draft.enabled}
                disabled={state.saving}
                label="启用推图专项卡槽映射"
                onCheckedChange={(checked) =>
                  controllerRef.current?.updateDraft((prev) => ({
                    ...prev,
                    enabled: checked,
                  }))
                }
              />
            </div>

            {state.validationErrors.enabled && (
              <p className="m-0 text-[11px] text-[var(--status-danger)]">
                {state.validationErrors.enabled}
              </p>
            )}

            {/* 4 Horizontal Rows (1:1 Monster campaign-lineups__row: 84px 1fr) */}
            <div className="space-y-2">
              {PUSH_TARGET_FIELDS.map((field) => {
                const fieldError = state.validationErrors[field.key];
                return (
                  <div key={field.key} className="space-y-1">
                    <div className="grid min-h-[44px] grid-cols-[84px_minmax(0,1fr)] items-center gap-[14px]">
                      <label className="whitespace-nowrap text-[14px] text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
                        {field.label}
                      </label>
                      <select
                        aria-label={`${field.label}卡槽`}
                        aria-invalid={Boolean(fieldError)}
                        disabled={state.saving}
                        value={draft[field.key]}
                        onChange={(e) => {
                          const nextValue = e.target.value;
                          controllerRef.current?.updateDraft((prev) => ({
                            ...prev,
                            [field.key]: nextValue,
                          }));
                        }}
                        className="h-[40px] w-full min-w-0 rounded-[6px] border border-[var(--border-strong)] bg-white px-3 text-[13px] text-[var(--ink-secondary)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-50 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)] dark:text-[var(--ink-primary)]"
                      >
                        <option value="">{field.emptyLabel}</option>
                        {PUSH_SLOT_NUMBERS.map((slotNum) => (
                          <option key={slotNum} value={String(slotNum)}>
                            卡槽 {slotNum}
                          </option>
                        ))}
                      </select>
                    </div>
                    {fieldError && (
                      <div className="pl-[98px] text-[11px] text-[var(--status-danger)]">
                        {fieldError}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Save Row */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                {isDirty ? "有未保存更改" : `已同步 · ${formatShanghaiTime(serverRecord.updatedAt)}`}
              </span>
              <div className="flex items-center gap-2">
                {isDirty && !state.conflict && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={state.saving}
                    onClick={() => controllerRef.current?.resetDraftToServer()}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    还原
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  disabled={state.saving || (!isDirty && !state.conflict)}
                  onClick={() => void controllerRef.current?.save()}
                >
                  <Save className="h-3.5 w-3.5" />
                  {state.saving ? "保存中..." : "保存阵容设置"}
                </Button>
              </div>
            </div>

            {state.saveError && <Alert tone="danger">{state.saveError}</Alert>}
            {state.saveSuccess && <Alert tone="ok">{state.saveSuccess}</Alert>}
            {state.previewError && (
              <Alert tone="danger">{state.previewError}</Alert>
            )}

            {/* 409 Conflict Diff */}
            {state.conflict && (
              <Alert tone="warn" title="推图卡槽版本冲突（409）">
                <div className="space-y-2">
                  <p>{state.conflict.message}</p>
                  {state.conflict.latestRecord ? (
                    <>
                      <div className="rounded-[8px] border border-[var(--border-subtle)] bg-white p-2.5 text-[11px]">
                        <div className="mb-1.5 flex items-center justify-between">
                          <span>服务端最新版本差异</span>
                          <Badge tone={conflictChangedCount > 0 ? "warn" : "neutral"}>
                            {conflictChangedCount} 项差异
                          </Badge>
                        </div>
                        <div className="divide-y divide-[var(--border-subtle)]">
                          {conflictDiffItems.map((item) => (
                            <div key={item.key} className="py-1">
                              <span className="font-semibold">{item.label}：</span>
                              <span>
                                服务端 {item.serverValue} / 本地 {item.localValue}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          onClick={() =>
                            controllerRef.current?.adoptConflictRecord()
                          }
                        >
                          载入最新
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={busy}
                          onClick={() =>
                            void controllerRef.current?.save({
                              expectedUpdatedAt:
                                state.conflict?.latestRecord?.updatedAt,
                            })
                          }
                        >
                          按最新版本覆盖保存
                        </Button>
                      </div>
                    </>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => void controllerRef.current?.load()}
                    >
                      重新读取
                    </Button>
                  )}
                </div>
              </Alert>
            )}

            {/* Slot Readback Result */}
            {preview && statusMeta && (
              <div className="space-y-2.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] p-3 text-[12px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--accent-primary-hover)]">
                    {statusMeta.label} · {formatPushLevel(preview.level)}（
                    {formatPushBoss(preview.boss)}）
                  </span>
                  <button
                    type="button"
                    onClick={() => controllerRef.current?.clearPreview()}
                    className="text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                  >
                    收起
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                  {preview.slots.map((slot) => {
                    const slotMeta = PUSH_SLOT_STATUS_META[slot.status];
                    const isActive = preview.active === slot.teamId;
                    const isTarget = preview.target === slot.teamId;
                    return (
                      <div
                        key={slot.teamId}
                        className="rounded-[8px] border border-[var(--border-subtle)] bg-white px-2 py-1.5 text-center text-[11px]"
                      >
                        <div className="font-semibold text-[var(--ink-primary)]">
                          {slot.teamId}号槽
                        </div>
                        <div className="text-[10px] text-[var(--ink-muted)]">
                          {formatPushHeroCount(slot.heroCount)}
                        </div>
                        <div className="mt-0.5 flex flex-wrap justify-center gap-1">
                          <Badge tone={slotMeta.tone} className="px-1 py-0 text-[9px]">
                            {slotMeta.label}
                          </Badge>
                          {isActive && (
                            <span className="rounded bg-[var(--status-ok-soft)] px-1 text-[9px] text-[var(--accent-primary)]">
                              当前
                            </span>
                          )}
                          {isTarget && (
                            <span className="rounded bg-[var(--accent-primary)] px-1 text-[9px] text-white">
                              目标
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="text-[10px] text-[var(--ink-muted)]">
                  {roleName ? `${roleName} · ` : ""}当前 {formatPushSlotValue(preview.active)} → 目标{" "}
                  {formatPushSlotValue(preview.target)} · {formatShanghaiTime(preview.checkedAt)}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

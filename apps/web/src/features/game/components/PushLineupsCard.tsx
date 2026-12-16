import { useEffect, useMemo, useRef, useState } from "react";
import {
  Eye,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
} from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import {
  fetchPushLineupPreview,
  fetchPushLineups,
  savePushLineups,
} from "@/features/game/api";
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
}

function formatShanghaiTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
}

export function PushLineupsCard({
  roleId,
  roleName,
  pushRunning = false,
  compact = false,
}: PushLineupsCardProps) {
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
    <div className="min-w-0 max-w-full space-y-3 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <SlidersHorizontal className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
            <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
              推图专项卡槽（B2 独立配置）
            </span>
            {state.loadStatus === "ready" && serverRecord ? (
              <Badge tone={serverRecord.lineups.enabled ? "ok" : "neutral"}>
                {serverRecord.lineups.enabled
                  ? "专项卡槽已启用"
                  : "专项卡槽已关闭"}
              </Badge>
            ) : state.loadStatus === "loading" ? (
              <Badge tone="neutral">读取中...</Badge>
            ) : (
              <Badge tone="danger">未读取</Badge>
            )}
            {state.conflict && <Badge tone="warn">存在版本冲突</Badge>}
            {isDirty && !state.conflict && <Badge tone="warn">草稿未保存</Badge>}
          </div>
          <p className="text-[11px] leading-[16px] text-[var(--ink-secondary)]">
            推图卡槽默认关闭，启用后按已核实的对手匹配。自动火把未开放。配置独立于通用阵容、155
            项任务设置、模板、分享及 B1 营地策略；保存仅更新本地配置，不连接游戏、不切阵、不启动推图或修改排程。
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={state.loadStatus === "loading" || busy}
            onClick={() => void controllerRef.current?.load()}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${state.loadStatus === "loading" ? "animate-spin" : ""}`}
            />
            重读配置
          </Button>
        </div>
      </div>

      {/* Running warning */}
      {pushRunning && (
        <Alert tone="warn" title="后台推图进行中">
          当前角色正在执行推图任务，请先停止推图再编辑保存专项卡槽配置；运行期间修改配置版本可能导致在途推图主动安全停止，停机后请核对实际卡槽。
        </Alert>
      )}

      {/* Load states (never overwrite with defaults on failure) */}
      {state.loadStatus === "loading" ? (
        <div className="rounded-[10px] border border-dashed border-[var(--border-subtle)] px-3 py-4 text-center text-[12px] text-[var(--ink-secondary)]">
          正在读取当前角色的推图卡槽配置...
        </div>
      ) : state.loadStatus === "error" || !draft || !serverRecord ? (
        <Alert tone="danger" title="无法读取推图卡槽配置（未启用默认值覆盖）">
          <div className="space-y-2">
            <p>
              {state.loadError ??
                "读取当前角色推图卡槽配置失败。为防止覆盖既有配置，已禁用编辑与保存，请手动重新读取。"}
            </p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => void controllerRef.current?.load()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重新读取配置
            </Button>
          </div>
        </Alert>
      ) : (
        <div className="min-w-0 space-y-3.5">
          {/* Enable Switch */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2.5">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="text-[12px] font-semibold text-[var(--ink-primary)]">
                启用推图专项卡槽映射
              </div>
              <div className="text-[11px] leading-[15px] text-[var(--ink-muted)]">
                默认关闭；启用时至少指定 1 个卡槽（1–6 号）。关闭后恢复原推图行为，不切换卡槽。
              </div>
            </div>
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
            <p className="text-[11px] text-[var(--status-danger)]">
              {state.validationErrors.enabled}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>当前版本：{formatShanghaiTime(serverRecord.updatedAt)}</span>
            {roleName && <span>角色：{roleName}</span>}
          </div>

          {/* 4 Slot Mappings */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {PUSH_TARGET_FIELDS.map((field) => {
              const fieldError = state.validationErrors[field.key];
              return (
                <label
                  key={field.key}
                  className="min-w-0 space-y-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-2.5"
                >
                  <span className="block text-[12px] font-medium text-[var(--ink-primary)]">
                    {field.label}
                  </span>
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
                    className="h-8 w-full rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 text-[12px] text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-50"
                  >
                    <option value="">{field.emptyLabel}</option>
                    {PUSH_SLOT_NUMBERS.map((slotNum) => (
                      <option key={slotNum} value={String(slotNum)}>
                        {slotNum} 号卡槽
                      </option>
                    ))}
                  </select>
                  {!compact && (
                    <span className="block text-[10px] leading-[14px] text-[var(--ink-muted)]">
                      {field.hint}
                    </span>
                  )}
                  {fieldError && (
                    <span className="block text-[11px] text-[var(--status-danger)]">
                      {fieldError}
                    </span>
                  )}
                </label>
              );
            })}
          </div>

          {/* 409 Conflict Banner with full 5-field diff */}
          {state.conflict && (
            <Alert tone="warn" title="推图卡槽版本冲突（409），已保留当前草稿">
              <div className="min-w-0 space-y-2.5">
                <p>{state.conflict.message}</p>
                {state.conflict.latestRecord ? (
                  <>
                    <div className="min-w-0 space-y-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-panel)]/90 px-3 py-2.5 text-[11px] text-[var(--ink-primary)]">
                      <div className="flex flex-wrap items-center justify-between gap-1.5 font-mono tabular-nums">
                        <span>
                          服务端最新版本：
                          {formatShanghaiTime(
                            state.conflict.latestRecord.updatedAt
                          )}
                        </span>
                        <Badge
                          tone={conflictChangedCount > 0 ? "warn" : "neutral"}
                          className="font-sans text-[10px]"
                        >
                          {conflictChangedCount > 0
                            ? `${conflictChangedCount} 项差异`
                            : "内容一致"}
                        </Badge>
                      </div>
                      <p className="text-[11px] leading-[16px] text-[var(--ink-secondary)]">
                        点击「核对后按最新版本重新保存」将用当前本地草稿
                        <strong className="font-semibold text-[var(--ink-primary)]">
                          覆盖整份推图卡槽配置
                        </strong>
                        （含开关与四个卡槽映射）。
                      </p>
                      <div className="divide-y divide-[var(--border-subtle)] rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)]">
                        {conflictDiffItems.map((item) => (
                          <div
                            key={item.key}
                            className={`min-w-0 space-y-1 px-2.5 py-2 ${
                              item.changed
                                ? "bg-[var(--status-warn-soft)]/35"
                                : ""
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1">
                              <span className="font-semibold text-[var(--ink-primary)]">
                                {item.label}
                              </span>
                              <span
                                className={`rounded-full px-1.5 py-0.2 text-[10px] font-medium ${
                                  item.changed
                                    ? "bg-[var(--status-warn-soft)] text-[var(--status-warn)]"
                                    : "bg-[var(--status-neutral-soft)] text-[var(--ink-muted)]"
                                }`}
                              >
                                {item.changed ? "有差异" : "一致"}
                              </span>
                            </div>
                            {item.changed ? (
                              <div className="min-w-0 space-y-0.5 font-mono text-[11px] leading-[16px]">
                                <div className="break-all text-[var(--ink-secondary)]">
                                  服务端最新：{item.serverValue}
                                </div>
                                <div className="break-all font-medium text-[var(--ink-primary)]">
                                  本地草稿：{item.localValue}
                                </div>
                              </div>
                            ) : (
                              <div className="min-w-0 break-all font-mono text-[11px] leading-[16px] text-[var(--ink-muted)]">
                                {item.serverValue}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={state.saving}
                        onClick={() =>
                          controllerRef.current?.adoptConflictRecord()
                        }
                      >
                        载入最新配置（放弃草稿）
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={state.saving}
                        onClick={() =>
                          void controllerRef.current?.save({
                            expectedUpdatedAt:
                              state.conflict?.latestRecord?.updatedAt,
                          })
                        }
                      >
                        核对后按最新版本重新保存
                      </Button>
                    </div>
                  </>
                ) : (
                  <div>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={state.saving}
                      onClick={() => void controllerRef.current?.load()}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      重新读取服务器配置
                    </Button>
                  </div>
                )}
              </div>
            </Alert>
          )}

          {state.saveError && <Alert tone="danger">{state.saveError}</Alert>}
          {state.saveSuccess && <Alert tone="ok">{state.saveSuccess}</Alert>}

          {/* Action Bar */}
          <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={state.saving}
                onClick={() => void controllerRef.current?.save()}
              >
                <Save className="h-3.5 w-3.5" />
                {state.saving ? "保存中..." : "保存卡槽配置"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={state.previewLoading}
                onClick={() => void controllerRef.current?.preview()}
              >
                <Eye
                  className={`h-3.5 w-3.5 ${state.previewLoading ? "animate-pulse" : ""}`}
                />
                {state.previewLoading
                  ? "卡槽试算中..."
                  : preview
                    ? "重新试算卡槽"
                    : "按草稿试算卡槽"}
              </Button>
              {isDirty && !state.conflict && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={state.saving}
                  onClick={() => controllerRef.current?.resetDraftToServer()}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  还原已保存
                </Button>
              )}
              {preview && !state.previewLoading && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => controllerRef.current?.clearPreview()}
                >
                  清空试算结果
                </Button>
              )}
            </div>
            <p className="text-[11px] leading-[16px] text-[var(--ink-muted)]">
              按当前编辑草稿试算，未启用也可查。仅在主动点击时读取游戏角色与
              1–6 号卡槽（可能挤掉在线角色），不会下发推图、切阵或道具指令，禁止自动查询或自动重试。
            </p>
          </div>

          {state.previewError && (
            <Alert tone="danger">{state.previewError}</Alert>
          )}

          {/* Preview Result */}
          {preview && statusMeta ? (
            <div className="min-w-0 space-y-3">
              <Alert tone={statusMeta.alertTone} title={statusMeta.label}>
                <div className="space-y-1">
                  <p>{statusMeta.description}</p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] opacity-90 tabular-nums">
                    {roleName && <span>角色：{roleName}</span>}
                    <span>检查时间：{formatShanghaiTime(preview.checkedAt)}</span>
                  </div>
                </div>
              </Alert>

              {/* Summary KPI Grid */}
              <div className="grid grid-cols-2 gap-2 font-mono tabular-nums sm:grid-cols-5">
                <div className="rounded-[10px] bg-[var(--surface-fill)]/60 px-2.5 py-2 text-center">
                  <div className="text-[10px] text-[var(--ink-muted)]">
                    当前关卡
                  </div>
                  <div className="mt-0.5 text-[13px] font-semibold text-[var(--ink-primary)]">
                    {formatPushLevel(preview.level)}
                  </div>
                </div>
                <div className="rounded-[10px] bg-[var(--surface-fill)]/60 px-2.5 py-2 text-center">
                  <div className="text-[10px] text-[var(--ink-muted)]">
                    对手类别
                  </div>
                  <div className="mt-0.5 text-[13px] font-semibold text-[var(--ink-primary)]">
                    {formatPushBoss(preview.boss)}
                  </div>
                </div>
                <div className="rounded-[10px] bg-[var(--surface-fill)]/60 px-2.5 py-2 text-center">
                  <div className="text-[10px] text-[var(--ink-muted)]">
                    当前卡槽
                  </div>
                  <div className="mt-0.5 text-[13px] font-semibold text-[var(--ink-primary)]">
                    {formatPushSlotValue(preview.active)}
                  </div>
                </div>
                <div className="rounded-[10px] bg-[var(--accent-primary-soft)]/50 px-2.5 py-2 text-center">
                  <div className="text-[10px] text-[var(--ink-secondary)]">
                    目标卡槽
                  </div>
                  <div className="mt-0.5 text-[13px] font-semibold text-[var(--accent-primary)]">
                    {formatPushSlotValue(preview.target)}
                  </div>
                </div>
                <div className="col-span-2 rounded-[10px] bg-[var(--surface-fill)]/60 px-2.5 py-2 text-center sm:col-span-1">
                  <div className="text-[10px] text-[var(--ink-muted)]">
                    返回卡槽
                  </div>
                  <div className="mt-0.5 text-[13px] font-semibold text-[var(--ink-primary)]">
                    {formatPushSlotValue(preview.returnTo)}
                  </div>
                </div>
              </div>

              {/* 6 Slots Grid */}
              <div className="overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-fill)]/45 px-3 py-2 text-[12px]">
                  <span className="font-semibold text-[var(--ink-primary)]">
                    1–6 号卡槽状态（区分可用、空阵、已锁定与状态未知）
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 p-2.5 sm:grid-cols-3">
                  {preview.slots.map((slot) => {
                    const slotMeta = PUSH_SLOT_STATUS_META[slot.status];
                    const isActive = preview.active === slot.teamId;
                    const isTarget = preview.target === slot.teamId;
                    const isReturn = preview.returnTo === slot.teamId;
                    return (
                      <div
                        key={slot.teamId}
                        className="min-w-0 space-y-1.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="font-mono text-[12px] font-semibold text-[var(--ink-primary)] tabular-nums">
                            {slot.teamId} 号槽
                          </span>
                          <Badge tone={slotMeta.tone} className="text-[11px]">
                            {slotMeta.label}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-[var(--ink-secondary)] font-mono tabular-nums">
                          <span>武将：{formatPushHeroCount(slot.heroCount)}</span>
                          <span className="flex flex-wrap gap-1 font-sans">
                            {isActive && (
                              <span className="rounded bg-[var(--surface-fill)] px-1.5 py-0.2 text-[10px] text-[var(--ink-primary)]">
                                当前
                              </span>
                            )}
                            {isTarget && (
                              <span className="rounded bg-[var(--accent-primary-soft)] px-1.5 py-0.2 text-[10px] font-medium text-[var(--accent-primary)]">
                                目标
                              </span>
                            )}
                            {isReturn && !isTarget && (
                              <span className="rounded bg-[var(--surface-fill)] px-1.5 py-0.2 text-[10px] text-[var(--ink-muted)]">
                                返回
                              </span>
                            )}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : state.previewLoading ? (
            <div className="rounded-[10px] border border-dashed border-[var(--border-subtle)] px-3 py-3 text-center text-[12px] text-[var(--ink-secondary)]">
              正在按当前草稿读取角色与 1–6 号卡槽状态...
            </div>
          ) : (
            <div className="rounded-[10px] border border-dashed border-[var(--border-subtle)] px-3 py-3 text-center text-[12px] text-[var(--ink-muted)]">
              尚未试算。点击「按草稿试算卡槽」手动核对当前关卡、对手类别及 1–6 号卡槽状态（编辑草稿会立即清空旧结果）。
            </div>
          )}

          {/* Post-stop verification note */}
          <p className="text-[11px] leading-[16px] text-[var(--ink-muted)]">
            安全提示：切换失败、等待期间配置或阵容变化、断线及主动停止均不会继续下发写指令，角色可能停留在最后生效的卡槽，请手动核对当前卡槽，不承诺已自动恢复。
          </p>
        </div>
      )}
    </div>
  );
}

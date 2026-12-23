import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import {
  Check,
  Eye,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
} from "lucide-react";
import { CAMP_DAILY_LIMIT, CAMP_ROUND_LIMIT } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Switch } from "@/components/ui/Switch";
import {
  fetchCampStrategy,
  fetchCampStrategyPreview,
  saveCampStrategy,
} from "@/features/game/api";
import {
  formatCampCount,
  formatCampWindowSource,
} from "@/features/game/campPreview";
import {
  CAMP_DIFFICULTY_OPTIONS,
  CAMP_DIFFICULTY_VALUES,
  CAMP_LANE_OPTIONS,
  CAMP_LANE_VALUES,
  CAMP_ORDER_OPTIONS,
  CAMP_RANK_OPTIONS,
  CAMP_RANK_VALUES,
  CAMP_STRATEGY_REASON_META,
  CAMP_STRATEGY_STATUS_META,
  createCampStrategyController,
  diffCampStrategyDraftWithServer,
  formatCampDifficulty,
  formatCampEstimatedCampfire,
  formatCampLane,
  formatCampOrder,
  formatCampRank,
  formatCampTeamPower,
  formatCampWins,
  isCampStrategyDraftDirty,
  parseCampTargetLineupsInput,
  toggleStrategyOption,
  type CampStrategyController,
  type CampStrategyState,
} from "@/features/game/campStrategy";

interface CampStrategyCardProps {
  roleId: string;
  roleName?: string;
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

export function CampStrategyCard({
  roleId,
  roleName,
  compact = false,
}: CampStrategyCardProps) {
  const [state, setState] = useState<CampStrategyState>({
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

  const controllerRef = useRef<CampStrategyController | null>(null);

  useEffect(() => {
    const ctrl = createCampStrategyController({
      initialRoleId: roleId,
      loadStrategy: fetchCampStrategy,
      saveStrategy: saveCampStrategy,
      previewStrategy: fetchCampStrategyPreview,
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
    () => isCampStrategyDraftDirty(draft, serverRecord?.strategy ?? null),
    [draft, serverRecord]
  );

  const parsedCustomLineups = useMemo(() => {
    if (!draft || draft.lineupMode !== "custom") return null;
    const res = parseCampTargetLineupsInput("custom", draft.lineupsText);
    return res.ok ? res.value : null;
  }, [draft]);

  const conflictDiffItems = useMemo(() => {
    if (!draft || !state.conflict?.latestRecord) return [];
    return diffCampStrategyDraftWithServer(
      draft,
      state.conflict.latestRecord.strategy
    );
  }, [draft, state.conflict]);

  const conflictChangedCount = useMemo(
    () => conflictDiffItems.filter((item) => item.changed).length,
    [conflictDiffItems]
  );

  const preview = state.previewData;
  const statusMeta = preview ? CAMP_STRATEGY_STATUS_META[preview.status] : null;
  const candidateCount = preview
    ? preview.targets.filter((t) => t.reason === "candidate").length
    : 0;
  const busy = state.saving || state.previewLoading;

  return (
    <div className="min-w-0 max-w-full space-y-3 rounded-[16px] border border-[var(--border-subtle)] bg-white p-4 shadow-[0_6px_18px_rgba(15,82,65,0.04)] dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 shrink-0 text-[var(--accent-primary)] dark:text-[var(--accent-primary)]" />
          <span className="text-[14px] font-semibold text-[var(--ink-primary)]">
            选敌策略
          </span>
          {state.loadStatus === "ready" && serverRecord ? (
            <Badge tone={serverRecord.strategy.enabled ? "ok" : "neutral"}>
              {serverRecord.strategy.enabled ? "已启用" : "未启用"}
            </Badge>
          ) : state.loadStatus === "loading" ? (
            <Badge tone="neutral">读取中</Badge>
          ) : (
            <Badge tone="danger">未读取</Badge>
          )}
          {state.conflict && <Badge tone="warn">版本冲突</Badge>}
          {isDirty && !state.conflict && <Badge tone="warn">未保存</Badge>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Button variant="ghost" size="sm" asChild>
            <Link
              to={`/workspace/settings/${encodeURIComponent(roleId)}?cat=club`}
              className="no-underline"
            >
              营地开关
            </Link>
          </Button>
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
            刷新
          </Button>
        </div>
      </div>

      {/* Load states */}
      {state.loadStatus === "loading" ? (
        <div className="rounded-[12px] border border-dashed border-[var(--border-strong)] px-3 py-4 text-center text-[12px] text-[var(--ink-muted)] dark:border-[var(--border-subtle)]">
          正在读取策略...
        </div>
      ) : state.loadStatus === "error" || !draft || !serverRecord ? (
        <Alert tone="danger" title="读取策略失败">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{state.loadError ?? "无法读取策略配置"}</span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => void controllerRef.current?.load()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重试
            </Button>
          </div>
        </Alert>
      ) : (
        <div className="space-y-3">
          {/* Enable Switch */}
          <div className="flex items-center justify-between gap-2 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-3 py-2.5 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-elevated)]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
                启用选敌策略
              </span>
              <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                {formatShanghaiTime(serverRecord.updatedAt)}
              </span>
            </div>
            <Switch
              checked={draft.enabled}
              disabled={state.saving}
              label="启用选敌策略"
              onCheckedChange={(checked) =>
                controllerRef.current?.updateDraft((prev) => ({
                  ...prev,
                  enabled: checked,
                  petFallback: checked ? prev.petFallback : false,
                }))
              }
            />
          </div>

          {/* 3 Multi-select filter groups */}
          <div className="space-y-2.5">
            {/* Difficulties */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-[var(--ink-secondary)]">
                  挑战难度
                </span>
                {draft.difficulties.length < CAMP_DIFFICULTY_VALUES.length && (
                  <button
                    type="button"
                    disabled={state.saving}
                    onClick={() =>
                      controllerRef.current?.updateDraft((prev) => ({
                        ...prev,
                        difficulties: [...CAMP_DIFFICULTY_VALUES],
                      }))
                    }
                    className="cursor-pointer text-[11px] font-medium text-[var(--accent-primary)] hover:underline disabled:opacity-50"
                  >
                    全选
                  </button>
                )}
              </div>
              <div
                role="group"
                aria-label="挑战难度"
                className="flex flex-wrap gap-1.5"
              >
                {CAMP_DIFFICULTY_OPTIONS.map((opt) => {
                  const selected = draft.difficulties.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={selected}
                      disabled={state.saving}
                      onClick={() =>
                        controllerRef.current?.updateDraft((prev) => ({
                          ...prev,
                          difficulties: toggleStrategyOption(
                            prev.difficulties,
                            opt.value,
                            CAMP_DIFFICULTY_VALUES
                          ),
                        }))
                      }
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-[8px] border px-2.5 py-1 text-[12px] transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                        selected
                          ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary)] dark:border-[var(--accent-primary)] dark:bg-[var(--accent-primary-soft)] dark:text-[var(--accent-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-tinted)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] dark:border-[var(--border-subtle)] dark:bg-[var(--surface-fill)] dark:text-[var(--ink-secondary)]"
                      }`}
                    >
                      {selected && <Check className="h-3 w-3 shrink-0" />}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
              {state.validationErrors.difficulties && (
                <p className="text-[11px] text-[var(--status-danger)]">
                  {state.validationErrors.difficulties}
                </p>
              )}
            </div>

            {/* Ranks */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-[var(--ink-secondary)]">
                  目标级别
                </span>
                {draft.ranks.length < CAMP_RANK_VALUES.length && (
                  <button
                    type="button"
                    disabled={state.saving}
                    onClick={() =>
                      controllerRef.current?.updateDraft((prev) => ({
                        ...prev,
                        ranks: [...CAMP_RANK_VALUES],
                      }))
                    }
                    className="cursor-pointer text-[11px] font-medium text-[var(--accent-primary)] hover:underline disabled:opacity-50"
                  >
                    全选
                  </button>
                )}
              </div>
              <div
                role="group"
                aria-label="目标级别"
                className="flex flex-wrap gap-1.5"
              >
                {CAMP_RANK_OPTIONS.map((opt) => {
                  const selected = draft.ranks.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={selected}
                      disabled={state.saving}
                      onClick={() =>
                        controllerRef.current?.updateDraft((prev) => ({
                          ...prev,
                          ranks: toggleStrategyOption(
                            prev.ranks,
                            opt.value,
                            CAMP_RANK_VALUES
                          ),
                        }))
                      }
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-[8px] border px-2.5 py-1 text-[12px] transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                        selected
                          ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary)] dark:border-[var(--accent-primary)] dark:bg-[var(--accent-primary-soft)] dark:text-[var(--accent-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-tinted)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] dark:border-[var(--border-subtle)] dark:bg-[var(--surface-fill)] dark:text-[var(--ink-secondary)]"
                      }`}
                    >
                      {selected && <Check className="h-3 w-3 shrink-0" />}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
              {state.validationErrors.ranks && (
                <p className="text-[11px] text-[var(--status-danger)]">
                  {state.validationErrors.ranks}
                </p>
              )}
            </div>

            {/* Lanes */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-[var(--ink-secondary)]">
                  营地分路
                </span>
                {draft.lanes.length < CAMP_LANE_VALUES.length && (
                  <button
                    type="button"
                    disabled={state.saving}
                    onClick={() =>
                      controllerRef.current?.updateDraft((prev) => ({
                        ...prev,
                        lanes: [...CAMP_LANE_VALUES],
                      }))
                    }
                    className="cursor-pointer text-[11px] font-medium text-[var(--accent-primary)] hover:underline disabled:opacity-50"
                  >
                    全选
                  </button>
                )}
              </div>
              <div
                role="group"
                aria-label="营地分路"
                className="flex flex-wrap gap-1.5"
              >
                {CAMP_LANE_OPTIONS.map((opt) => {
                  const selected = draft.lanes.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={selected}
                      disabled={state.saving}
                      onClick={() =>
                        controllerRef.current?.updateDraft((prev) => ({
                          ...prev,
                          lanes: toggleStrategyOption(
                            prev.lanes,
                            opt.value,
                            CAMP_LANE_VALUES
                          ),
                        }))
                      }
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-[8px] border px-2.5 py-1 text-[12px] transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                        selected
                          ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary)] dark:border-[var(--accent-primary)] dark:bg-[var(--accent-primary-soft)] dark:text-[var(--accent-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-tinted)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] dark:border-[var(--border-subtle)] dark:bg-[var(--surface-fill)] dark:text-[var(--ink-secondary)]"
                      }`}
                    >
                      {selected && <Check className="h-3 w-3 shrink-0" />}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
              {state.validationErrors.lanes && (
                <p className="text-[11px] text-[var(--status-danger)]">
                  {state.validationErrors.lanes}
                </p>
              )}
            </div>
          </div>

          {/* Reserve count & Pet Fallback */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-3 py-2 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-elevated)]">
              <span className="text-[12px] font-medium text-[var(--ink-primary)]">
                保留次数 (0–{CAMP_DAILY_LIMIT})
              </span>
              <Input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                spellCheck={false}
                placeholder="0"
                aria-label="策略保留次数"
                aria-invalid={Boolean(state.validationErrors.reserveInput)}
                value={draft.reserveInput}
                disabled={state.saving}
                onChange={(e) =>
                  controllerRef.current?.updateDraft((prev) => ({
                    ...prev,
                    reserveInput: e.target.value,
                  }))
                }
                className="h-7 w-16 text-center font-mono text-xs tabular-nums"
              />
            </div>

            <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-3 py-2 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-elevated)]">
              <span className="text-[12px] font-medium text-[var(--ink-primary)]">
                宠物空投兜底
              </span>
              <Switch
                checked={draft.enabled && draft.petFallback}
                disabled={state.saving || !draft.enabled}
                label="宠物空投兜底"
                onCheckedChange={(checked) =>
                  controllerRef.current?.updateDraft((prev) => ({
                    ...prev,
                    petFallback: prev.enabled ? checked : false,
                  }))
                }
              />
            </div>
          </div>
          {state.validationErrors.reserveInput && (
            <p className="text-[11px] text-[var(--status-danger)]">
              {state.validationErrors.reserveInput}
            </p>
          )}

          {/* Target Lineups */}
          <div className="space-y-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] p-3 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-elevated)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[var(--ink-primary)]">
                目标阵容
              </span>
              <div
                role="radiogroup"
                aria-label="目标阵容筛选方式"
                className="inline-flex rounded-[8px] bg-[var(--border-subtle)] p-0.5 dark:bg-[var(--surface-fill)]"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={draft.lineupMode === "any"}
                  disabled={state.saving}
                  onClick={() =>
                    controllerRef.current?.updateDraft((prev) => ({
                      ...prev,
                      lineupMode: "any",
                    }))
                  }
                  className={`cursor-pointer rounded-[6px] px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                    draft.lineupMode === "any"
                      ? "bg-white text-[var(--accent-primary)] shadow-2xs dark:bg-[var(--surface-panel)] dark:text-[var(--accent-primary)]"
                      : "text-[var(--ink-secondary)] dark:text-[var(--ink-secondary)]"
                  }`}
                >
                  不限阵容
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={draft.lineupMode === "custom"}
                  disabled={state.saving}
                  onClick={() =>
                    controllerRef.current?.updateDraft((prev) => ({
                      ...prev,
                      lineupMode: "custom",
                    }))
                  }
                  className={`cursor-pointer rounded-[6px] px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                    draft.lineupMode === "custom"
                      ? "bg-white text-[var(--accent-primary)] shadow-2xs dark:bg-[var(--surface-panel)] dark:text-[var(--accent-primary)]"
                      : "text-[var(--ink-secondary)] dark:text-[var(--ink-secondary)]"
                  }`}
                >
                  指定英雄 ID
                </button>
              </div>
            </div>

            {draft.lineupMode === "custom" && (
              <div className="space-y-2">
                <textarea
                  rows={3}
                  aria-label="目标阵容英雄 ID 组合"
                  aria-invalid={Boolean(state.validationErrors.targetLineups)}
                  disabled={state.saving}
                  value={draft.lineupsText}
                  onChange={(e) =>
                    controllerRef.current?.updateDraft((prev) => ({
                      ...prev,
                      lineupsText: e.target.value,
                    }))
                  }
                  placeholder={"每行一组英雄 ID（如：102, 117）"}
                  spellCheck={false}
                  className="w-full rounded-[8px] border border-[var(--border-strong)] bg-white px-2.5 py-1.5 font-mono text-[12px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-50 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)]"
                />
                {parsedCustomLineups && parsedCustomLineups.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {parsedCustomLineups.map((group, idx) => (
                      <span
                        key={`${idx}-${group.join("-")}`}
                        className="inline-flex items-center rounded-[7px] bg-[var(--accent-primary-soft)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--accent-primary)] dark:bg-[var(--accent-primary-soft)] dark:text-[var(--accent-primary)]"
                      >
                        组{idx + 1}: {group.join("+")}
                      </span>
                    ))}
                  </div>
                )}
                {state.validationErrors.targetLineups && (
                  <p className="text-[11px] text-[var(--status-danger)]">
                    {state.validationErrors.targetLineups}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Target Order */}
          <div className="space-y-1.5">
            <span className="block text-[12px] font-medium text-[var(--ink-secondary)]">
              选敌顺序
            </span>
            <div
              role="radiogroup"
              aria-label="选敌顺序"
              className="grid grid-cols-2 gap-1.5"
            >
              {CAMP_ORDER_OPTIONS.map((opt) => {
                const selected = draft.order === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={state.saving}
                    onClick={() =>
                      controllerRef.current?.updateDraft((prev) => ({
                        ...prev,
                        order: opt.value,
                      }))
                    }
                    className={`cursor-pointer rounded-[9px] border px-3 py-2 text-left text-[12px] font-medium transition-colors disabled:opacity-50 ${
                      selected
                        ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] dark:border-[var(--accent-primary)] dark:bg-[var(--accent-primary-soft)] dark:text-[var(--accent-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-tinted)] text-[var(--ink-primary)] hover:border-[var(--border-strong)] dark:border-[var(--border-subtle)] dark:bg-[var(--surface-fill)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 409 Conflict Banner */}
          {state.conflict && (
            <Alert tone="warn" title="策略版本冲突">
              <div className="min-w-0 space-y-2">
                <p>{state.conflict.message}</p>
                {state.conflict.latestRecord ? (
                  <>
                    <div className="divide-y divide-[var(--border-subtle)] rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[11px]">
                      {conflictDiffItems
                        .filter((item) => item.changed)
                        .map((item) => (
                          <div key={item.key} className="px-2.5 py-1.5">
                            <div className="font-semibold text-[var(--ink-primary)]">
                              {item.label}（{conflictChangedCount} 项差异）
                            </div>
                            <div className="font-mono text-[var(--ink-secondary)]">
                              最新：{item.serverValue} → 草稿：{item.localValue}
                            </div>
                          </div>
                        ))}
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
                        载入最新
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
                        覆盖保存
                      </Button>
                    </div>
                  </>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={state.saving}
                    onClick={() => void controllerRef.current?.load()}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    重新读取
                  </Button>
                )}
              </div>
            </Alert>
          )}

          {state.saveError && <Alert tone="danger">{state.saveError}</Alert>}
          {state.saveSuccess && <Alert tone="ok">{state.saveSuccess}</Alert>}

          {/* Action Bar */}
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3 dark:border-[var(--border-subtle)]">
            <Button
              type="button"
              size="sm"
              disabled={state.saving}
              onClick={() => void controllerRef.current?.save()}
            >
              <Save className="h-3.5 w-3.5" />
              {state.saving ? "保存中..." : "保存策略"}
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
              {state.previewLoading ? "试算中..." : "试算策略"}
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
                还原
              </Button>
            )}
            {preview && !state.previewLoading && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => controllerRef.current?.clearPreview()}
              >
                清空
              </Button>
            )}
          </div>

          {state.previewError && (
            <Alert tone="danger">{state.previewError}</Alert>
          )}

          {/* Preview Results */}
          {preview && statusMeta && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-[var(--surface-canvas)] px-3 py-2 text-[11px] font-mono tabular-nums dark:bg-[var(--surface-elevated)]">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={statusMeta.alertTone === "ok" ? "ok" : statusMeta.alertTone === "danger" ? "danger" : "warn"}>
                    {statusMeta.label}
                  </Badge>
                  <span>{preview.date}</span>
                  <span>{formatCampOrder(preview.strategy.order)}</span>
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
                    目标明细 ({preview.targets.length})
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
                    className={`${compact ? "max-h-52" : "max-h-68"} divide-y divide-[var(--border-subtle)] overflow-y-auto text-[12px] dark:divide-[var(--border-subtle)]`}
                  >
                    {preview.targets.map((target, idx) => {
                      const reasonMeta = CAMP_STRATEGY_REASON_META[target.reason];
                      return (
                        <div
                          key={`${target.nodeId}-${target.targetId}-${idx}`}
                          className="space-y-1 px-3 py-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                            <span className="font-semibold text-[var(--ink-primary)]">
                              #{target.nodeId} · ID {target.targetId}
                            </span>
                            <Badge tone={reasonMeta.tone} className="font-sans">
                              {reasonMeta.label}
                            </Badge>
                          </div>
                          <div className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
                            <span>{formatCampDifficulty(target.difficulty)}</span>
                            <span>{formatCampRank(target.rank)}</span>
                            <span>{formatCampLane(target.lane)}</span>
                            <span>胜 {formatCampWins(target.wins)}</span>
                            <span>篝火 {formatCampEstimatedCampfire(target.estimatedCampfire)}</span>
                            <span>战力 {formatCampTeamPower(target.teamPower)}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

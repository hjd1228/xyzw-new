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
    <div className="min-w-0 max-w-full space-y-3 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <SlidersHorizontal className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
            <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
              营地选敌策略（B1 独立配置）
            </span>
            {state.loadStatus === "ready" && serverRecord ? (
              <Badge tone={serverRecord.strategy.enabled ? "ok" : "neutral"}>
                {serverRecord.strategy.enabled
                  ? "策略已启用"
                  : "策略已关闭（原规则）"}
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
            按角色独立保存，不写入 155 项任务设置、模板或分享
            JSON。关闭策略将恢复原有选敌规则，
            <strong className="font-medium text-[var(--ink-primary)]">
              要停止营地自动挑战须前往角色设置关闭「营地自动挑战」开关
            </strong>
            。保存策略不会连接游戏、启动任务或修改排程。
          </p>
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
            重读配置
          </Button>
        </div>
      </div>

      {/* Load states (never overwrite with defaults on failure!) */}
      {state.loadStatus === "loading" ? (
        <div className="rounded-[10px] border border-dashed border-[var(--border-subtle)] px-3 py-4 text-center text-[12px] text-[var(--ink-secondary)]">
          正在读取当前角色的营地策略配置...
        </div>
      ) : state.loadStatus === "error" || !draft || !serverRecord ? (
        <div className="space-y-2.5">
          <Alert tone="danger" title="无法读取营地策略（未启用默认值覆盖）">
            <div className="space-y-2">
              <p>
                {state.loadError ??
                  "读取当前角色策略配置失败。为防止覆盖既有规则，已禁用编辑与保存，请手动重新读取。"}
              </p>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => void controllerRef.current?.load()}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                重新读取策略
              </Button>
            </div>
          </Alert>
        </div>
      ) : (
        <div className="space-y-3.5">
          {/* Enable Switch & Version Meta */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2.5">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="text-[12px] font-semibold text-[var(--ink-primary)]">
                启用 B1 营地选敌策略
              </div>
              <div className="text-[11px] leading-[15px] text-[var(--ink-muted)]">
                默认关闭；启用后仍须开启「营地自动挑战」并运行营地模块。关闭后恢复原选敌规则。
              </div>
            </div>
            <Switch
              checked={draft.enabled}
              disabled={state.saving}
              label="启用 B1 营地选敌策略"
              onCheckedChange={(checked) =>
                controllerRef.current?.updateDraft((prev) => ({
                  ...prev,
                  enabled: checked,
                }))
              }
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>
              当前版本：{formatShanghaiTime(serverRecord.updatedAt)}
            </span>
            {roleName && <span>角色：{roleName}</span>}
          </div>

          {/* 3 Multi-select filter groups */}
          <div className="space-y-2.5">
            {/* Difficulties */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-[var(--ink-primary)]">
                  挑战难度（至少选 1 项，组内任选）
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
                    className="cursor-pointer text-[11px] text-[var(--accent-primary)] hover:underline disabled:opacity-50"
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
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[9px] border px-2.5 py-1.5 text-[12px] transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                        selected
                          ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      {selected && <Check className="h-3 w-3 shrink-0" />}
                      <span>{opt.label}</span>
                      {!compact && (
                        <span className="text-[10px] font-normal opacity-75">
                          {opt.hint}
                        </span>
                      )}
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
                <span className="text-[12px] font-medium text-[var(--ink-primary)]">
                  目标级别（至少选 1 项，组内任选）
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
                    className="cursor-pointer text-[11px] text-[var(--accent-primary)] hover:underline disabled:opacity-50"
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
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[9px] border px-2.5 py-1.5 text-[12px] transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                        selected
                          ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      {selected && <Check className="h-3 w-3 shrink-0" />}
                      <span>{opt.label}</span>
                      {!compact && (
                        <span className="text-[10px] font-normal opacity-75">
                          {opt.hint}
                        </span>
                      )}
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
                <span className="text-[12px] font-medium text-[var(--ink-primary)]">
                  营地分路（至少选 1 项，组内任选）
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
                    className="cursor-pointer text-[11px] text-[var(--accent-primary)] hover:underline disabled:opacity-50"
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
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[9px] border px-2.5 py-1.5 text-[12px] transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                        selected
                          ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      {selected && <Check className="h-3 w-3 shrink-0" />}
                      <span>{opt.label}</span>
                      {!compact && (
                        <span className="text-[10px] font-normal opacity-75">
                          {opt.hint}
                        </span>
                      )}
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

          {/* Reserve count */}
          <div className="space-y-1">
            <label className="block space-y-1">
              <span className="block text-[12px] font-medium text-[var(--ink-primary)]">
                策略保留次数（0–{CAMP_DAILY_LIMIT} 整数）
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
                className="h-8 w-28 font-mono text-xs tabular-nums"
              />
            </label>
            {state.validationErrors.reserveInput && (
              <p className="text-[11px] text-[var(--status-danger)]">
                {state.validationErrors.reserveInput}
              </p>
            )}
          </div>

          {/* Target Lineups */}
          <div className="space-y-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[var(--ink-primary)]">
                目标阵容筛选（按英雄 ID 组合）
              </span>
              <div
                role="radiogroup"
                aria-label="目标阵容筛选方式"
                className="inline-flex rounded-[9px] bg-[var(--surface-fill)] p-0.5"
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
                  className={`cursor-pointer rounded-[7px] px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                    draft.lineupMode === "any"
                      ? "bg-[var(--surface-elevated)] text-[var(--ink-primary)] shadow-xs"
                      : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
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
                  className={`cursor-pointer rounded-[7px] px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                    draft.lineupMode === "custom"
                      ? "bg-[var(--surface-elevated)] text-[var(--ink-primary)] shadow-xs"
                      : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  指定英雄 ID 组合
                </button>
              </div>
            </div>

            {draft.lineupMode === "any" ? (
              <p className="text-[11px] leading-[16px] text-[var(--ink-muted)]">
                已明确选择「不限阵容」，不会按对手阵容筛选。如需按阵容筛选，请切换为「指定英雄
                ID 组合」（暂不提供未经实服核实的流派名称映射）。
              </p>
            ) : (
              <div className="space-y-2">
                <p className="text-[11px] leading-[16px] text-[var(--ink-secondary)]">
                  每行填写 1 组英雄 ID（最多 16 组，每组 1–5
                  个不重复正整数，组内用逗号或空格分隔）。
                  <strong className="font-medium text-[var(--ink-primary)]">
                    组内全部命中
                  </strong>
                  才匹配该组，
                  <strong className="font-medium text-[var(--ink-primary)]">
                    多组间任一命中
                  </strong>
                  即可。解析失败不会降级为不限阵容，暂不提供未核实的流派映射。
                </p>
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
                  placeholder={"示例（每行一组）：\n102, 117\n109, 117"}
                  spellCheck={false}
                  className="w-full rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-2 font-mono text-[12px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-50"
                />
                {parsedCustomLineups && parsedCustomLineups.length > 0 && (
                  <div className="flex min-w-0 max-w-full flex-wrap gap-1.5">
                    {parsedCustomLineups.map((group, idx) => (
                      <span
                        key={`${idx}-${group.join("-")}`}
                        className="inline-flex max-w-full items-center rounded-[10px] bg-[var(--accent-primary-soft)] px-2.5 py-1 font-mono text-[11px] font-medium leading-[16px] text-[var(--accent-primary)] whitespace-normal break-all"
                      >
                        组 {idx + 1}: {group.join(" + ")}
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
            <span className="block text-[12px] font-medium text-[var(--ink-primary)]">
              选敌顺序（四选一）
            </span>
            <div
              role="radiogroup"
              aria-label="选敌顺序"
              className="grid grid-cols-1 gap-1.5 sm:grid-cols-2"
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
                    className={`flex cursor-pointer flex-col items-start rounded-[10px] border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                      selected
                        ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-canvas)] text-[var(--ink-primary)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <span className="text-[12px] font-semibold">
                      {opt.label}
                    </span>
                    <span className="mt-0.5 text-[11px] leading-[15px] text-[var(--ink-secondary)]">
                      {opt.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Pet Fallback read-only status note (no interactive toggle) */}
          <p className="text-[11px] leading-[16px] text-[var(--ink-muted)]">
            宠物空投兜底：缺少可靠协议依据，当前固定关闭且不提供启用入口。
          </p>

          {/* 409 Conflict Banner */}
          {state.conflict && (
            <Alert tone="warn" title="策略版本冲突（409），已保留当前草稿">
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
                            : "内容语义一致"}
                        </Badge>
                      </div>
                      <p className="text-[11px] leading-[16px] text-[var(--ink-secondary)]">
                        点击「核对后按最新版本重新保存」将用当前本地草稿
                        <strong className="font-semibold text-[var(--ink-primary)]">
                          覆盖整份服务端策略
                        </strong>
                        （含开关、难度、级别、分路、保留次数、完整目标阵容及排序）。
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
                              <div className="min-w-0 space-y-0.5 font-mono text-[11px] leading-[16px] tabular-nums">
                                <div className="break-all text-[var(--ink-secondary)]">
                                  服务端最新：{item.serverValue}
                                </div>
                                <div className="break-all font-medium text-[var(--ink-primary)]">
                                  本地草稿：{item.localValue}
                                </div>
                              </div>
                            ) : (
                              <div className="min-w-0 break-all font-mono text-[11px] leading-[16px] text-[var(--ink-muted)] tabular-nums">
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
                {state.previewLoading
                  ? "策略试算中..."
                  : preview
                    ? "重新试算策略"
                    : "按草稿试算策略"}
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
              按当前编辑草稿试算，无需先启用或保存策略。试算可能连接游戏服；启用阵容筛选或「最低战力优先」时，服务端可能额外读取多个对手阵容（最多
              30 个）。仅手动点击查询，禁止轮询、自动重试或自动执行。
            </p>
          </div>

          {/* Preview Error */}
          {state.previewError && (
            <Alert tone="danger">{state.previewError}</Alert>
          )}

          {/* Preview Results */}
          {preview && statusMeta ? (
            <div className="space-y-3">
              <Alert tone={statusMeta.alertTone} title={statusMeta.label}>
                <div className="space-y-1">
                  <p>
                    {preview.status === "incomplete"
                      ? "缺少当日挑战次数、对手、防守节点或必要阵容/战力资料，无法可靠排序或筛选，不提供执行入口，请稍后手动重查。"
                      : statusMeta.description}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] opacity-90 tabular-nums">
                    {roleName && <span>角色：{roleName}</span>}
                    <span>上海日期：{preview.date}</span>
                    <span>检查时间：{formatShanghaiTime(preview.checkedAt)}</span>
                    <span>{formatCampWindowSource(preview.windowSource)}</span>
                    <span>排序：{formatCampOrder(preview.strategy.order)}</span>
                  </div>
                </div>
              </Alert>

              <div className="grid grid-cols-2 gap-2 font-mono tabular-nums sm:grid-cols-4">
                <div className="rounded-[10px] bg-[var(--surface-fill)]/60 px-3 py-2 text-center">
                  <div className="text-[11px] text-[var(--ink-muted)]">
                    今日已用
                  </div>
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
                  <div className="text-[11px] text-[var(--ink-muted)]">
                    策略保留
                  </div>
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
                    策略选敌明细（共 {preview.targets.length} 项 · 保留服务端顺序）
                  </span>
                  <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                    候选 {candidateCount} 项 · 预计时段与篝火均为参考估算
                  </span>
                </div>
                {preview.targets.length === 0 ? (
                  <div className="p-4 text-center text-[12px] text-[var(--ink-muted)]">
                    本次策略试算无目标明细条目。
                  </div>
                ) : (
                  <div
                    className={`${compact ? "max-h-56" : "max-h-72"} divide-y divide-[var(--border-subtle)] overflow-y-auto text-[12px]`}
                  >
                    {preview.targets.map((target, idx) => {
                      const reasonMeta =
                        CAMP_STRATEGY_REASON_META[target.reason];
                      return (
                        <div
                          key={`${target.nodeId}-${target.targetId}-${idx}`}
                          className="space-y-1.5 px-3 py-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                            <div className="flex flex-wrap items-center gap-2 text-[var(--ink-primary)]">
                              <span className="font-semibold">
                                节点 #{target.nodeId}
                              </span>
                              <span className="text-[var(--ink-secondary)]">
                                目标 ID {target.targetId}
                              </span>
                            </div>
                            <Badge tone={reasonMeta.tone} className="font-sans">
                              {reasonMeta.label}
                            </Badge>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--ink-secondary)] font-mono tabular-nums">
                            <span>
                              难度：{formatCampDifficulty(target.difficulty)}
                            </span>
                            <span>
                              级别：{formatCampRank(target.rank)}
                            </span>
                            <span>
                              分路：{formatCampLane(target.lane)}
                            </span>
                            <span>
                              胜场：{formatCampWins(target.wins)}
                            </span>
                            <span>
                              预计篝火：
                              {formatCampEstimatedCampfire(
                                target.estimatedCampfire
                              )}
                            </span>
                            <span className="break-all">
                              阵容战力：{formatCampTeamPower(target.teamPower)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : state.previewLoading ? (
            <div className="rounded-[10px] border border-dashed border-[var(--border-subtle)] px-3 py-3 text-center text-[12px] text-[var(--ink-secondary)]">
              正在按当前草稿请求营地策略试算...
            </div>
          ) : (
            <div className="rounded-[10px] border border-dashed border-[var(--border-subtle)] px-3 py-3 text-center text-[12px] text-[var(--ink-muted)]">
              尚未试算。点击「按草稿试算策略」手动发起一次只读试算（编辑任意参数会立即清空旧结果）。
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import { useState } from "react";
import {
  ChevronRight,
  Plus,
  SlidersHorizontal,
  Trash2,
  Users,
} from "lucide-react";
import {
  ARENA_LINEUP_PRESET_VALUES,
  type ArenaManualLineupEntry,
  type ArenaPreferencesPayload,
} from "@xyzw/contracts";
import { Button } from "@/components/ui/Button";
import { getAllSkipLineupOptions } from "@/features/game/arena/arenaLogic";
import { ArenaLineupPill } from "./ArenaSharedBadges";

export interface ManualTargetOption {
  value: string;
  label: string;
  roleId: string;
  name: string;
}

export interface ArenaPreferencesSectionProps {
  preferences: ArenaPreferencesPayload;
  disabled: boolean;
  targetOptions: readonly ManualTargetOption[];
  manualTargetKey: string;
  manualRoleId: string;
  manualName: string;
  manualLineup: string;
  classificationOpen: boolean;
  onClassificationOpenChange: (open: boolean) => void;
  onManualTargetChange: (value: string) => void;
  onManualRoleIdChange: (value: string) => void;
  onManualNameChange: (value: string) => void;
  onManualLineupChange: (value: string) => void;
  onUpdatePreferences: (patch: Partial<ArenaPreferencesPayload>) => void;
  onSaveManualLineup: () => void;
  onRemoveManualLineup: (key: string) => void;
}

const controlClass =
  "h-9 w-full rounded-[9px] border border-[var(--border-strong)] bg-[var(--surface-panel)] px-2.5 text-[12px] font-medium text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-50";

export function ArenaPreferencesSection({
  preferences,
  disabled,
  targetOptions,
  manualTargetKey,
  manualRoleId,
  manualName,
  manualLineup,
  classificationOpen,
  onClassificationOpenChange,
  onManualTargetChange,
  onManualRoleIdChange,
  onManualNameChange,
  onManualLineupChange,
  onUpdatePreferences,
  onSaveManualLineup,
  onRemoveManualLineup,
}: ArenaPreferencesSectionProps) {
  const [customSkipInput, setCustomSkipInput] = useState("");
  const [avoidRoleText, setAvoidRoleText] = useState(() =>
    preferences.avoidRoleIds.join(", ")
  );
  const [avoidHeroText, setAvoidHeroText] = useState(() =>
    preferences.avoidHeroIds.join(", ")
  );

  const skipOptions = getAllSkipLineupOptions(
    preferences.manualLineups,
    preferences.skipLineups
  );

  const toggleSkipLineup = (lineup: string) => {
    const exists = preferences.skipLineups.includes(lineup);
    const next = exists
      ? preferences.skipLineups.filter((item) => item !== lineup)
      : [...preferences.skipLineups, lineup].slice(0, 32);
    onUpdatePreferences({ skipLineups: next });
  };

  const handleAddCustomSkip = () => {
    const trimmed = customSkipInput.trim();
    if (!trimmed || trimmed.length > 48) return;
    if (!preferences.skipLineups.includes(trimmed)) {
      onUpdatePreferences({
        skipLineups: [...preferences.skipLineups, trimmed].slice(0, 32),
      });
    }
    setCustomSkipInput("");
  };

  const handlePreferredWinRateChange = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      onUpdatePreferences({ preferredWinRate: null });
      return;
    }
    if (!/^\d+$/.test(trimmed)) return;
    const numeric = Math.min(100, Math.max(0, Number(trimmed)));
    onUpdatePreferences({ preferredWinRate: numeric });
  };

  const applyAdvancedAvoidIds = (
    rawRoles: string,
    rawHeroes: string
  ) => {
    const roleIds = Array.from(
      new Set(
        rawRoles
          .split(/[\s,，;；]+/)
          .map((item) => item.trim())
          .filter((item) => /^\d+$/.test(item))
          .map(Number)
          .filter((num) => Number.isSafeInteger(num) && num > 0)
      )
    ).slice(0, 100);

    const heroIds = Array.from(
      new Set(
        rawHeroes
          .split(/[\s,，;；]+/)
          .map((item) => item.trim())
          .filter((item) => /^\d+$/.test(item))
          .map(Number)
          .filter((num) => Number.isSafeInteger(num) && num >= 101 && num <= 599)
      )
    ).slice(0, 50);

    onUpdatePreferences({ avoidRoleIds: roleIds, avoidHeroIds: heroIds });
  };

  return (
    <div className="space-y-2">
      {/* 1. 挑战策略偏好 */}
      <details className="group rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)]">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-[12px] font-semibold text-[var(--ink-primary)] select-none hover:bg-[var(--surface-tinted)]">
          <span className="flex items-center gap-2">
            <SlidersHorizontal
              className="h-3.5 w-3.5 text-[var(--accent-primary)]"
              aria-hidden="true"
            />
            <span>挑战偏好与跳过流派</span>
          </span>
          <span className="flex items-center gap-2 text-[11px] font-medium text-[var(--ink-muted)]">
            {preferences.preferredWinRate !== null && (
              <span className="rounded-full bg-[var(--accent-primary-soft)] px-2 py-0.5 text-[var(--accent-primary)] tabular-nums">
                优先 ≥{preferences.preferredWinRate}%
              </span>
            )}
            <span className="tabular-nums">
              跳过 {preferences.skipLineups.length} 类
            </span>
            <ChevronRight
              className="h-3.5 w-3.5 transition-transform group-open:rotate-90"
              aria-hidden="true"
            />
          </span>
        </summary>

        <div className="space-y-3 border-t border-[var(--border-subtle)] px-3.5 py-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-[var(--ink-secondary)]">
                优先胜率阈值（%）
              </span>
              <input
                type="number"
                min={0}
                max={100}
                step={5}
                disabled={disabled}
                placeholder="不限（如 60）"
                value={
                  preferences.preferredWinRate === null
                    ? ""
                    : String(preferences.preferredWinRate)
                }
                onChange={(e) => handlePreferredWinRateChange(e.target.value)}
                className={`${controlClass} font-mono tabular-nums`}
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-[var(--ink-secondary)]">
                避战对手 ID（可选）
              </span>
              <input
                type="text"
                disabled={disabled}
                placeholder="逗号分隔，如 10023, 10045"
                value={avoidRoleText}
                onChange={(e) => setAvoidRoleText(e.target.value)}
                onBlur={() =>
                  applyAdvancedAvoidIds(avoidRoleText, avoidHeroText)
                }
                className={`${controlClass} font-mono`}
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-[var(--ink-secondary)]">
                避战武将 ID（101–599）
              </span>
              <input
                type="text"
                disabled={disabled}
                placeholder="如 101, 203"
                value={avoidHeroText}
                onChange={(e) => setAvoidHeroText(e.target.value)}
                onBlur={() =>
                  applyAdvancedAvoidIds(avoidRoleText, avoidHeroText)
                }
                className={`${controlClass} font-mono`}
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-[var(--ink-secondary)]">
                跳过流派规则（点击切换）
              </span>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  disabled={disabled}
                  placeholder="自定义流派名"
                  value={customSkipInput}
                  onChange={(e) => setCustomSkipInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddCustomSkip();
                    }
                  }}
                  className="h-7 w-28 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-2 text-[11px] text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={disabled || !customSkipInput.trim()}
                  onClick={handleAddCustomSkip}
                  className="inline-flex h-7 cursor-pointer items-center gap-0.5 rounded-[7px] border border-[var(--border-strong)] bg-[var(--surface-panel)] px-2 text-[11px] font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-tinted)] disabled:opacity-45"
                >
                  <Plus className="h-3 w-3" />
                  添加
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {skipOptions.map((item) => {
                const active = preferences.skipLineups.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    disabled={disabled}
                    aria-pressed={active}
                    onClick={() => toggleSkipLineup(item)}
                    className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                      active
                        ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-tinted)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    {active ? `跳过 · ${item}` : item}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </details>

      {/* 2. 对手流派手动分类 */}
      <details
        open={classificationOpen}
        onToggle={(e) => onClassificationOpenChange(e.currentTarget.open)}
        className="group rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)]"
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-[12px] font-semibold text-[var(--ink-primary)] select-none hover:bg-[var(--surface-tinted)]">
          <span className="flex items-center gap-2">
            <Users
              className="h-3.5 w-3.5 text-[var(--accent-primary)]"
              aria-hidden="true"
            />
            <span>对手流派手动分类</span>
          </span>
          <span className="flex items-center gap-2 text-[11px] font-medium text-[var(--ink-muted)]">
            <span className="tabular-nums">
              已分类 {preferences.manualLineups.length} 项
            </span>
            <ChevronRight
              className="h-3.5 w-3.5 transition-transform group-open:rotate-90"
              aria-hidden="true"
            />
          </span>
        </summary>

        <div className="space-y-3 border-t border-[var(--border-subtle)] px-3.5 py-3">
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-[var(--ink-secondary)]">
                快速选择对手
              </span>
              <select
                disabled={disabled}
                value={manualTargetKey}
                onChange={(e) => onManualTargetChange(e.target.value)}
                className={controlClass}
              >
                <option value="">从榜单/记录选择…</option>
                {targetOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-[var(--ink-secondary)]">
                对手角色 ID
              </span>
              <input
                type="text"
                disabled={disabled}
                placeholder="纯数字 ID（优先）"
                value={manualRoleId}
                onChange={(e) => onManualRoleIdChange(e.target.value)}
                className={`${controlClass} font-mono`}
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-[var(--ink-secondary)]">
                对手昵称
              </span>
              <input
                type="text"
                disabled={disabled}
                placeholder="无 ID 时按昵称匹配"
                value={manualName}
                onChange={(e) => onManualNameChange(e.target.value)}
                className={controlClass}
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-[var(--ink-secondary)]">
                归类流派
              </span>
              <div className="flex gap-1.5">
                <select
                  disabled={disabled}
                  value={manualLineup}
                  onChange={(e) => onManualLineupChange(e.target.value)}
                  className={controlClass}
                >
                  {ARENA_LINEUP_PRESET_VALUES.map((preset) => (
                    <option key={preset} value={preset}>
                      {preset}
                    </option>
                  ))}
                </select>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={disabled}
                  onClick={onSaveManualLineup}
                  className="shrink-0"
                >
                  保存
                </Button>
              </div>
            </label>
          </div>

          {preferences.manualLineups.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {preferences.manualLineups.map((item: ArenaManualLineupEntry) => (
                <div
                  key={item.key}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-tinted)] py-1 pl-2.5 pr-1.5 text-[11px]"
                >
                  <span className="max-w-[140px] truncate font-mono text-[var(--ink-primary)]">
                    {item.name
                      ? item.roleId
                        ? `${item.name} (${item.roleId})`
                        : item.name
                      : item.key}
                  </span>
                  <ArenaLineupPill lineupType={item.lineupType} />
                  <button
                    type="button"
                    aria-label={`删除 ${item.key} 的流派分类`}
                    onClick={() => onRemoveManualLineup(item.key)}
                    className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--status-danger-soft)] hover:text-[var(--status-danger)]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-[var(--ink-muted)]">
              暂无手动分类。可在下方「排行榜」行尾一键点击标记流派，自动覆盖系统识别结果。
            </p>
          )}
        </div>
      </details>
    </div>
  );
}

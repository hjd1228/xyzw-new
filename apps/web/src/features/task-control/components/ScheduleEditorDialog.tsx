import { useEffect, useMemo, useState, type FormEvent } from "react";
import { GAME_MODULE_KEYS, type GameModuleKey } from "@xyzw/shared";
import {
  UpdateTaskScheduleRequestSchema,
  type RoleSettingValues,
  type TaskScheduleConfig,
  type UpdateTaskScheduleRequest,
} from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { Switch } from "@/components/ui/Switch";
import { analyzeScheduleLinkage } from "@/features/role-settings/support";

export const GAME_MODULE_LABELS: Record<GameModuleKey, string> = {
  "daily-tasks": "日常任务（挂机/签到/开箱/招募/钓鱼/商店）",
  "lineup-assistant": "阵容检查（1–6 号卡槽与预设校验）",
  "battle-reports": "战报同步（结构化战报拉取与存储）",
  "legion-war": "实时盐场（盐场与俱乐部活动统计）",
  "camp-challenge": "营地挑战（自动挑战与任务领奖）",
  "pushing-levels": "主线推关（后台推图与实时日志）",
  "apex-challenge": "逐鹿盐山（阶段查询与队伍统计）",
};

export const GAME_MODULE_SHORT_LABELS: Record<GameModuleKey, string> = {
  "daily-tasks": "日常任务",
  "battle-reports": "战报同步",
  "lineup-assistant": "阵容检查",
  "legion-war": "实时盐场",
  "camp-challenge": "营地挑战",
  "pushing-levels": "主线推关",
  "apex-challenge": "逐鹿盐山",
};

const CRON_PRESETS = [
  { label: "每日 08:00", expr: "0 8 * * *" },
  { label: "每日 08:00 / 20:00", expr: "0 8,20 * * *" },
  { label: "每 6 小时", expr: "0 */6 * * *" },
  { label: "每日 23:30 收尾", expr: "30 23 * * *" },
];

interface ScheduleEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: TaskScheduleConfig | null;
  roleSettings?: Partial<RoleSettingValues> | null;
  submitting: boolean;
  onSave: (roleId: string, payload: UpdateTaskScheduleRequest) => Promise<void>;
}

export function ScheduleEditorDialog({
  open,
  onOpenChange,
  config,
  roleSettings,
  submitting,
  onSave,
}: ScheduleEditorDialogProps) {
  const [enabled, setEnabled] = useState(false);
  const [cronExpression, setCronExpression] = useState("0 8 * * *");
  const [enabledModules, setEnabledModules] = useState<GameModuleKey[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !config) return;
    setEnabled(config.enabled);
    setCronExpression(config.cronExpression);
    setEnabledModules(config.enabledModules);
    setErrorMessage(null);
  }, [open, config]);

  const linkage = useMemo(
    () => (roleSettings ? analyzeScheduleLinkage(roleSettings, enabledModules) : null),
    [roleSettings, enabledModules]
  );

  const applyRecommendedModules = () => {
    if (!linkage) return;
    setEnabledModules((prev) => Array.from(new Set([...prev, ...linkage.missingModules])));
  };

  const toggleModule = (key: GameModuleKey) => {
    setEnabledModules((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!config) return;
    setErrorMessage(null);

    const parsed = UpdateTaskScheduleRequestSchema.safeParse({
      enabled,
      cronExpression,
      enabledModules,
    });
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? "请检查策略配置");
      return;
    }

    try {
      await onSave(config.roleId, parsed.data);
      onOpenChange(false);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "保存调度策略失败，请重试"
      );
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`配置调度策略 · ${config?.roleName ?? config?.roleId ?? ""}`}
      description="配置 5 段数字 Cron 表达式（Asia/Shanghai 时区）与自动执行的游戏模块清单。"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-center justify-between rounded-[12px] bg-[var(--surface-fill)]/70 px-3.5 py-2.5">
          <div className="space-y-0.5">
            <div className="text-[13px] font-medium text-[var(--ink-primary)]">
              启用自动定时执行
            </div>
            <div className="text-[11px] text-[var(--ink-secondary)]">
              停用后仍可手动点击「执行」触发单次队列；开启后随服务端重启自动恢复。
            </div>
          </div>
          <Switch
            checked={enabled}
            onCheckedChange={setEnabled}
            disabled={submitting}
            label="启用自动定时执行"
          />
        </div>

        <div className="space-y-2">
          <label
            htmlFor="cron-expr-input"
            className="block text-xs font-medium text-[var(--ink-primary)]"
          >
            Cron 表达式（5 段数字：分 时 日 月 周 · 上海时区）
          </label>
          <Input
            id="cron-expr-input"
            className="font-mono"
            placeholder="0 8 * * *"
            value={cronExpression}
            onChange={(e) => setCronExpression(e.target.value)}
            disabled={submitting}
            required
          />
          <div className="flex flex-wrap gap-1.5">
            {CRON_PRESETS.map((preset) => (
              <button
                key={preset.expr}
                type="button"
                onClick={() => setCronExpression(preset.expr)}
                className={`rounded-full border px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
                  cronExpression === preset.expr
                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] font-medium"
                    : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--ink-secondary)] hover:bg-[var(--surface-fill)]"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-medium text-[var(--ink-primary)]">
              执行模块（已选 {enabledModules.length} 项）
            </div>
            {linkage && linkage.missingModules.length > 0 && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={applyRecommendedModules}
              >
                一键补齐 {linkage.missingModules.length} 个关联模块
              </Button>
            )}
          </div>
          {linkage && linkage.missingModules.length > 0 && (
            <Alert tone="warn">
              该角色已在任务设置中开启{" "}
              {linkage.missingModules
                .map((m) => GAME_MODULE_SHORT_LABELS[m])
                .join("、")}
              相关项，但尚未勾选对应调度模块，定时与默认执行不会触发。
            </Alert>
          )}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {GAME_MODULE_KEYS.map((key) => {
              const checked = enabledModules.includes(key);
              const cov = linkage?.byModule[key];
              const activeCount = cov?.activeSettingKeys.length ?? 0;
              return (
                <label
                  key={key}
                  className={`flex items-start gap-2 rounded-[10px] border px-3 py-2 text-xs transition-colors cursor-pointer ${
                    checked
                      ? "border-[var(--accent-primary)]/50 bg-[var(--accent-primary-soft)]/50 text-[var(--ink-primary)] font-medium"
                      : cov?.missing
                        ? "border-[var(--status-warn)]/60 bg-[var(--status-warn-soft)]/35 text-[var(--ink-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--ink-secondary)] hover:bg-[var(--surface-fill)]/60"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleModule(key)}
                    disabled={submitting}
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[var(--accent-primary)]"
                  />
                  <div className="min-w-0 space-y-1">
                    <span className="block leading-snug">
                      {GAME_MODULE_LABELS[key]}
                    </span>
                    {activeCount > 0 && (
                      <Badge tone={cov?.missing ? "warn" : "ok"} className="tabular-nums">
                        {cov?.missing
                          ? `已开 ${activeCount} 项设置 · 未勾选`
                          : `已关联 ${activeCount} 项设置`}
                      </Badge>
                    )}
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        {errorMessage && <Alert tone="danger">{errorMessage}</Alert>}

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button type="submit" size="sm" disabled={submitting}>
            {submitting ? "保存中..." : "保存调度策略"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

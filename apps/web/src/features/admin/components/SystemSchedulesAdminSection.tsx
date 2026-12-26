import { useEffect, useMemo, useState } from "react";
import { Clock, RotateCcw, Save, Search, Sparkles } from "lucide-react";
import {
  describeSystemCron,
  type SystemScheduleItem,
  type SystemSwitchSchedule,
} from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Panel } from "@/components/ui/Panel";
import { Switch } from "@/components/ui/Switch";
import { ApiClientError } from "@/lib/api-client";
import {
  ROLE_TASK_SETTINGS_CATALOG,
  TASK_CATEGORIES,
  itemBelongsToCategory,
  type TaskCategoryId,
} from "@/features/role-settings/catalog";
import {
  getRequiredModuleForSetting,
  getSettingExecutionCondition,
  getSettingSupportMeta,
  UNIMPLEMENTED_TASK_BADGE,
} from "@/features/role-settings/support";
import {
  useAdminSystemSchedulesQuery,
  useUpdateAdminSystemSchedulesMutation,
} from "@/features/admin/api";
import {
  DEFAULT_CRON,
  HOUR_INTERVAL_OPTIONS,
  WEEKDAY_OPTIONS,
  cronToTime24,
  getIntervalHours,
  getRecommendedCron,
  isRuleConstraintSwitch,
  parseDowToDays,
  setCronDow,
  setCronFixedTime,
  setCronIntervalHours,
  time24ToCron,
} from "@/features/admin/systemScheduleHelpers";

const SWITCH_ITEMS = ROLE_TASK_SETTINGS_CATALOG.filter(
  (item) => item.type === "switch" && item.key !== "club.monthlyCheer",
);

export function SystemSchedulesAdminSection({ enabled }: { enabled: boolean }) {
  const query = useAdminSystemSchedulesQuery(enabled);
  const saveMutation = useUpdateAdminSystemSchedulesMutation();

  const [fallbackModules, setFallbackModules] = useState<SystemScheduleItem[]>([]);
  const [switchMap, setSwitchMap] = useState<Record<string, SystemSwitchSchedule>>(
    {},
  );
  const [category, setCategory] = useState<TaskCategoryId>("all");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState<{
    tone: "ok" | "danger";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!query.data) return;
    setFallbackModules(query.data.items.map((item) => ({ ...item })));
    const nextMap: Record<string, SystemSwitchSchedule> = {};
    for (const sw of query.data.switches ?? []) {
      nextMap[sw.taskKey] = { ...sw };
    }
    setSwitchMap(nextMap);
  }, [query.data]);

  const filteredSwitches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return SWITCH_ITEMS.filter((item) => {
      if (!itemBelongsToCategory(item, category)) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.key.toLowerCase().includes(q) ||
        (item.description ?? "").toLowerCase().includes(q)
      );
    });
  }, [category, search]);

  const configuredCount = Object.values(switchMap).filter((sw) => sw.enabled).length;

  const updateSwitch = (
    taskKey: string,
    patch: Partial<SystemSwitchSchedule>,
  ) => {
    setSwitchMap((prev) => {
      const current = prev[taskKey] ?? {
        taskKey,
        enabled: false,
        cronExpression: DEFAULT_CRON,
      };
      return {
        ...prev,
        [taskKey]: { ...current, ...patch, taskKey },
      };
    });
  };

  const resetSwitch = (taskKey: string) => {
    setSwitchMap((prev) => {
      const next = { ...prev };
      delete next[taskKey];
      return next;
    });
  };

  const handleApplyRecommended = () => {
    const next: Record<string, SystemSwitchSchedule> = {};
    for (const item of SWITCH_ITEMS) {
      const support = getSettingSupportMeta(item.key);
      if (support.status === "unimplemented") continue;
      if (getRequiredModuleForSetting(item.key) === "global") continue;
      if (isRuleConstraintSwitch(item.key)) continue;
      next[item.key] = {
        taskKey: item.key,
        enabled: true,
        cronExpression: getRecommendedCron(item.key),
      };
    }
    setSwitchMap(next);
    setNotice({
      tone: "ok",
      message: `已填入 ${Object.keys(next).length} 项推荐时间预设（含怪异塔黑市周 12:05、固定活动窗口与每 4 小时收菜），核对无误后点击「保存配置」生效。`,
    });
  };

  const handleResetAll = () => {
    setSwitchMap({});
    setNotice(null);
  };

  const handleSave = async () => {
    setNotice(null);
    try {
      const itemsToKeep =
        fallbackModules.length > 0
          ? fallbackModules
          : [
              {
                moduleKey: "daily-tasks" as const,
                enabled: false,
                cronExpression: DEFAULT_CRON,
              },
            ];
      await saveMutation.mutateAsync({
        items: itemsToKeep,
        switches: Object.values(switchMap),
      });
      setNotice({
        tone: "ok",
        message: `已保存并重载 ${configuredCount} 项独立开关定时任务（北京时间 Asia/Shanghai）。`,
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError
            ? error.message
            : "保存开关调度配置失败，请检查时间格式。",
      });
    }
  };

  return (
    <div className="space-y-4">
      <Panel className="p-5 space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]">
              <Clock className="h-4 w-4 text-[var(--accent-primary)]" />
              <span>系统任务调度配置</span>
              <Badge tone="neutral">{SWITCH_ITEMS.length} 项开关</Badge>
              <Badge tone={configuredCount > 0 ? "ok" : "neutral"}>
                已启用 {configuredCount} 项定时
              </Badge>
            </div>
            <p className="text-[12px] text-[var(--ink-secondary)]">
              直接按每个开关的 24 小时执行时间（北京时间 Asia/Shanghai）独立触发；仅对开启了对应开关且未暂停的角色执行。
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleApplyRecommended}
              disabled={saveMutation.isPending}
            >
              <Sparkles className="h-3.5 w-3.5" />
              应用推荐预设
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleResetAll}
              disabled={saveMutation.isPending}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              清空定时
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleSave()}
              disabled={saveMutation.isPending || query.isLoading}
            >
              <Save className="h-3.5 w-3.5" />
              {saveMutation.isPending ? "保存中..." : "保存配置"}
            </Button>
          </div>
        </div>

        {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}
        {query.isError && (
          <Alert tone="danger">
            无法读取系统任务调度配置，请确认管理员 MFA 会话有效后刷新。
          </Alert>
        )}
      </Panel>

      <Panel className="overflow-hidden">
        <div className="flex flex-col md:flex-row min-h-[520px]">
          <nav
            aria-label="调度设置分类"
            className="flex shrink-0 gap-1 overflow-x-auto border-b border-[var(--border-subtle)] bg-[var(--surface-tinted)] p-2.5 md:w-[152px] md:flex-col md:border-b-0 md:border-r"
          >
            {TASK_CATEGORIES.map((cat) => {
              const active = category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`shrink-0 cursor-pointer rounded-[8px] px-2.5 py-2 text-left text-[12.5px] transition-colors ${
                    active
                      ? "bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary)]"
                      : "text-[var(--ink-secondary)] hover:bg-[var(--surface-fill)]"
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </nav>

          <div className="min-w-0 flex-1 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative w-full max-w-[280px]">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="搜索开关名称或 key..."
                  className="pl-8 text-[12px]"
                />
              </div>
              <span className="text-[11.5px] text-[var(--ink-muted)]">
                当前显示 {filteredSwitches.length} 项开关
              </span>
            </div>

            <div className="divide-y divide-[var(--border-subtle)] rounded-[10px] border border-[var(--border-subtle)]">
              {filteredSwitches.map((item) => {
                const support = getSettingSupportMeta(item.key);
                const disabled = support.status === "unimplemented";
                const isGateWindow =
                  getRequiredModuleForSetting(item.key) === "global";
                const isConstraint = isRuleConstraintSwitch(item.key);
                const saved = switchMap[item.key];
                const currentCron = saved?.cronExpression ?? DEFAULT_CRON;
                const currentEnabled = saved?.enabled ?? false;
                const time24 = cronToTime24(currentCron);
                const condition = getSettingExecutionCondition(item.key);

                return (
                  <div
                    key={item.key}
                    className="flex flex-col gap-2.5 p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[13px] font-medium text-[var(--ink-primary)]">
                          {item.label}
                        </span>
                        {disabled ? (
                          <Badge tone="danger">{UNIMPLEMENTED_TASK_BADGE}</Badge>
                        ) : isGateWindow ? (
                          <Badge tone="warn">全局防顶号门禁</Badge>
                        ) : isConstraint ? (
                          <Badge tone="neutral">规则约束项</Badge>
                        ) : currentEnabled ? (
                          <Badge tone="ok">
                            {describeSystemCron(currentCron)}
                          </Badge>
                        ) : (
                          <Badge tone="neutral">未启用定时</Badge>
                        )}
                      </div>
                      {(condition || item.description) && (
                        <p className="text-[11px] text-[var(--ink-secondary)]">
                          {condition ?? item.description}
                        </p>
                      )}
                      <code className="block text-[10.5px] text-[var(--ink-muted)]">
                        {item.key}
                      </code>
                    </div>

                    {!disabled && !isGateWindow && !isConstraint && (() => {
                      const cronParts = currentCron.trim().split(/\s+/);
                      const selectedDays = parseDowToDays(
                        cronParts.length === 5 ? cronParts[4]! : "*",
                      );
                      const intervalHours = getIntervalHours(currentCron);
                      const isIntervalMode = intervalHours !== null;
                      const toggleDay = (day: number) => {
                        const nextDays = selectedDays.includes(day)
                          ? selectedDays.filter((d) => d !== day)
                          : [...selectedDays, day];
                        updateSwitch(item.key, {
                          enabled: saved ? saved.enabled : true,
                          cronExpression: setCronDow(currentCron, nextDays),
                        });
                      };
                      return (
                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          <div
                            className="flex items-center gap-1"
                            role="group"
                            aria-label={`${item.label}执行星期`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                updateSwitch(item.key, {
                                  enabled: saved ? saved.enabled : true,
                                  cronExpression: setCronDow(currentCron, []),
                                })
                              }
                              className={`h-7 cursor-pointer rounded-[6px] px-2 text-[11px] font-medium transition-colors ${
                                selectedDays.length === 0
                                  ? "bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]"
                                  : "bg-[var(--surface-fill)] text-[var(--ink-secondary)] hover:bg-[var(--surface-fill-hover)]"
                              }`}
                            >
                              每天
                            </button>
                            {WEEKDAY_OPTIONS.map((wd) => {
                              const active = selectedDays.includes(wd.value);
                              return (
                                <button
                                  key={wd.value}
                                  type="button"
                                  onClick={() => toggleDay(wd.value)}
                                  className={`h-7 w-7 cursor-pointer rounded-[6px] text-[11px] font-medium transition-colors ${
                                    active
                                      ? "bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]"
                                      : "bg-[var(--surface-fill)] text-[var(--ink-secondary)] hover:bg-[var(--surface-fill-hover)]"
                                  }`}
                                >
                                  {wd.label}
                                </button>
                              );
                            })}
                          </div>
                          <div className="flex items-center rounded-[7px] bg-[var(--surface-fill)] p-0.5 text-[11px]">
                            <button
                              type="button"
                              onClick={() =>
                                updateSwitch(item.key, {
                                  enabled: saved ? saved.enabled : true,
                                  cronExpression: setCronFixedTime(currentCron, time24),
                                })
                              }
                              className={`cursor-pointer rounded-[5px] px-2 py-1 font-medium transition-colors ${
                                !isIntervalMode
                                  ? "bg-[var(--surface-panel)] text-[var(--ink-primary)] shadow-xs"
                                  : "text-[var(--ink-secondary)]"
                              }`}
                            >
                              定点
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateSwitch(item.key, {
                                  enabled: saved ? saved.enabled : true,
                                  cronExpression: setCronIntervalHours(
                                    currentCron,
                                    intervalHours ?? 4,
                                  ),
                                })
                              }
                              className={`cursor-pointer rounded-[5px] px-2 py-1 font-medium transition-colors ${
                                isIntervalMode
                                  ? "bg-[var(--surface-panel)] text-[var(--ink-primary)] shadow-xs"
                                  : "text-[var(--ink-secondary)]"
                              }`}
                            >
                              间隔
                            </button>
                          </div>
                          {isIntervalMode ? (
                            <select
                              value={intervalHours ?? 4}
                              onChange={(e) =>
                                updateSwitch(item.key, {
                                  enabled: saved ? saved.enabled : true,
                                  cronExpression: setCronIntervalHours(
                                    currentCron,
                                    Number(e.target.value),
                                  ),
                                })
                              }
                              aria-label={`${item.label}小时间隔`}
                              className="h-8 rounded-[8px] border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2 text-[12px] text-[var(--ink-primary)] outline-none focus:border-[var(--accent-primary)]"
                            >
                              {HOUR_INTERVAL_OPTIONS.map((h) => (
                                <option key={h} value={h}>
                                  每 {h} 小时
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type="time"
                              step={60}
                              value={time24}
                              onChange={(e) =>
                                updateSwitch(item.key, {
                                  enabled: saved ? saved.enabled : true,
                                  cronExpression: time24ToCron(
                                    e.target.value,
                                    currentCron,
                                  ),
                                })
                              }
                              aria-label={`${item.label}24小时执行时间`}
                              className="h-8 rounded-[8px] border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2 font-mono text-[12px] text-[var(--ink-primary)] outline-none focus:border-[var(--accent-primary)]"
                            />
                          )}
                          <Switch
                            checked={currentEnabled}
                            onCheckedChange={(checked) =>
                              updateSwitch(item.key, {
                                enabled: checked,
                                cronExpression: currentCron,
                              })
                            }
                            label={`启用${item.label}定时`}
                          />
                          {saved && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => resetSwitch(item.key)}
                            >
                              清除
                            </Button>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </Panel>
    </div>
  );
}

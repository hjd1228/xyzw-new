import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Bookmark,
  Clock,
  FileText,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Square,
} from "lucide-react";
import type {
  RoleSettingValues,
  RoleSummary,
  TaskLogEntry,
  TaskRunSummary,
  TaskScheduleConfig,
  UpdateTaskScheduleRequest,
} from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { Switch } from "@/components/ui/Switch";
import { Tabs } from "@/components/ui/Tabs";
import { ApiClientError } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import {
  realtimeWsClient,
  type WsConnectionStatus,
} from "@/lib/ws-client";
import { useRolesQuery } from "@/features/tokens/api";
import {
  parseSettingsConflicts,
  useBatchUpdateRoleSettingsMutation,
  useRolesSettingsQueries,
  useUpdateRoleSettingsMutation,
  type RoleSettingsResponse,
} from "@/features/role-settings/api";
import {
  BATCH_SETTINGS_MAX_ROLES,
  collectVersionMapFromLookup,
  executeTemplateApplyFlow,
  retryFailedScheduleItems,
  type TemplateApplyOutcome,
} from "@/features/role-settings/batchApply";
import {
  createDefaultRoleSettingsValues,
  ROLE_TASK_SETTINGS_CATALOG,
  TASK_CATEGORIES,
} from "@/features/role-settings/catalog";
import {
  analyzeScheduleLinkage,
  getRequiredModuleForSetting,
  getSettingExecutionCondition,
  getSettingSupportMeta,
  MODULE_REQUIREMENT_LABELS,
  UNIMPLEMENTED_SETTING_COUNT,
  UNIMPLEMENTED_TASK_BADGE,
  UNIMPLEMENTED_TASK_HINT,
} from "@/features/role-settings/support";
import {
  fetchTaskRunLogsPageRaw,
  fetchTaskRunsPageRaw,
  useStopTaskRunMutation,
  useTaskConfigsQuery,
  useTriggerTaskRunMutation,
  useUpdateTaskConfigMutation,
} from "@/features/task-control/api";
import {
  createInitialTaskRunLogsState,
  createInitialTaskRunsState,
  createTaskRunLogsController,
  createTaskRunsController,
  resolveSyncedRunSelection,
  type TaskRunLogsController,
  type TaskRunLogsViewState,
  type TaskRunsController,
  type TaskRunsViewState,
} from "@/features/task-control/taskRunsPagination";
import { OperationLogsSection } from "@/features/task-control/components/OperationLogsSection";
import { getTodayShanghaiDate } from "@/features/game/reportCanvasExport";
import { formatShanghaiDateTime } from "@/features/game/warAnalytics";
import {
  GAME_MODULE_SHORT_LABELS,
  ScheduleEditorDialog,
} from "@/features/task-control/components/ScheduleEditorDialog";
import { TemplateManagerDialog } from "@/features/task-control/components/TemplateManagerDialog";
import type { RoleTaskTemplate } from "@/features/task-control/templates";

type TaskTab = "overview" | "schedules" | "runs";

const SWITCH_ITEMS = ROLE_TASK_SETTINGS_CATALOG.filter(
  (item) => item.type === "switch"
);
const EXECUTABLE_SWITCH_ITEMS = SWITCH_ITEMS.filter(
  (item) => getSettingSupportMeta(item.key).status === "supported"
);

const RUN_STATUS_META: Record<
  TaskRunSummary["status"],
  { label: string; tone: "neutral" | "accent" | "ok" | "danger" | "warn" }
> = {
  queued: { label: "排队中", tone: "neutral" },
  running: { label: "执行中", tone: "accent" },
  succeeded: { label: "成功", tone: "ok" },
  failed: { label: "失败", tone: "danger" },
  cancelled: { label: "已取消", tone: "warn" },
};

const LOG_LEVEL_TONE: Record<
  TaskLogEntry["level"],
  "neutral" | "warn" | "danger"
> = {
  info: "neutral",
  warn: "warn",
  error: "danger",
};

const WS_STATUS_LABEL: Record<
  WsConnectionStatus,
  { label: string; tone: "ok" | "warn" | "neutral" }
> = {
  connected: { label: "WS 已连接", tone: "ok" },
  connecting: { label: "WS 连接中", tone: "warn" },
  disconnected: { label: "WS 未连接", tone: "neutral" },
};

function isFutureIso(isoStr: string | null): boolean {
  if (!isoStr) return false;
  return new Date(isoStr).getTime() > Date.now();
}

const EMPTY_ROLES: RoleSummary[] = [];
const EMPTY_CONFIGS: TaskScheduleConfig[] = [];

export function TaskControlPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const rolesQuery = useRolesQuery();
  const configsQuery = useTaskConfigsQuery();

  const [tab, setTab] = useState<TaskTab>("overview");
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);
  const [focusedRoleId, setFocusedRoleId] = useState<string | null>(null);
  const [onlyEnabled, setOnlyEnabled] = useState(true);

  const [runRoleFilter, setRunRoleFilter] = useState<string>("");
  const [runStatusFilter, setRunStatusFilter] = useState<
    "all" | TaskRunSummary["status"]
  >("all");
  const [runDateFilter, setRunDateFilter] = useState<string>("");
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [opRunIdFilter, setOpRunIdFilter] = useState<string>("");
  const [opLogsRefreshToken, setOpLogsRefreshToken] = useState(0);
  const [editingConfig, setEditingConfig] = useState<TaskScheduleConfig | null>(
    null
  );
  const [templateOpen, setTemplateOpen] = useState(false);
  const [applyingTemplate, setApplyingTemplate] = useState(false);
  const [templateApplyState, setTemplateApplyState] = useState<{
    template: RoleTaskTemplate;
    outcome: TemplateApplyOutcome;
    retrying: boolean;
  } | null>(null);

  const roles = rolesQuery.data?.items ?? EMPTY_ROLES;
  const roleIds = useMemo(() => roles.map((r) => r.id), [roles]);
  const settingsQueries = useRolesSettingsQueries(roleIds);

  const [runsState, setRunsState] = useState<TaskRunsViewState>(() =>
    createInitialTaskRunsState("", 20)
  );
  const runsControllerRef = useRef<TaskRunsController | null>(null);

  const [runLogsState, setRunLogsState] = useState<TaskRunLogsViewState>(() =>
    createInitialTaskRunLogsState(null, "", 50)
  );
  const runLogsControllerRef = useRef<TaskRunLogsController | null>(null);

  const updateConfigMutation = useUpdateTaskConfigMutation();
  const triggerRunMutation = useTriggerTaskRunMutation();
  const stopRunMutation = useStopTaskRunMutation();
  const updateRoleSettingsMutation = useUpdateRoleSettingsMutation();
  const batchRoleSettingsMutation = useBatchUpdateRoleSettingsMutation();

  const configs = configsQuery.data?.items ?? EMPTY_CONFIGS;
  const runs = runsState.items;
  const todayShanghai = getTodayShanghaiDate();

  useEffect(() => {
    const controller = createTaskRunsController({
      initialRoleId: "",
      pageSize: 20,
      fetchPage: fetchTaskRunsPageRaw,
      onStateChange: setRunsState,
    });
    runsControllerRef.current = controller;
    void controller.refresh();
    return () => {
      controller.dispose();
      if (runsControllerRef.current === controller) {
        runsControllerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const controller = createTaskRunLogsController({
      pageSize: 50,
      fetchPage: fetchTaskRunLogsPageRaw,
      onStateChange: setRunLogsState,
    });
    runLogsControllerRef.current = controller;
    return () => {
      controller.dispose();
      if (runLogsControllerRef.current === controller) {
        runLogsControllerRef.current = null;
      }
    };
  }, []);

  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>(() =>
    realtimeWsClient.getStatus()
  );
  const [feedback, setFeedback] = useState<{
    tone: "info" | "ok" | "warn" | "danger";
    message: string;
  } | null>(null);

  const [liveEvents, setLiveEvents] = useState<TaskLogEntry[]>([]);

  useEffect(() => {
    if (roles.length === 0) {
      setFocusedRoleId(null);
      return;
    }
    setFocusedRoleId((prev) =>
      prev && roles.some((r) => r.id === prev) ? prev : roles[0]!.id
    );
    setSelectedRoleIds((prev) => {
      const valid = prev.filter((id) => roles.some((r) => r.id === id));
      return valid.length > 0 ? valid : [roles[0]!.id];
    });
  }, [roles]);

  useEffect(() => {
    const unsubStatus = realtimeWsClient.subscribeStatus(setWsStatus);
    const unsubEvents = realtimeWsClient.subscribe((event) => {
      if (event.type === "task.run.updated") {
        const level: TaskLogEntry["level"] =
          event.payload.status === "failed"
            ? "error"
            : event.payload.status === "cancelled"
              ? "warn"
              : "info";
        setLiveEvents((prev) =>
          [
            {
              id: `ws_${event.payload.runId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              runId: event.payload.runId,
              level,
              message: `[${RUN_STATUS_META[event.payload.status].label}] ${event.payload.message}`,
              createdAt: event.ts,
            },
            ...prev,
          ].slice(0, 120)
        );
      } else if (event.type === "task.log.appended") {
        const { id, runId, roleId, position, level, message, createdAt } =
          event.payload;
        runLogsControllerRef.current?.appendWsEntry({
          id,
          runId,
          roleId,
          position,
          level,
          message,
          createdAt,
        });
        setLiveEvents((prev) => {
          if (prev.some((item) => item.id === id)) return prev;
          return [{ id, runId, level, message, createdAt }, ...prev].slice(
            0,
            120
          );
        });
      } else if (event.type === "role.connection.changed") {
        setLiveEvents((prev) =>
          [
            {
              id: `ws_role_${event.payload.roleId}_${Date.now()}`,
              runId: "ws",
              level:
                event.payload.state === "error"
                  ? ("error" as const)
                  : ("info" as const),
              message: event.payload.reconnectAfter
                ? `角色触发防顶号冷却，恢复时间：${new Date(event.payload.reconnectAfter).toLocaleTimeString()}`
                : `角色连接状态变更：${event.payload.state}`,
              createdAt: event.ts,
            },
            ...prev,
          ].slice(0, 120)
        );
      }
    });
    return () => {
      unsubStatus();
      unsubEvents();
    };
  }, []);

  const configByRoleId = useMemo(() => {
    const map = new Map<string, TaskScheduleConfig>();
    for (const cfg of configs) {
      map.set(cfg.roleId, cfg);
    }
    return map;
  }, [configs]);

  const roleSettingsMap = useMemo(() => {
    const map = new Map<string, RoleSettingsResponse>();
    roles.forEach((role, idx) => {
      const data = settingsQueries[idx]?.data;
      if (data) map.set(role.id, data);
    });
    return map;
  }, [roles, settingsQueries]);

  const getEnabledExecutableItems = (roleId: string) => {
    const record = roleSettingsMap.get(roleId);
    if (!record) return [];
    const vals = record.values as Record<string, unknown>;
    return EXECUTABLE_SWITCH_ITEMS.filter((item) => Boolean(vals[item.key]));
  };

  const getEnabledUnimplementedItems = (roleId: string) => {
    const record = roleSettingsMap.get(roleId);
    if (!record) return [];
    const vals = record.values as Record<string, unknown>;
    return SWITCH_ITEMS.filter(
      (item) =>
        getSettingSupportMeta(item.key).status !== "supported" &&
        Boolean(vals[item.key])
    );
  };

  const getRoleScheduleOrDefault = (roleId: string): TaskScheduleConfig => {
    const existing = configByRoleId.get(roleId);
    if (existing) return existing;
    const role = roles.find((r) => r.id === roleId);
    return {
      roleId,
      roleName: role?.name ?? roleId,
      enabled: role?.autoTaskEnabled ?? false,
      cronExpression: "0 8 * * *",
      enabledModules: ["daily-tasks"],
      updatedAt: role?.createdAt ?? new Date().toISOString(),
    };
  };

  const focusedRole =
    roles.find((r) => r.id === focusedRoleId) ?? roles[0] ?? null;
  const focusedRecord = focusedRole
    ? (roleSettingsMap.get(focusedRole.id) ?? null)
    : null;
  const focusedExecutableItems = focusedRole
    ? getEnabledExecutableItems(focusedRole.id)
    : [];
  const focusedUnimplementedItems = focusedRole
    ? getEnabledUnimplementedItems(focusedRole.id)
    : [];
  const focusedSchedule = focusedRole
    ? getRoleScheduleOrDefault(focusedRole.id)
    : null;
  const focusedLinkage = useMemo(
    () =>
      focusedRecord && focusedSchedule
        ? analyzeScheduleLinkage(
            focusedRecord.values,
            focusedSchedule.enabledModules
          )
        : null,
    [focusedRecord, focusedSchedule]
  );

  const allSelected =
    roles.length > 0 && selectedRoleIds.length === roles.length;

  const toggleSelectRole = (id: string) => {
    setSelectedRoleIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    setSelectedRoleIds(allSelected ? [] : roles.map((r) => r.id));
  };

  const appendLiveEvent = (
    message: string,
    level: TaskLogEntry["level"] = "info",
    runId = "local"
  ) => {
    setLiveEvents((prev) =>
      [
        {
          id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          runId,
          level,
          message,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ].slice(0, 120)
    );
  };

  const handleToggleSetting = async (
    roleId: string,
    key: string,
    label: string,
    checked: boolean
  ) => {
    const expectedUpdatedAt = roleSettingsMap.get(roleId)?.updatedAt;
    if (!expectedUpdatedAt) {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.roleSettings(roleId),
      });
      setFeedback({
        tone: "warn",
        message: "角色配置版本尚未加载完成，请稍后重试。",
      });
      return;
    }
    try {
      await updateRoleSettingsMutation.mutateAsync({
        roleId,
        payload: {
          values: { [key]: checked } as Partial<RoleSettingValues>,
          expectedUpdatedAt,
        },
      });
      appendLiveEvent(
        `已保存服务端设置：${label} → ${checked ? "开启" : "关闭"}`,
        "info"
      );
    } catch (error) {
      if (parseSettingsConflicts(error).length > 0) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.roleSettings(roleId),
        });
        setFeedback({
          tone: "warn",
          message:
            "检测到角色配置已在其他窗口更新（409 冲突），已拦截本次修改并刷新最新配置，请核对后重试。",
        });
        return;
      }
      setFeedback({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "更新开关失败",
      });
    }
  };

  const handleResetAllOff = async (roleId: string, roleName: string) => {
    const expectedUpdatedAt = roleSettingsMap.get(roleId)?.updatedAt;
    if (!expectedUpdatedAt) {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.roleSettings(roleId),
      });
      setFeedback({
        tone: "warn",
        message: `「${roleName}」的配置版本尚未加载完成，请稍后重试。`,
      });
      return;
    }
    const defaults = createDefaultRoleSettingsValues();
    const switchDefaults: Record<string, boolean> = {};
    for (const item of SWITCH_ITEMS) {
      switchDefaults[item.key] = Boolean(defaults[item.key]);
    }
    try {
      await updateRoleSettingsMutation.mutateAsync({
        roleId,
        payload: {
          values: switchDefaults as Partial<RoleSettingValues>,
          expectedUpdatedAt,
        },
      });
      setFeedback({
        tone: "ok",
        message: `已将「${roleName}」的全部 ${SWITCH_ITEMS.length} 项任务开关持久化归零关闭。`,
      });
      appendLiveEvent(`已重置「${roleName}」全部任务开关为默认关闭`, "info");
    } catch (error) {
      if (parseSettingsConflicts(error).length > 0) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.roleSettings(roleId),
        });
        setFeedback({
          tone: "warn",
          message: `检测到「${roleName}」配置已在其他窗口更新（409 冲突），已拦截归零操作并同步最新配置，请核对后重试。`,
        });
        return;
      }
      setFeedback({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "归零关闭失败",
      });
    }
  };

  const handleTriggerRoles = async (targetRoleIds: string[]) => {
    if (targetRoleIds.length === 0) {
      setFeedback({ tone: "warn", message: "请先勾选至少一个角色。" });
      return;
    }

    setFeedback(null);
    let startedCount = 0;
    let lastStartedRunId: string | null = null;
    const errors: string[] = [];

    for (const roleId of targetRoleIds) {
      const role = roles.find((r) => r.id === roleId);
      if (!role) continue;
      const schedule = configByRoleId.get(roleId);
      const modules =
        schedule && schedule.enabledModules.length > 0
          ? schedule.enabledModules
          : (["daily-tasks"] as const);

      try {
        const run = await triggerRunMutation.mutateAsync({
          roleId,
          payload: { modules: [...modules] },
        });
        startedCount += 1;
        lastStartedRunId = run.id;
        appendLiveEvent(
          `已向后端调度器提交「${role.name}」执行任务（模块：${modules
            .map((m) => GAME_MODULE_SHORT_LABELS[m] ?? m)
            .join("、")}）`,
          "info",
          run.id
        );
      } catch (error) {
        const msg =
          error instanceof ApiClientError ? error.message : "提交执行失败";
        errors.push(`${role.name}：${msg}`);
        appendLiveEvent(`提交「${role.name}」失败：${msg}`, "error");
      }
    }

    if (lastStartedRunId) {
      setSelectedRunId(lastStartedRunId);
      setOpRunIdFilter(lastStartedRunId);
      setTab("runs");
      void runsControllerRef.current?.refresh();
      setOpLogsRefreshToken((n) => n + 1);
    }

    if (startedCount > 0 && errors.length === 0) {
      setFeedback({
        tone: "ok",
        message: `已启动 ${startedCount} 个角色的后端调度任务，可在下方实时查看运行日志。`,
      });
    } else if (startedCount > 0 && errors.length > 0) {
      setFeedback({
        tone: "warn",
        message: `成功启动 ${startedCount} 个角色；其余失败：${errors.join("；")}`,
      });
    } else if (errors.length > 0) {
      setFeedback({
        tone: "danger",
        message: errors.join("；"),
      });
    }
  };

  const handleStopRun = async (run: TaskRunSummary) => {
    setFeedback(null);
    try {
      const res = await stopRunMutation.mutateAsync(run.roleId);
      setFeedback({
        tone: res.stopped ? "ok" : "info",
        message: res.stopped
          ? `已请求停止角色「${run.roleName}」当前运行任务。`
          : `角色「${run.roleName}」当前已无正在执行的任务。`,
      });
    } catch (error) {
      setFeedback({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "停止任务失败",
      });
    }
  };

  const openBatchSettings = () => {
    if (selectedRoleIds.length === 0) {
      setFeedback({
        tone: "warn",
        message: "请先勾选要批量设置的角色（不会自动扩大到全部角色）。",
      });
      return;
    }
    if (selectedRoleIds.length > BATCH_SETTINGS_MAX_ROLES) {
      setFeedback({
        tone: "danger",
        message: `单批最多设置 ${BATCH_SETTINGS_MAX_ROLES} 个角色，当前已勾选 ${selectedRoleIds.length} 个。`,
      });
      return;
    }
    navigate(
      `/workspace/settings/batch?ids=${encodeURIComponent(selectedRoleIds.join(","))}&scope=selected`
    );
  };

  const handleSaveSchedule = async (
    roleId: string,
    payload: UpdateTaskScheduleRequest
  ) => {
    await updateConfigMutation.mutateAsync({ roleId, payload });
    setFeedback({
      tone: "ok",
      message: "定时排程已保存至后端调度器（上海时区）。",
    });
    setEditingConfig(null);
  };

  const handleQuickToggleSchedule = async (
    cfg: TaskScheduleConfig,
    enabled: boolean
  ) => {
    setFeedback(null);
    try {
      await updateConfigMutation.mutateAsync({
        roleId: cfg.roleId,
        payload: {
          enabled,
          cronExpression: cfg.cronExpression,
          enabledModules: cfg.enabledModules,
        },
      });
      setFeedback({
        tone: "ok",
        message: `已${enabled ? "启用" : "暂停"}「${cfg.roleName ?? cfg.roleId}」的定时排程。`,
      });
    } catch (error) {
      setFeedback({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "更新排程状态失败",
      });
    }
  };

  const handleSyncMissingModules = async (roleId: string) => {
    const rec = roleSettingsMap.get(roleId);
    if (!rec) return;
    const cfg = getRoleScheduleOrDefault(roleId);
    const linkage = analyzeScheduleLinkage(rec.values, cfg.enabledModules);
    if (linkage.missingModules.length === 0) return;
    setFeedback(null);
    try {
      await updateConfigMutation.mutateAsync({
        roleId,
        payload: {
          enabled: cfg.enabled,
          cronExpression: cfg.cronExpression,
          enabledModules: Array.from(
            new Set([...cfg.enabledModules, ...linkage.missingModules])
          ),
        },
      });
      setFeedback({
        tone: "ok",
        message: `已为「${cfg.roleName ?? roleId}」补齐调度模块：${linkage.missingModules
          .map((m) => GAME_MODULE_SHORT_LABELS[m])
          .join("、")}。`,
      });
    } catch (error) {
      setFeedback({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "补齐调度模块失败",
      });
    }
  };

  const roleNameById = useMemo(
    () => new Map(roles.map((r) => [r.id, `${r.name} (${r.server})`])),
    [roles]
  );

  const handleApplyTemplate = async (
    tpl: RoleTaskTemplate,
    includeSchedule: boolean
  ) => {
    if (applyingTemplate) return;
    const targetIds =
      selectedRoleIds.length > 0
        ? selectedRoleIds
        : focusedRole
          ? [focusedRole.id]
          : [];
    if (targetIds.length === 0) {
      const msg = "请先勾选至少一个角色再套用模板。";
      setFeedback({ tone: "warn", message: msg });
      throw new Error(msg);
    }

    setApplyingTemplate(true);
    setFeedback(null);
    setTemplateApplyState(null);
    try {
      const outcome = await executeTemplateApplyFlow({
        targetIds,
        roleNameById,
        values: tpl.values,
        includeSchedule,
        schedule: tpl.schedule,
        resolveScheduleEnabled: (id) => getRoleScheduleOrDefault(id).enabled,
        commitSettings: async (ids, nextValues) => {
          try {
            if (ids.length === 1) {
              const expectedUpdatedAt = roleSettingsMap.get(ids[0]!)?.updatedAt;
              if (!expectedUpdatedAt) {
                void queryClient.invalidateQueries({
                  queryKey: queryKeys.roleSettings(ids[0]!),
                });
                throw new Error(
                  "目标角色配置版本尚未加载完成，为避免静默覆盖已拦截套用，请稍后重试。"
                );
              }
              await updateRoleSettingsMutation.mutateAsync({
                roleId: ids[0]!,
                payload: { values: nextValues, expectedUpdatedAt },
              });
            } else {
              const expectedVersions = collectVersionMapFromLookup(
                ids,
                (id) => roleSettingsMap.get(id)?.updatedAt
              );
              if (!expectedVersions) {
                for (const id of ids) {
                  if (!roleSettingsMap.has(id)) {
                    void queryClient.invalidateQueries({
                      queryKey: queryKeys.roleSettings(id),
                    });
                  }
                }
                throw new Error(
                  "部分目标角色配置版本尚未加载完成，为避免静默覆盖已拦截套用，请稍后重试。"
                );
              }
              await batchRoleSettingsMutation.mutateAsync({
                roleIds: ids,
                payload: {
                  values: nextValues,
                  expectedUpdatedAt: expectedVersions,
                },
              });
            }
          } catch (err) {
            const conflicts = parseSettingsConflicts(err);
            if (conflicts.length > 0) {
              for (const id of ids) {
                void queryClient.invalidateQueries({
                  queryKey: queryKeys.roleSettings(id),
                });
              }
              throw new Error(
                `检测到 ${conflicts.length} 个角色配置已在其他窗口更新（409 冲突），已拦截模板写入并刷新最新配置，请确认后重试。`
              );
            }
            throw err;
          }
        },
        commitSchedule: async (id, payload) => {
          await updateConfigMutation.mutateAsync({ roleId: id, payload });
        },
        formatError: (err) =>
          err instanceof ApiClientError
            ? err.message
            : err instanceof Error
              ? err.message
              : "写入失败",
      });

      if (!outcome.settingsSucceeded) {
        setTemplateApplyState({ template: tpl, outcome, retrying: false });
        const errMsg = outcome.settingsError ?? "保存任务设置失败，已中止排程写入。";
        setFeedback({
          tone: "danger",
          message:
            includeSchedule && tpl.schedule
              ? `套用模板「${tpl.name}」失败：${errMsg}（已立即中止，0 个角色的排程被修改）。`
              : `套用模板「${tpl.name}」失败：${errMsg}`,
        });
        throw new Error(errMsg);
      }

      if (!outcome.scheduleAttempted) {
        setFeedback({
          tone: "ok",
          message: `已将模板「${tpl.name}」的任务设置持久化至 ${targetIds.length} 个角色。`,
        });
        return;
      }

      if (outcome.failedCount === 0 && outcome.skippedCount === 0) {
        setFeedback({
          tone: "ok",
          message: `已将模板「${tpl.name}」的任务设置及排程模块全部写入 ${outcome.succeededCount} 个角色。`,
        });
        return;
      }

      setTemplateApplyState({ template: tpl, outcome, retrying: false });
      setFeedback({
        tone: outcome.succeededCount > 0 ? "warn" : "danger",
        message: `模板「${tpl.name}」任务设置已保存，但排程未全部完成：成功 ${outcome.succeededCount}、失败 ${outcome.failedCount}、未执行 ${outcome.skippedCount}。`,
      });
    } finally {
      setApplyingTemplate(false);
    }
  };

  const handleRetryFailedSchedules = async () => {
    if (!templateApplyState || templateApplyState.retrying || applyingTemplate) {
      return;
    }
    const { template, outcome } = templateApplyState;
    if (!template.schedule) return;
    setTemplateApplyState((prev) => (prev ? { ...prev, retrying: true } : null));
    try {
      const nextOutcome = await retryFailedScheduleItems(outcome, {
        schedule: template.schedule,
        resolveScheduleEnabled: (id) => getRoleScheduleOrDefault(id).enabled,
        commitSchedule: async (id, payload) => {
          await updateConfigMutation.mutateAsync({ roleId: id, payload });
        },
        formatError: (err) =>
          err instanceof ApiClientError
            ? err.message
            : err instanceof Error
              ? err.message
              : "排程写入失败",
      });
      if (nextOutcome.failedCount === 0 && nextOutcome.skippedCount === 0) {
        setTemplateApplyState(null);
        setFeedback({
          tone: "ok",
          message: `失败排程已全部重试成功（共 ${nextOutcome.succeededCount} 个角色）。`,
        });
      } else {
        setTemplateApplyState({ template, outcome: nextOutcome, retrying: false });
        setFeedback({
          tone: nextOutcome.succeededCount > 0 ? "warn" : "danger",
          message: `重试完成：成功 ${nextOutcome.succeededCount}、失败 ${nextOutcome.failedCount}、未执行 ${nextOutcome.skippedCount}。`,
        });
      }
    } catch {
      setTemplateApplyState((prev) =>
        prev ? { ...prev, retrying: false } : null
      );
    }
  };

  const categoriesToDisplay = useMemo(() => {
    if (!focusedRecord) return [];
    const vals = focusedRecord.values as Record<string, unknown>;
    return TASK_CATEGORIES.filter((c) => c.id !== "all")
      .map((cat) => {
        const allCatSwitches = SWITCH_ITEMS.filter(
          (item) => item.category === cat.id
        );
        const executableCatSwitches = allCatSwitches.filter(
          (item) => getSettingSupportMeta(item.key).status === "supported"
        );
        const visibleSwitches = onlyEnabled
          ? allCatSwitches.filter((item) => Boolean(vals[item.key]))
          : allCatSwitches;
        return {
          cat,
          totalExecutable: executableCatSwitches.length,
          enabledExecutableCount: executableCatSwitches.filter((item) =>
            Boolean(vals[item.key])
          ).length,
          enabledUnimplementedCount: allCatSwitches.filter(
            (item) =>
              getSettingSupportMeta(item.key).status !== "supported" &&
              Boolean(vals[item.key])
          ).length,
          items: visibleSwitches,
        };
      })
      .filter((group) => !onlyEnabled || group.items.length > 0);
  }, [focusedRecord, onlyEnabled]);

  const totalEnabledAcrossSelected = selectedRoleIds.reduce(
    (sum, id) => sum + getEnabledExecutableItems(id).length,
    0
  );

  const roleScheduleRows = useMemo(() => {
    return roles.map((role) => {
      const existing = configByRoleId.get(role.id);
      return (
        existing ?? {
          roleId: role.id,
          roleName: role.name,
          enabled: role.autoTaskEnabled,
          cronExpression: "0 8 * * *",
          enabledModules: ["daily-tasks"] as TaskScheduleConfig["enabledModules"],
          updatedAt: role.createdAt,
        }
      );
    });
  }, [roles, configByRoleId]);

  const {
    filteredRuns,
    selectedRun,
    effectiveReceiptRunId: effectiveOpRunIdFilter,
  } = useMemo(
    () =>
      resolveSyncedRunSelection({
        runs,
        statusFilter: runStatusFilter,
        selectedRunId,
        receiptRunIdFilter: opRunIdFilter,
      }),
    [runs, runStatusFilter, selectedRunId, opRunIdFilter]
  );

  useEffect(() => {
    if (runsState.loading) return;
    if (filteredRuns.length === 0) {
      if (selectedRunId !== null) setSelectedRunId(null);
      if (opRunIdFilter) setOpRunIdFilter("");
      return;
    }
    const nextId =
      selectedRunId && filteredRuns.some((r) => r.id === selectedRunId)
        ? selectedRunId
        : filteredRuns[0]!.id;
    if (nextId !== selectedRunId) {
      setSelectedRunId(nextId);
    }
    if (opRunIdFilter && opRunIdFilter !== nextId) {
      setOpRunIdFilter(nextId);
    }
  }, [filteredRuns, runsState.loading, selectedRunId, opRunIdFilter]);

  useEffect(() => {
    void runLogsControllerRef.current?.setTarget(
      selectedRun?.id ?? null,
      selectedRun?.roleId ?? "",
      ""
    );
  }, [selectedRun?.id, selectedRun?.roleId]);

  const handleSelectRun = (run: TaskRunSummary) => {
    setSelectedRunId(run.id);
    setOpRunIdFilter((prev) => (prev ? run.id : ""));
  };

  const handleInspectRunReceipts = (run: TaskRunSummary) => {
    setSelectedRunId(run.id);
    setOpRunIdFilter(run.id);
  };

  const handleRunDateFilterChange = (nextDate: string) => {
    setRunDateFilter(nextDate);
    setSelectedRunId(null);
    setOpRunIdFilter("");
    void runsControllerRef.current?.setFilters({ date: nextDate });
  };

  const handleRunRoleFilterChange = (nextRole: string) => {
    setRunRoleFilter(nextRole);
    setSelectedRunId(null);
    setOpRunIdFilter("");
    void runsControllerRef.current?.setFilters({ roleId: nextRole });
  };

  const handleRunStatusFilterChange = (
    nextStatus: "all" | TaskRunSummary["status"]
  ) => {
    setRunStatusFilter(nextStatus);
    const nextFiltered =
      nextStatus === "all" ? runs : runs.filter((r) => r.status === nextStatus);
    const nextSelected =
      nextFiltered.find((r) => r.id === selectedRunId) ??
      nextFiltered[0] ??
      null;
    setSelectedRunId(nextSelected?.id ?? null);
    setOpRunIdFilter((prev) => (prev && nextSelected ? nextSelected.id : ""));
  };

  const hasActiveRunFilter =
    Boolean(runDateFilter) || runStatusFilter !== "all";
  const operationLogsRoleId = selectedRun
    ? selectedRun.roleId
    : !hasActiveRunFilter && !runsState.loading
      ? runRoleFilter || focusedRole?.id || ""
      : "";
  const wsBadge = WS_STATUS_LABEL[wsStatus];

  return (
    <div className="mx-auto max-w-[860px] space-y-4">
      <Alert tone="warn" title="实验阶段 · 实服未验收（生产 Cron 默认关闭）">
        后端已覆盖 {ROLE_TASK_SETTINGS_CATALOG.length - UNIMPLEMENTED_SETTING_COUNT}/{ROLE_TASK_SETTINGS_CATALOG.length} 项细粒设置、7 大调度模块与防顶号冷却门禁，但新增游戏协议目前仅通过离线测试，真实游戏服登录与业务响应尚未验收；生产环境 Cron 默认关闭，待实服验收后显式开启。
      </Alert>

      {feedback && <Alert tone={feedback.tone}>{feedback.message}</Alert>}

      {templateApplyState && (
        <Panel className="overflow-hidden border border-[var(--status-warn)]/45">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--status-warn-soft)]/35 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-[var(--ink-primary)]">
              <AlertTriangle className="h-4 w-4 text-[var(--status-warn)]" />
              <span>模板「{templateApplyState.template.name}」执行结果明细</span>
              <Badge tone="ok" className="tabular-nums">
                成功 {templateApplyState.outcome.succeededCount}
              </Badge>
              <Badge tone="danger" className="tabular-nums">
                失败 {templateApplyState.outcome.failedCount}
              </Badge>
              <Badge tone="neutral" className="tabular-nums">
                未执行 {templateApplyState.outcome.skippedCount}
              </Badge>
            </div>
            <div className="flex items-center gap-2">
              {templateApplyState.outcome.settingsSucceeded &&
                (templateApplyState.outcome.failedCount > 0 ||
                  templateApplyState.outcome.skippedCount > 0) && (
                  <Button
                    size="sm"
                    disabled={templateApplyState.retrying || applyingTemplate}
                    onClick={() => void handleRetryFailedSchedules()}
                  >
                    <RotateCcw
                      className={`h-3.5 w-3.5 ${templateApplyState.retrying ? "animate-spin" : ""}`}
                    />
                    仅重试失败项
                  </Button>
                )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setTemplateApplyState(null)}
              >
                关闭明细
              </Button>
            </div>
          </div>
          <div className="max-h-48 divide-y divide-[var(--border-subtle)] overflow-y-auto px-4 py-2 text-[12px]">
            {templateApplyState.outcome.scheduleResults.map((row) => (
              <div
                key={row.roleId}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <span className="font-medium text-[var(--ink-primary)]">
                  {row.roleName}
                </span>
                <div className="flex items-center gap-2">
                  {row.error && (
                    <span className="text-[11px] text-[var(--status-danger)]">
                      {row.error}
                    </span>
                  )}
                  <Badge
                    tone={
                      row.status === "succeeded"
                        ? "ok"
                        : row.status === "failed"
                          ? "danger"
                          : "neutral"
                    }
                  >
                    {row.status === "succeeded"
                      ? "排程已更新"
                      : row.status === "failed"
                        ? "排程失败"
                        : "未执行"}
                  </Badge>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {(configsQuery.isError || Boolean(runsState.error)) && (
        <Alert tone="danger" title="加载任务调度数据失败">
          {configsQuery.error instanceof ApiClientError
            ? configsQuery.error.message
            : runsState.error ?? "无法读取后端任务接口，请确认服务运行正常。"}
        </Alert>
      )}

      {/* Top Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="neutral" className="tabular-nums">
            共 {roles.length} 个角色
          </Badge>
          <Badge
            tone={totalEnabledAcrossSelected > 0 ? "accent" : "neutral"}
            className="tabular-nums"
          >
            已选可执行开关 {totalEnabledAcrossSelected} 项
          </Badge>
          <Badge tone={wsBadge.tone}>{wsBadge.label}</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void rolesQuery.refetch();
              void configsQuery.refetch();
              void runsControllerRef.current?.refresh();
              setOpLogsRefreshToken((n) => n + 1);
              settingsQueries.forEach((q) => void q.refetch());
            }}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${
                configsQuery.isFetching || runsState.loading
                  ? "animate-spin"
                  : ""
              }`}
            />
            刷新同步
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={roles.length === 0}
            onClick={() => setTemplateOpen(true)}
          >
            <Bookmark className="h-3.5 w-3.5" />
            模板管理
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={selectedRoleIds.length === 0}
            onClick={openBatchSettings}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            批量任务设置
            {selectedRoleIds.length > 0 ? ` (${selectedRoleIds.length})` : ""}
          </Button>
          <Button
            size="sm"
            disabled={triggerRunMutation.isPending || selectedRoleIds.length === 0}
            onClick={() => void handleTriggerRoles(selectedRoleIds)}
          >
            <Play className="h-3.5 w-3.5" />
            {triggerRunMutation.isPending ? "提交中..." : "立即执行已选"}
          </Button>
        </div>
      </div>

      {/* Role Selector & Live Settings Summary */}
      <Panel className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="text-[14px] font-semibold text-[var(--ink-primary)]">
              角色任务配置状态
            </span>
            <span className="text-[12px] text-[var(--ink-muted)]">
              点击角色切换下方详情
            </span>
          </div>
          {roles.length > 0 && (
            <label className="flex items-center gap-2 text-[12px] font-medium text-[var(--ink-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={toggleSelectAll}
                className="h-4 w-4 accent-[var(--accent-primary)]"
              />
              全选 ({selectedRoleIds.length}/{roles.length})
            </label>
          )}
        </div>

        {roles.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <div className="text-[14px] font-medium text-[var(--ink-primary)]">
              还没有绑定游戏角色
            </div>
            <p className="text-[12px] text-[var(--ink-secondary)]">
              请先前往角色管理添加角色，再进行任务设置与调度。
            </p>
            <Button size="sm" onClick={() => navigate("/workspace/tokens")}>
              前往角色管理
            </Button>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {roles.map((role) => {
              const enabledCount = getEnabledExecutableItems(role.id).length;
              const unimplementedCount = getEnabledUnimplementedItems(role.id).length;
              const rec = roleSettingsMap.get(role.id);
              const paused = rec ? isFutureIso(rec.pausedUntil) : false;
              const cooling = rec ? isFutureIso(rec.reconnectAfter) : false;
              const isFocused = focusedRole?.id === role.id;
              const schedule = getRoleScheduleOrDefault(role.id);
              const linkage = rec
                ? analyzeScheduleLinkage(rec.values, schedule.enabledModules)
                : null;

              return (
                <div
                  key={role.id}
                  onClick={() => setFocusedRoleId(role.id)}
                  className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors cursor-pointer ${
                    isFocused
                      ? "bg-[var(--accent-primary-soft)]/45"
                      : "hover:bg-[var(--surface-fill)]/55"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <input
                      type="checkbox"
                      aria-label={`勾选角色 ${role.name}`}
                      checked={selectedRoleIds.includes(role.id)}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => toggleSelectRole(role.id)}
                      className="h-4 w-4 shrink-0 accent-[var(--accent-primary)]"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[14px] font-semibold text-[var(--ink-primary)]">
                          {role.name}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                          {role.server}
                        </span>
                        {rec?.groupLabel && (
                          <Badge tone="neutral">{rec.groupLabel}</Badge>
                        )}
                        <Badge
                          tone={
                            schedule.enabled ? "ok" : "neutral"
                          }
                        >
                          {schedule.enabled ? "定时已开" : "定时已停"}
                        </Badge>
                        {linkage && linkage.missingModules.length > 0 && (
                          <Badge tone="warn">
                            缺 {linkage.missingModules.length} 个调度模块
                          </Badge>
                        )}
                        {paused && <Badge tone="warn">手动暂停中</Badge>}
                        {cooling && <Badge tone="danger">防顶号冷却中</Badge>}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] text-[var(--ink-secondary)] tabular-nums">
                        <span>
                          Cron：
                          <span className="font-mono">
                            {schedule.cronExpression}
                          </span>
                        </span>
                        <span>·</span>
                        <span>
                          可执行开关：{enabledCount}/{EXECUTABLE_SWITCH_ITEMS.length}
                        </span>
                        {unimplementedCount > 0 && (
                          <span className="text-[var(--status-warn)]">
                            （另含 {unimplementedCount} 项{UNIMPLEMENTED_TASK_BADGE}）
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div
                    className="flex items-center gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {linkage && linkage.missingModules.length > 0 && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={updateConfigMutation.isPending}
                        onClick={() => void handleSyncMissingModules(role.id)}
                      >
                        补齐模块
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        navigate(
                          `/workspace/settings/${encodeURIComponent(role.id)}`
                        )
                      }
                    >
                      <Settings className="h-3.5 w-3.5" />
                      任务设置
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={
                        triggerRunMutation.isPending || paused || cooling
                      }
                      onClick={() => void handleTriggerRoles([role.id])}
                    >
                      <Play className="h-3.5 w-3.5" />
                      执行
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      {/* Main Segmented Control */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs
          value={tab}
          onValueChange={(v) => setTab(v as TaskTab)}
          items={[
            {
              value: "overview",
              label: "已配任务清单",
              count: focusedExecutableItems.length,
            },
            {
              value: "schedules",
              label: "定时排程",
              count: roleScheduleRows.length,
            },
            {
              value: "runs",
              label: "执行记录与日志",
              count: runs.length,
            },
          ]}
        />

        {tab === "overview" && focusedRole && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setOnlyEnabled((v) => !v)}
              className="rounded-full bg-[var(--surface-fill)] px-3 py-1.5 text-[12px] font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--surface-fill-hover)] cursor-pointer"
            >
              {onlyEnabled ? "显示全部开关" : "仅看已开启项"}
            </button>
            {(focusedExecutableItems.length > 0 ||
              focusedUnimplementedItems.length > 0) && (
              <Button
                variant="ghost"
                size="sm"
                disabled={updateRoleSettingsMutation.isPending}
                onClick={() =>
                  void handleResetAllOff(focusedRole.id, focusedRole.name)
                }
              >
                全部关闭
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Tab 1: Synced Server Task Settings Overview */}
      {tab === "overview" && focusedRole && (
        <div className="space-y-3">
          {focusedLinkage && focusedLinkage.missingModules.length > 0 && (
            <Alert tone="warn" title="排程模块未覆盖已开启的任务设置">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  「{focusedRole.name}」已开启属于「
                  {focusedLinkage.missingModules
                    .map((m) => GAME_MODULE_SHORT_LABELS[m])
                    .join("、")}
                  」的开关，但当前定时排程未勾选对应模块。
                </span>
                <Button
                  size="sm"
                  disabled={updateConfigMutation.isPending}
                  onClick={() => void handleSyncMissingModules(focusedRole.id)}
                >
                  一键补齐模块
                </Button>
              </div>
            </Alert>
          )}

          {!focusedRecord ? (
            <Panel className="p-8 text-center text-[13px] text-[var(--ink-muted)]">
              正在读取「{focusedRole.name}」的服务端任务设置...
            </Panel>
          ) : categoriesToDisplay.length === 0 ? (
            <Panel className="p-8 text-center space-y-3">
              <div className="text-[15px] font-semibold text-[var(--ink-primary)]">
                「{focusedRole.name}」当前所有细项开关均为默认关闭
              </div>
              <p className="text-[13px] text-[var(--ink-secondary)]">
                共 {EXECUTABLE_SWITCH_ITEMS.length} 项可执行开关（另 {UNIMPLEMENTED_SETTING_COUNT} 项标注「{UNIMPLEMENTED_TASK_BADGE}」）；你可以前往任务设置按分类开启，或在「定时排程」中直接配置服务端 Cron 模块并执行。
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <Button
                  size="sm"
                  onClick={() =>
                    navigate(
                      `/workspace/settings/${encodeURIComponent(focusedRole.id)}`
                    )
                  }
                >
                  <Settings className="h-3.5 w-3.5" />
                  前往任务设置
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setOnlyEnabled(false)}
                >
                  就地展开全部开关
                </Button>
              </div>
            </Panel>
          ) : (
            categoriesToDisplay.map((group) => (
              <Panel key={group.cat.id} className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-fill)]/55 px-4 py-2.5">
                  <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
                    {group.cat.label}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Badge
                      tone={group.enabledExecutableCount > 0 ? "accent" : "neutral"}
                      className="tabular-nums"
                    >
                      可执行 {group.enabledExecutableCount} / {group.totalExecutable}
                    </Badge>
                    {group.enabledUnimplementedCount > 0 && (
                      <Badge tone="warn" className="tabular-nums">
                        含 {group.enabledUnimplementedCount} 项{UNIMPLEMENTED_TASK_BADGE}
                      </Badge>
                    )}
                  </div>
                </div>
                <div className="divide-y divide-[var(--border-subtle)]">
                  {group.items.map((item) => {
                    const vals = focusedRecord.values as Record<
                      string,
                      unknown
                    >;
                    const checked = Boolean(vals[item.key]);
                    const support = getSettingSupportMeta(item.key);
                    const isUnimplemented = support.status !== "supported";
                    const reqModule = getRequiredModuleForSetting(item.key);
                    const showModuleTag =
                      reqModule &&
                      reqModule !== "daily-tasks" &&
                      reqModule !== "global";
                    const moduleMissing =
                      showModuleTag &&
                      Boolean(focusedLinkage?.byModule[reqModule]?.missing);
                    return (
                      <div
                        key={item.key}
                        className="flex items-center justify-between gap-3 px-4 py-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[14px] font-medium text-[var(--ink-primary)]">
                            <span>{item.label}</span>
                            {isUnimplemented && (
                              <Badge tone="warn" title={support.reason}>
                                {UNIMPLEMENTED_TASK_BADGE}
                              </Badge>
                            )}
                            {showModuleTag && (
                              <Badge tone={moduleMissing ? "warn" : "neutral"}>
                                {MODULE_REQUIREMENT_LABELS[reqModule]}
                                {moduleMissing ? " · 未勾选" : ""}
                              </Badge>
                            )}
                          </div>
                          {(item.description || item.collapsibleGroup) && (
                            <div className="mt-0.5 text-[12px] text-[var(--ink-secondary)]">
                              {[
                                item.collapsibleGroup,
                                item.subGroup,
                                item.description,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </div>
                          )}
                          {!isUnimplemented && getSettingExecutionCondition(item.key) && (
                            <div className="mt-0.5 text-[12px] text-[var(--accent-primary)]">
                              {getSettingExecutionCondition(item.key)}
                            </div>
                          )}
                          {isUnimplemented && (
                            <div className="mt-0.5 text-[12px] text-[var(--status-warn)]">
                              {support.reason ?? UNIMPLEMENTED_TASK_HINT}
                            </div>
                          )}
                        </div>
                        <Switch
                          checked={checked}
                          onCheckedChange={(next) =>
                            void handleToggleSetting(
                              focusedRole.id,
                              item.key,
                              item.label,
                              next
                            )
                          }
                          label={item.label}
                        />
                      </div>
                    );
                  })}
                </div>
              </Panel>
            ))
          )}
        </div>
      )}

      {/* Tab 2: Server Cron Schedules */}
      {tab === "schedules" && (
        <Panel className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
            <div>
              <div className="text-[14px] font-semibold text-[var(--ink-primary)]">
                服务端 Cron 定时排程
              </div>
              <div className="text-[12px] text-[var(--ink-secondary)]">
                按上海时区（Asia/Shanghai）持久化调度，未配置的角色默认初始化为每日 08:00（停用）
              </div>
            </div>
            {focusedRole && (
              <Button
                size="sm"
                onClick={() => {
                  const existing = configByRoleId.get(focusedRole.id);
                  setEditingConfig(
                    existing ?? {
                      roleId: focusedRole.id,
                      roleName: focusedRole.name,
                      cronExpression: "0 8 * * *",
                      enabled: focusedRole.autoTaskEnabled,
                      enabledModules: ["daily-tasks"],
                      updatedAt: new Date().toISOString(),
                    }
                  );
                }}
              >
                <Clock className="h-3.5 w-3.5" />
                配置当前角色
              </Button>
            )}
          </div>

          {configsQuery.isPending ? (
            <div className="p-8 text-center text-[13px] text-[var(--ink-muted)]">
              正在加载排程配置...
            </div>
          ) : roleScheduleRows.length === 0 ? (
            <div className="p-8 text-center text-[13px] text-[var(--ink-secondary)]">
              请先添加游戏角色后再配置定时排程。
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {roleScheduleRows.map((cfg) => (
                <div
                  key={cfg.roleId}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[14px] font-semibold text-[var(--ink-primary)]">
                        {cfg.roleName ?? cfg.roleId}
                      </span>
                      <Badge tone={cfg.enabled ? "ok" : "neutral"}>
                        {cfg.enabled ? "已启用" : "已暂停"}
                      </Badge>
                    </div>
                    <div className="mt-0.5 font-mono text-[12px] text-[var(--ink-secondary)]">
                      {cfg.cronExpression} ·{" "}
                      {cfg.enabledModules
                        .map((m) => GAME_MODULE_SHORT_LABELS[m] ?? m)
                        .join(" / ") || "未选模块"}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={cfg.enabled}
                      disabled={updateConfigMutation.isPending}
                      onCheckedChange={(next) =>
                        void handleQuickToggleSchedule(cfg, next)
                      }
                      label={`切换 ${cfg.roleName ?? cfg.roleId} 定时排程`}
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setEditingConfig(cfg)}
                    >
                      编辑
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={triggerRunMutation.isPending}
                      onClick={() => void handleTriggerRoles([cfg.roleId])}
                    >
                      <Play className="h-3.5 w-3.5" />
                      运行
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}

      {/* Tab 3: Runs, Persisted Run Logs & Live WS Stream */}
      {tab === "runs" && (
        <div className="space-y-4">
          <Panel className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[14px] font-semibold text-[var(--ink-primary)]">
                  服务端调度运行记录
                </span>
                {runsState.pagination && (
                  <Badge tone="neutral" className="font-mono text-[10px] tabular-nums">
                    已载 {runs.length} / 共 {runsState.pagination.total} 条
                  </Badge>
                )}
                <Badge tone={wsBadge.tone}>{wsBadge.label}</Badge>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  aria-label="按开始时间上海日期筛选运行记录"
                  value={runDateFilter}
                  max={todayShanghai}
                  onChange={(e) => handleRunDateFilterChange(e.target.value)}
                  className="h-8 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-fill)] px-2 font-mono text-[11px] text-[var(--ink-primary)]"
                />
                {runDateFilter ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => handleRunDateFilterChange("")}
                  >
                    全部日期
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => handleRunDateFilterChange(todayShanghai)}
                  >
                    仅今天
                  </Button>
                )}
                <select
                  aria-label="按状态筛选运行记录"
                  value={runStatusFilter}
                  onChange={(e) =>
                    handleRunStatusFilterChange(
                      e.target.value as "all" | TaskRunSummary["status"]
                    )
                  }
                  className="h-8 rounded-full border border-transparent bg-[var(--surface-fill)] px-3 text-[12px] text-[var(--ink-primary)]"
                >
                  <option value="all">全部状态</option>
                  <option value="running">执行中</option>
                  <option value="succeeded">成功</option>
                  <option value="failed">失败</option>
                  <option value="cancelled">已取消</option>
                </select>
                <select
                  aria-label="按角色筛选运行记录"
                  value={runRoleFilter}
                  onChange={(e) => handleRunRoleFilterChange(e.target.value)}
                  className="h-8 rounded-full border border-transparent bg-[var(--surface-fill)] px-3 text-[12px] text-[var(--ink-primary)]"
                >
                  <option value="">全部角色</option>
                  {roles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name} ({role.server})
                    </option>
                  ))}
                </select>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="刷新调度记录"
                  disabled={runsState.loading}
                  onClick={() => void runsControllerRef.current?.refresh()}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${runsState.loading ? "animate-spin" : ""}`}
                  />
                </Button>
              </div>
            </div>

            {runsState.error && (
              <div className="border-b border-[var(--border-subtle)] px-4 py-2.5">
                <Alert tone="danger">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>{runsState.error}</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => void runsControllerRef.current?.refresh()}
                    >
                      重试
                    </Button>
                  </div>
                </Alert>
              </div>
            )}

            {runsState.loading ? (
              <div className="p-6 text-center text-[13px] text-[var(--ink-muted)]">
                正在加载运行记录...
              </div>
            ) : filteredRuns.length === 0 ? (
              <div className="p-6 text-center text-[13px] text-[var(--ink-secondary)]">
                {runs.length === 0
                  ? "当前筛选条件下暂无服务端调度记录（仅查站内历史，不触发任务）。"
                  : runsState.pagination?.hasMore
                    ? `当前已加载页（${runs.length} / ${runsState.pagination.total} 条）中暂无「${
                        runStatusFilter !== "all"
                          ? RUN_STATUS_META[runStatusFilter].label
                          : "匹配"
                      }」状态的调度记录；状态筛选仅作用于已加载页，请点击下方「加载更多记录」继续查找。`
                    : "当前状态筛选条件下暂无匹配的调度记录。"}
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border-subtle)]">
                {filteredRuns.map((run) => {
                  const meta = RUN_STATUS_META[run.status];
                  const isSelected = selectedRun?.id === run.id;
                  return (
                    <div
                      key={run.id}
                      onClick={() => handleSelectRun(run)}
                      className={`flex flex-wrap items-center justify-between gap-2 px-4 py-3 transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-[var(--accent-primary-soft)]/45"
                          : "hover:bg-[var(--surface-fill)]/50"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                          <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
                            {run.roleName}
                          </span>
                          <Badge tone="neutral">
                            {run.trigger === "schedule" ? "定时" : "手动"}
                          </Badge>
                          <span className="truncate text-[13px] text-[var(--ink-secondary)]">
                            {run.summary}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                          开始：{formatShanghaiDateTime(run.startedAt)}
                          {run.finishedAt
                            ? ` · 结束：${formatShanghaiDateTime(run.finishedAt)}`
                            : ""}
                        </div>
                      </div>
                      <div
                        className="flex items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => handleInspectRunReceipts(run)}
                        >
                          查看回执
                        </Button>
                        {(run.status === "queued" ||
                          run.status === "running") && (
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={stopRunMutation.isPending}
                            onClick={() => void handleStopRun(run)}
                          >
                            <Square className="h-3 w-3" />
                            停止
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {runsState.pagination && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-fill)]/35 px-4 py-2 text-[11px]">
                <span className="font-mono text-[var(--ink-muted)] tabular-nums">
                  列表按开始时间筛日 · 第 {runsState.pagination.page} 页 · 已载{" "}
                  {runs.length} / {runsState.pagination.total} 条
                </span>
                {runsState.pagination.hasMore ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={runsState.loadingMore}
                    onClick={() => void runsControllerRef.current?.loadMore()}
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${runsState.loadingMore ? "animate-spin" : ""}`}
                    />
                    {runsState.loadingMore ? "加载中..." : "加载更多记录"}
                  </Button>
                ) : (
                  <span className="text-[var(--ink-muted)]">已加载全部匹配记录</span>
                )}
              </div>
            )}
          </Panel>

          {/* Selected Run Persisted Logs (Explicit Pagination & Cross-Midnight Date Filter) */}
          <Panel className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <FileText className="h-4 w-4 text-[var(--accent-primary)]" />
                <span className="text-[14px] font-semibold text-[var(--ink-primary)]">
                  运行明细日志
                  {selectedRun ? ` · ${selectedRun.roleName}` : ""}
                </span>
                {runLogsState.pagination && selectedRun && (
                  <Badge tone="neutral" className="font-mono text-[10px] tabular-nums">
                    已载 {runLogsState.pagedItems.length} / 共{" "}
                    {runLogsState.pagination.total} 条
                    {runLogsState.liveItems.length > 0
                      ? ` · 实时 +${runLogsState.liveItems.length}`
                      : ""}
                  </Badge>
                )}
              </div>
              {selectedRun && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="date"
                    aria-label="按行时间上海日期筛选明细日志"
                    value={runLogsState.date}
                    max={todayShanghai}
                    onChange={(e) =>
                      void runLogsControllerRef.current?.setDate(e.target.value)
                    }
                    className="h-8 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-fill)] px-2 font-mono text-[11px] text-[var(--ink-primary)]"
                  />
                  {runLogsState.date && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        void runLogsControllerRef.current?.clearDate()
                      }
                    >
                      不限日期完整明细
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={runLogsState.loading}
                    onClick={() => void runLogsControllerRef.current?.refresh()}
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${runLogsState.loading ? "animate-spin" : ""}`}
                    />
                    刷新日志
                  </Button>
                </div>
              )}
            </div>

            {runLogsState.error && selectedRun && (
              <div className="border-b border-[var(--border-subtle)] px-4 py-2.5">
                <Alert tone="danger">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>{runLogsState.error}</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => void runLogsControllerRef.current?.refresh()}
                    >
                      重试
                    </Button>
                  </div>
                </Alert>
              </div>
            )}

            <div className="max-h-64 overflow-y-auto divide-y divide-[var(--border-subtle)] font-mono text-[12px]">
              {!selectedRun ? (
                <div className="p-5 text-center text-[var(--ink-muted)]">
                  {runs.length > 0 && filteredRuns.length === 0
                    ? "当前状态筛选在已加载页暂无匹配运行，已隐藏旧运行明细。"
                    : "点击上方任意一条调度记录以查看持久化运行日志"}
                </div>
              ) : runLogsState.loading ? (
                <div className="p-5 text-center text-[var(--ink-muted)]">
                  正在读取运行日志...
                </div>
              ) : runLogsState.items.length === 0 ? (
                <div className="p-5 text-center text-[var(--ink-muted)]">
                  {runLogsState.error
                    ? "当前分页参数或响应异常，已清空旧明细，请点击上方「重试」或「刷新日志」重新加载。"
                    : runLogsState.date
                      ? `上海日期 ${runLogsState.date} 下暂无该次运行明细（跨日批次可点击右上角「不限日期完整明细」）。`
                      : "该次运行暂无日志条目"}
                </div>
              ) : (
                <>
                  {runLogsState.pagedItems.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-start justify-between gap-3 px-4 py-2"
                    >
                      <div className="flex min-w-0 items-start gap-2">
                        <Badge tone={LOG_LEVEL_TONE[entry.level]}>
                          {entry.level.toUpperCase()}
                        </Badge>
                        <span className="break-all text-[var(--ink-primary)]">
                          {entry.message}
                        </span>
                      </div>
                      <span className="shrink-0 text-[11px] text-[var(--ink-muted)] tabular-nums">
                        {formatShanghaiDateTime(entry.createdAt)}
                      </span>
                    </div>
                  ))}
                  {runLogsState.liveItems.length > 0 && (
                    <>
                      {runLogsState.pagination?.hasMore && (
                        <div className="bg-[var(--surface-fill)]/55 px-4 py-1.5 text-[11px] text-[var(--ink-secondary)]">
                          实时推送（尚未落入当前已加载页 · {runLogsState.liveItems.length} 条）
                        </div>
                      )}
                      {runLogsState.liveItems.map((entry) => (
                        <div
                          key={entry.id}
                          className="flex items-start justify-between gap-3 bg-[var(--accent-primary-soft)]/20 px-4 py-2"
                        >
                          <div className="flex min-w-0 items-start gap-2">
                            <Badge tone={LOG_LEVEL_TONE[entry.level]}>
                              {entry.level.toUpperCase()}
                            </Badge>
                            <Badge tone="accent" className="text-[10px]">
                              实时
                            </Badge>
                            <span className="break-all text-[var(--ink-primary)]">
                              {entry.message}
                            </span>
                          </div>
                          <span className="shrink-0 text-[11px] text-[var(--ink-muted)] tabular-nums">
                            {formatShanghaiDateTime(entry.createdAt)}
                          </span>
                        </div>
                      ))}
                    </>
                  )}
                </>
              )}
            </div>

            {selectedRun && runLogsState.pagination && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-fill)]/35 px-4 py-2 text-[11px]">
                <span className="font-mono text-[var(--ink-muted)] tabular-nums">
                  明细按行时间筛日 · 第 {runLogsState.pagination.page} 页 · 已载{" "}
                  {runLogsState.pagedItems.length} / {runLogsState.pagination.total} 条
                  {runLogsState.liveItems.length > 0
                    ? `（含 ${runLogsState.liveItems.length} 条实时）`
                    : ""}
                </span>
                {runLogsState.pagination.hasMore ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={runLogsState.loadingMore}
                    onClick={() => void runLogsControllerRef.current?.loadMore()}
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${runLogsState.loadingMore ? "animate-spin" : ""}`}
                    />
                    {runLogsState.loadingMore ? "加载中..." : "加载更多明细"}
                  </Button>
                ) : (
                  <span className="text-[var(--ink-muted)]">已加载全部匹配明细</span>
                )}
              </div>
            )}
          </Panel>

          {/* Operation Receipts Linked by Role / Run */}
          {operationLogsRoleId ? (
            <OperationLogsSection
              roleId={operationLogsRoleId}
              runIdFilter={effectiveOpRunIdFilter}
              onClearExternalFilter={() => setOpRunIdFilter("")}
              refreshToken={opLogsRefreshToken}
              title={`操作回执与奖励/消耗${
                selectedRun ? ` · ${selectedRun.roleName}` : ""
              }`}
            />
          ) : (
            !runsState.loading &&
            hasActiveRunFilter && (
              <Panel className="p-5 text-center text-[12px] text-[var(--ink-muted)]">
                当前运行筛选条件下暂无匹配运行，已隐藏旧运行回执；请切换日期、清空状态筛选或加载更多记录后再查看。
              </Panel>
            )
          )}

          {/* Live WebSocket Event Stream */}
          <Panel className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
              <span className="text-[14px] font-semibold text-[var(--ink-primary)]">
                WebSocket 实时推送流
              </span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setLiveEvents([])}
              >
                <Pause className="h-3.5 w-3.5" />
                清空
              </Button>
            </div>
            <div className="max-h-52 overflow-y-auto divide-y divide-[var(--border-subtle)] font-mono text-[12px]">
              {liveEvents.length === 0 ? (
                <div className="p-5 text-center text-[var(--ink-muted)]">
                  等待实时事件推送（任务状态、逐条日志与防顶号冷却通知将自动显示在此）
                </div>
              ) : (
                liveEvents.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-start justify-between gap-3 px-4 py-2"
                  >
                    <div className="flex min-w-0 items-start gap-2">
                      <Badge tone={LOG_LEVEL_TONE[entry.level]}>
                        {entry.level.toUpperCase()}
                      </Badge>
                      <span className="break-all text-[var(--ink-primary)]">
                        {entry.message}
                      </span>
                    </div>
                    <span className="shrink-0 text-[11px] text-[var(--ink-muted)] tabular-nums">
                      {new Date(entry.createdAt).toLocaleTimeString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </Panel>
        </div>
      )}

      {editingConfig && (
        <ScheduleEditorDialog
          open={Boolean(editingConfig)}
          onOpenChange={(open) => {
            if (!open) setEditingConfig(null);
          }}
          config={editingConfig}
          roleSettings={roleSettingsMap.get(editingConfig.roleId)?.values ?? null}
          submitting={updateConfigMutation.isPending}
          onSave={handleSaveSchedule}
        />
      )}

      <TemplateManagerDialog
        open={templateOpen}
        onOpenChange={setTemplateOpen}
        sourceLabel={focusedRole ? `${focusedRole.name} (${focusedRole.server})` : "当前角色"}
        targetDescription={
          selectedRoleIds.length > 0
            ? `已勾选的 ${selectedRoleIds.length} 个角色`
            : focusedRole?.name ?? "当前角色"
        }
        currentValues={focusedRecord?.values ?? null}
        currentSchedule={
          focusedSchedule
            ? {
                cronExpression: focusedSchedule.cronExpression,
                enabledModules: focusedSchedule.enabledModules,
              }
            : null
        }
        applying={
          applyingTemplate ||
          updateRoleSettingsMutation.isPending ||
          batchRoleSettingsMutation.isPending ||
          updateConfigMutation.isPending
        }
        onApplyTemplate={handleApplyTemplate}
      />
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  Flame,
  Gem,
  HelpCircle,
  Home,
  LayoutGrid,
  Link2,
  Network,
  RotateCcw,
  Search,
  Settings,
  Share2,
  ShieldAlert,
  Smartphone,
  Tag,
  Users,
} from "lucide-react";
import type {
  RoleSettingValues,
  RoleSummary,
  TaskScheduleConfig,
  UpdateRoleSettingsRequest,
  UpdateTaskScheduleRequest,
} from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { Panel } from "@/components/ui/Panel";
import { Switch } from "@/components/ui/Switch";
import { ApiClientError } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import { useRolesQuery } from "@/features/tokens/api";
import {
  fetchBatchSettingsPreview,
  parseSettingsConflicts,
  useBatchSettingsPreviewMutation,
  useBatchUpdateRoleSettingsMutation,
  useRoleSettingsQuery,
  useUpdateRoleSettingsMutation,
  type BatchRoleSettingsPayload,
  type RoleSettingsResponse,
  type SettingsConflictItem,
  type SettingsPreviewResponse,
  type VersionedUpdateRoleSettingsRequest,
} from "@/features/role-settings/api";
import { DailyTaskStatusCard } from "@/features/role-settings/components/DailyTaskStatusCard";
import {
  BATCH_SETTINGS_MAX_ROLES,
  collectVersionMapFromLookup,
  createBatchPreviewRequestSnapshot,
  diffStagedAgainstPreviewSnapshot,
  executeTemplateApplyFlow,
  hasCompleteVersionLock,
  mergeConflictVersions,
  mergeUpdatedVersions,
  removeCommittedPatchKeys,
  resolveBatchTargetIds,
  retryFailedScheduleItems,
  type BatchPreviewRequestSnapshot,
  type TemplateApplyOutcome,
} from "@/features/role-settings/batchApply";
import {
  createDefaultRoleSettingsValues,
  itemBelongsToCategory,
  ROLE_TASK_SETTINGS_CATALOG,
  TASK_CATEGORIES,
  type RoleTaskSettingsValues,
  type SettingItemDef,
  type TaskCategoryId,
} from "@/features/role-settings/catalog";
import {
  getUnmetParentDependency,
} from "@/features/role-settings/dependencies";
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
import { ShareSettingsDialog } from "@/features/role-settings/components/ShareSettingsDialog";
import {
  useTaskConfigsQuery,
  useUpdateTaskConfigMutation,
} from "@/features/task-control/api";
import {
  GAME_MODULE_SHORT_LABELS,
  ScheduleEditorDialog,
} from "@/features/task-control/components/ScheduleEditorDialog";
import { TemplateManagerDialog } from "@/features/task-control/components/TemplateManagerDialog";
import {
  pickValidRoleSettingValues,
  type RoleTaskTemplate,
} from "@/features/task-control/templates";

const EMPTY_ROLES: RoleSummary[] = [];

interface BatchPreviewSnapshot extends BatchPreviewRequestSnapshot {
  preview: SettingsPreviewResponse;
}

const CATEGORY_ICONS: Record<TaskCategoryId, typeof LayoutGrid> = {
  all: LayoutGrid,
  login: Smartphone,
  lineup: Users,
  club: Network,
  daily: CalendarDays,
  event: Clock,
  living: Home,
  dungeon: Flame,
  treasure: Gem,
  other: Settings,
};

function isValidCategory(val: string | null): val is TaskCategoryId {
  return TASK_CATEGORIES.some((c) => c.id === val);
}

function formatRemaining(targetIso: string | null, nowMs: number): string | null {
  if (!targetIso) return null;
  const diff = new Date(targetIso).getTime() - nowMs;
  if (diff <= 0) return null;
  const totalSec = Math.ceil(diff / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins} 分 ${String(secs).padStart(2, "0")} 秒`;
}

const SETTING_LABEL_MAP = new Map<string, string>([
  ...ROLE_TASK_SETTINGS_CATALOG.map((item) => [item.key, item.label] as const),
  ["groupLabel", "角色分组"],
  ["pausedUntil", "临时暂停上号"],
]);

type SettingsPatchInput = Omit<UpdateRoleSettingsRequest, "expectedUpdatedAt"> & {
  expectedUpdatedAt?: string | Record<string, string>;
};

function formatSettingDisplayValue(
  key: string,
  val: boolean | string | number | undefined
): string {
  if (val === undefined) return "—";
  if (typeof val === "boolean") return val ? "开启" : "关闭";
  const def = ROLE_TASK_SETTINGS_CATALOG.find((item) => item.key === key);
  if (def?.type === "select" && def.options) {
    const matched = def.options.find((opt) => opt.value === String(val));
    if (matched) return matched.label;
  }
  return def?.unit ? `${val} ${def.unit}` : String(val);
}

function formatErrorText(error: unknown, fallback = "请求失败，请重试。"): string {
  if (error instanceof ApiClientError) return error.message;
  if (error instanceof Error && error.message.trim()) return error.message;
  return fallback;
}

export function RoleSettingsPage() {
  const { roleId = "" } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const rolesQuery = useRolesQuery();
  const sectionHeadRef = useRef<HTMLDivElement | null>(null);

  const isBatchMode = roleId === "batch";
  const rawBatchIds = useMemo(() => {
    const raw = searchParams.get("ids") ?? "";
    return raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }, [searchParams]);
  const batchScopeSource = searchParams.get("scope") ?? "selected";

  const roles = rolesQuery.data?.items ?? EMPTY_ROLES;
  const roleById = useMemo(() => new Map(roles.map((r) => [r.id, r])), [roles]);
  const roleNameById = useMemo(
    () => new Map(roles.map((r) => [r.id, `${r.name} (${r.server})`])),
    [roles]
  );

  // P0-02: Strictly resolve explicit batch targets; never silently fall back to all roles.
  const batchResolution = useMemo(
    () => resolveBatchTargetIds(rawBatchIds, roles, BATCH_SETTINGS_MAX_ROLES),
    [rawBatchIds, roles]
  );
  const batchTargetIds = batchResolution.targetIds;
  const batchTargetRoles = useMemo(
    () =>
      batchTargetIds
        .map((id) => roleById.get(id))
        .filter((r): r is NonNullable<typeof r> => Boolean(r)),
    [batchTargetIds, roleById]
  );

  const role = useMemo(
    () => (isBatchMode ? null : roleById.get(roleId) ?? null),
    [isBatchMode, roleById, roleId]
  );

  const batchBlockedReason = useMemo(() => {
    if (!isBatchMode) return null;
    if (rolesQuery.isPending) return null;
    if (batchTargetIds.length === 0) {
      return rawBatchIds.length > 0
        ? "所选角色均不存在或已被删除，无法执行批量保存。请返回角色管理重新选择。"
        : "未指定批量操作的目标角色，已禁止保存。请返回角色管理先选择目标角色。";
    }
    if (batchResolution.exceedsLimit) {
      return `单批最多更新 ${batchResolution.limit} 个角色，当前传入 ${batchTargetIds.length} 个，已禁止提交。请返回缩小范围。`;
    }
    return null;
  }, [
    isBatchMode,
    rolesQuery.isPending,
    batchTargetIds.length,
    rawBatchIds.length,
    batchResolution.exceedsLimit,
    batchResolution.limit,
  ]);

  // Preview the first valid batch target's settings (never falls back to unrelated roles)
  const sourceRoleId = isBatchMode
    ? (batchTargetIds[0] ?? null)
    : roleId || null;

  const settingsQuery = useRoleSettingsQuery(sourceRoleId, Boolean(sourceRoleId));
  const taskConfigsQuery = useTaskConfigsQuery();
  const updateSingleMutation = useUpdateRoleSettingsMutation();
  const updateBatchMutation = useBatchUpdateRoleSettingsMutation();
  const batchPreviewMutation = useBatchSettingsPreviewMutation();
  const updateTaskConfigMutation = useUpdateTaskConfigMutation();

  const urlCat = searchParams.get("cat");
  const category: TaskCategoryId = isValidCategory(urlCat) ? urlCat : "all";
  const [availabilityFilter, setAvailabilityFilter] = useState<
    "all" | "supported" | "enabled" | "unimplemented"
  >("all");
  const [query, setQuery] = useState("");
  const [openHelpKey, setOpenHelpKey] = useState<string | null>(null);
  const [batchTargetsExpanded, setBatchTargetsExpanded] = useState(false);

  const [values, setValues] = useState<RoleTaskSettingsValues>(
    createDefaultRoleSettingsValues
  );
  const [pausedUntil, setPausedUntil] = useState<string | null>(null);
  const [reconnectAfter, setReconnectAfter] = useState<string | null>(null);
  const [groupLabelInput, setGroupLabelInput] = useState("");
  const [pauseMinutes, setPauseMinutes] = useState("100");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(
    {}
  );
  const [shareOpen, setShareOpen] = useState(false);
  const [shareResetEpoch, setShareResetEpoch] = useState(0);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [scheduleEditorOpen, setScheduleEditorOpen] = useState(false);

  // Concurrency control for per-setting rapid toggles & BE-09 optimistic locking
  const pendingKeySeqRef = useRef<Map<string, number>>(new Map());
  const globalSeqRef = useRef(0);
  const singleExpectedUpdatedAtRef = useRef<string | undefined>(undefined);
  const batchBaselineVersionsRef = useRef<Record<string, string> | null>(null);
  const [batchVersionsStatus, setBatchVersionsStatus] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [batchVersionsEpoch, setBatchVersionsEpoch] = useState(0);
  const [pendingKeys, setPendingKeys] = useState<Record<string, boolean>>({});
  const [bulkBusy, setBulkBusy] = useState(false);

  // BE-10: Batch staged edits & server diff preview snapshot (up to 100 roles in 1 request)
  const previewSeqRef = useRef(0);
  const [stagedBatchValues, setStagedBatchValues] = useState<
    Record<string, boolean | string | number>
  >({});
  const [batchPreviewSnapshot, setBatchPreviewSnapshot] =
    useState<BatchPreviewSnapshot | null>(null);
  const [batchPreviewOpen, setBatchPreviewOpen] = useState(false);

  // BE-09: Settings optimistic lock conflict state (409 CONFLICT)
  const [conflictState, setConflictState] = useState<{
    conflicts: SettingsConflictItem[];
    pendingPatch: SettingsPatchInput;
    targetRoleIds: string[];
    isBatch: boolean;
    successMessage?: string;
    templateRetry?: {
      template: RoleTaskTemplate;
      includeSchedule: boolean;
    };
    fromShareImport?: boolean;
    retrying: boolean;
  } | null>(null);

  // P0-01: Track template apply outcome & retry failed schedule items
  const [templateApplyState, setTemplateApplyState] = useState<{
    template: RoleTaskTemplate;
    outcome: TemplateApplyOutcome;
    retrying: boolean;
  } | null>(null);

  const [notice, setNotice] = useState<{
    tone: "ok" | "warn" | "danger" | "info";
    message: string;
  } | null>(null);

  const currentSchedule: TaskScheduleConfig | null = useMemo(() => {
    if (isBatchMode || !role) return null;
    const found = taskConfigsQuery.data?.items.find((c) => c.roleId === role.id);
    if (found) return found;
    return {
      roleId: role.id,
      roleName: role.name,
      enabled: role.autoTaskEnabled,
      cronExpression: "0 8 * * *",
      enabledModules: ["daily-tasks"],
      updatedAt: role.createdAt,
    };
  }, [isBatchMode, role, taskConfigsQuery.data]);

  const scheduleLinkage = useMemo(
    () =>
      analyzeScheduleLinkage(
        values,
        currentSchedule?.enabledModules ?? ["daily-tasks"]
      ),
    [values, currentSchedule]
  );

  const executableSwitchStats = useMemo(() => {
    let total = 0;
    let enabled = 0;
    for (const item of ROLE_TASK_SETTINGS_CATALOG) {
      if (item.type !== "switch") continue;
      if (getSettingSupportMeta(item.key).status !== "supported") continue;
      total += 1;
      if (Boolean(values[item.key] ?? item.defaultValue)) enabled += 1;
    }
    return { total, enabled };
  }, [values]);

  // Highlight keys known to diverge across batch targets from latest server preview
  const batchDivergentKeys = useMemo(() => {
    if (!isBatchMode || !batchPreviewSnapshot) return new Set<string>();
    const divergent = new Set<string>();
    for (const [key, diff] of Object.entries(
      batchPreviewSnapshot.preview.keyDiffs
    )) {
      if (diff.changedCount > 0 && diff.sameCount > 0) {
        divergent.add(key);
      }
    }
    return divergent;
  }, [isBatchMode, batchPreviewSnapshot]);

  const batchPreviewDrift = useMemo(() => {
    if (!batchPreviewSnapshot) return null;
    return diffStagedAgainstPreviewSnapshot(
      stagedBatchValues,
      batchPreviewSnapshot.patch
    );
  }, [stagedBatchValues, batchPreviewSnapshot]);

  const batchTargetIdsKey = batchTargetIds.join(",");
  useEffect(() => {
    previewSeqRef.current += 1;
    setBatchPreviewSnapshot(null);
    setBatchPreviewOpen(false);
    batchBaselineVersionsRef.current = null;
  }, [batchTargetIdsKey]);

  // P1-04: Capture baseline optimistic-lock versions for all batch targets on entry / reload
  // so pause, resume, group, and template apply in batch mode always carry complete expectedUpdatedAt.
  useEffect(() => {
    if (!isBatchMode || batchBlockedReason || batchTargetIds.length === 0) {
      batchBaselineVersionsRef.current = null;
      setBatchVersionsStatus("idle");
      return;
    }

    if (batchVersionsEpoch === 0) {
      const cached = collectVersionMapFromLookup(
        batchTargetIds,
        (id) =>
          queryClient.getQueryData<RoleSettingsResponse>(
            queryKeys.roleSettings(id)
          )?.updatedAt
      );
      if (cached) {
        batchBaselineVersionsRef.current = cached;
        setBatchVersionsStatus("ready");
        return;
      }
    }

    const controller = new AbortController();
    setBatchVersionsStatus("loading");
    void fetchBatchSettingsPreview(
      batchTargetIds,
      { "other.claimMail": false },
      controller.signal
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        if (hasCompleteVersionLock(batchTargetIds, res.versions)) {
          batchBaselineVersionsRef.current = res.versions;
          setBatchVersionsStatus("ready");
        } else {
          batchBaselineVersionsRef.current = null;
          setBatchVersionsStatus("error");
        }
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        batchBaselineVersionsRef.current = null;
        setBatchVersionsStatus("error");
      });

    return () => {
      controller.abort();
    };
  }, [
    isBatchMode,
    batchBlockedReason,
    batchTargetIds,
    batchTargetIdsKey,
    batchVersionsEpoch,
    queryClient,
  ]);

  // Sync server snapshot into local state while preserving in-flight per-key edits
  useEffect(() => {
    const data = settingsQuery.data;
    if (!data) return;
    if (!isBatchMode) {
      singleExpectedUpdatedAtRef.current = data.updatedAt;
    }
    setValues((prev) => {
      const next: RoleTaskSettingsValues = {
        ...createDefaultRoleSettingsValues(),
        ...data.values,
      };
      for (const key of pendingKeySeqRef.current.keys()) {
        if (key in prev) {
          next[key] = prev[key]!;
        }
      }
      if (isBatchMode) {
        for (const [key, val] of Object.entries(stagedBatchValues)) {
          next[key] = val;
        }
      }
      return next;
    });
    setPausedUntil(data.pausedUntil);
    setReconnectAfter(data.reconnectAfter);
    setGroupLabelInput(data.groupLabel ?? "");
  }, [settingsQuery.data, isBatchMode, stagedBatchValues]);

  useEffect(() => {
    if (!pausedUntil && !reconnectAfter) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [pausedUntil, reconnectAfter]);

  const handleSelectCategory = (nextCat: TaskCategoryId) => {
    const nextParams = new URLSearchParams(searchParams);
    if (nextCat === "all") {
      nextParams.delete("cat");
    } else {
      nextParams.set("cat", nextCat);
    }
    setSearchParams(nextParams, { replace: true });
    if (nextCat !== "all") {
      setQuery("");
    }
    window.requestAnimationFrame(() => {
      sectionHeadRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  };

  /**
   * P0-01 + BE-09: Never swallow errors! Passes expectedUpdatedAt for optimistic lock
   * and surfaces structured 409 conflicts for user-guided reload or overwrite.
   */
  const commitPatch = async (
    patch: SettingsPatchInput,
    successMessage?: string,
    explicitBatchRoleIds?: string[],
    options?: { fromShareImport?: boolean }
  ): Promise<
    { ok: true } | { ok: false; error: string; conflict?: boolean }
  > => {
    setNotice(null);
    const effectiveBatchIds = explicitBatchRoleIds ?? batchTargetIds;

    if (isBatchMode) {
      if (batchBlockedReason) {
        setNotice({ tone: "danger", message: batchBlockedReason });
        return { ok: false, error: batchBlockedReason };
      }
      if (effectiveBatchIds.length === 0) {
        const msg = "没有可批量更新的目标角色。";
        setNotice({ tone: "danger", message: msg });
        return { ok: false, error: msg };
      }
      if (effectiveBatchIds.length > BATCH_SETTINGS_MAX_ROLES) {
        const msg = `单批最多更新 ${BATCH_SETTINGS_MAX_ROLES} 个角色，当前为 ${effectiveBatchIds.length} 个。`;
        setNotice({ tone: "danger", message: msg });
        return { ok: false, error: msg };
      }
    } else if (!roleId) {
      const msg = "未找到目标角色。";
      setNotice({ tone: "danger", message: msg });
      return { ok: false, error: msg };
    }

    let resolvedPatchForConflict: SettingsPatchInput = patch;

    try {
      if (isBatchMode) {
        const candidateVersions =
          typeof patch.expectedUpdatedAt === "object"
            ? patch.expectedUpdatedAt
            : batchBaselineVersionsRef.current ?? undefined;
        if (!hasCompleteVersionLock(effectiveBatchIds, candidateVersions)) {
          const msg =
            "尚未获取全部目标角色的配置版本锁，为避免覆盖其他窗口的修改已拦截本次写入，请稍候或刷新后重试。";
          setNotice({ tone: "warn", message: msg });
          return { ok: false, error: msg };
        }
        const batchPayload: BatchRoleSettingsPayload = {
          ...(patch.values !== undefined ? { values: patch.values } : {}),
          ...(patch.pausedUntil !== undefined
            ? { pausedUntil: patch.pausedUntil }
            : {}),
          ...(patch.groupLabel !== undefined
            ? { groupLabel: patch.groupLabel }
            : {}),
          expectedUpdatedAt: candidateVersions,
        };
        resolvedPatchForConflict = batchPayload;
        const res = await updateBatchMutation.mutateAsync({
          roleIds: effectiveBatchIds,
          payload: batchPayload,
        });
        batchBaselineVersionsRef.current = mergeUpdatedVersions(
          batchBaselineVersionsRef.current,
          res.items
        );
        const firstUpdated = res.items.find((item) => item.roleId === sourceRoleId);
        if (firstUpdated) {
          setPausedUntil(firstUpdated.pausedUntil);
          setReconnectAfter(firstUpdated.reconnectAfter);
          setGroupLabelInput(firstUpdated.groupLabel ?? "");
        }
      } else {
        const expectedUpdatedAt =
          typeof patch.expectedUpdatedAt === "string"
            ? patch.expectedUpdatedAt
            : singleExpectedUpdatedAtRef.current;
        if (!expectedUpdatedAt) {
          const msg =
            "尚未获取当前角色的配置版本锁，请等待设置加载完成或刷新页面后重试。";
          setNotice({ tone: "warn", message: msg });
          return { ok: false, error: msg };
        }
        const singlePayload: VersionedUpdateRoleSettingsRequest = {
          ...(patch.values !== undefined ? { values: patch.values } : {}),
          ...(patch.pausedUntil !== undefined
            ? { pausedUntil: patch.pausedUntil }
            : {}),
          ...(patch.groupLabel !== undefined
            ? { groupLabel: patch.groupLabel }
            : {}),
          expectedUpdatedAt,
        };
        resolvedPatchForConflict = singlePayload;
        const updated = await updateSingleMutation.mutateAsync({
          roleId,
          payload: singlePayload,
        });
        singleExpectedUpdatedAtRef.current = updated.updatedAt;
        setPausedUntil(updated.pausedUntil);
        setReconnectAfter(updated.reconnectAfter);
        setGroupLabelInput(updated.groupLabel ?? "");
      }
      if (successMessage) {
        setNotice({ tone: "ok", message: successMessage });
      }
      return { ok: true };
    } catch (error) {
      const conflicts = parseSettingsConflicts(error);
      if (conflicts.length > 0) {
        setConflictState({
          conflicts,
          pendingPatch: resolvedPatchForConflict,
          targetRoleIds: isBatchMode ? [...effectiveBatchIds] : [roleId],
          isBatch: isBatchMode,
          successMessage,
          fromShareImport: options?.fromShareImport,
          retrying: false,
        });
        const msg = "检测到配置版本冲突（已在其他标签页或设备修改），请在弹窗中选择合并或覆盖。";
        setNotice({ tone: "warn", message: msg });
        return { ok: false, error: msg, conflict: true };
      }
      const msg = formatErrorText(error, "保存角色设置失败，请重试。");
      setNotice({ tone: "danger", message: msg });
      void settingsQuery.refetch();
      return { ok: false, error: msg };
    }
  };

  const stagedBatchCount = Object.keys(stagedBatchValues).length;

  const handleOpenBatchPreview = async () => {
    if (!isBatchMode || batchBlockedReason || stagedBatchCount === 0 || bulkBusy) {
      return;
    }
    const requestSnapshot = createBatchPreviewRequestSnapshot(
      batchTargetIds,
      stagedBatchValues
    );
    if (
      requestSnapshot.roleIds.length === 0 ||
      Object.keys(requestSnapshot.patch).length === 0
    ) {
      return;
    }
    const reqSeq = ++previewSeqRef.current;
    setNotice(null);
    try {
      const preview = await batchPreviewMutation.mutateAsync({
        roleIds: requestSnapshot.roleIds,
        patch: requestSnapshot.patch,
      });
      if (previewSeqRef.current !== reqSeq) {
        return;
      }
      setBatchPreviewSnapshot({
        ...requestSnapshot,
        preview,
      });
      setBatchPreviewOpen(true);
    } catch (error) {
      if (previewSeqRef.current !== reqSeq) {
        return;
      }
      setNotice({
        tone: "danger",
        message: formatErrorText(error, "获取批量差异预览失败，请稍后重试。"),
      });
    }
  };

  const handleCommitBatchStaged = async (snapshot: BatchPreviewSnapshot) => {
    const patchKeyCount = Object.keys(snapshot.patch).length;
    if (!isBatchMode || patchKeyCount === 0 || bulkBusy) return;
    if (!hasCompleteVersionLock(snapshot.roleIds, snapshot.preview.versions)) {
      setBatchPreviewOpen(false);
      setNotice({
        tone: "danger",
        message: "缺少完整的目标角色版本锁，已拦截本次批量写入。请重新预览差异后再提交。",
      });
      return;
    }
    setBulkBusy(true);
    try {
      const res = await commitPatch(
        {
          values: snapshot.patch,
          expectedUpdatedAt: snapshot.preview.versions,
        },
        `已成功将 ${patchKeyCount} 项设置写入 ${snapshot.roleIds.length} 个角色。`,
        snapshot.roleIds
      );
      if (res.ok) {
        setStagedBatchValues((prev) =>
          removeCommittedPatchKeys(prev, snapshot.patch)
        );
        setBatchPreviewSnapshot(null);
        setBatchPreviewOpen(false);
        void settingsQuery.refetch();
      } else {
        setBatchPreviewOpen(false);
      }
    } finally {
      setBulkBusy(false);
    }
  };

  const handleDiscardBatchStaged = () => {
    previewSeqRef.current += 1;
    setStagedBatchValues({});
    setBatchPreviewSnapshot(null);
    setBatchPreviewOpen(false);
    if (settingsQuery.data) {
      setValues({
        ...createDefaultRoleSettingsValues(),
        ...settingsQuery.data.values,
      });
    }
  };

  const handleResolveConflictReload = () => {
    if (!conflictState) return;
    if (!conflictState.isBatch && conflictState.conflicts[0]) {
      const latest = conflictState.conflicts[0].latest;
      singleExpectedUpdatedAtRef.current = latest.updatedAt;
      setValues({
        ...createDefaultRoleSettingsValues(),
        ...latest.values,
      });
      setPausedUntil(latest.pausedUntil);
      setReconnectAfter(latest.reconnectAfter);
      setGroupLabelInput(latest.groupLabel ?? "");
    } else if (conflictState.isBatch) {
      setBatchVersionsEpoch((n) => n + 1);
    }
    setConflictState(null);
    setBatchPreviewSnapshot(null);
    void settingsQuery.refetch();
    setNotice({
      tone: "info",
      message: "已同步服务端最新配置，请核对后再修改。",
    });
  };

  const handleResolveConflictOverwrite = async () => {
    if (!conflictState || conflictState.retrying) return;
    setConflictState((prev) => (prev ? { ...prev, retrying: true } : null));
    try {
      const {
        pendingPatch,
        targetRoleIds,
        isBatch: conflictIsBatch,
        conflicts,
        successMessage,
        templateRetry,
        fromShareImport,
      } = conflictState;
      let nextExpected: string | Record<string, string> | undefined;
      if (conflictIsBatch) {
        const merged = mergeConflictVersions(
          targetRoleIds,
          typeof pendingPatch.expectedUpdatedAt === "object"
            ? pendingPatch.expectedUpdatedAt
            : batchBaselineVersionsRef.current ?? undefined,
          conflicts
        );
        if (!merged) {
          setConflictState(null);
          setBatchVersionsEpoch((n) => n + 1);
          setNotice({
            tone: "warn",
            message: "缺少完整的最新版本锁，已重新拉取版本，请核对后再提交。",
          });
          return;
        }
        nextExpected = merged;
      } else {
        const latestUpdatedAt = conflicts[0]?.latest.updatedAt;
        if (!latestUpdatedAt) {
          setConflictState(null);
          void settingsQuery.refetch();
          return;
        }
        nextExpected = latestUpdatedAt;
      }

      setConflictState(null);

      if (templateRetry) {
        if (conflictIsBatch && typeof nextExpected === "object") {
          batchBaselineVersionsRef.current = nextExpected;
        } else if (!conflictIsBatch && typeof nextExpected === "string") {
          singleExpectedUpdatedAtRef.current = nextExpected;
        }
        try {
          await handleApplyTemplate(
            templateRetry.template,
            templateRetry.includeSchedule
          );
        } catch {
          // handleApplyTemplate already updates notice and templateApplyState
        }
        return;
      }

      const nextPatch: SettingsPatchInput = {
        ...pendingPatch,
        expectedUpdatedAt: nextExpected,
      };
      const successMsg =
        successMessage ?? "已按当前修改覆盖并保存到服务端。";
      const res = await commitPatch(
        nextPatch,
        successMsg,
        conflictIsBatch ? targetRoleIds : undefined,
        { fromShareImport }
      );
      if (res.ok) {
        if (conflictIsBatch && pendingPatch.values) {
          setStagedBatchValues((prev) =>
            removeCommittedPatchKeys(prev, pendingPatch.values!)
          );
          setBatchPreviewSnapshot(null);
        }
        if (fromShareImport) {
          setShareOpen(false);
          setShareResetEpoch((n) => n + 1);
        }
      }
    } catch {
      setConflictState((prev) => (prev ? { ...prev, retrying: false } : null));
    }
  };

  const updateValue = async (key: string, nextVal: boolean | string | number) => {
    if (isBatchMode && batchBlockedReason) {
      setNotice({ tone: "danger", message: batchBlockedReason });
      return;
    }

    const def = ROLE_TASK_SETTINGS_CATALOG.find((item) => item.key === key);
    if (def?.type === "select" && def.options) {
      if (!def.options.some((opt) => opt.value === String(nextVal))) {
        setNotice({ tone: "danger", message: `「${def.label}」所选参数无效。` });
        return;
      }
    }
    if (def?.type === "number") {
      const num = Number(nextVal);
      const min = def.min ?? 0;
      const max = def.max ?? 999;
      if (!Number.isFinite(num) || num < min || num > max) {
        setNotice({
          tone: "danger",
          message: `「${def.label}」必须在 ${min} 至 ${max} 之间。`,
        });
        return;
      }
    }

    // BE-10: In batch mode, stage edits locally so user can inspect server diff preview across up to 100 roles before committing
    if (isBatchMode) {
      setValues((prev) => ({ ...prev, [key]: nextVal }));
      setStagedBatchValues((prev) => ({ ...prev, [key]: nextVal }));
      return;
    }

    const previousVal = values[key] ?? def?.defaultValue;
    const seq = ++globalSeqRef.current;
    pendingKeySeqRef.current.set(key, seq);
    setPendingKeys((prev) => ({ ...prev, [key]: true }));
    setValues((prev) => ({ ...prev, [key]: nextVal }));

    const result = await commitPatch({
      values: { [key]: nextVal } as Partial<RoleSettingValues>,
    });

    const latestSeq = pendingKeySeqRef.current.get(key);
    if (latestSeq === seq) {
      pendingKeySeqRef.current.delete(key);
      setPendingKeys((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      if (!result.ok && previousVal !== undefined) {
        setValues((prev) => ({ ...prev, [key]: previousVal }));
      }
    }
  };

  const handlePause = async () => {
    if (bulkBusy) return;
    const parsed = Number(pauseMinutes.trim());
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1440) {
      setNotice({
        tone: "danger",
        message: "暂停时长必须是 1 至 1440 之间的整数（分钟）。",
      });
      return;
    }
    const prevPaused = pausedUntil;
    const until = new Date(Date.now() + parsed * 60_000).toISOString();
    setPausedUntil(until);
    setNowMs(Date.now());
    setBulkBusy(true);
    try {
      const res = await commitPatch(
        { pausedUntil: until },
        `已保存暂停上号 ${parsed} 分钟，服务端调度与手动执行将在倒计时结束后恢复。`
      );
      if (!res.ok) setPausedUntil(prevPaused);
    } finally {
      setBulkBusy(false);
    }
  };

  const handleResume = async () => {
    if (bulkBusy) return;
    const prevPaused = pausedUntil;
    setPausedUntil(null);
    setBulkBusy(true);
    try {
      const res = await commitPatch(
        { pausedUntil: null },
        "已解除手动暂停上号限制。"
      );
      if (!res.ok) setPausedUntil(prevPaused);
    } finally {
      setBulkBusy(false);
    }
  };

  const handleSaveGroup = async () => {
    if (bulkBusy) return;
    const trimmed = groupLabelInput.trim();
    if (trimmed.length > 48) {
      setNotice({ tone: "danger", message: "分组标签最多 48 个字符。" });
      return;
    }
    setBulkBusy(true);
    try {
      await commitPatch(
        { groupLabel: trimmed ? trimmed : null },
        trimmed ? `已保存角色分组「${trimmed}」。` : "已清空角色分组标签。"
      );
    } finally {
      setBulkBusy(false);
    }
  };

  const handleSaveScheduleConfig = async (
    targetRoleId: string,
    payload: UpdateTaskScheduleRequest
  ) => {
    await updateTaskConfigMutation.mutateAsync({ roleId: targetRoleId, payload });
    setNotice({
      tone: "ok",
      message: "定时排程与调度模块已更新至服务端（上海时区）。",
    });
  };

  const handleEnableMissingModules = async () => {
    if (!currentSchedule || scheduleLinkage.missingModules.length === 0) return;
    setNotice(null);
    const nextModules = Array.from(
      new Set([...currentSchedule.enabledModules, ...scheduleLinkage.missingModules])
    );
    try {
      await updateTaskConfigMutation.mutateAsync({
        roleId: currentSchedule.roleId,
        payload: {
          enabled: currentSchedule.enabled,
          cronExpression: currentSchedule.cronExpression,
          enabledModules: nextModules,
        },
      });
      setNotice({
        tone: "ok",
        message: `已补齐调度模块：${scheduleLinkage.missingModules
          .map((m) => GAME_MODULE_SHORT_LABELS[m])
          .join("、")}。`,
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message: formatErrorText(error, "补齐调度模块失败"),
      });
    }
  };

  const handleApplyTemplate = async (
    tpl: RoleTaskTemplate,
    includeSchedule: boolean
  ) => {
    if (bulkBusy) return;
    if (isBatchMode && batchBlockedReason) {
      throw new Error(batchBlockedReason);
    }

    const targetIds = isBatchMode ? batchTargetIds : roleId ? [roleId] : [];
    if (targetIds.length === 0) {
      throw new Error("没有可套用模板的目标角色。");
    }

    const expectedSingleVersion = singleExpectedUpdatedAtRef.current;
    const expectedBatchVersions = batchBaselineVersionsRef.current;
    if (isBatchMode) {
      if (!hasCompleteVersionLock(targetIds, expectedBatchVersions ?? undefined)) {
        throw new Error(
          "尚未获取全部目标角色的配置版本锁，为避免静默覆盖已拦截套用模板，请稍候或刷新后重试。"
        );
      }
    } else if (!expectedSingleVersion) {
      throw new Error(
        "尚未获取当前角色的配置版本锁，请等待配置加载完成后再套用模板。"
      );
    }

    setBulkBusy(true);
    setNotice(null);
    setTemplateApplyState(null);
    const prevValues = values;
    let capturedConflicts: SettingsConflictItem[] = [];

    try {
      const outcome = await executeTemplateApplyFlow({
        targetIds,
        roleNameById,
        values: tpl.values,
        includeSchedule,
        schedule: tpl.schedule,
        resolveScheduleEnabled: (tid) => {
          const existing = taskConfigsQuery.data?.items.find(
            (c) => c.roleId === tid
          );
          const targetRole = roleById.get(tid);
          return existing?.enabled ?? targetRole?.autoTaskEnabled ?? false;
        },
        commitSettings: async (ids, nextValues) => {
          try {
            if (isBatchMode) {
              const res = await updateBatchMutation.mutateAsync({
                roleIds: ids,
                payload: {
                  values: nextValues,
                  expectedUpdatedAt: expectedBatchVersions!,
                },
              });
              batchBaselineVersionsRef.current = mergeUpdatedVersions(
                batchBaselineVersionsRef.current,
                res.items
              );
            } else {
              const updated = await updateSingleMutation.mutateAsync({
                roleId: ids[0]!,
                payload: {
                  values: nextValues,
                  expectedUpdatedAt: expectedSingleVersion!,
                },
              });
              singleExpectedUpdatedAtRef.current = updated.updatedAt;
            }
          } catch (err) {
            const parsedConflicts = parseSettingsConflicts(err);
            if (parsedConflicts.length > 0) {
              capturedConflicts = parsedConflicts;
            }
            throw err;
          }
        },
        commitSchedule: async (tid, payload) => {
          await updateTaskConfigMutation.mutateAsync({ roleId: tid, payload });
        },
        formatError: (err) => formatErrorText(err, "写入失败"),
      });

      if (!outcome.settingsSucceeded) {
        setValues(prevValues);
        if (capturedConflicts.length > 0) {
          setTemplateOpen(false);
          setConflictState({
            conflicts: capturedConflicts,
            pendingPatch: {
              values: tpl.values,
              expectedUpdatedAt: isBatchMode
                ? expectedBatchVersions!
                : expectedSingleVersion!,
            },
            targetRoleIds: [...targetIds],
            isBatch: isBatchMode,
            templateRetry: {
              template: tpl,
              includeSchedule,
            },
            retrying: false,
          });
          setNotice({
            tone: "warn",
            message:
              includeSchedule && tpl.schedule
                ? `套用模板「${tpl.name}」时检测到配置版本冲突（0 个角色的排程被修改），请在弹窗中选择同步或覆盖。`
                : `套用模板「${tpl.name}」时检测到配置版本冲突，请在弹窗中选择同步或覆盖。`,
          });
          return;
        }
        void settingsQuery.refetch();
        setTemplateApplyState({
          template: tpl,
          outcome,
          retrying: false,
        });
        const errMsg = outcome.settingsError ?? "保存任务设置失败，已中止排程写入。";
        setNotice({
          tone: "danger",
          message:
            includeSchedule && tpl.schedule
              ? `套用模板「${tpl.name}」失败：${errMsg}（已立即中止，0 个角色的排程被修改）。`
              : `套用模板「${tpl.name}」失败：${errMsg}`,
        });
        throw new Error(errMsg);
      }

      // Settings succeeded; update local UI values from confirmed patch
      setValues({
        ...createDefaultRoleSettingsValues(),
        ...prevValues,
        ...tpl.values,
      });

      if (!outcome.scheduleAttempted) {
        setNotice({
          tone: "ok",
          message: `已将模板「${tpl.name}」的任务设置持久化至 ${targetIds.length} 个角色。`,
        });
        return;
      }

      // Schedule updates ran
      if (outcome.failedCount === 0 && outcome.skippedCount === 0) {
        setTemplateApplyState(null);
        setNotice({
          tone: "ok",
          message: `已将模板「${tpl.name}」的任务设置及排程模块全部写入 ${outcome.succeededCount} 个角色。`,
        });
        return;
      }

      // Partial or total schedule failure -> never report full success
      setTemplateApplyState({
        template: tpl,
        outcome,
        retrying: false,
      });
      setNotice({
        tone: outcome.succeededCount > 0 ? "warn" : "danger",
        message: `模板「${tpl.name}」的任务设置已保存，但排程更新未全部完成：成功 ${outcome.succeededCount} 个、失败 ${outcome.failedCount} 个、未执行 ${outcome.skippedCount} 个。请查看下方明细并仅重试失败项。`,
      });
    } finally {
      setBulkBusy(false);
    }
  };

  const handleRetryFailedSchedules = async () => {
    if (!templateApplyState || templateApplyState.retrying || bulkBusy) return;
    const { template, outcome } = templateApplyState;
    if (!template.schedule) return;

    setTemplateApplyState((prev) => (prev ? { ...prev, retrying: true } : null));
    setNotice(null);
    try {
      const nextOutcome = await retryFailedScheduleItems(outcome, {
        schedule: template.schedule,
        resolveScheduleEnabled: (tid) => {
          const existing = taskConfigsQuery.data?.items.find(
            (c) => c.roleId === tid
          );
          const targetRole = roleById.get(tid);
          return existing?.enabled ?? targetRole?.autoTaskEnabled ?? false;
        },
        commitSchedule: async (tid, payload) => {
          await updateTaskConfigMutation.mutateAsync({ roleId: tid, payload });
        },
        formatError: (err) => formatErrorText(err, "排程写入失败"),
      });

      if (nextOutcome.failedCount === 0 && nextOutcome.skippedCount === 0) {
        setTemplateApplyState(null);
        setNotice({
          tone: "ok",
          message: `失败排程已全部重试成功（共 ${nextOutcome.succeededCount} 个角色均已同步）。`,
        });
      } else {
        setTemplateApplyState({
          template,
          outcome: nextOutcome,
          retrying: false,
        });
        setNotice({
          tone: nextOutcome.succeededCount > 0 ? "warn" : "danger",
          message: `重试完成：成功 ${nextOutcome.succeededCount} 个、仍有失败 ${nextOutcome.failedCount} 个、未执行 ${nextOutcome.skippedCount} 个。`,
        });
      }
    } catch (error) {
      setTemplateApplyState((prev) =>
        prev ? { ...prev, retrying: false } : null
      );
      setNotice({
        tone: "danger",
        message: formatErrorText(error, "重试失败排程时发生异常。"),
      });
    }
  };

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ROLE_TASK_SETTINGS_CATALOG.filter((item) => {
      if (!itemBelongsToCategory(item, category)) return false;
      const support = getSettingSupportMeta(item.key);
      if (availabilityFilter === "supported" && support.status !== "supported") {
        return false;
      }
      if (
        availabilityFilter === "unimplemented" &&
        support.status === "supported"
      ) {
        return false;
      }
      if (availabilityFilter === "enabled") {
        const val = values[item.key] ?? item.defaultValue;
        const active = item.type === "switch" ? Boolean(val) : val !== item.defaultValue;
        if (!active) return false;
      }
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.key.toLowerCase().includes(q) ||
        (item.lineupLabel?.toLowerCase().includes(q) ?? false) ||
        (item.description?.toLowerCase().includes(q) ?? false) ||
        (item.collapsibleGroup?.toLowerCase().includes(q) ?? false) ||
        (item.subGroup?.toLowerCase().includes(q) ?? false) ||
        (support.status !== "supported" && UNIMPLEMENTED_TASK_BADGE.includes(q))
      );
    });
  }, [category, availabilityFilter, query, values]);

  const renderedBlocks = useMemo(() => {
    const blocks: Array<
      | { kind: "single"; item: SettingItemDef }
      | { kind: "group"; title: string; items: SettingItemDef[] }
    > = [];
    const groupMap = new Map<
      string,
      { kind: "group"; title: string; items: SettingItemDef[] }
    >();

    for (const item of filteredItems) {
      if (category !== "lineup" && item.collapsibleGroup) {
        let block = groupMap.get(item.collapsibleGroup);
        if (!block) {
          block = { kind: "group", title: item.collapsibleGroup, items: [] };
          groupMap.set(item.collapsibleGroup, block);
          blocks.push(block);
        }
        block.items.push(item);
      } else {
        blocks.push({ kind: "single", item });
      }
    }
    return blocks;
  }, [filteredItems, category]);

  const remainingText = formatRemaining(pausedUntil, nowMs);
  const reconnectRemaining = formatRemaining(reconnectAfter, nowMs);
  const showPauseCard =
    (category === "all" || category === "login") &&
    (!query.trim() || "临时暂停上号倒计时不顶号分组".includes(query.trim()));

  const activeCategoryMeta =
    TASK_CATEGORIES.find((c) => c.id === category) ?? TASK_CATEGORIES[0]!;
  const displayedSettingCount = filteredItems.length;

  const roleDisplayName = isBatchMode
    ? `批量设置（${batchTargetIds.length} 个角色）`
    : role
      ? `${role.name} · ${role.server}`
      : "角色任务设置";

  const isSaving =
    bulkBusy ||
    updateSingleMutation.isPending ||
    updateBatchMutation.isPending ||
    Object.keys(pendingKeys).length > 0;
  const controlsDisabled =
    Boolean(batchBlockedReason) || bulkBusy || batchPreviewMutation.isPending;

  const renderControl = (item: SettingItemDef) => {
    const current = values[item.key] ?? item.defaultValue;
    const itemBusy = Boolean(pendingKeys[item.key]);
    if (item.type === "switch") {
      return (
        <Switch
          checked={Boolean(current)}
          disabled={controlsDisabled}
          onCheckedChange={(checked) => void updateValue(item.key, checked)}
          label={item.label}
        />
      );
    }
    if (item.type === "select" && item.options) {
      return (
        <select
          aria-label={item.label}
          value={String(current)}
          disabled={controlsDisabled || itemBusy}
          onChange={(e) => void updateValue(item.key, e.target.value)}
          className="h-9 min-w-[128px] rounded-[10px] border border-transparent bg-[var(--surface-fill)] px-3 text-[13px] font-medium text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:bg-[var(--surface-panel)] focus:outline-none disabled:opacity-50"
        >
          {item.options
            .filter((opt) => !opt.disabled || String(current) === opt.value)
            .map((opt) => (
              <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                {opt.label}
              </option>
            ))}
        </select>
      );
    }
    return (
      <div className="flex items-center gap-1.5">
        <Input
          type="number"
          min={item.min ?? 0}
          max={item.max ?? 999}
          aria-label={item.label}
          disabled={controlsDisabled || itemBusy}
          value={Number(current)}
          onChange={(e) => void updateValue(item.key, Number(e.target.value) || 0)}
          className="h-9 w-20 text-center font-mono text-[13px]"
        />
        {item.unit && (
          <span className="text-[12px] text-[var(--ink-secondary)]">
            {item.unit}
          </span>
        )}
      </div>
    );
  };

  const renderDependencyHint = (item: SettingItemDef) => {
    const currentVal = values[item.key] ?? item.defaultValue;
    const isChildActive =
      item.type === "switch" ? Boolean(currentVal) : currentVal !== item.defaultValue;
    if (!isChildActive) return null;
    const dep = getUnmetParentDependency(item.key, values);
    if (!dep) return null;
    return (
      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--status-warn)]">
        <span>前置总开关「{dep.parentLabel}」当前未开启，本项不会生效。</span>
        <button
          type="button"
          disabled={controlsDisabled}
          onClick={() => void updateValue(dep.parentKey, true)}
          className="font-semibold text-[var(--accent-primary)] hover:underline disabled:opacity-50 cursor-pointer"
        >
          一键开启「{dep.parentLabel}」
        </button>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-[780px] space-y-4">
      {/* Top Breadcrumb Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/workspace/tokens"
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-fill)] px-3 py-1.5 text-[13px] font-medium text-[var(--ink-primary)] no-underline transition-colors hover:bg-[var(--surface-fill-hover)]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>返回角色管理</span>
          </Link>
          <Link
            to="/workspace/task-control"
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-primary-soft)] px-3 py-1.5 text-[13px] font-medium text-[var(--accent-primary)] no-underline transition-colors hover:opacity-85"
          >
            <span>前往任务调度</span>
          </Link>
        </div>
        <div className="flex items-center gap-2">
          {isSaving && <Badge tone="neutral">同步保存中...</Badge>}
          <Badge tone={batchBlockedReason ? "danger" : "accent"}>
            {roleDisplayName}
          </Badge>
        </div>
      </div>

      {/* P0-02: Strict Batch Target Scope Inspector */}
      {isBatchMode && (
        batchBlockedReason ? (
          <Alert tone="danger" title="批量目标范围无效 · 已禁止保存">
            <div className="space-y-2">
              <p>{batchBlockedReason}</p>
              <div>
                <Button size="sm" variant="secondary" asChild>
                  <Link to="/workspace/tokens" className="no-underline">
                    返回角色管理重新选择
                  </Link>
                </Button>
              </div>
            </div>
          </Alert>
        ) : (
          <Panel className="p-4 space-y-2.5 border border-[var(--accent-primary)]/30">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <Badge tone="accent" className="tabular-nums">
                  批量模式 · 目标 {batchTargetIds.length} / {BATCH_SETTINGS_MAX_ROLES} 个角色
                </Badge>
                <span className="text-[12px] text-[var(--ink-secondary)]">
                  来源：
                  {batchScopeSource === "filtered"
                    ? "当前筛选结果"
                    : batchScopeSource === "all"
                      ? "全部角色"
                      : "明确勾选的角色"}
                </span>
                {batchResolution.invalidIds.length > 0 && (
                  <Badge tone="warn">
                    已忽略 {batchResolution.invalidIds.length} 个无效 ID
                  </Badge>
                )}
              </div>
              <button
                type="button"
                onClick={() => setBatchTargetsExpanded((v) => !v)}
                className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent-primary)] cursor-pointer"
              >
                {batchTargetsExpanded ? "收起目标清单" : "核对目标角色"}
                {batchTargetsExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
            <p className="text-[12px] text-[var(--ink-secondary)]">
              当前表单以首个目标角色（{batchTargetRoles[0]?.name ?? "—"}）作为预览基线；在批量模式下，修改项会先暂存，点击「预览差异」即可一次请求核对全部{" "}
              <strong className="font-mono text-[var(--ink-primary)]">
                {batchTargetIds.length}
              </strong>{" "}
              个角色的变更明细并带版本锁提交。
            </p>
            {batchVersionsStatus === "error" && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--status-warn)]/45 bg-[var(--status-warn-soft)]/30 px-3 py-2 text-[12px] text-[var(--status-warn)]">
                <span>
                  批量目标基线版本锁加载失败，暂停/分组/套用模板已拦截保护，请重试拉取版本。
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setBatchVersionsEpoch((n) => n + 1)}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  重新获取版本锁
                </Button>
              </div>
            )}
            {stagedBatchCount > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] bg-[var(--accent-primary-soft)]/50 px-3 py-2 text-[12px]">
                <span className="font-medium text-[var(--ink-primary)] tabular-nums">
                  已暂存 <strong>{stagedBatchCount}</strong> 项待提交修改（尚未写入服务端）
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={bulkBusy || batchPreviewMutation.isPending}
                    onClick={handleDiscardBatchStaged}
                  >
                    放弃暂存
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={bulkBusy || batchPreviewMutation.isPending}
                    onClick={() => void handleOpenBatchPreview()}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    {batchPreviewMutation.isPending
                      ? "计算差异中..."
                      : `预览差异并提交 (${batchTargetIds.length})`}
                  </Button>
                </div>
              </div>
            )}
            {batchTargetsExpanded && (
              <div className="flex flex-wrap gap-1.5 rounded-[10px] bg-[var(--surface-fill)]/55 p-2.5 text-[11px]">
                {batchTargetRoles.map((r) => (
                  <Badge key={r.id} tone="neutral">
                    {r.name} · {r.server}
                  </Badge>
                ))}
              </div>
            )}
          </Panel>
        )
      )}

      {/* P0-01: Batch Template Apply Failure / Partial Result Details & Retry Panel */}
      {templateApplyState && (
        <Panel className="overflow-hidden border border-[var(--status-warn)]/45">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--status-warn-soft)]/35 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-[var(--ink-primary)]">
              <AlertTriangle className="h-4 w-4 text-[var(--status-warn)]" />
              <span>
                模板「{templateApplyState.template.name}」执行结果明细
              </span>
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
                    disabled={templateApplyState.retrying || bulkBusy}
                    onClick={() => void handleRetryFailedSchedules()}
                  >
                    <RotateCcw
                      className={`h-3.5 w-3.5 ${templateApplyState.retrying ? "animate-spin" : ""}`}
                    />
                    {templateApplyState.retrying ? "重试中..." : "仅重试失败项"}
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

          <div className="max-h-56 divide-y divide-[var(--border-subtle)] overflow-y-auto px-4 py-2 text-[12px]">
            {!templateApplyState.outcome.settingsSucceeded && (
              <div className="py-2 text-[var(--status-danger)]">
                任务设置写入失败：{templateApplyState.outcome.settingsError}
                （已立即终止后续排程更新，未向排程接口发送任何写请求）。
              </div>
            )}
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

      <Alert tone="warn" title="实验阶段 · 实服未验收">
        共 {ROLE_TASK_SETTINGS_CATALOG.length} 项设置（138 个开关、17 个参数），其中{" "}
        {ROLE_TASK_SETTINGS_CATALOG.length - UNIMPLEMENTED_SETTING_COUNT}{" "}
        项已接入后端代码引用，其余{" "}
        {UNIMPLEMENTED_SETTING_COUNT} 项已逐项标注「{UNIMPLEMENTED_TASK_BADGE}」（
        {UNIMPLEMENTED_TASK_HINT}）。当前可执行开关已开启{" "}
        <strong className="font-mono tabular-nums">
          {executableSwitchStats.enabled}/{executableSwitchStats.total}
        </strong>
        {scheduleLinkage.enabledUnimplementedKeys.length > 0
          ? `（另有 ${scheduleLinkage.enabledUnimplementedKeys.length} 项未接入开关处于开启状态，统计可执行项时已排除）`
          : ""}
        。
      </Alert>

      {/* Single-role Schedule Module Linkage Card */}
      {!isBatchMode && currentSchedule && (
        <Panel className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Link2 className="h-4 w-4 text-[var(--accent-primary)]" />
              <span className="text-[14px] font-semibold text-[var(--ink-primary)]">
                调度模块联动
              </span>
              <Badge tone={currentSchedule.enabled ? "ok" : "neutral"}>
                {currentSchedule.enabled ? "定时已启用" : "定时未启用"}
              </Badge>
              <span className="font-mono text-[12px] text-[var(--ink-secondary)]">
                {currentSchedule.cronExpression}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {scheduleLinkage.missingModules.length > 0 && (
                <Button
                  size="sm"
                  disabled={updateTaskConfigMutation.isPending}
                  onClick={() => void handleEnableMissingModules()}
                >
                  一键补齐 {scheduleLinkage.missingModules.length} 个模块
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setScheduleEditorOpen(true)}
              >
                <Clock className="h-3.5 w-3.5" />
                编辑排程
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-[var(--ink-muted)]">当前排程模块：</span>
            {currentSchedule.enabledModules.length > 0 ? (
              currentSchedule.enabledModules.map((mod) => (
                <Badge key={mod} tone="accent">
                  {GAME_MODULE_SHORT_LABELS[mod] ?? mod}
                </Badge>
              ))
            ) : (
              <Badge tone="neutral">未选择模块</Badge>
            )}
          </div>

          {scheduleLinkage.missingModules.length > 0 && (
            <Alert tone="warn" title="检测到已开设置未绑定对应调度模块">
              你开启了属于「
              {scheduleLinkage.missingModules
                .map((m) => GAME_MODULE_SHORT_LABELS[m])
                .join("、")}
              」的任务设置，但当前排程未勾选对应模块，定时及默认执行不会运行这些项。点击右上角「一键补齐」即可同步启用。
            </Alert>
          )}
        </Panel>
      )}

      {/* BE-11: Single-role Official Daily Task Status */}
      {!isBatchMode && role && <DailyTaskStatusCard roleId={role.id} />}

      {settingsQuery.isError && (
        <Alert tone="danger" title="加载角色设置失败">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {formatErrorText(
                settingsQuery.error,
                "无法读取服务端角色设置，请检查后端连接。"
              )}
            </span>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void settingsQuery.refetch()}
            >
              重试
            </Button>
          </div>
        </Alert>
      )}

      {reconnectRemaining && (
        <Alert tone="warn" title="检测到重复登录 · 防顶号冷却生效中">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>
              服务端已暂停该角色自动与手动上号，剩余冷却时间{" "}
              <strong className="font-mono tabular-nums">
                {reconnectRemaining}
              </strong>
              （只读保护，清除手动暂停不会跳过防顶号冷却）。
            </span>
          </div>
        </Alert>
      )}

      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

      {/* 2x5 Apple Category Icon Grid */}
      <Panel className="p-3">
        <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
          {TASK_CATEGORIES.map((cat) => {
            const Icon = CATEGORY_ICONS[cat.id];
            const active = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => handleSelectCategory(cat.id)}
                className={`flex flex-col items-center justify-center gap-1.5 rounded-[12px] px-1 py-2.5 text-center transition-[background-color,color,transform] duration-150 active:scale-[0.96] cursor-pointer ${
                  active
                    ? "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                    : "text-[var(--ink-secondary)] hover:bg-[var(--surface-fill)] hover:text-[var(--ink-primary)]"
                }`}
              >
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-[10px] transition-colors ${
                    active
                      ? "bg-[var(--accent-primary)] text-white shadow-xs"
                      : "bg-[var(--surface-fill)] text-[var(--ink-secondary)]"
                  }`}
                >
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <span
                  className={`text-[11px] leading-tight sm:text-[12px] ${
                    active ? "font-semibold" : "font-medium"
                  }`}
                >
                  {cat.label}
                </span>
              </button>
            );
          })}
        </div>
      </Panel>

      {/* Category Title + Count + Share/Template Buttons */}
      <div
        id="settings-section-head"
        ref={sectionHeadRef}
        className="flex scroll-mt-20 flex-wrap items-center justify-between gap-2 px-1"
      >
        <div className="flex items-center gap-2">
          <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink-primary)]">
            {activeCategoryMeta.sectionTitle}
          </h2>
          <Badge tone="neutral" className="tabular-nums">
            {displayedSettingCount} 项设置
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={controlsDisabled}
            onClick={() => setTemplateOpen(true)}
          >
            <Bookmark className="h-3.5 w-3.5" />
            模板管理
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={controlsDisabled}
            onClick={() => setShareOpen(true)}
          >
            <Share2 className="h-3.5 w-3.5" />
            分享设置
          </Button>
        </div>
      </div>

      {/* Availability Filter + Search Task Switches */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索任务开关、分组或设置键（如 盐场、梦境、黑市、灯神）"
            className="bg-[var(--surface-panel)] pl-10 ring-1 ring-[var(--border-subtle)]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1 rounded-full bg-[var(--surface-fill)] p-1 text-[12px]">
          {(
            [
              { id: "all", label: "全部" },
              { id: "enabled", label: "已开启" },
              { id: "supported", label: "已接入" },
              {
                id: "unimplemented",
                label: `未接入 (${UNIMPLEMENTED_SETTING_COUNT})`,
              },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setAvailabilityFilter(opt.id)}
              className={`rounded-full px-3 py-1 font-medium transition-colors cursor-pointer ${
                availabilityFilter === opt.id
                  ? "bg-[var(--surface-panel)] text-[var(--ink-primary)] shadow-xs"
                  : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Temporary Pause & Group Label Card */}
      {showPauseCard && (
        <Panel className="p-4 space-y-4">
          <div className="space-y-3">
            <div className="space-y-0.5">
              <div className="text-[15px] font-semibold text-[var(--ink-primary)]">
                临时暂停上号
              </div>
              <p className="text-[12px] text-[var(--ink-secondary)]">
                持久化至服务端调度器，倒计时结束前自动跳过 Cron 并拦截手动运行，期间不会顶号
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-[13px] text-[var(--ink-secondary)]">
                暂停时长：
              </span>
              <div className="flex items-center gap-1.5 rounded-[10px] bg-[var(--surface-fill)] px-3 py-1">
                <input
                  type="number"
                  min={1}
                  max={1440}
                  step={1}
                  value={pauseMinutes}
                  disabled={controlsDisabled}
                  onChange={(e) => setPauseMinutes(e.target.value)}
                  aria-label="暂停时长（分钟）"
                  className="w-16 bg-transparent font-mono text-[16px] font-semibold text-[var(--ink-primary)] focus:outline-none tabular-nums"
                />
                <span className="text-[12px] text-[var(--ink-muted)]">分钟</span>
              </div>
              <Button
                size="sm"
                disabled={controlsDisabled || isSaving}
                onClick={() => void handlePause()}
              >
                暂停上号
              </Button>
              {remainingText && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={controlsDisabled || isSaving}
                  onClick={() => void handleResume()}
                >
                  立即恢复
                </Button>
              )}
            </div>

            <div className="flex items-center gap-2 border-t border-[var(--border-subtle)] pt-3 text-[12px]">
              <span
                className={`h-2 w-2 rounded-full ${
                  remainingText
                    ? "bg-[var(--status-warn)]"
                    : "bg-[var(--status-ok-fill)]"
                }`}
              />
              <span className="text-[var(--ink-secondary)]">当前状态：</span>
              <span className="font-medium text-[var(--ink-primary)] tabular-nums">
                {remainingText
                  ? `手动暂停中 · 剩余 ${remainingText}`
                  : "正常可调度"}
              </span>
            </div>
          </div>

          <div className="border-t border-[var(--border-subtle)] pt-3.5 space-y-2">
            <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ink-primary)]">
              <Tag className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              <span>角色分组标签（服务端持久化）</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={groupLabelInput}
                disabled={controlsDisabled}
                onChange={(e) => setGroupLabelInput(e.target.value)}
                placeholder="例如：主力号 / 盐场组 / 小号队（留空则清除）"
                maxLength={48}
                className="flex-1 min-w-[200px]"
              />
              <Button
                size="sm"
                variant="secondary"
                disabled={controlsDisabled || isSaving}
                onClick={() => void handleSaveGroup()}
              >
                保存分组
              </Button>
            </div>
          </div>
        </Panel>
      )}

      {/* Setting Cards & Collapsible Groups */}
      <div className="space-y-3">
        {settingsQuery.isPending && sourceRoleId ? (
          <Panel className="p-8 text-center text-[13px] text-[var(--ink-muted)]">
            正在从服务端加载 155 项任务设置...
          </Panel>
        ) : renderedBlocks.length === 0 ? (
          <Panel className="p-8 text-center text-[13px] text-[var(--ink-muted)]">
            {query.trim()
              ? `没有找到与「${query}」匹配的任务开关。`
              : "当前筛选条件下暂无匹配项。"}
          </Panel>
        ) : (
          renderedBlocks.map((block, index) => {
            if (block.kind === "single") {
              const { item } = block;
              const displayLabel =
                category === "lineup"
                  ? (item.lineupLabel ?? item.label)
                  : item.label;
              const support = getSettingSupportMeta(item.key);
              const isUnimplemented = support.status !== "supported";
              const reqModule = getRequiredModuleForSetting(item.key);
              const showModuleTag =
                reqModule &&
                reqModule !== "daily-tasks" &&
                reqModule !== "global";
              const moduleMissing =
                showModuleTag &&
                !isBatchMode &&
                Boolean(scheduleLinkage.byModule[reqModule]?.missing);
              const hasBatchDiff = batchDivergentKeys.has(item.key);
              return (
                <Panel
                  key={item.key}
                  className="flex items-center justify-between gap-4 px-4 py-3.5"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {item.icon && (
                      <img
                        src={item.icon}
                        alt={displayLabel}
                        className="h-6 w-6 shrink-0 object-contain"
                        loading="lazy"
                      />
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-[15px] font-medium text-[var(--ink-primary)]">
                        <span>{displayLabel}</span>
                        {hasBatchDiff && (
                          <Badge tone="neutral">多角色存在差异</Badge>
                        )}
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
                        {item.helpText && (
                          <button
                            type="button"
                            title={item.helpText}
                            aria-label={`${displayLabel}说明`}
                            onClick={() =>
                              setOpenHelpKey((prev) =>
                                prev === item.key ? null : item.key
                              )
                            }
                            className="inline-flex text-[var(--ink-muted)] hover:text-[var(--accent-primary)] cursor-pointer"
                          >
                            <HelpCircle className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                      {item.description && (
                        <p className="text-[12px] leading-[17px] text-[var(--ink-secondary)]">
                          {item.description}
                        </p>
                      )}
                      {!isUnimplemented && getSettingExecutionCondition(item.key) && (
                        <p className="text-[12px] leading-[17px] text-[var(--accent-primary)]">
                          {getSettingExecutionCondition(item.key)}
                        </p>
                      )}
                      {isUnimplemented && (
                        <p className="text-[12px] leading-[17px] text-[var(--status-warn)]">
                          {support.reason ?? UNIMPLEMENTED_TASK_HINT}
                        </p>
                      )}
                      {renderDependencyHint(item)}
                      {item.helpText && openHelpKey === item.key && (
                        <p className="text-[12px] leading-[17px] text-[var(--accent-primary)]">
                          {item.helpText}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0">{renderControl(item)}</div>
                </Panel>
              );
            }

            const isCollapsed = Boolean(collapsedGroups[block.title]);
            const executableGroupSwitches = block.items.filter(
              (i) =>
                i.type === "switch" &&
                getSettingSupportMeta(i.key).status === "supported"
            );
            const enabledSwitchCount = executableGroupSwitches.filter((i) =>
              Boolean(values[i.key] ?? i.defaultValue)
            ).length;
            const totalSwitchCount = executableGroupSwitches.length;
            const unimplementedGroupCount = block.items.filter(
              (i) =>
                i.type === "switch" &&
                getSettingSupportMeta(i.key).status !== "supported"
            ).length;

            const subGroups = new Map<string, SettingItemDef[]>();
            for (const item of block.items) {
              const sg = item.subGroup ?? "__root__";
              const list = subGroups.get(sg) ?? [];
              list.push(item);
              subGroups.set(sg, list);
            }

            return (
              <Panel key={`${block.title}-${index}`} className="overflow-hidden">
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedGroups((prev) => ({
                      ...prev,
                      [block.title]: !prev[block.title],
                    }))
                  }
                  className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left transition-colors hover:bg-[var(--surface-fill)]/50 cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[15px] font-semibold text-[var(--ink-primary)]">
                      {block.title}
                    </span>
                    {totalSwitchCount > 0 && (
                      <Badge tone="neutral" className="tabular-nums">
                        可执行 {enabledSwitchCount}/{totalSwitchCount}
                      </Badge>
                    )}
                    {unimplementedGroupCount > 0 && (
                      <Badge tone="warn" className="tabular-nums">
                        {unimplementedGroupCount} 项{UNIMPLEMENTED_TASK_BADGE}
                      </Badge>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent-primary)]">
                    {isCollapsed ? "展开" : "收起"}
                    {isCollapsed ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronUp className="h-4 w-4" />
                    )}
                  </span>
                </button>

                {!isCollapsed && (
                  <div className="border-t border-[var(--border-subtle)]">
                    {Array.from(subGroups.entries()).map(([sgName, sgItems]) => (
                      <div key={sgName}>
                        {sgName !== "__root__" && (
                          <div className="bg-[var(--surface-fill)]/55 px-4 py-1.5 text-[12px] font-semibold text-[var(--ink-secondary)]">
                            {sgName}
                          </div>
                        )}
                        <div className="divide-y divide-[var(--border-subtle)]">
                          {sgItems.map((item) => {
                            const support = getSettingSupportMeta(item.key);
                            const isUnimplemented = support.status !== "supported";
                            const reqModule = getRequiredModuleForSetting(item.key);
                            const showModuleTag =
                              reqModule &&
                              reqModule !== "daily-tasks" &&
                              reqModule !== "global";
                            const moduleMissing =
                              showModuleTag &&
                              !isBatchMode &&
                              Boolean(scheduleLinkage.byModule[reqModule]?.missing);
                            const hasBatchDiff = batchDivergentKeys.has(item.key);
                            return (
                              <div
                                key={item.key}
                                className="flex items-center justify-between gap-4 px-4 py-3"
                              >
                                <div className="flex min-w-0 items-center gap-2.5">
                                  {item.icon && (
                                    <img
                                      src={item.icon}
                                      alt={item.label}
                                      className="h-5 w-5 shrink-0 object-contain"
                                      loading="lazy"
                                    />
                                  )}
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-1.5 text-[14px] font-medium text-[var(--ink-primary)]">
                                      <span>{item.label}</span>
                                      {hasBatchDiff && (
                                        <Badge tone="neutral">多角色存在差异</Badge>
                                      )}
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
                                      {item.helpText && (
                                        <button
                                          type="button"
                                          title={item.helpText}
                                          aria-label={`${item.label}说明`}
                                          onClick={() =>
                                            setOpenHelpKey((prev) =>
                                              prev === item.key ? null : item.key
                                            )
                                          }
                                          className="inline-flex text-[var(--ink-muted)] hover:text-[var(--accent-primary)] cursor-pointer"
                                        >
                                          <HelpCircle className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                    </div>
                                    {item.description && (
                                      <p className="text-[12px] leading-[17px] text-[var(--ink-secondary)]">
                                        {item.description}
                                      </p>
                                    )}
                                    {!isUnimplemented && getSettingExecutionCondition(item.key) && (
                                      <p className="text-[12px] leading-[17px] text-[var(--accent-primary)]">
                                        {getSettingExecutionCondition(item.key)}
                                      </p>
                                    )}
                                    {isUnimplemented && (
                                      <p className="text-[12px] leading-[17px] text-[var(--status-warn)]">
                                        {support.reason ?? UNIMPLEMENTED_TASK_HINT}
                                      </p>
                                    )}
                                    {renderDependencyHint(item)}
                                    {item.helpText && openHelpKey === item.key && (
                                      <p className="text-[12px] leading-[17px] text-[var(--accent-primary)]">
                                        {item.helpText}
                                      </p>
                                    )}
                                  </div>
                                </div>
                                <div className="shrink-0">{renderControl(item)}</div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            );
          })
        )}
      </div>

      {/* BE-10: Batch Settings Diff Preview Dialog */}
      <Dialog
        open={batchPreviewOpen}
        onOpenChange={(open) => {
          if (!bulkBusy) setBatchPreviewOpen(open);
        }}
        title="批量配置差异预览"
        description="基于服务端最新配置一次比对全部目标角色，确认写入时严格提交当前预览快照并自动携带各角色版本锁。"
        maxWidthClassName="sm:max-w-[580px]"
      >
        {batchPreviewSnapshot && (
          <div className="space-y-4">
            {batchPreviewDrift?.hasDrift && (
              <Alert tone="warn" title="检测到预览后仍有未包含的暂存修改">
                预览期间暂存区发生了新变动（新增 {batchPreviewDrift.addedKeys.length} 项、变更{" "}
                {batchPreviewDrift.modifiedKeys.length} 项）。点击下方「确认写入」
                <strong>仅会提交当前弹窗展示的 {Object.keys(batchPreviewSnapshot.patch).length} 项预览快照</strong>
                ；如需一并提交最新修改，请先点击「重新计算预览」。
              </Alert>
            )}
            <div className="grid grid-cols-3 gap-2 font-mono text-[12px] tabular-nums">
              <div className="rounded-[10px] bg-[var(--surface-fill)]/60 px-3 py-2 text-center">
                <div className="text-[11px] text-[var(--ink-muted)]">目标角色数</div>
                <div className="mt-0.5 text-[15px] font-semibold text-[var(--ink-primary)]">
                  {batchPreviewSnapshot.preview.totalRoles}
                </div>
              </div>
              <div className="rounded-[10px] bg-[var(--accent-primary-soft)]/50 px-3 py-2 text-center">
                <div className="text-[11px] text-[var(--ink-secondary)]">预计受影响角色</div>
                <div className="mt-0.5 text-[15px] font-semibold text-[var(--accent-primary)]">
                  {batchPreviewSnapshot.preview.affectedRoles}
                </div>
              </div>
              <div className="rounded-[10px] bg-[var(--surface-fill)]/60 px-3 py-2 text-center">
                <div className="text-[11px] text-[var(--ink-muted)]">本次修改键数</div>
                <div className="mt-0.5 text-[15px] font-semibold text-[var(--ink-primary)]">
                  {Object.keys(batchPreviewSnapshot.patch).length}
                </div>
              </div>
            </div>

            <div className="max-h-64 divide-y divide-[var(--border-subtle)] overflow-y-auto rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[12px]">
              {Object.entries(batchPreviewSnapshot.preview.keyDiffs).map(
                ([key, diff]) => (
                  <div
                    key={key}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-medium text-[var(--ink-primary)]">
                        {SETTING_LABEL_MAP.get(key) ?? key}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--ink-muted)]">
                        目标值：
                        {formatSettingDisplayValue(
                          key,
                          batchPreviewSnapshot.patch[
                            key as keyof RoleSettingValues
                          ]
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5 tabular-nums">
                      <Badge tone={diff.changedCount > 0 ? "accent" : "neutral"}>
                        将变更 {diff.changedCount} 人
                      </Badge>
                      <Badge tone="neutral">已一致 {diff.sameCount} 人</Badge>
                    </div>
                  </div>
                )
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
              <Button
                type="button"
                variant="secondary"
                disabled={bulkBusy || batchPreviewMutation.isPending}
                onClick={() => setBatchPreviewOpen(false)}
              >
                返回继续修改
              </Button>
              {batchPreviewDrift?.hasDrift && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={bulkBusy || batchPreviewMutation.isPending}
                  onClick={() => void handleOpenBatchPreview()}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  重新计算预览
                </Button>
              )}
              <Button
                type="button"
                disabled={bulkBusy || batchPreviewMutation.isPending}
                onClick={() => void handleCommitBatchStaged(batchPreviewSnapshot)}
              >
                {bulkBusy
                  ? "写入中..."
                  : `确认写入 ${batchPreviewSnapshot.preview.totalRoles} 个角色（带版本锁）`}
              </Button>
            </div>
          </div>
        )}
      </Dialog>

      {/* BE-09: Optimistic Lock Version Conflict Resolution Dialog */}
      <Dialog
        open={Boolean(conflictState)}
        onOpenChange={(open) => {
          if (!open && !conflictState?.retrying) {
            setConflictState(null);
          }
        }}
        title="配置版本冲突（409）"
        description="服务端检测到以下角色的配置已被其他窗口或设备更新，为避免静默覆盖已拦截本次写入。"
        maxWidthClassName="sm:max-w-[560px]"
      >
        {conflictState && (
          <div className="space-y-4">
            <Alert tone="warn">
              共检测到{" "}
              <strong className="font-mono">{conflictState.conflicts.length}</strong>{" "}
              个角色发生版本冲突，本次请求已整体回滚未写入任何更改。
            </Alert>

            <div className="max-h-60 divide-y divide-[var(--border-subtle)] overflow-y-auto rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[12px]">
              {conflictState.conflicts.map((item) => (
                <div key={item.roleId} className="space-y-1.5 px-3.5 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--ink-primary)]">
                      {roleNameById.get(item.roleId) ?? item.roleId}
                    </span>
                    <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                      最新版本 {new Date(item.latest.updatedAt).toLocaleString()}
                    </span>
                  </div>
                  {item.conflictKeys.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {item.conflictKeys.map((k) => {
                        let serverDisplay: string | null = null;
                        if (k === "groupLabel") {
                          serverDisplay = item.latest.groupLabel ?? "无分组";
                        } else if (k === "pausedUntil") {
                          serverDisplay = item.latest.pausedUntil
                            ? new Date(item.latest.pausedUntil).toLocaleString()
                            : "未暂停";
                        } else if (k in item.latest.values) {
                          serverDisplay = formatSettingDisplayValue(
                            k,
                            item.latest.values[k as keyof RoleSettingValues]
                          );
                        }
                        return (
                          <Badge key={k} tone="warn" className="text-[11px]">
                            {SETTING_LABEL_MAP.get(k) ?? k}
                            {serverDisplay !== null
                              ? `（服务端：${serverDisplay}）`
                              : ""}
                          </Badge>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-[11px] text-[var(--ink-secondary)]">
                      配置时间戳已变更，具体提交键值与服务端一致。
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
              <Button
                type="button"
                variant="secondary"
                disabled={conflictState.retrying}
                onClick={handleResolveConflictReload}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                加载服务端最新配置
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={conflictState.retrying}
                onClick={() => void handleResolveConflictOverwrite()}
              >
                {conflictState.retrying ? "覆盖保存中..." : "以当前修改覆盖保存"}
              </Button>
            </div>
          </div>
        )}
      </Dialog>

      <ShareSettingsDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        roleLabel={roleDisplayName}
        values={values}
        isBatchMode={isBatchMode}
        applying={bulkBusy}
        resetEpoch={shareResetEpoch}
        onImport={async (importedPatch) => {
          if (bulkBusy) return "error";
          const patchKeys = Object.keys(importedPatch);
          if (patchKeys.length === 0) return "error";
          if (isBatchMode) {
            if (batchBlockedReason) {
              setNotice({ tone: "danger", message: batchBlockedReason });
              return "error";
            }
            setValues((prev) => ({ ...prev, ...importedPatch }));
            setStagedBatchValues((prev) => ({ ...prev, ...importedPatch }));
            setNotice({
              tone: "info",
              message: `已将明确导入的 ${patchKeys.length} 项配置暂存至批量队列（其余未指定项保持不变），请点击「预览差异并提交」核对版本锁后写入。`,
            });
            return "saved";
          }
          setBulkBusy(true);
          const prevValues = values;
          try {
            const res = await commitPatch(
              { values: importedPatch },
              `已成功将明确导入的 ${patchKeys.length} 项配置持久化至${roleDisplayName}。`,
              undefined,
              { fromShareImport: true }
            );
            if (res.ok) {
              setValues((prev) => ({ ...prev, ...importedPatch }));
              return "saved";
            }
            setValues(prevValues);
            if (res.conflict) {
              return "conflict";
            }
            return "error";
          } finally {
            setBulkBusy(false);
          }
        }}
      />

      <TemplateManagerDialog
        open={templateOpen}
        onOpenChange={setTemplateOpen}
        sourceLabel={roleDisplayName}
        targetDescription={
          isBatchMode
            ? `已指定的 ${batchTargetIds.length} 个角色`
            : roleDisplayName
        }
        currentValues={
          batchBlockedReason ? null : pickValidRoleSettingValues(values)
        }
        currentSchedule={
          currentSchedule
            ? {
                cronExpression: currentSchedule.cronExpression,
                enabledModules: currentSchedule.enabledModules,
              }
            : null
        }
        applying={isSaving || updateTaskConfigMutation.isPending}
        onApplyTemplate={handleApplyTemplate}
      />

      {currentSchedule && (
        <ScheduleEditorDialog
          open={scheduleEditorOpen}
          onOpenChange={setScheduleEditorOpen}
          config={currentSchedule}
          roleSettings={pickValidRoleSettingValues(values)}
          submitting={updateTaskConfigMutation.isPending}
          onSave={handleSaveScheduleConfig}
        />
      )}
    </div>
  );
}

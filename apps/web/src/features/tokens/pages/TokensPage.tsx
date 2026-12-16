import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpDown,
  Bell,
  ChevronRight,
  ListOrdered,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Tag,
  Trash2,
} from "lucide-react";
import type {
  BatchImportRolesResponse,
  CreateRoleRequest,
  RoleSummary,
  UpdateRoleRequest,
} from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { Panel } from "@/components/ui/Panel";
import { Tabs } from "@/components/ui/Tabs";
import { ApiClientError } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import { useAuthStore } from "@/stores/auth.store";
import { useWorkspaceStore } from "@/stores/workspace.store";
import {
  parseSettingsConflicts,
  useBatchUpdateRoleSettingsMutation,
  useRolesSettingsQueries,
} from "@/features/role-settings/api";
import {
  BATCH_SETTINGS_MAX_ROLES,
  collectVersionMapFromLookup,
} from "@/features/role-settings/batchApply";
import {
  useBatchImportRolesMutation,
  useBinFilesQuery,
  useCreateRoleMutation,
  useDeleteRoleMutation,
  useRoleOrderQuery,
  useRolesQuery,
  useRoleTrashQuery,
  useSaveRoleOrderMutation,
  useUpdateRoleMutation,
} from "@/features/tokens/api";
import {
  formatWxImportFeedback,
  type WxImportFeedbackOptions,
} from "@/features/tokens/binDisplay";
import {
  areRoleOrdersEqual,
  buildFullRoleOrderPayload,
  loadCustomRoleOrder,
  matchesRoleSearch,
  resolveSelectionSummary,
  resolveServerRoleOrder,
  ROLE_SORT_LABELS,
  saveCustomRoleOrder,
  sortRoles,
  type RoleSortMode,
  type RoleStatusFilter,
  type RoleWithOptionalPower,
} from "@/features/tokens/roleListUtils";
import { RoleFormDialog } from "@/features/tokens/components/RoleFormDialog";
import { RoleOrderDialog } from "@/features/tokens/components/RoleOrderDialog";
import { RoleTrashSection } from "@/features/tokens/components/RoleTrashSection";
import {
  TokenImportCenterDialog,
  type ImportMode,
} from "@/features/tokens/components/TokenImportCenterDialog";
import { RoleActivationDialog } from "@/features/tokens/components/RoleActivationDialog";
import { RoleOverviewCard } from "@/features/tokens/components/RoleOverviewCard";
import { AnnouncementDialog } from "@/features/tokens/components/AnnouncementDialog";
import {
  RoleQuickActionModal,
  type RoleQuickActionId,
} from "@/features/tokens/components/quick-actions/RoleQuickActionModal";
import { BinFilesSection } from "@/features/tokens/components/BinFilesSection";
import { BackupRestoreSection } from "@/features/tokens/components/BackupRestoreSection";

type TokensTab = "roles" | "bins" | "trash" | "backup";

interface BatchDeleteResultItem {
  roleId: string;
  roleName: string;
  status: "deleted" | "failed";
  error?: string;
}

const EMPTY_ROLES: RoleWithOptionalPower[] = [];

function isFutureTime(iso: string | null | undefined): boolean {
  if (!iso) return false;
  return new Date(iso).getTime() > Date.now();
}

export function TokensPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const currentUser = useAuthStore((state) => state.user);
  const activeRole = useWorkspaceStore((state) => state.activeRole);
  const setActiveRole = useWorkspaceStore((state) => state.setActiveRole);

  const rolesQuery = useRolesQuery();
  const roleOrderQuery = useRoleOrderQuery();
  const roleTrashQuery = useRoleTrashQuery();
  const binsQuery = useBinFilesQuery();
  const createRoleMutation = useCreateRoleMutation();
  const updateRoleMutation = useUpdateRoleMutation();
  const deleteRoleMutation = useDeleteRoleMutation();
  const saveRoleOrderMutation = useSaveRoleOrderMutation();
  const batchImportMutation = useBatchImportRolesMutation();
  const batchSettingsMutation = useBatchUpdateRoleSettingsMutation();

  const roles: RoleWithOptionalPower[] = rolesQuery.data?.items ?? EMPTY_ROLES;
  const roleIds = useMemo(() => roles.map((r) => r.id), [roles]);
  const roleSettingsQueries = useRolesSettingsQueries(roleIds);

  const roleSettingsById = useMemo(() => {
    const map = new Map<
      string,
      {
        groupLabel: string | null;
        pausedUntil: string | null;
        reconnectAfter: string | null;
        updatedAt: string;
      }
    >();
    roles.forEach((role, idx) => {
      const data = roleSettingsQueries[idx]?.data;
      if (data) {
        map.set(role.id, {
          groupLabel: data.groupLabel,
          pausedUntil: data.pausedUntil,
          reconnectAfter: data.reconnectAfter,
          updatedAt: data.updatedAt,
        });
      }
    });
    return map;
  }, [roles, roleSettingsQueries]);

  const roleGroups = useMemo(() => {
    const map: Record<string, string> = {};
    for (const [id, meta] of roleSettingsById.entries()) {
      if (meta.groupLabel) map[id] = meta.groupLabel;
    }
    return map;
  }, [roleSettingsById]);

  const distinctGroups = useMemo(() => {
    return Array.from(new Set(Object.values(roleGroups))).sort((a, b) =>
      a.localeCompare(b, "zh-CN")
    );
  }, [roleGroups]);

  const [searchParams, setSearchParams] = useSearchParams();
  const selectedTab = searchParams.get("tab");
  const tab: TokensTab =
    selectedTab === "bins" ||
    selectedTab === "trash" ||
    selectedTab === "backup"
      ? selectedTab
      : "roles";
  function setTab(next: TokensTab) {
    const params = new URLSearchParams(searchParams);
    if (next === "roles") params.delete("tab");
    else params.set("tab", next);
    if (next !== "bins") params.delete("roleId");
    setSearchParams(params, { replace: true });
  }

  const [keyword, setKeyword] = useState("");
  const [activeGroupFilter, setActiveGroupFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<RoleStatusFilter>("all");
  const [batchGroupText, setBatchGroupText] = useState("");
  const [sortOrder, setSortOrder] = useState<RoleSortMode>("power_desc");
  const [customOrderIds, setCustomOrderIds] = useState<string[]>(() =>
    loadCustomRoleOrder(currentUser?.id)
  );
  const [orderDialogOpen, setOrderDialogOpen] = useState(false);
  const [orderSaveError, setOrderSaveError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // P0-02: Explicit scope confirmation dialog when no checkboxes are selected while filtered
  const [batchScopeDialogOpen, setBatchScopeDialogOpen] = useState(false);

  // Batch permanent delete dialog state (clearly permanent, not a fake recycle bin)
  const [batchDeleteDialogOpen, setBatchDeleteDialogOpen] = useState(false);
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [batchDeleteResults, setBatchDeleteResults] = useState<
    BatchDeleteResultItem[] | null
  >(null);

  const [announcementOpen, setAnnouncementOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importInitialMode, setImportInitialMode] =
    useState<ImportMode>("manual");
  const [editRole, setEditRole] = useState<RoleSummary | null>(null);
  const [activateRole, setActivateRole] = useState<RoleSummary | null>(null);
  const [quickAction, setQuickAction] = useState<{
    role: RoleSummary;
    actionId: RoleQuickActionId;
  } | null>(null);
  useEffect(() => {
    if (tab !== "roles") setQuickAction(null);
  }, [tab]);

  useEffect(() => {
    const loaded = loadCustomRoleOrder(currentUser?.id);
    setCustomOrderIds((prev) =>
      areRoleOrdersEqual(prev, loaded) ? prev : loaded
    );
  }, [currentUser?.id]);

  // BE-02: Hydrate cloud custom role order from GET /api/v1/roles/order or RoleSummary.sortOrder
  useEffect(() => {
    const serverOrder = resolveServerRoleOrder(roles, roleOrderQuery.data?.order);
    if (serverOrder.length === 0) return;
    setCustomOrderIds((prev) =>
      areRoleOrdersEqual(prev, serverOrder) ? prev : serverOrder
    );
    saveCustomRoleOrder(currentUser?.id, serverOrder);
  }, [roles, roleOrderQuery.data?.order, currentUser?.id]);

  const [feedback, setFeedback] = useState<{
    tone: "info" | "ok" | "warn" | "danger";
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);

  useEffect(() => {
    if (!activeRole && roles.length > 0) {
      const first = roles[0];
      if (first) {
        setActiveRole({
          id: first.id,
          name: first.name,
          server: first.server,
          connectionState: first.connectionState,
        });
      }
    }
  }, [activeRole, roles, setActiveRole]);

  const hasActiveFilter = Boolean(
    keyword.trim() || activeGroupFilter || statusFilter !== "all"
  );

  const sortedAllRoles = useMemo(
    () => sortRoles(roles, sortOrder, customOrderIds),
    [roles, sortOrder, customOrderIds]
  );

  const filteredRoles = useMemo(() => {
    return sortedAllRoles.filter((role) => {
      if (activeGroupFilter && roleGroups[role.id] !== activeGroupFilter) {
        return false;
      }
      if (statusFilter === "running" && !role.autoTaskEnabled) {
        return false;
      }
      if (statusFilter === "stopped" && role.autoTaskEnabled) {
        return false;
      }
      if (statusFilter === "paused_login") {
        const meta = roleSettingsById.get(role.id);
        if (
          !isFutureTime(meta?.pausedUntil) &&
          !isFutureTime(meta?.reconnectAfter)
        ) {
          return false;
        }
      }
      return matchesRoleSearch(role, keyword, roleGroups[role.id]);
    });
  }, [
    sortedAllRoles,
    keyword,
    activeGroupFilter,
    statusFilter,
    roleGroups,
    roleSettingsById,
  ]);

  const selectionSummary = useMemo(
    () => resolveSelectionSummary(selectedIds, roles, filteredRoles),
    [selectedIds, roles, filteredRoles]
  );
  const {
    validSelectedIds,
    visibleSelectedIds,
    hiddenSelectedIds,
    allVisibleSelected,
  } = selectionSummary;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(filteredRoles.map((r) => r.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      setSelectedIds((prev) =>
        Array.from(new Set([...prev, ...filteredRoles.map((r) => r.id)]))
      );
    }
  };

  const handleSaveCustomOrder = async (orderedIds: string[]) => {
    setOrderSaveError(null);
    const fullOrder = buildFullRoleOrderPayload(orderedIds, roles);
    if (fullOrder.length === 0) return;
    if (fullOrder.length > 1000) {
      const msg = "单次最多同步 1000 个角色排序。";
      setOrderSaveError(msg);
      throw new Error(msg);
    }
    try {
      const saved = await saveRoleOrderMutation.mutateAsync(fullOrder);
      setCustomOrderIds(saved.order);
      saveCustomRoleOrder(currentUser?.id, saved.order);
      setSortOrder("custom");
      setFeedback({
        tone: "ok",
        message: "已将自定义角色排序保存至云端（跨设备自动同步，新角色将追加至末尾）。",
      });
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 409) {
        void rolesQuery.refetch();
        void roleOrderQuery.refetch();
        const msg =
          "角色列表已在其他页面发生变化，已重新同步最新角色列表，请确认顺序后再次保存。";
        setOrderSaveError(msg);
        throw new Error(msg);
      }
      const msg =
        error instanceof ApiClientError
          ? error.message
          : "云端保存排序失败，请稍后重试。";
      setOrderSaveError(msg);
      throw error;
    }
  };

  const handleCreate = async (payload: CreateRoleRequest) => {
    setFeedback(null);
    const created = await createRoleMutation.mutateAsync(payload);
    setFeedback({
      tone: "ok",
      message: `已安全加密保存角色「${created.name}」`,
    });
  };

  const handleUpdate = async (roleId: string, payload: UpdateRoleRequest) => {
    setFeedback(null);
    const updated = await updateRoleMutation.mutateAsync({ roleId, payload });
    if (activeRole?.id === updated.id) {
      setActiveRole({
        id: updated.id,
        name: updated.name,
        server: updated.server,
        connectionState: updated.connectionState,
      });
    }
    setFeedback({ tone: "ok", message: `已更新角色「${updated.name}」配置` });
  };

  const handleDelete = async (role: RoleSummary) => {
    setFeedback(null);
    try {
      await deleteRoleMutation.mutateAsync(role.id);
      if (activeRole?.id === role.id) setActiveRole(null);
      setSelectedIds((prev) => prev.filter((id) => id !== role.id));
      setFeedback({
        tone: "ok",
        message: `已将角色「${role.name}」移入回收站并关闭定时调度，可随时在回收站恢复或永久删除。`,
        actionLabel: "打开回收站",
        onAction: () => setTab("trash"),
      });
    } catch (error) {
      setFeedback({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "移入回收站失败",
      });
    }
  };

  const handleExecuteBatchDelete = async (targetIds: string[]) => {
    if (batchDeleting || targetIds.length === 0) return;
    setBatchDeleting(true);
    setFeedback(null);
    const results: BatchDeleteResultItem[] = [];

    for (const id of targetIds) {
      const role = roles.find((r) => r.id === id);
      const roleName = role ? `${role.name} (${role.server})` : id;
      try {
        await deleteRoleMutation.mutateAsync(id);
        if (activeRole?.id === id) setActiveRole(null);
        setSelectedIds((prev) => prev.filter((item) => item !== id));
        results.push({ roleId: id, roleName, status: "deleted" });
      } catch (error) {
        results.push({
          roleId: id,
          roleName,
          status: "failed",
          error:
            error instanceof ApiClientError ? error.message : "删除失败",
        });
      }
    }

    setBatchDeleting(false);
    const deletedCount = results.filter((r) => r.status === "deleted").length;
    const failedCount = results.filter((r) => r.status === "failed").length;

    if (failedCount === 0) {
      setBatchDeleteDialogOpen(false);
      setBatchDeleteResults(null);
      setFeedback({
        tone: "ok",
        message: `已将 ${deletedCount} 个角色移入回收站并停止定时调度，可在「回收站」恢复或二次确认永久删除。`,
        actionLabel: "查看回收站",
        onAction: () => setTab("trash"),
      });
    } else {
      setBatchDeleteResults(results);
      setFeedback({
        tone: deletedCount > 0 ? "warn" : "danger",
        message: `批量移入回收站未全部完成：成功 ${deletedCount} 个，失败 ${failedCount} 个。`,
      });
    }
  };

  const handleBatchImport = async (entries: CreateRoleRequest[]) => {
    setFeedback(null);
    const result = await batchImportMutation.mutateAsync({ entries });
    setFeedback({
      tone: "ok",
      message: `批量导入完成：新增 ${result.importedCount} 条，跳过 ${result.skippedCount} 条。`,
    });
  };

  const handleApplyBatchGroup = async (clear = false) => {
    if (validSelectedIds.length === 0) return;
    if (validSelectedIds.length > BATCH_SETTINGS_MAX_ROLES) {
      setFeedback({
        tone: "danger",
        message: `单批最多修改 ${BATCH_SETTINGS_MAX_ROLES} 个角色分组，当前已选 ${validSelectedIds.length} 个。`,
      });
      return;
    }
    const trimmed = batchGroupText.trim();
    if (!clear && !trimmed) {
      setFeedback({ tone: "info", message: "请先输入分组标签名称" });
      return;
    }
    const expectedVersions = collectVersionMapFromLookup(
      validSelectedIds,
      (id) => roleSettingsById.get(id)?.updatedAt
    );
    if (!expectedVersions) {
      for (const id of validSelectedIds) {
        if (!roleSettingsById.has(id)) {
          void queryClient.invalidateQueries({
            queryKey: queryKeys.roleSettings(id),
          });
        }
      }
      setFeedback({
        tone: "warn",
        message:
          "部分所选角色的配置版本尚未加载完成，为避免覆盖其他窗口的修改已拦截提交，请稍候重试。",
      });
      return;
    }
    setFeedback(null);
    try {
      await batchSettingsMutation.mutateAsync({
        roleIds: validSelectedIds,
        payload: {
          groupLabel: clear ? null : trimmed,
          expectedUpdatedAt: expectedVersions,
        },
      });
      setBatchGroupText("");
      setFeedback({
        tone: "ok",
        message: clear
          ? `已清除 ${validSelectedIds.length} 个角色的分组标签。`
          : `已将 ${validSelectedIds.length} 个角色归入分组「${trimmed}」。`,
      });
    } catch (error) {
      const conflicts = parseSettingsConflicts(error);
      if (conflicts.length > 0) {
        for (const id of validSelectedIds) {
          void queryClient.invalidateQueries({
            queryKey: queryKeys.roleSettings(id),
          });
        }
        setFeedback({
          tone: "warn",
          message: `检测到 ${conflicts.length} 个角色的配置已在其他窗口修改（409 冲突），已拦截本次批量分组并刷新最新状态，请核对后重试。`,
        });
        return;
      }
      setFeedback({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "批量保存分组失败",
      });
    }
  };

  const navigateToBatchSettings = (
    ids: string[],
    scope: "selected" | "filtered" | "all"
  ) => {
    if (ids.length === 0) {
      setFeedback({
        tone: "info",
        message: "当前没有可批量设置的目标角色。",
      });
      return;
    }
    if (ids.length > BATCH_SETTINGS_MAX_ROLES) {
      setFeedback({
        tone: "danger",
        message: `后端单批最多支持 ${BATCH_SETTINGS_MAX_ROLES} 个角色，当前范围为 ${ids.length} 个，请缩小筛选或手动勾选后重试。`,
      });
      return;
    }
    setBatchScopeDialogOpen(false);
    navigate(
      `/workspace/settings/batch?ids=${encodeURIComponent(ids.join(","))}&scope=${scope}`
    );
  };

  // P0-02: Strict batch target scope control
  const handleClickBatchSettings = () => {
    if (roles.length === 0) {
      setFeedback({
        tone: "info",
        message: "请先添加至少一个角色再进行批量设置。",
      });
      return;
    }
    if (validSelectedIds.length > 0) {
      navigateToBatchSettings(validSelectedIds, "selected");
      return;
    }
    if (filteredRoles.length === 0) {
      setFeedback({
        tone: "warn",
        message: "当前筛选结果为空，已禁止批量设置。请调整筛选条件或手动勾选角色。",
      });
      return;
    }
    // No checkboxes checked: always confirm explicit target scope (filtered vs all)
    setBatchScopeDialogOpen(true);
  };

  const batchButtonCount =
    validSelectedIds.length > 0
      ? validSelectedIds.length
      : filteredRoles.length;

  const handleWxImported = (
    res: BatchImportRolesResponse,
    options?: WxImportFeedbackOptions
  ) => {
    const tone = options?.refreshFailed
      ? "warn"
      : (options?.missingBinCount ?? 0) > 0
        ? "info"
        : "ok";
    setFeedback({
      tone,
      message: formatWxImportFeedback(res, options),
      actionLabel: options?.refreshFailed ? "立即刷新" : "查看 BIN 仓库",
      onAction: options?.refreshFailed
        ? () => {
            void rolesQuery.refetch();
            void binsQuery.refetch();
          }
        : () => setTab("bins"),
    });
  };

  return (
    <div className="mx-auto max-w-[820px] space-y-4">
      {/* Announcement Banner */}
      <button
        type="button"
        onClick={() => setAnnouncementOpen(true)}
        className="flex w-full items-center justify-between gap-2 rounded-[14px] bg-[var(--accent-primary-soft)] px-4 py-2.5 text-left transition-colors hover:opacity-90 active:scale-[0.99] cursor-pointer"
      >
        <span className="flex items-center gap-2 text-[13px] font-semibold text-[var(--accent-primary)]">
          <Bell className="h-4 w-4 shrink-0" />
          <span>公告通知</span>
        </span>
        <span className="inline-flex items-center gap-0.5 text-[12px] font-medium text-[var(--accent-primary)]">
          查看最新公告
          <ChevronRight className="h-4 w-4" />
        </span>
      </button>

      {/* Top View Switcher */}
      <div className="flex items-center justify-between gap-2">
        <Tabs
          value={tab}
          onValueChange={setTab}
          items={[
            { value: "roles", label: "角色管理", count: roles.length },
            {
              value: "bins",
              label: "BIN 仓库",
              count: binsQuery.data?.items.length,
            },
            {
              value: "trash",
              label: "回收站",
              count: roleTrashQuery.data?.items.length,
            },
            { value: "backup", label: "备份恢复" },
          ]}
        />
        <Button
          variant="ghost"
          size="icon"
          aria-label="刷新角色列表"
          onClick={() => {
            void rolesQuery.refetch();
            void roleOrderQuery.refetch();
            void roleTrashQuery.refetch();
            void binsQuery.refetch();
            roleSettingsQueries.forEach((q) => void q.refetch());
          }}
        >
          <RefreshCw
            className={`h-4 w-4 ${rolesQuery.isFetching || binsQuery.isFetching ? "animate-spin" : ""}`}
          />
        </Button>
      </div>

      {tab === "roles" && (
        <div className="space-y-4">
          {feedback && (
            <Alert tone={feedback.tone}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{feedback.message}</span>
                {feedback.actionLabel && feedback.onAction && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={feedback.onAction}
                  >
                    {feedback.actionLabel}
                  </Button>
                )}
              </div>
            </Alert>
          )}

          {rolesQuery.isError && (
            <Alert tone="danger" title="加载角色列表失败">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {rolesQuery.error instanceof ApiClientError
                    ? rolesQuery.error.message
                    : "无法连接 /api/v1/roles，请确认后端服务运行正常。"}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void rolesQuery.refetch()}
                >
                  重试
                </Button>
              </div>
            </Alert>
          )}

          {/* Search + Add + Multi-filter + Sort/Select/Batch Bar */}
          <Panel className="overflow-hidden">
            <div className="flex items-center gap-2.5 p-3">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]" />
                <Input
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="搜索游戏角色 ID、站内 ID、昵称、区服或分组"
                  className="pl-10"
                />
              </div>
              <Button
                size="icon"
                className="h-11 w-11 shrink-0 sm:h-9 sm:w-9"
                aria-label="导入或添加角色"
                onClick={() => {
                  setImportInitialMode("wxqrcode");
                  setImportOpen(true);
                }}
              >
                <Plus className="h-5 w-5" />
              </Button>
            </div>

            {/* Multi-condition Status Filter + Group Filter */}
            <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] px-3 py-2 text-[12px]">
              {(
                [
                  { id: "all", label: "全部状态" },
                  { id: "running", label: "调度开启" },
                  { id: "stopped", label: "调度暂停" },
                  { id: "paused_login", label: "暂停上号/冷却" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`rounded-full px-2.5 py-0.5 font-medium transition-colors cursor-pointer ${
                    statusFilter === opt.id
                      ? "bg-[var(--accent-primary)] text-white"
                      : "bg-[var(--surface-fill)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}

              {distinctGroups.length > 0 && (
                <>
                  <span
                    aria-hidden="true"
                    className="mx-1 h-3.5 w-px bg-[var(--border-subtle)]"
                  />
                  <Tag className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                  <button
                    type="button"
                    onClick={() => setActiveGroupFilter("")}
                    className={`rounded-full px-2.5 py-0.5 font-medium transition-colors cursor-pointer ${
                      activeGroupFilter === ""
                        ? "bg-[var(--accent-primary)] text-white"
                        : "bg-[var(--surface-fill)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    全部分组
                  </button>
                  {distinctGroups.map((group) => (
                    <button
                      key={group}
                      type="button"
                      onClick={() =>
                        setActiveGroupFilter((prev) =>
                          prev === group ? "" : group
                        )
                      }
                      className={`rounded-full px-2.5 py-0.5 font-medium transition-colors cursor-pointer ${
                        activeGroupFilter === group
                          ? "bg-[var(--accent-primary)] text-white"
                          : "bg-[var(--surface-fill)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      {group}
                    </button>
                  ))}
                </>
              )}
            </div>

            {/* Sort / Select All / Batch Settings Bar */}
            <div className="grid grid-cols-3 divide-x divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] text-[13px]">
              <div className="flex h-11 items-center justify-center gap-1 px-2 sm:h-10">
                <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
                <select
                  aria-label="角色列表排序方式"
                  value={sortOrder}
                  onChange={(e) =>
                    setSortOrder(e.target.value as RoleSortMode)
                  }
                  className="bg-transparent text-[13px] font-medium text-[var(--ink-primary)] focus:outline-none cursor-pointer"
                >
                  {(
                    ["power_desc", "name", "server", "custom"] as const
                  ).map((mode) => (
                    <option key={mode} value={mode}>
                      {ROLE_SORT_LABELS[mode]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  title="调整自定义排序"
                  aria-label="打开自定义角色排序弹窗"
                  onClick={() => setOrderDialogOpen(true)}
                  className="ml-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--ink-secondary)] hover:bg-[var(--surface-fill)] hover:text-[var(--accent-primary)] cursor-pointer"
                >
                  <ListOrdered className="h-3.5 w-3.5" />
                </button>
              </div>

              <label className="flex h-11 items-center justify-center gap-2 font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--surface-fill)] cursor-pointer sm:h-10">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  disabled={filteredRoles.length === 0}
                  onChange={toggleSelectAllVisible}
                  className="h-4 w-4 accent-[var(--accent-primary)]"
                />
                <span>
                  {hasActiveFilter ? "全选筛选" : "全选"}
                  {validSelectedIds.length > 0
                    ? ` (${validSelectedIds.length})`
                    : ""}
                </span>
              </label>

              <button
                type="button"
                disabled={
                  roles.length === 0 ||
                  (validSelectedIds.length === 0 && filteredRoles.length === 0)
                }
                onClick={handleClickBatchSettings}
                className="flex h-11 items-center justify-center gap-1.5 font-semibold text-[var(--accent-primary)] transition-colors hover:bg-[var(--accent-primary-soft)]/60 disabled:opacity-40 cursor-pointer sm:h-10"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>
                  批量设置
                  {batchButtonCount > 0 ? ` (${batchButtonCount})` : ""}
                </span>
              </button>
            </div>

            {/* P0-02: Hidden Selection Warning Banner */}
            {hiddenSelectedIds.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--status-warn-soft)]/40 px-3 py-2 text-[12px]">
                <span className="text-[var(--ink-primary)]">
                  注意：当前已勾选{" "}
                  <strong className="font-mono">{validSelectedIds.length}</strong>{" "}
                  个角色，其中{" "}
                  <strong className="font-mono text-[var(--status-warn)]">
                    {hiddenSelectedIds.length}
                  </strong>{" "}
                  个被当前筛选/分组隐藏（批量操作将包含所有已勾选角色）。
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedIds(visibleSelectedIds)}
                    className="font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                  >
                    仅保留当前可见 ({visibleSelectedIds.length})
                  </button>
                  <span className="text-[var(--ink-muted)]">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      setKeyword("");
                      setActiveGroupFilter("");
                      setStatusFilter("all");
                    }}
                    className="font-medium text-[var(--ink-secondary)] hover:underline cursor-pointer"
                  >
                    清除筛选
                  </button>
                </div>
              </div>
            )}

            {/* Selected Roles Batch Bar: Group & Permanent Delete */}
            {validSelectedIds.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-fill)]/45 px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12px] font-medium text-[var(--ink-secondary)] tabular-nums">
                    已选 {validSelectedIds.length} 个角色
                    {validSelectedIds.length > BATCH_SETTINGS_MAX_ROLES
                      ? `（超出单批 ${BATCH_SETTINGS_MAX_ROLES} 上限）`
                      : ""}
                    ：
                  </span>
                  <Input
                    value={batchGroupText}
                    onChange={(e) => setBatchGroupText(e.target.value)}
                    placeholder="输入分组标签"
                    maxLength={48}
                    className="h-8 w-36 sm:w-44 text-[12px]"
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    className="shrink-0 whitespace-nowrap"
                    disabled={
                      batchSettingsMutation.isPending ||
                      validSelectedIds.length > BATCH_SETTINGS_MAX_ROLES
                    }
                    onClick={() => void handleApplyBatchGroup(false)}
                  >
                    设为分组
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="shrink-0 whitespace-nowrap"
                    disabled={
                      batchSettingsMutation.isPending ||
                      validSelectedIds.length > BATCH_SETTINGS_MAX_ROLES
                    }
                    onClick={() => void handleApplyBatchGroup(true)}
                  >
                    清除分组
                  </Button>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelectedIds([])}
                  >
                    取消勾选
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={batchDeleting}
                    onClick={() => {
                      setBatchDeleteResults(null);
                      setBatchDeleteDialogOpen(true);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    移入回收站 ({validSelectedIds.length})
                  </Button>
                </div>
              </div>
            )}
          </Panel>

          {/* Role Overview Cards */}
          {rolesQuery.isPending ? (
            <Panel className="p-10 text-center text-[13px] text-[var(--ink-muted)]">
              正在加载角色列表...
            </Panel>
          ) : filteredRoles.length === 0 ? (
            <Panel className="p-10 text-center space-y-3">
              <div className="text-[15px] font-semibold text-[var(--ink-primary)]">
                {roles.length === 0 ? "还没有添加游戏角色" : "没有匹配的角色"}
              </div>
              <p className="text-[13px] text-[var(--ink-secondary)]">
                {roles.length === 0
                  ? "点击右上角「+」支持微信扫码、手动 Token、URL 代理、BIN 文件或批量文本导入。"
                  : "可清空搜索关键词或切换分组/状态筛选查看全部角色。"}
              </p>
              {roles.length === 0 ? (
                <div>
                  <Button
                    size="md"
                    onClick={() => {
                      setImportInitialMode("wxqrcode");
                      setImportOpen(true);
                    }}
                  >
                    <Plus className="h-4 w-4" />
                    添加第一个角色
                  </Button>
                </div>
              ) : (
                <div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setKeyword("");
                      setActiveGroupFilter("");
                      setStatusFilter("all");
                    }}
                  >
                    清空筛选条件
                  </Button>
                </div>
              )}
            </Panel>
          ) : (
            <div className="space-y-4">
              {filteredRoles.map((role) => {
                const settingsMeta = roleSettingsById.get(role.id);
                return (
                  <RoleOverviewCard
                    key={role.id}
                    role={role}
                    selected={validSelectedIds.includes(role.id)}
                    isActiveRole={activeRole?.id === role.id}
                    groupLabel={roleGroups[role.id]}
                    pausedUntil={settingsMeta?.pausedUntil}
                    reconnectAfter={settingsMeta?.reconnectAfter}
                    settingsUpdatedAt={settingsMeta?.updatedAt}
                    updating={updateRoleMutation.isPending}
                    onToggleSelect={() => toggleSelect(role.id)}
                    onSetActive={() =>
                      setActiveRole({
                        id: role.id,
                        name: role.name,
                        server: role.server,
                        connectionState: role.connectionState,
                      })
                    }
                    onToggleAutoTask={(enabled) =>
                      void handleUpdate(role.id, { autoTaskEnabled: enabled })
                    }
                    onEdit={() => setEditRole(role)}
                    onActivate={() => setActivateRole(role)}
                    onOpenQuickAction={(actionId) =>
                      setQuickAction({ role, actionId })
                    }
                    onDelete={() => void handleDelete(role)}
                  />
                );
              })}

              <div className="py-2 text-center text-[12px] text-[var(--ink-muted)] tabular-nums">
                共 {roles.length} 个 · 当前显示 {filteredRoles.length} 个 ·{" "}
                {ROLE_SORT_LABELS[sortOrder]}
              </div>
            </div>
          )}

          {/* P0-02: Explicit Batch Scope Selection Dialog (when no checkboxes selected) */}
          <Dialog
            open={batchScopeDialogOpen}
            onOpenChange={setBatchScopeDialogOpen}
            title="确认批量设置的目标范围"
            description="你尚未勾选具体角色，请明确选择本次批量设置要生效的角色范围（绝不会无提示扩大范围）。"
            maxWidthClassName="sm:max-w-[460px]"
          >
            <div className="space-y-4">
              {hasActiveFilter && filteredRoles.length !== roles.length ? (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      navigateToBatchSettings(
                        filteredRoles.map((r) => r.id),
                        "filtered"
                      )
                    }
                    className="flex w-full items-center justify-between gap-3 rounded-[14px] border border-[var(--accent-primary)]/45 bg-[var(--accent-primary-soft)]/35 px-4 py-3 text-left transition-colors hover:bg-[var(--accent-primary-soft)]/55 cursor-pointer"
                  >
                    <div className="space-y-0.5">
                      <div className="text-[14px] font-semibold text-[var(--ink-primary)]">
                        仅操作当前筛选结果
                      </div>
                      <p className="text-[12px] text-[var(--ink-secondary)]">
                        仅对当前筛选可见的 {filteredRoles.length} 个角色生效
                      </p>
                    </div>
                    <Badge tone="accent" className="tabular-nums">
                      {filteredRoles.length} 个
                    </Badge>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      navigateToBatchSettings(
                        roles.map((r) => r.id),
                        "all"
                      )
                    }
                    className="flex w-full items-center justify-between gap-3 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-4 py-3 text-left transition-colors hover:bg-[var(--surface-fill)]/60 cursor-pointer"
                  >
                    <div className="space-y-0.5">
                      <div className="text-[14px] font-semibold text-[var(--ink-primary)]">
                        操作全部角色
                      </div>
                      <p className="text-[12px] text-[var(--ink-secondary)]">
                        忽略当前筛选，对账号下全部 {roles.length} 个角色生效
                      </p>
                    </div>
                    <Badge tone="neutral" className="tabular-nums">
                      {roles.length} 个
                    </Badge>
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <Alert tone="info">
                    当前未勾选特定角色，即将对账号下全部{" "}
                    <strong className="font-mono">{roles.length}</strong>{" "}
                    个角色进入批量设置（单批上限 {BATCH_SETTINGS_MAX_ROLES} 个）。
                  </Alert>
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => setBatchScopeDialogOpen(false)}
                    >
                      取消
                    </Button>
                    <Button
                      onClick={() =>
                        navigateToBatchSettings(
                          roles.map((r) => r.id),
                          "all"
                        )
                      }
                    >
                      确认进入（{roles.length} 个角色）
                    </Button>
                  </div>
                </div>
              )}

              {hasActiveFilter && filteredRoles.length !== roles.length && (
                <div className="flex justify-end pt-1">
                  <Button
                    variant="secondary"
                    onClick={() => setBatchScopeDialogOpen(false)}
                  >
                    取消
                  </Button>
                </div>
              )}
            </div>
          </Dialog>

          {/* Batch Soft Delete (Move to Trash) Confirmation & Results Dialog */}
          <Dialog
            open={batchDeleteDialogOpen}
            onOpenChange={(open) => {
              if (!batchDeleting) setBatchDeleteDialogOpen(open);
            }}
            title="确认批量移入回收站"
            description="角色移入回收站后将立即停止定时调度与游戏占用；回收站暂不自动清空，可随时恢复（恢复后默认关闭调度）或二次确认永久删除。"
            maxWidthClassName="sm:max-w-[500px]"
          >
            <div className="space-y-4">
              {batchDeleteResults ? (
                <div className="space-y-3">
                  <Alert tone="warn">
                    已移入回收站{" "}
                    {batchDeleteResults.filter((r) => r.status === "deleted").length}{" "}
                    个，失败{" "}
                    {batchDeleteResults.filter((r) => r.status === "failed").length}{" "}
                    个。
                  </Alert>
                  <div className="max-h-52 divide-y divide-[var(--border-subtle)] overflow-y-auto rounded-[12px] border border-[var(--border-subtle)] px-3 text-[12px]">
                    {batchDeleteResults.map((row) => (
                      <div
                        key={row.roleId}
                        className="flex items-center justify-between gap-2 py-2"
                      >
                        <span className="truncate font-medium text-[var(--ink-primary)]">
                          {row.roleName}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          {row.error && (
                            <span className="text-[11px] text-[var(--status-danger)]">
                              {row.error}
                            </span>
                          )}
                          <Badge
                            tone={row.status === "deleted" ? "ok" : "danger"}
                          >
                            {row.status === "deleted" ? "已移入" : "失败"}
                          </Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="secondary"
                      disabled={batchDeleting}
                      onClick={() => setBatchDeleteDialogOpen(false)}
                    >
                      关闭
                    </Button>
                    {batchDeleteResults.some((r) => r.status === "failed") && (
                      <Button
                        variant="danger"
                        disabled={batchDeleting}
                        onClick={() =>
                          void handleExecuteBatchDelete(
                            batchDeleteResults
                              .filter((r) => r.status === "failed")
                              .map((r) => r.roleId)
                          )
                        }
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        仅重试失败项
                      </Button>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  <Alert tone="warn">
                    即将把已勾选的{" "}
                    <strong className="font-mono">{validSelectedIds.length}</strong>{" "}
                    个角色移入回收站并关闭调度。如需彻底清除，请在「回收站」执行永久删除。
                  </Alert>
                  <div className="max-h-40 flex flex-wrap gap-1.5 overflow-y-auto rounded-[10px] bg-[var(--surface-fill)]/55 p-2.5 text-[11px]">
                    {validSelectedIds.map((id) => {
                      const r = roles.find((item) => item.id === id);
                      return (
                        <Badge key={id} tone="neutral">
                          {r ? `${r.name} · ${r.server}` : id}
                        </Badge>
                      );
                    })}
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="secondary"
                      disabled={batchDeleting}
                      onClick={() => setBatchDeleteDialogOpen(false)}
                    >
                      取消
                    </Button>
                    <Button
                      variant="danger"
                      disabled={batchDeleting || validSelectedIds.length === 0}
                      onClick={() =>
                        void handleExecuteBatchDelete(validSelectedIds)
                      }
                    >
                      {batchDeleting
                        ? "处理中..."
                        : `确认移入回收站 (${validSelectedIds.length})`}
                    </Button>
                  </div>
                </>
              )}
            </div>
          </Dialog>

          <RoleOrderDialog
            open={orderDialogOpen}
            onOpenChange={(open) => {
              setOrderDialogOpen(open);
              if (!open) setOrderSaveError(null);
            }}
            roles={sortedAllRoles}
            saving={saveRoleOrderMutation.isPending}
            updatedAt={roleOrderQuery.data?.updatedAt ?? null}
            errorMessage={orderSaveError}
            onSaveOrder={handleSaveCustomOrder}
          />

          <AnnouncementDialog
            open={announcementOpen}
            onOpenChange={setAnnouncementOpen}
          />

          <RoleQuickActionModal
            role={quickAction?.role ?? null}
            actionId={quickAction?.actionId ?? null}
            onClose={() => setQuickAction(null)}
          />

          <TokenImportCenterDialog
            open={importOpen}
            onOpenChange={setImportOpen}
            initialMode={importInitialMode}
            roles={roles}
            submitting={
              createRoleMutation.isPending || batchImportMutation.isPending
            }
            onCreateSingle={handleCreate}
            onBatchImport={handleBatchImport}
            onBinUploaded={(count) => {
              setFeedback({
                tone: "ok",
                message: `已加密上传 ${count} 个完整 BIN 原件至「BIN 仓库」。`,
              });
              setTab("bins");
            }}
            onWxImported={handleWxImported}
          />

          <RoleFormDialog
            open={Boolean(editRole)}
            onOpenChange={(open) => {
              if (!open) setEditRole(null);
            }}
            editingRole={editRole}
            submitting={
              createRoleMutation.isPending || updateRoleMutation.isPending
            }
            onCreate={handleCreate}
            onUpdate={handleUpdate}
          />

          <RoleActivationDialog
            role={activateRole}
            onOpenChange={(open) => {
              if (!open) setActivateRole(null);
            }}
          />
        </div>
      )}

      {tab === "bins" && <BinFilesSection />}

      {tab === "trash" && (
        <RoleTrashSection
          onRoleRestored={(roleName) => {
            setFeedback({
              tone: "ok",
              message: `角色「${roleName}」已从回收站恢复（调度默认关闭）。`,
            });
          }}
        />
      )}
      {tab === "backup" && <BackupRestoreSection roles={roles} />}
    </div>
  );
}

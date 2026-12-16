import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useSearchParams } from "react-router";
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  FileArchive,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  Trash2,
  Unlink,
  Upload,
} from "lucide-react";
import {
  BIN_MAX_BYTES,
  BinUploadSchema,
  H5IdentitySchema,
  type BinFileSummary,
  type H5Identity,
} from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Panel } from "@/components/ui/Panel";
import { apiFetch, ApiClientError } from "@/lib/api-client";
import {
  useBinFilesQuery,
  useDeleteBinMutation,
  useRolesQuery,
  useUpdateBinRoleMutation,
  useUploadBinMutation,
} from "@/features/tokens/api";
import {
  formatBinConflictMessage,
  formatBinIdentityStatusMeta,
  formatBinSlotLabel,
  formatBinSourceLabel,
  formatRoleOptionLabel,
  shouldRequireH5MatchOnRebind,
} from "@/features/tokens/binDisplay";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Middle-truncate long filenames / hashes (lists-and-tables.md › Content):
 * preserves both leading identifier and trailing suffix (.bin).
 */
function formatMiddleEllipsis(
  text: string,
  head = 14,
  tail = 10
): string {
  if (text.length <= head + tail + 1) return text;
  return `${text.slice(0, head)}…${text.slice(-tail)}`;
}

function formatUploadTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function BinFilesSection() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedRoleId = searchParams.get("roleId") ?? "";
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingUploadRoleIdRef = useRef<string | undefined>(undefined);
  const roleSelectId = useId();
  const binsQuery = useBinFilesQuery();
  const rolesQuery = useRolesQuery();
  const uploadMutation = useUploadBinMutation();
  const updateBinRoleMutation = useUpdateBinRoleMutation();
  const deleteMutation = useDeleteBinMutation();

  const [selectedRoleId, setSelectedRoleId] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [linkFilter, setLinkFilter] = useState<"all" | "linked" | "unlinked">("all");
  const [uploadingTargetRoleId, setUploadingTargetRoleId] = useState<string | null>(null);
  const [updatingBinId, setUpdatingBinId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [verifyingBinId, setVerifyingBinId] = useState<string | null>(null);
  const [identityResults, setIdentityResults] = useState<
    Record<string, H5Identity>
  >({});
  const [notice, setNotice] = useState<{
    tone: "info" | "ok" | "warn" | "danger";
    message: string;
  } | null>(null);

  const items = binsQuery.data?.items ?? [];
  const scannedRolesWithoutBin = binsQuery.data?.scannedRolesWithoutBin ?? [];
  const roles = rolesQuery.data?.items ?? [];

  const rolesById = useMemo(
    () => new Map(roles.map((role) => [role.id, role])),
    [roles]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((bin) => {
      if (linkFilter === "linked" && !bin.roleId) return false;
      if (linkFilter === "unlinked" && bin.roleId) return false;
      if (!q) return true;
      const linkedRole = bin.roleId ? rolesById.get(bin.roleId) : undefined;
      return (
        bin.filename.toLowerCase().includes(q) ||
        bin.sha256.toLowerCase().includes(q) ||
        (bin.roleName ?? "").toLowerCase().includes(q) ||
        (bin.fileRoleId ?? "").toLowerCase().includes(q) ||
        (bin.fileServerId != null ? String(bin.fileServerId).includes(q) : false) ||
        (linkedRole?.server ?? "").toLowerCase().includes(q) ||
        (linkedRole?.gameRoleId ?? "").toLowerCase().includes(q)
      );
    });
  }, [items, linkFilter, searchQuery, rolesById]);

  const missingByRoleId = useMemo(
    () => new Map(scannedRolesWithoutBin.map((role) => [role.roleId, role])),
    [scannedRolesWithoutBin]
  );
  const missingRoleIdSet = useMemo(
    () => new Set(scannedRolesWithoutBin.map((role) => role.roleId)),
    [scannedRolesWithoutBin]
  );

  const appliedRequestedRoleRef = useRef<string>("");
  useEffect(() => {
    if (!requestedRoleId || appliedRequestedRoleRef.current === requestedRoleId) {
      return;
    }
    if (
      roles.some((role) => role.id === requestedRoleId) ||
      missingRoleIdSet.has(requestedRoleId)
    ) {
      appliedRequestedRoleRef.current = requestedRoleId;
      setSelectedRoleId(requestedRoleId);
    }
  }, [requestedRoleId, roles, missingRoleIdSet]);

  const clearRequestedRoleParam = () => {
    if (!searchParams.has("roleId")) return;
    const next = new URLSearchParams(searchParams);
    next.delete("roleId");
    setSearchParams(next, { replace: true });
  };

  const handleFileSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    const targetRoleId = pendingUploadRoleIdRef.current;
    pendingUploadRoleIdRef.current = undefined;
    if (!file) return;

    setNotice(null);
    if (file.size === 0) {
      setNotice({ tone: "danger", message: "不允许上传空文件。" });
      return;
    }
    if (file.size > BIN_MAX_BYTES) {
      setNotice({
        tone: "danger",
        message: "单个 BIN 文件大小不能超过 16 MiB。",
      });
      return;
    }

    const validated = BinUploadSchema.safeParse({
      filename: file.name,
      roleId: targetRoleId,
    });
    if (!validated.success) {
      setNotice({
        tone: "danger",
        message:
          "文件名必须以 .bin 结尾，仅允许字母、数字、空格与 _().- 且不能包含路径字符。",
      });
      return;
    }

    setUploadingTargetRoleId(targetRoleId ?? null);
    try {
      const uploaded = await uploadMutation.mutateAsync({
        file,
        roleId: targetRoleId,
      });
      if (requestedRoleId && requestedRoleId === targetRoleId) {
        clearRequestedRoleParam();
      }
      setNotice({
        tone: "ok",
        message: uploaded.roleName
          ? `已加密上传 ${uploaded.filename} 并关联至「${uploaded.roleName}」（SHA-256: ${uploaded.sha256.slice(0, 12)}…）`
          : `已加密上传 ${uploaded.filename}（SHA-256: ${uploaded.sha256.slice(0, 12)}…）`,
      });
    } catch (error) {
      const targetScannedRole = targetRoleId
        ? missingByRoleId.get(targetRoleId)
        : undefined;
      if (error instanceof ApiClientError && error.status === 409) {
        setNotice({
          tone: "warn",
          message: formatBinConflictMessage(error.message, targetScannedRole),
        });
      } else {
        setNotice({
          tone: "danger",
          message:
            error instanceof ApiClientError
              ? error.message
              : "上传 BIN 文件失败，请稍后重试。",
        });
      }
    } finally {
      setUploadingTargetRoleId(null);
    }
  };

  const handleRebindRole = async (
    bin: BinFileSummary,
    nextRoleId: string | null
  ) => {
    if ((bin.roleId ?? null) === nextRoleId) return;
    setNotice(null);
    setUpdatingBinId(bin.id);
    const requireH5Match = shouldRequireH5MatchOnRebind(
      bin.roleId,
      nextRoleId,
      missingRoleIdSet
    );
    try {
      const updated = await updateBinRoleMutation.mutateAsync({
        binId: bin.id,
        roleId: nextRoleId,
        requireH5Match: requireH5Match ? true : undefined,
      });
      setNotice({
        tone: "ok",
        message: updated.roleName
          ? `已将 ${updated.filename} 改绑至角色「${updated.roleName}」，H5 启动文件选项已同步刷新。`
          : `已解除 ${updated.filename} 的角色关联，H5 启动文件选项已同步刷新。`,
      });
    } catch (error) {
      const targetScannedRole = nextRoleId
        ? missingByRoleId.get(nextRoleId)
        : undefined;
      if (error instanceof ApiClientError && error.status === 409) {
        setNotice({
          tone: "warn",
          message: formatBinConflictMessage(
            error.message,
            requireH5Match ? targetScannedRole : undefined
          ),
        });
      } else {
        setNotice({
          tone: "danger",
          message:
            error instanceof ApiClientError
              ? error.message
              : "更新 BIN 关联角色失败，请稍后重试。",
        });
      }
    } finally {
      setUpdatingBinId(null);
    }
  };

  const handleDelete = async (bin: BinFileSummary) => {
    setNotice(null);
    try {
      await deleteMutation.mutateAsync(bin.id);
      setConfirmDeleteId(null);
      setNotice({ tone: "ok", message: `已删除 ${bin.filename}` });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError
            ? error.message
            : "删除 BIN 文件失败，请稍后重试。",
      });
    }
  };

  const handleCopySha = async (bin: BinFileSummary) => {
    await navigator.clipboard.writeText(bin.sha256);
    setCopiedId(bin.id);
    window.setTimeout(() => setCopiedId(null), 1500);
  };

  const handleVerifyIdentity = async (bin: BinFileSummary) => {
    if (!bin.roleId) return;
    setNotice(null);
    setVerifyingBinId(bin.id);
    try {
      const qs = new URLSearchParams({ binId: bin.id });
      const res = H5IdentitySchema.parse(
        await apiFetch<unknown>(
          `/api/v1/game/roles/${encodeURIComponent(bin.roleId)}/h5/identity?${qs.toString()}`,
          { cache: "no-store" }
        )
      );
      setIdentityResults((prev) => ({ ...prev, [bin.id]: res }));
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError
            ? error.message
            : "核验 BIN 角色身份失败，请稍后重试。",
      });
    } finally {
      setVerifyingBinId(null);
    }
  };

  const formatIdentitySlot = (serverId?: number) => {
    if (serverId === undefined) return "";
    const slot = Math.floor(serverId / 1_000_000);
    return `${formatBinSlotLabel(slot)} · ${serverId}`;
  };

  const renderIdentityBadge = (
    identity?: H5Identity,
    fallbackStatus?: BinFileSummary["identityStatus"],
    fallbackFileRoleId?: string | null
  ) => {
    const state = identity?.state ?? fallbackStatus;
    const roleIdText = identity?.fileRoleId ?? fallbackFileRoleId ?? undefined;
    const meta = formatBinIdentityStatusMeta(state);
    if (!meta) return null;
    if (state === "matched") {
      return (
        <Badge tone="ok" className="text-[11px]">
          <ShieldCheck className="h-3 w-3" />
          {meta.label}
          {roleIdText ? ` · ID ${roleIdText}` : ""}
        </Badge>
      );
    }
    if (state === "mismatch") {
      return (
        <Badge tone="danger" className="text-[11px]">
          <ShieldAlert className="h-3 w-3" />
          {meta.label}
        </Badge>
      );
    }
    if (state === "unverified") {
      return (
        <Badge tone="warn" className="text-[11px]">
          <ShieldQuestion className="h-3 w-3" />
          {meta.label}
        </Badge>
      );
    }
    return (
      <Badge tone="warn" className="text-[11px]">
        {meta.label}
      </Badge>
    );
  };

  const triggerUpload = (roleIdOverride?: string) => {
    pendingUploadRoleIdRef.current =
      roleIdOverride !== undefined
        ? roleIdOverride || undefined
        : selectedRoleId || undefined;
    fileInputRef.current?.click();
  };

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept=".bin"
        onChange={handleFileSelected}
        className="sr-only"
      />

      {/* Apple Inset Grouped Upload Header (Compact full-width touch controls / Regular inline toolbar) */}
      <Panel className="p-4 sm:p-5">
        <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--ink-primary)] md:text-[15px]">
                BIN 文件仓库
              </h3>
              <Badge tone="ok" className="text-[11px]">
                <ShieldCheck className="h-3 w-3" />
                AES-256-GCM
              </Badge>
            </div>
            <p className="text-[13px] leading-[18px] text-[var(--ink-secondary)] md:text-[12px]">
              集中托管角色关联的完整 .bin 数据包（单文件上限 16 MiB），列表直接展示文件来源、解析身份与分号元数据（不替代 H5 启动实时核验）。
            </p>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center lg:shrink-0">
            <label htmlFor={roleSelectId} className="sr-only">
              上传时关联的角色（可选）
            </label>
            <select
              id={roleSelectId}
              value={selectedRoleId}
              onChange={(e) => setSelectedRoleId(e.target.value)}
              disabled={uploadMutation.isPending}
              className="w-full rounded-[12px] border border-transparent bg-[var(--surface-fill)] px-3.5 py-2.5 text-[15px] leading-5 text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:bg-[var(--surface-panel)] focus:outline-none sm:w-[220px] sm:text-[14px] md:rounded-full md:py-2 md:text-[13px]"
            >
              <option value="">上传时不绑定角色</option>
              {roles.map((role) => (
                <option key={role.id} value={role.id}>
                  {formatRoleOptionLabel(role, missingByRoleId, "关联：")}
                </option>
              ))}
            </select>

            <Button
              type="button"
              size="md"
              onClick={() => triggerUpload()}
              disabled={uploadMutation.isPending}
              className="min-h-[44px] w-full shrink-0 sm:w-auto md:min-h-[36px]"
            >
              <Upload className="h-4 w-4 md:h-3.5 md:w-3.5" />
              {uploadMutation.isPending && !uploadingTargetRoleId
                ? "加密上传中..."
                : "上传完整 .bin 文件"}
            </Button>
          </div>
        </div>
      </Panel>

      {notice && (
        <div role="status" aria-live="polite">
          <Alert tone={notice.tone}>{notice.message}</Alert>
        </div>
      )}

      {binsQuery.isError && (
        <Alert tone="danger" title="加载 BIN 文件列表失败">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {binsQuery.error instanceof ApiClientError
                ? binsQuery.error.message
                : "无法读取 /api/v1/bins，请确认后端服务运行正常。"}
            </span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void binsQuery.refetch()}
            >
              重试
            </Button>
          </div>
        </Alert>
      )}

      {scannedRolesWithoutBin.length > 0 && (
        <Panel className="overflow-hidden">
          <div className="border-b border-[var(--border-subtle)] px-4 py-3.5 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-[var(--status-warn)]" />
                <h4 className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--ink-primary)] md:text-[14px]">
                  待补传 BIN 的扫码角色
                </h4>
                <Badge tone="warn" className="text-[11px] tabular-nums">
                  {scannedRolesWithoutBin.length} 个
                </Badge>
              </div>
              {requestedRoleId && missingByRoleId.has(requestedRoleId) && (
                <button
                  type="button"
                  onClick={clearRequestedRoleParam}
                  className="text-[12px] font-medium text-[var(--ink-secondary)] transition-colors hover:text-[var(--ink-primary)] cursor-pointer"
                >
                  清除定位
                </button>
              )}
            </div>
            <p className="mt-1 text-[13px] leading-[18px] text-[var(--ink-secondary)] md:text-[12px]">
              以下扫码角色当前缺少已关联的登录 BIN（例如已解绑、已删除原文件，或来自旧版/外部导入）；可在此直接补传 .bin 原件，或通过微信重新扫码自动补存。服务端上传与改绑时会自动校验角色 ID、区服与分号，防止串号。
            </p>
          </div>

          <div className="divide-y divide-[var(--border-subtle)]">
            {scannedRolesWithoutBin.map((role) => {
              const isHighlighted = requestedRoleId === role.roleId;
              const isUploadingThisRole =
                uploadMutation.isPending && uploadingTargetRoleId === role.roleId;
              return (
                <div
                  key={role.roleId}
                  className={`flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5 ${
                    isHighlighted ? "bg-[var(--accent-primary-soft)]/35" : ""
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-[14px] font-semibold text-[var(--ink-primary)]">
                        {role.roleName}
                      </span>
                      <Badge
                        tone="neutral"
                        className="font-mono text-[11px] tabular-nums"
                      >
                        {role.server} · {formatBinSlotLabel(role.slot)}
                      </Badge>
                      {isHighlighted && (
                        <Badge tone="accent" className="text-[11px]">
                          当前前往
                        </Badge>
                      )}
                    </div>
                    <div className="font-mono text-[12px] text-[var(--ink-secondary)] tabular-nums">
                      角色 ID {role.gameRoleId}
                    </div>
                  </div>

                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={uploadMutation.isPending}
                    aria-label={`为 ${role.roleName}（${role.server}，${formatBinSlotLabel(role.slot)}）补传 .bin 文件`}
                    onClick={() => triggerUpload(role.roleId)}
                    className="min-h-[44px] w-full shrink-0 sm:w-auto md:min-h-[32px]"
                  >
                    <Upload className="h-4 w-4 md:h-3.5 md:w-3.5" />
                    {isUploadingThisRole ? "校验并上传中..." : "补传 .bin"}
                  </Button>
                </div>
              );
            })}
          </div>
        </Panel>
      )}

      {/* Section Header + Search / Link Status Filter */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between px-1">
        <div className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-[var(--ink-secondary)]">
          <span>已加密文件</span>
          <span className="font-mono text-[12px] text-[var(--ink-muted)] tabular-nums">
            {filteredItems.length} / {items.length} 个
          </span>
          <div className="flex items-center gap-1 rounded-full bg-[var(--surface-fill)] p-0.5 text-[11px]">
            {(
              [
                ["all", "全部"],
                ["linked", "已关联"],
                ["unlinked", "未关联"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setLinkFilter(key)}
                className={`cursor-pointer rounded-full px-2.5 py-0.5 font-medium transition-colors ${
                  linkFilter === key
                    ? "bg-[var(--surface-panel)] text-[var(--ink-primary)] shadow-xs"
                    : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-56 sm:flex-initial">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜文件名 / 角色 / 游戏 ID / 区服"
              className="h-9 pl-8 text-[12px]"
            />
          </div>
          <button
            type="button"
            aria-label="刷新 BIN 文件与角色列表"
            onClick={() => {
              void binsQuery.refetch();
              void rolesQuery.refetch();
            }}
            className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium text-[var(--accent-primary)] transition-colors hover:bg-[var(--surface-fill)] active:scale-95 md:min-h-[32px] md:text-[12px] cursor-pointer"
          >
            <RefreshCw
              className={`h-4 w-4 md:h-3.5 md:w-3.5 ${binsQuery.isFetching || rolesQuery.isFetching ? "animate-spin" : ""}`}
            />
            <span>刷新</span>
          </button>
        </div>
      </div>

      {/* Loading / Empty States */}
      {binsQuery.isPending ? (
        <Panel className="p-8 text-center text-[13px] text-[var(--ink-muted)]">
          正在加载 BIN 文件列表...
        </Panel>
      ) : items.length === 0 ? (
        <Panel className="flex flex-col items-center gap-3 px-6 py-10 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-[14px] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]">
            <FileArchive className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <div className="text-[15px] font-semibold text-[var(--ink-primary)]">
              还没有保存 BIN 文件
            </div>
            <p className="max-w-sm text-[13px] leading-[18px] text-[var(--ink-secondary)]">
              上传完整 .bin 原件并关联对应角色后，即可在工作台一键启动 H5 游戏。
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={() => triggerUpload()}
            disabled={uploadMutation.isPending}
            className="min-h-[44px] md:min-h-[36px]"
          >
            <Upload className="h-4 w-4" />
            上传第一个 .bin 文件
          </Button>
        </Panel>
      ) : filteredItems.length === 0 ? (
        <Panel className="p-8 text-center space-y-2">
          <div className="text-[14px] font-medium text-[var(--ink-primary)]">
            没有匹配的 BIN 文件
          </div>
          <p className="text-[12px] text-[var(--ink-secondary)]">
            当前筛选条件下无结果，可清空搜索词或切换关联状态筛选。
          </p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              setSearchQuery("");
              setLinkFilter("all");
            }}
          >
            重置筛选
          </Button>
        </Panel>
      ) : (
        <>
          {/* Mobile / Compact View: Native iOS Inset Grouped Cards (Zero horizontal scroll) */}
          <div className="space-y-3 md:hidden">
            {filteredItems.map((bin) => {
              const isUpdating = updatingBinId === bin.id;
              const isConfirmingDelete = confirmDeleteId === bin.id;
              const isCopied = copiedId === bin.id;
              const linkedRole = bin.roleId ? rolesById.get(bin.roleId) : undefined;
              const identity = identityResults[bin.id];
              const sourceLabel = formatBinSourceLabel(bin.source);
              const displayServerId = identity?.fileServerId ?? bin.fileServerId ?? undefined;
              const displayFileRoleId = identity?.fileRoleId ?? bin.fileRoleId ?? undefined;
              return (
                <Panel key={bin.id} className="overflow-hidden">
                  {/* Card Identity Row */}
                  <div className="flex items-start gap-3 p-4">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]">
                      <FileArchive className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <span
                          title={bin.filename}
                          className="min-w-0 break-all font-mono text-[14px] font-semibold leading-[20px] text-[var(--ink-primary)]"
                        >
                          {formatMiddleEllipsis(bin.filename, 14, 12)}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          {sourceLabel && (
                            <Badge
                              tone={bin.source === "wechat_direct_scan" ? "accent" : "neutral"}
                              className="text-[10px]"
                            >
                              {sourceLabel}
                            </Badge>
                          )}
                          <Badge
                            tone={bin.roleId ? "ok" : "neutral"}
                            className="text-[11px]"
                          >
                            {bin.roleId ? "已关联" : "未关联"}
                          </Badge>
                        </div>
                      </div>
                      {(linkedRole || displayFileRoleId || displayServerId != null || bin.slot != null) && (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[var(--ink-secondary)]">
                          {linkedRole && <span>{linkedRole.server}</span>}
                          {(linkedRole?.gameRoleId || displayFileRoleId) && (
                            <span className="font-mono tabular-nums">
                              ID {linkedRole?.gameRoleId ?? displayFileRoleId}
                            </span>
                          )}
                          {displayServerId != null ? (
                            <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                              {formatIdentitySlot(displayServerId)}
                            </span>
                          ) : bin.slot != null ? (
                            <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                              {formatBinSlotLabel(bin.slot)}
                            </span>
                          ) : null}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[12px] text-[var(--ink-secondary)] tabular-nums">
                        <span>{formatBytes(bin.sizeBytes)}</span>
                        <span aria-hidden="true" className="text-[var(--border-strong)]">
                          ·
                        </span>
                        <span>{formatUploadTime(bin.uploadedAt)}</span>
                        {renderIdentityBadge(identity, bin.identityStatus, bin.fileRoleId)}
                      </div>
                    </div>
                  </div>

                  {/* Inset Grouped Metadata & Role Binding Rows */}
                  <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                    {/* Role Binding Control */}
                    <div className="space-y-1.5 px-4 py-3">
                      <div className="flex items-center justify-between text-[12px] font-medium text-[var(--ink-secondary)]">
                        <span>关联角色</span>
                        {bin.roleId && (
                          <button
                            type="button"
                            disabled={isUpdating}
                            onClick={() => void handleRebindRole(bin, null)}
                            className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent-primary)] disabled:opacity-40 cursor-pointer"
                          >
                            <Unlink className="h-3.5 w-3.5" />
                            解除关联
                          </button>
                        )}
                      </div>
                      <select
                        aria-label={`修改 ${bin.filename} 关联角色`}
                        value={bin.roleId ?? ""}
                        disabled={isUpdating}
                        onChange={(e) =>
                          void handleRebindRole(bin, e.target.value || null)
                        }
                        className="w-full rounded-[10px] border border-transparent bg-[var(--surface-fill)] px-3 py-2.5 text-[16px] leading-5 text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:bg-[var(--surface-panel)] focus:outline-none sm:text-[14px]"
                      >
                        <option value="">未绑定角色</option>
                        {roles.map((role) => (
                          <option key={role.id} value={role.id}>
                            {formatRoleOptionLabel(role, missingByRoleId)}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* SHA-256 Tap-to-Copy Row */}
                    <button
                      type="button"
                      onClick={() => void handleCopySha(bin)}
                      aria-label={`复制 ${bin.filename} 的完整 SHA-256 校验值`}
                      className="flex min-h-[44px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors active:bg-[var(--surface-fill)] cursor-pointer"
                    >
                      <span className="text-[13px] font-medium text-[var(--ink-secondary)]">
                        SHA-256
                      </span>
                      <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[13px] text-[var(--ink-primary)] tabular-nums">
                        <span className="truncate text-[var(--ink-muted)]">
                          {formatMiddleEllipsis(bin.sha256, 8, 6)}
                        </span>
                        {isCopied ? (
                          <span className="inline-flex shrink-0 items-center gap-0.5 text-[12px] font-medium text-[var(--status-ok)]">
                            <Check className="h-3.5 w-3.5" />
                            已复制
                          </span>
                        ) : (
                          <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
                        )}
                      </span>
                    </button>
                  </div>

                  {/* Action Footer (Equal-size 44px touch targets + inline destructive confirm) */}
                  <div className="border-t border-[var(--border-subtle)] bg-[var(--surface-fill)]/35 px-4 py-3">
                    {isConfirmingDelete ? (
                      <div className="space-y-2.5">
                        <p className="text-[13px] font-medium text-[var(--status-danger)]">
                          确认永久删除此加密 BIN 文件？该操作不可撤销。
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          <Button
                            type="button"
                            variant="secondary"
                            size="md"
                            disabled={deleteMutation.isPending}
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[44px] w-full"
                          >
                            取消
                          </Button>
                          <Button
                            type="button"
                            variant="danger"
                            size="md"
                            disabled={deleteMutation.isPending}
                            onClick={() => void handleDelete(bin)}
                            className="min-h-[44px] w-full"
                          >
                            确认删除
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div
                        className={`grid gap-2 ${bin.roleId ? "grid-cols-3" : "grid-cols-2"}`}
                      >
                        {bin.roleId && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="md"
                            disabled={verifyingBinId === bin.id}
                            onClick={() => void handleVerifyIdentity(bin)}
                            className="min-h-[44px] w-full"
                          >
                            <ShieldCheck className="h-4 w-4" />
                            {verifyingBinId === bin.id ? "核验中" : "核验"}
                          </Button>
                        )}
                        <Button
                          variant="secondary"
                          size="md"
                          asChild
                          className="min-h-[44px] w-full"
                        >
                          <a
                            href={`/api/v1/bins/${encodeURIComponent(bin.id)}/download`}
                            download={bin.filename}
                            className="no-underline"
                          >
                            <Download className="h-4 w-4" />
                            下载
                          </a>
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="md"
                          disabled={deleteMutation.isPending}
                          onClick={() => setConfirmDeleteId(bin.id)}
                          className="min-h-[44px] w-full text-[var(--status-danger)]"
                        >
                          <Trash2 className="h-4 w-4" />
                          删除
                        </Button>
                      </div>
                    )}
                  </div>
                </Panel>
              );
            })}
          </div>

          {/* Desktop / Regular View: Structured 2-row Inset Grouped List (never clips actions or select text) */}
          <Panel className="hidden overflow-hidden md:block">
            <div className="divide-y divide-[var(--border-subtle)]">
              {filteredItems.map((bin) => {
                const isUpdating = updatingBinId === bin.id;
                const isConfirmingDelete = confirmDeleteId === bin.id;
                const linkedRole = bin.roleId ? rolesById.get(bin.roleId) : undefined;
                const identity = identityResults[bin.id];
                const sourceLabel = formatBinSourceLabel(bin.source);
                const displayServerId = identity?.fileServerId ?? bin.fileServerId ?? undefined;
                const displayFileRoleId = identity?.fileRoleId ?? bin.fileRoleId ?? undefined;
                return (
                  <div
                    key={bin.id}
                    className="px-4 py-3.5 transition-colors hover:bg-[var(--surface-fill)]/30"
                  >
                    {/* Top Row: File Identity + Always-Visible Verify / Download & Delete Actions */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                        <FileArchive className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
                        <span
                          title={bin.filename}
                          className="min-w-0 truncate font-mono text-[13px] font-semibold text-[var(--ink-primary)]"
                        >
                          {formatMiddleEllipsis(bin.filename, 18, 12)}
                        </span>
                        {sourceLabel && (
                          <Badge
                            tone={bin.source === "wechat_direct_scan" ? "accent" : "neutral"}
                            className="shrink-0 text-[10px]"
                          >
                            {sourceLabel}
                          </Badge>
                        )}
                        <Badge
                          tone={bin.roleId ? "ok" : "neutral"}
                          className="shrink-0 text-[11px]"
                        >
                          {bin.roleId ? "已关联" : "未关联"}
                        </Badge>
                        {linkedRole ? (
                          <span className="font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
                            {linkedRole.server}
                            {linkedRole.gameRoleId ? ` · ID ${linkedRole.gameRoleId}` : ""}
                          </span>
                        ) : displayFileRoleId ? (
                          <span className="font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
                            文件 ID {displayFileRoleId}
                          </span>
                        ) : null}
                        {renderIdentityBadge(identity, bin.identityStatus, bin.fileRoleId)}
                        {displayServerId != null ? (
                          <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                            {formatIdentitySlot(displayServerId)}
                          </span>
                        ) : bin.slot != null ? (
                          <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                            {formatBinSlotLabel(bin.slot)}
                          </span>
                        ) : null}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {isConfirmingDelete ? (
                          <>
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              disabled={deleteMutation.isPending}
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              取消
                            </Button>
                            <Button
                              type="button"
                              variant="danger"
                              size="sm"
                              disabled={deleteMutation.isPending}
                              onClick={() => void handleDelete(bin)}
                            >
                              确认删除
                            </Button>
                          </>
                        ) : (
                          <>
                            {bin.roleId && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={verifyingBinId === bin.id}
                                onClick={() => void handleVerifyIdentity(bin)}
                              >
                                <ShieldCheck className="h-3.5 w-3.5" />
                                {verifyingBinId === bin.id ? "核验中..." : "核验身份"}
                              </Button>
                            )}
                            <Button variant="ghost" size="sm" asChild>
                              <a
                                href={`/api/v1/bins/${encodeURIComponent(bin.id)}/download`}
                                download={bin.filename}
                                className="no-underline"
                              >
                                <Download className="h-3.5 w-3.5" />
                                下载
                              </a>
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setConfirmDeleteId(bin.id)}
                              disabled={deleteMutation.isPending}
                              aria-label={`删除 ${bin.filename}`}
                              className="text-[var(--status-danger)] hover:text-[var(--status-danger)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              删除
                            </Button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Bottom Row: Role Selector + Size / SHA-256 / Upload Time */}
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="shrink-0 text-[12px] text-[var(--ink-secondary)]">
                          关联角色
                        </span>
                        <select
                          aria-label={`修改 ${bin.filename} 关联角色`}
                          value={bin.roleId ?? ""}
                          disabled={isUpdating}
                          onChange={(e) =>
                            void handleRebindRole(bin, e.target.value || null)
                          }
                          className="w-[220px] max-w-full rounded-[8px] border border-transparent bg-[var(--surface-fill)] px-2.5 py-1.5 text-[12px] leading-5 text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:bg-[var(--surface-panel)] focus:outline-none"
                        >
                          <option value="">未绑定角色</option>
                          {roles.map((role) => (
                            <option key={role.id} value={role.id}>
                              {formatRoleOptionLabel(role, missingByRoleId)}
                            </option>
                          ))}
                        </select>
                        {bin.roleId && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={isUpdating}
                            aria-label={`解除 ${bin.filename} 的角色关联`}
                            title="解除关联"
                            onClick={() => void handleRebindRole(bin, null)}
                          >
                            <Unlink className="h-3.5 w-3.5 text-[var(--ink-secondary)]" />
                            解绑
                          </Button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[12px] text-[var(--ink-muted)] tabular-nums">
                        <span className="text-[var(--ink-secondary)]">
                          {formatBytes(bin.sizeBytes)}
                        </span>
                        <span aria-hidden="true" className="text-[var(--border-strong)]">
                          ·
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopySha(bin)}
                          title={`点击复制完整 SHA-256: ${bin.sha256}`}
                          className="inline-flex items-center gap-1 rounded-[6px] px-1.5 py-0.5 transition-colors hover:bg-[var(--surface-fill)] hover:text-[var(--ink-primary)] cursor-pointer"
                        >
                          <span>{formatMiddleEllipsis(bin.sha256, 8, 6)}</span>
                          {copiedId === bin.id ? (
                            <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <span aria-hidden="true" className="text-[var(--border-strong)]">
                          ·
                        </span>
                        <span>{formatUploadTime(bin.uploadedAt)}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}

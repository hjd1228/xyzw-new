import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { FileArchive, Play, Plus, RefreshCw, SlidersHorizontal, X } from "lucide-react";
import { H5FeatureIdSchema, type RoleSummary } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { checkH5Client } from "@/features/game/h5Client";
import {
  checkH5FeatureAdditionConflicts,
  findH5PresetConflicts,
  formatH5ConflictLabel,
  missingH5Requirements,
  type H5ConflictPair,
} from "@/features/game/h5Features";
import {
  closeGameWindow,
  focusGameWindow,
  openGameWindow,
  useH5Window,
} from "@/features/game/h5Window";
import { useBinFilesQuery, useUpdateBinRoleMutation } from "@/features/tokens/api";
import { formatBinSourceLabel } from "@/features/tokens/binDisplay";
import { formatShanghaiDateTime } from "@/features/game/warAnalytics";
import { ApiClientError } from "@/lib/api-client";
import {
  useH5FeaturesQuery,
  useH5IdentityQuery,
  useH5PresetQuery,
  useH5StatusQuery,
  useSaveH5PresetMutation,
} from "@/features/game/api";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function slotLabel(serverId?: number) {
  if (serverId === undefined) return "分号待核实";
  const slot = Math.floor(serverId / 1_000_000);
  return (["基础位", "分号 1", "分号 2"][slot] ?? "未知分号") + " · " + serverId;
}

interface Props {
  role: RoleSummary;
  onClose: () => void;
  closeOnLaunch?: boolean;
}

export function H5LaunchModalContent({
  role,
  onClose,
  closeOnLaunch = true,
}: Props) {
  const status = useH5StatusQuery(role.id);
  const binsQuery = useBinFilesQuery();
  const presetQuery = useH5PresetQuery(role.id);
  const featuresQuery = useH5FeaturesQuery(true);
  const savePresetMutation = useSaveH5PresetMutation(role.id);
  const linkFile = useUpdateBinRoleMutation();
  const [presetInput, setPresetInput] = useState("");
  const [presetError, setPresetError] = useState<string | null>(null);
  const [pendingConflicts, setPendingConflicts] = useState<H5ConflictPair[]>([]);
  const binSelectId = useId();
  const files = binsQuery.data?.items ?? [];
  const scannedRolesWithoutBin = binsQuery.data?.scannedRolesWithoutBin ?? [];
  const isScannedRoleWithoutBin = scannedRolesWithoutBin.some(
    (item) => item.roleId === role.id
  );
  const roleBins = files.filter((bin) => bin.roleId === role.id);
  const unlinked = files.filter((bin) => bin.roleId === null);
  const [candidateSelection, setCandidateSelection] = useState("");
  const candidate = roleBins.length
    ? undefined
    : unlinked.length === 1
      ? unlinked[0]
      : unlinked.find((file) => file.id === candidateSelection);
  const [selectedBinId, setSelectedBinId] = useState("");
  const effectiveBinId = roleBins.length === 1 ? roleBins[0]?.id
    : roleBins.length > 1 && roleBins.some((bin) => bin.id === selectedBinId) ? selectedBinId : undefined;
  const effectiveBin = effectiveBinId ? roleBins.find((bin) => bin.id === effectiveBinId) : undefined;
  const client = useQuery({
    queryKey: ["game", "h5", "client"],
    queryFn: ({ signal }) => checkH5Client(signal),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const clientReady = client.isSuccess && !client.isFetching && client.data === null;
  const identity = useH5IdentityQuery(
    role.id,
    candidate ? { candidateId: candidate.id } : { binId: effectiveBinId },
    binsQuery.isSuccess && !binsQuery.isFetching
  );
  const account = identity.data;
  const gameWindow = useH5Window(role.id);
  const [confirmed, setConfirmed] = useState("");
  const confirmation = JSON.stringify([
    role.id,
    effectiveBinId,
    account?.gameRoleId,
    account?.serverId,
    account?.fileRoleId,
    account?.fileServerId,
  ]);
  const verified =
    !!effectiveBinId &&
    account?.state === "matched" &&
    account.binId === effectiveBinId &&
    !identity.isFetching &&
    !identity.isError &&
    binsQuery.isSuccess &&
    !binsQuery.isFetching;
  const canLink =
    candidate &&
    account?.state === "matched" &&
    account.binId === candidate.id &&
    !identity.isFetching &&
    !identity.isError &&
    !binsQuery.isFetching &&
    !gameWindow?.active &&
    !linkFile.isPending;
  async function linkCandidate() {
    if (!canLink || !candidate) return;
    setNotice(null);
    setConfirmed("");
    try {
      await linkFile.mutateAsync({ binId: candidate.id, roleId: role.id, requireH5Match: true });
      setSelectedBinId(candidate.id);
    } catch (error) {
      setNotice({
        tone: "danger",
        message: error instanceof ApiClientError ? error.message : "关联失败，请重新核对文件。",
      });
      void binsQuery.refetch();
    }
  }
  const blocked = status.isError
    ? "无法读取 H5 启动状态。"
    : status.data
      ? {
          paused: "角色已暂停或处于防顶号时段。",
          busy: "角色正在执行任务或已开启游戏画面。",
          ready: "",
        }[status.data.state]
      : "正在检查 H5 启动状态…";

  const [notice, setNotice] = useState<{
    tone: "ok" | "info" | "danger";
    message: string;
  } | null>(null);

  const savedPresetIds = presetQuery.data?.enabled ?? [];
  const allFeatures = featuresQuery.data?.items ?? [];
  const missingRequirements = missingH5Requirements(savedPresetIds, allFeatures);
  const canLaunch =
    verified &&
    confirmed === confirmation &&
    !blocked &&
    missingRequirements.length === 0 &&
    clientReady;

  function handleLaunch() {
    if (!canLaunch || !effectiveBinId) return;
    setNotice(null);
    setConfirmed("");
    openGameWindow(role.id, effectiveBinId, {
      name: role.name,
      server: role.server,
      enabled: presetQuery.data?.enabled,
    });
    if (closeOnLaunch) {
      onClose();
    }
  }

  const publishedFeatures = allFeatures.filter((item) => item.published);
  const publishedIdSet = new Set(publishedFeatures.map((item) => item.id));
  const existingConflicts = findH5PresetConflicts(savedPresetIds, allFeatures);

  async function saveNextPresetIds(next: string[]) {
    const missing = missingH5Requirements(next, allFeatures);
    if (missing.length) {
      setPresetError(missing.join("；"));
      return false;
    }
    try {
      await savePresetMutation.mutateAsync({ enabled: next });
      setPendingConflicts([]);
      return true;
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 409) {
        void featuresQuery.refetch();
        void presetQuery.refetch();
        setPresetError(
          `扩展配置有变化（409）：${error.message}。已刷新服务端清单和当前预设，请核对后再保存。`
        );
        return false;
      }
      setPresetError(
        error instanceof ApiClientError
          ? error.message
          : "更新 H5 预设失败，请稍后重试。"
      );
      return false;
    }
  }

  async function handleToggleFeatureId(id: string) {
    setPresetError(null);
    setPendingConflicts([]);
    const exists = savedPresetIds.includes(id);
    if (!exists) {
      const conflicts = checkH5FeatureAdditionConflicts(
        id,
        savedPresetIds,
        allFeatures
      );
      if (conflicts.length > 0) {
        setPendingConflicts(conflicts);
        setPresetError(
          `无法同时启用：${conflicts.map(formatH5ConflictLabel).join("；")}。请先手动移除已选冲突项。`
        );
        return;
      }
    }
    const next = exists
      ? savedPresetIds.filter((item) => item !== id)
      : [...savedPresetIds, id];
    await saveNextPresetIds(next);
  }

  async function handleAddPresetId() {
    setPresetError(null);
    setPendingConflicts([]);
    const trimmed = presetInput.trim().toLowerCase();
    const parsed = H5FeatureIdSchema.safeParse(trimmed);
    if (!parsed.success) {
      setPresetError("功能编号格式需为 d1~d13、f1~f5 或 e1~e9。");
      return;
    }
    if (savedPresetIds.includes(parsed.data)) {
      setPresetInput("");
      return;
    }
    const conflicts = checkH5FeatureAdditionConflicts(
      parsed.data,
      savedPresetIds,
      allFeatures
    );
    if (conflicts.length > 0) {
      setPendingConflicts(conflicts);
      setPresetError(
        `手填编号存在互斥冲突：${conflicts.map(formatH5ConflictLabel).join("；")}。请先移除冲突项，不会自动替你选择。`
      );
      return;
    }
    const ok = await saveNextPresetIds([...savedPresetIds, parsed.data]);
    if (ok) {
      setPresetInput("");
    }
  }

  async function handleRemovePresetId(id: string) {
    setPresetError(null);
    setPendingConflicts([]);
    await saveNextPresetIds(savedPresetIds.filter((item) => item !== id));
  }

  const refreshAllH5State = () => {
    setNotice(null);
    void binsQuery.refetch();
    void status.refetch();
    void identity.refetch();
    void client.refetch();
    void presetQuery.refetch();
    void featuresQuery.refetch();
  };

  return (
    <div className="space-y-4">
      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

      {gameWindow?.active ? (
        <Alert tone="info" title="工作台内嵌游戏">
          {gameWindow.message} 收起面板或切换工作台页面时游戏会继续运行。
        </Alert>
      ) : (
        <>
          {gameWindow?.message && <Alert tone="info">{gameWindow.message}</Alert>}
          {blocked && <Alert tone="info">{blocked}</Alert>}
        </>
      )}
      {!clientReady &&
        (client.isFetching ? (
          <p role="status" className="text-xs text-[var(--ink-secondary)]">
            正在检查游戏入口…
          </p>
        ) : (
          <Alert tone="warn" title={client.data ?? "无法检查游戏入口。"}>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => void client.refetch()}>
                重新检查
              </Button>
            </div>
          </Alert>
        ))}

      <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-4 py-3">
        <div className="mb-3 space-y-1 border-b border-[var(--border-subtle)] pb-3">
          <h3 className="text-sm font-semibold">确认登录角色</h3>
          <p className="text-sm">
            {role.name} · {role.server}
          </p>
          <p className="text-xs tabular-nums text-[var(--ink-secondary)]">
            角色 ID {account?.gameRoleId ?? "待核实"} · {slotLabel(account?.serverId)}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--ink-primary)]">
            <FileArchive className="h-4 w-4 text-[var(--ink-secondary)]" />
            <label htmlFor={roleBins.length > 1 ? binSelectId : undefined}>启动文件（BIN）</label>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {roleBins.length === 0 ? (
              <Badge tone="warn">缺少文件</Badge>
            ) : roleBins.length === 1 ? (
              <Badge tone="ok">已关联 · 已有文件</Badge>
            ) : (
              <Badge tone="neutral" className="tabular-nums">
                已有文件（{roleBins.length} 个）
              </Badge>
            )}
            {effectiveBinId && !identity.isFetching && !identity.isError && account && (
              <Badge
                tone={
                  account.state === "matched"
                    ? "ok"
                    : account.state === "mismatch"
                      ? "danger"
                      : "warn"
                }
              >
                {account.state === "matched"
                  ? "身份已核实"
                  : account.state === "mismatch"
                    ? "文件身份不匹配"
                    : account.state === "unverified"
                      ? "文件身份待核实"
                      : "缺少文件"}
              </Badge>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={binsQuery.isFetching || identity.isFetching}
              onClick={refreshAllH5State}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${binsQuery.isFetching || identity.isFetching ? "animate-spin" : ""}`}
              />
              刷新
            </Button>
          </div>
        </div>
        {binsQuery.isPending || binsQuery.isFetching ? (
          <p className="mt-1.5 text-xs text-[var(--ink-muted)]">正在读取该角色关联的 BIN 文件…</p>
        ) : binsQuery.isError ? (
          <Alert tone="danger">
            无法读取 BIN 文件列表。
            <Button size="sm" variant="ghost" onClick={() => void binsQuery.refetch()}>
              重试
            </Button>
          </Alert>
        ) : roleBins.length === 0 ? (
          <div className="mt-2 space-y-2 text-xs leading-5 text-[var(--ink-secondary)]">
            <p>
              {files.length === 0
                ? "BIN 仓库暂无文件。微信直连扫码会自动保存并关联登录 BIN；若该角色来自手动导入或原文件已被删除，请前往 BIN 仓库补传 .bin 原件（或通过微信重新扫码补存）。"
                : unlinked.length === 0
                  ? "仓库里的文件均已关联其他角色。当前角色缺少启动文件，可前往 BIN 仓库补传 .bin 原件或通过微信重新扫码补存。"
                  : `当前角色缺少已关联启动文件。仓库中有 ${unlinked.length} 份未关联的 BIN，可直接核对身份后关联，或前往 BIN 仓库补传。`}
            </p>
            {unlinked.length > 1 && (
              <select
                aria-label="核对未关联的 BIN 文件"
                className="h-9 w-full rounded-[10px] bg-[var(--surface-fill)] px-3 text-[13px]"
                value={candidate?.id ?? ""}
                disabled={linkFile.isPending}
                onChange={(event) => {
                  setCandidateSelection(event.target.value);
                  setNotice(null);
                }}
              >
                <option value="">选择文件核对角色</option>
                {unlinked.map((file) => (
                  <option key={file.id} value={file.id}>
                    {file.filename} · {formatBytes(file.sizeBytes)} · {file.sha256.slice(0, 8)}
                  </option>
                ))}
              </select>
            )}
            {candidate && (
              <>
                {unlinked.length === 1 && (
                  <p className="break-all">
                    {candidate.filename} · {formatBytes(candidate.sizeBytes)}
                  </p>
                )}
                {identity.isFetching ? (
                  <p role="status">正在核对文件归属…</p>
                ) : identity.isError ? (
                  <Alert tone="danger">暂时无法核对这份文件，请刷新后重试。</Alert>
                ) : account?.state === "matched" ? (
                  <Button variant="secondary" size="sm" disabled={!canLink} onClick={linkCandidate}>
                    {linkFile.isPending ? "正在关联…" : "关联已核实的文件"}
                  </Button>
                ) : (
                  <Alert tone="warn">
                    {account?.state === "mismatch"
                      ? "这份文件与目标角色或分号不一致，已禁止关联。"
                      : "无法核实这份文件的角色身份。同区可能有多个角色，仅凭区服无法关联。"}
                  </Alert>
                )}
              </>
            )}
            {candidate && !identity.isFetching && account?.fileServerId && (
              <p className="tabular-nums">
                文件角色 ID {account.fileRoleId ?? "未提供"} · {slotLabel(account.fileServerId)}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" asChild>
                <Link to={`/workspace/tokens?tab=bins&roleId=${encodeURIComponent(role.id)}`}>
                  {isScannedRoleWithoutBin ? "去 BIN 仓库补传" : "打开 BIN 仓库"}
                </Link>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={linkFile.isPending || identity.isFetching}
                onClick={refreshAllH5State}
              >
                刷新状态与文件
              </Button>
            </div>
          </div>
        ) : roleBins.length === 1 && roleBins[0] ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--ink-secondary)]">
            {formatBinSourceLabel(roleBins[0].source) && (
              <Badge tone={roleBins[0].source === "wechat_direct_scan" ? "accent" : "neutral"} className="text-[10px]">
                {formatBinSourceLabel(roleBins[0].source)}
              </Badge>
            )}
            <span className="truncate">{roleBins[0].filename} · {formatBytes(roleBins[0].sizeBytes)} · <span className="font-mono">{roleBins[0].sha256.slice(0, 8)}</span></span>
            <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">更新于 {formatShanghaiDateTime(roleBins[0].uploadedAt)}</span>
          </div>
        ) : (
          <div className="mt-2 space-y-1.5">
            <select id={binSelectId} value={effectiveBinId ?? ""} disabled={gameWindow?.active}
              onChange={(event) => { setSelectedBinId(event.target.value); setConfirmed(""); }}
              className="h-9 w-full rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-fill)] px-3 text-[13px] text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]">
              <option value="">选择启动文件</option>
              {roleBins.map((bin) => (
                <option key={bin.id} value={bin.id}>
                  {formatBinSourceLabel(bin.source) ? `[${formatBinSourceLabel(bin.source)}] ` : ""}{bin.filename} ({formatBytes(bin.sizeBytes)} · {formatShanghaiDateTime(bin.uploadedAt)})
                </option>
              ))}
            </select>
            <p className="text-[11px] text-[var(--ink-muted)]">该角色关联了多个 BIN 文件；优先选择最新「微信扫码」文件，未显式选择时后端不会自动绑定。</p>
          </div>
        )}
        {effectiveBin?.source === "manual_upload" && (
          <p className="mt-2 rounded-[10px] bg-[var(--status-warn-soft)]/45 px-3 py-2 text-[11px] leading-4 text-[var(--ink-secondary)]">
            当前使用的是「手动上传」BIN（重新扫码不会自动覆盖它）；若进游戏提示“登录信息已失效”，请先前往「BIN 仓库」删除此旧文件，再通过微信重新扫码生成新文件。
          </p>
        )}
        {effectiveBinId && (
          <div className="mt-2 space-y-2 text-xs leading-5">
            {identity.isFetching ? (
              <p role="status">正在核对角色和分号…</p>
            ) : identity.isError ? (
              <Alert tone="danger">无法核对角色，请重新打开。</Alert>
            ) : (
              <>
                <p className="tabular-nums text-[var(--ink-secondary)]">
                  文件角色 ID {account?.fileRoleId ?? "未提供"} · {slotLabel(account?.fileServerId)}
                </p>
                {verified ? (
                  <label className="flex items-center gap-2 text-[13px] font-medium">
                    <input
                      type="checkbox"
                      checked={gameWindow?.active || confirmed === confirmation}
                      disabled={gameWindow?.active}
                      onChange={(event) => setConfirmed(event.target.checked ? confirmation : "")}
                    />
                    确认使用此角色登录
                  </label>
                ) : (
                  <Alert tone="warn">
                    {account?.state === "mismatch"
                      ? "文件与目标角色不一致。请核对同区分号并选择对应的文件。"
                      : "无法确认文件属于该角色，已暂停启动。请核对角色 ID 和完整区服编号。"}
                  </Alert>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* H5 Preset & Published Features Manifest (GET /game/h5/features + GET/PUT /h5/preset) */}
      <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-4 py-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--ink-primary)]">
            <SlidersHorizontal className="h-4 w-4 text-[var(--ink-secondary)]" />
            <span>H5 扩展预设与已发布脚本</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Badge
              tone={publishedFeatures.length > 0 ? "ok" : "neutral"}
              className="tabular-nums"
            >
              服务端已发布 {publishedFeatures.length} 项
            </Badge>
            <Badge tone={savedPresetIds.length > 0 ? "accent" : "neutral"} className="tabular-nums">
              已选预设 {savedPresetIds.length} 项
            </Badge>
          </div>
        </div>
        <p className="text-[11px] leading-[16px] text-[var(--ink-secondary)]">
          启动时按预设、客户端构建和依赖检查加载脚本。游戏顶栏可查看结果。
        </p>
        {missingRequirements.length > 0 && (
          <Alert tone="warn">
            <div className="flex flex-wrap items-center gap-2">
              <span>{missingRequirements.join("；")}</span>
              <Button
                size="sm"
                variant="secondary"
                disabled={savePresetMutation.isPending || gameWindow?.active}
                onClick={() => {
                  setPresetError(null);
                  void saveNextPresetIds([]);
                }}
              >
                清空扩展预设
              </Button>
            </div>
          </Alert>
        )}

        {/* Server-published H5 Features list (BE-14) */}
        {featuresQuery.isPending ? (
          <p className="text-[11px] text-[var(--ink-muted)]">
            正在读取服务端已发布脚本清单...
          </p>
        ) : featuresQuery.isError ? (
          <Alert tone="warn">暂时无法读取服务端已发布 H5 功能清单。</Alert>
        ) : publishedFeatures.length === 0 ? (
          <div className="rounded-[10px] bg-[var(--surface-fill)]/55 px-3 py-2 text-[11px] text-[var(--ink-secondary)]">
            当前服务端未发布可用 H5 扩展脚本（<code className="font-mono">H5_FEATURE_MANIFEST</code> 未配置或为空），下列自定义编号仅作预设保存。
          </div>
        ) : (
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[var(--ink-secondary)]">
              服务端已校验脚本（点按切换加入预设）：
            </div>
            <div className="flex flex-wrap gap-1.5">
              {publishedFeatures.map((feat) => {
                const enabled = savedPresetIds.includes(feat.id);
                return (
                  <button
                    key={feat.id}
                    type="button"
                    disabled={savePresetMutation.isPending || gameWindow?.active}
                    onClick={() => void handleToggleFeatureId(feat.id)}
                    title={`${feat.category} · ${feat.id}${feat.version ? ` v${feat.version}` : ""}${feat.requires?.length ? ` · 依赖 ${feat.requires.join("、")}` : ""}`}
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-45 ${
                      enabled
                        ? "bg-[var(--accent-primary)] text-white"
                        : "bg-[var(--surface-fill)] text-[var(--ink-primary)] hover:bg-[var(--surface-fill-hover)]"
                    }`}
                  >
                    <span className="font-mono">{feat.id}</span>
                    <span>{feat.name}</span>
                    {feat.version && (
                      <span className="font-mono text-[10px] opacity-80">
                        {feat.version}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {presetQuery.isError ? (
          <Alert tone="danger">无法读取该角色的 H5 预设配置。</Alert>
        ) : (
          <>
            {savedPresetIds.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {savedPresetIds.map((id) => {
                  const isPublished = publishedIdSet.has(id);
                  return (
                    <span
                      key={id}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium ${
                        isPublished
                          ? "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                          : "bg-[var(--surface-fill)] text-[var(--ink-secondary)]"
                      }`}
                    >
                      {id}
                      {!isPublished && (
                        <span className="font-sans text-[10px] opacity-75">
                          仅预设
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={savePresetMutation.isPending || gameWindow?.active}
                        aria-label={`移除预设 ${id}`}
                        onClick={() => void handleRemovePresetId(id)}
                        className="cursor-pointer opacity-75 hover:opacity-100 disabled:opacity-40"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  );
                })}
              </div>
            ) : (
              <p className="text-[11px] text-[var(--ink-muted)]">
                当前未配置扩展预设（默认以标准游戏客户端启动）。
              </p>
            )}
            <div className="flex items-center gap-2">
              <Input
                value={presetInput}
                disabled={savePresetMutation.isPending || gameWindow?.active}
                onChange={(e) => setPresetInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleAddPresetId();
                  }
                }}
                placeholder="输入功能编号（如 d1、f1、e1）"
                className="h-8 font-mono text-[12px]"
              />
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={
                  savePresetMutation.isPending ||
                  gameWindow?.active ||
                  !presetInput.trim()
                }
                onClick={() => void handleAddPresetId()}
              >
                <Plus className="h-3.5 w-3.5" />
                保存
              </Button>
            </div>
            {presetError && <Alert tone="warn">{presetError}</Alert>}
            {(existingConflicts.length > 0 || pendingConflicts.length > 0) && (
              <div
                role="alert"
                className="rounded-[10px] border border-[var(--status-warn)]/45 bg-[var(--status-warn-soft)]/40 p-2.5 space-y-2 text-[11px]"
              >
                <div className="font-semibold text-[var(--status-warn)]">
                  检测到互斥扩展脚本（请手动选择保留或移除，系统不会自动代选）：
                </div>
                <ul className="space-y-1.5">
                  {[...existingConflicts, ...pendingConflicts].map((pair, idx) => (
                    <li
                      key={`${pair.a.id}-${pair.b.id}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] bg-[var(--surface-panel)] px-2.5 py-1.5"
                    >
                      <span className="text-[var(--ink-primary)]">
                        {formatH5ConflictLabel(pair)}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {savedPresetIds.includes(pair.a.id) && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={savePresetMutation.isPending || gameWindow?.active}
                            onClick={() => void handleRemovePresetId(pair.a.id)}
                          >
                            移除 {pair.a.id}
                          </Button>
                        )}
                        {savedPresetIds.includes(pair.b.id) && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={savePresetMutation.isPending || gameWindow?.active}
                            onClick={() => void handleRemovePresetId(pair.b.id)}
                          >
                            移除 {pair.b.id}
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
        {closeOnLaunch && !gameWindow?.active && (
          <Button asChild variant="secondary" className="hidden sm:inline-flex">
            <Link to={`/workspace/game/${encodeURIComponent(role.id)}?display=window`}
              target="_blank" rel="noopener noreferrer">新窗口打开</Link>
          </Button>
        )}
        <Button variant="secondary" onClick={onClose}>
          {closeOnLaunch ? (gameWindow?.active ? "收起" : "取消") : "返回角色列表"}
        </Button>
        {gameWindow?.active ? (
          <>
            <Button variant="secondary" onClick={() => closeGameWindow(role.id)}>
              结束游戏
            </Button>
            <Button
              onClick={() => {
                focusGameWindow(role.id);
                if (closeOnLaunch) onClose();
              }}
            >
              展开游戏画面
            </Button>
          </>
        ) : (
          <Button disabled={!canLaunch} onClick={handleLaunch}>
            <Play className="h-4 w-4" />
            启动游戏
          </Button>
        )}
      </div>
    </div>
  );
}

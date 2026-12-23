import { useEffect, useRef, useState } from "react";
import {
  Archive,
  CheckCircle2,
  Database,
  Diff,
  FolderSync,
  HardDrive,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UploadCloud,
  XCircle,
} from "lucide-react";
import type {
  GameAssetCleanup,
  GameAssetJob,
  GameAssetState,
} from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Panel } from "@/components/ui/Panel";
import { Switch } from "@/components/ui/Switch";
import { ApiClientError } from "@/lib/api-client";
import { formatShanghaiDateTime } from "@/features/game/warAnalytics";
import {
  cancelAdminGameAssetJob,
  executeAdminGameAssetCleanup,
  fetchAdminGameAssetDiff,
  fetchAdminGameAssetJob,
  previewAdminGameAssetCleanup,
  publishAdminGameAssetRelease,
  revokeAdminGameAssetRelease,
  rollbackAdminGameAssetRelease,
  startAdminGameAssetImport,
  startAdminGameAssetVerify,
  toggleAdminGameAssetMapping,
  useAdminGameAssetsQuery,
  type GameAssetDiff,
} from "@/features/admin/api";

interface GameAssetsAdminSectionProps {
  enabled: boolean;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
}

const RELEASE_STATUS_META: Readonly<
  Record<
    GameAssetState["releases"][number]["status"],
    { label: string; tone: "ok" | "accent" | "danger" }
  >
> = {
  published: { label: "已发布", tone: "ok" },
  candidate: { label: "候选版", tone: "accent" },
  revoked: { label: "已撤回", tone: "danger" },
};

const JOB_STATE_META: Readonly<
  Record<
    GameAssetJob["state"],
    { label: string; tone: "accent" | "warn" | "neutral" | "danger" | "ok" }
  >
> = {
  running: { label: "进行中", tone: "accent" },
  cancelling: { label: "取消中", tone: "warn" },
  cancelled: { label: "已取消", tone: "neutral" },
  failed: { label: "失败", tone: "danger" },
  completed: { label: "已完成", tone: "ok" },
};

const JOB_OP_LABELS: Readonly<Record<GameAssetJob["operation"], string>> = {
  import: "导入候选",
  verify: "完整性复验",
  repair: "按摘要修复",
};

export function GameAssetsAdminSection({
  enabled,
}: GameAssetsAdminSectionProps) {
  const stateQuery = useAdminGameAssetsQuery(enabled);
  const [selectedSourceId, setSelectedSourceId] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: "info" | "ok" | "warn" | "danger";
    message: string;
  } | null>(null);

  const [trackedJob, setTrackedJob] = useState<GameAssetJob | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const [diffModal, setDiffModal] = useState<GameAssetDiff | null>(null);
  const [cleanupPreview, setCleanupPreview] = useState<GameAssetCleanup | null>(
    null
  );

  const state = stateQuery.data;

  useEffect(() => {
    if (state && state.sources.length > 0 && !selectedSourceId) {
      setSelectedSourceId(state.sources[0]!);
    }
  }, [state, selectedSourceId]);

  useEffect(() => {
    if (
      !trackedJob ||
      (trackedJob.state !== "running" && trackedJob.state !== "cancelling")
    ) {
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    pollTimerRef.current = window.setTimeout(() => {
      void fetchAdminGameAssetJob(trackedJob.jobId, controller.signal)
        .then((next) => {
          if (cancelled) return;
          setTrackedJob(next);
          if (next.state !== "running" && next.state !== "cancelling") {
            void stateQuery.refetch();
            setNotice({
              tone: next.state === "completed" ? "ok" : "warn",
              message: `后台任务「${JOB_OP_LABELS[next.operation]} · ${next.target}」已结束：${JOB_STATE_META[next.state].label}${next.reason ? `（原因：${next.reason}）` : ""}。`,
            });
          }
        })
        .catch(() => {
          // Next manual refresh can inspect jobs list
        });
    }, 1500);

    return () => {
      cancelled = true;
      controller.abort();
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [trackedJob, stateQuery]);

  const handleError = (error: unknown, label: string) => {
    if (error instanceof ApiClientError && error.status === 409) {
      void stateQuery.refetch();
      setCleanupPreview(null);
      setNotice({
        tone: "warn",
        message: `${label}发生状态/版本冲突（409）：${error.message}。已自动重新读取最新状态，请核对后再操作（切勿盲目重放）。`,
      });
      return;
    }
    setNotice({
      tone: "danger",
      message:
        error instanceof ApiClientError ? error.message : `${label}失败`,
    });
  };

  const handleToggleMapping = async (nextEnabled: boolean) => {
    if (!state) return;
    setNotice(null);
    setBusyAction("mapping");
    try {
      await toggleAdminGameAssetMapping(state.revision, nextEnabled);
      await stateQuery.refetch();
      setNotice({
        tone: nextEnabled ? "ok" : "warn",
        message: nextEnabled
          ? "已开启 H5 共享资源分发开关（仅对精确匹配且已发布的公开图片生效）。"
          : "已关闭 H5 共享资源分发开关，新索引与对象访问均已停用并自动回退原路径。",
      });
    } catch (error) {
      handleError(error, "切换分发开关");
    } finally {
      setBusyAction(null);
    }
  };

  const handleImportSource = async () => {
    if (!selectedSourceId) return;
    setNotice(null);
    setBusyAction("import");
    try {
      const job = await startAdminGameAssetImport(selectedSourceId);
      setTrackedJob(job);
      await stateQuery.refetch();
      setNotice({
        tone: "info",
        message: `已受理受控来源「${selectedSourceId}」的候选导入任务（#${job.jobId.slice(0, 8)}），导入完成后不会自动发布。`,
      });
    } catch (error) {
      handleError(error, "导入受控来源");
    } finally {
      setBusyAction(null);
    }
  };

  const handleVerifyRelease = async (releaseId: string, repair: boolean) => {
    setNotice(null);
    setBusyAction(`${repair ? "repair" : "verify"}:${releaseId}`);
    try {
      const job = await startAdminGameAssetVerify(releaseId, repair);
      setTrackedJob(job);
      await stateQuery.refetch();
      setNotice({
        tone: "info",
        message: `已启动「${releaseId}」的${repair ? "按摘要修复" : "完整性复验"}任务（不切换当前发布指针）。`,
      });
    } catch (error) {
      handleError(error, repair ? "修复资源对象" : "复验版本");
    } finally {
      setBusyAction(null);
    }
  };

  const handleCancelJob = async (jobId: string) => {
    setNotice(null);
    setBusyAction(`cancel:${jobId}`);
    try {
      const job = await cancelAdminGameAssetJob(jobId);
      setTrackedJob(job);
      await stateQuery.refetch();
      setNotice({
        tone: "warn",
        message: `已请求取消任务 #${jobId.slice(0, 8)}（当前状态：${JOB_STATE_META[job.state].label}）。`,
      });
    } catch (error) {
      handleError(error, "取消任务");
    } finally {
      setBusyAction(null);
    }
  };

  const handleShowDiff = async (releaseId: string) => {
    setNotice(null);
    setBusyAction(`diff:${releaseId}`);
    try {
      const diff = await fetchAdminGameAssetDiff(releaseId);
      setDiffModal(diff);
    } catch (error) {
      handleError(error, "获取分包差异");
    } finally {
      setBusyAction(null);
    }
  };

  const handlePublish = async (releaseId: string) => {
    if (!state) return;
    setNotice(null);
    setBusyAction(`publish:${releaseId}`);
    try {
      await publishAdminGameAssetRelease(releaseId, state.revision);
      await stateQuery.refetch();
      setCleanupPreview(null);
      setNotice({
        tone: "ok",
        message: `已原子发布版本「${releaseId}」。已打开的游戏窗口继续保留旧版本，新启动窗口将匹配新索引。`,
      });
    } catch (error) {
      handleError(error, "发布版本");
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevoke = async (releaseId: string) => {
    if (!state) return;
    setNotice(null);
    setBusyAction(`revoke:${releaseId}`);
    try {
      await revokeAdminGameAssetRelease(releaseId, state.revision);
      await stateQuery.refetch();
      setCleanupPreview(null);
      setNotice({
        tone: "warn",
        message: `已撤回版本「${releaseId}」，该版本对象与索引访问已立即停止。`,
      });
    } catch (error) {
      handleError(error, "撤回版本");
    } finally {
      setBusyAction(null);
    }
  };

  const handleRollback = async () => {
    if (!state) return;
    setNotice(null);
    setBusyAction("rollback");
    try {
      await rollbackAdminGameAssetRelease(state.revision);
      await stateQuery.refetch();
      setCleanupPreview(null);
      setNotice({
        tone: "warn",
        message: "已回退至上一有效发布版本。",
      });
    } catch (error) {
      handleError(error, "回退版本");
    } finally {
      setBusyAction(null);
    }
  };

  const handlePreviewCleanup = async () => {
    setNotice(null);
    setBusyAction("cleanup-preview");
    try {
      const plan = await previewAdminGameAssetCleanup();
      setCleanupPreview(plan);
    } catch (error) {
      handleError(error, "预览可清理空间");
    } finally {
      setBusyAction(null);
    }
  };

  const handleExecuteCleanup = async () => {
    if (!cleanupPreview) return;
    setNotice(null);
    setBusyAction("cleanup-exec");
    try {
      const done = await executeAdminGameAssetCleanup(cleanupPreview.planId);
      setCleanupPreview(null);
      await stateQuery.refetch();
      setNotice({
        tone: "ok",
        message: `清理完成：移除 ${done.releases.length} 个过期/无引用版本与 ${done.objects.length} 个对象，共回收 ${formatBytes(done.bytes)}（不影响用户配置、角色或 BIN）。`,
      });
    } catch (error) {
      handleError(error, "执行清理计划");
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-4">
      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

      {stateQuery.isError && (
        <Alert tone="danger" title="无法读取共享资源中心状态">
          {stateQuery.error instanceof ApiClientError
            ? stateQuery.error.message
            : "无法请求 /api/v1/admin/game-assets"}
        </Alert>
      )}

      {stateQuery.isPending ? (
        <Panel className="p-8 text-center text-xs text-[var(--ink-muted)]">
          正在读取 H5 服务器共享资源中心状态...
        </Panel>
      ) : !state ? null : (
        <>
          {/* Overview & Mapping Switch */}
          <Panel className="p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]">
                  <Database className="h-4 w-4 text-[var(--accent-primary)]" />
                  <span>H5 服务器共享资源中心（S1–S4 · 公开 PNG/JPEG/WebP）</span>
                  <Badge tone={state.configured ? "ok" : "warn"}>
                    {state.configured ? "存储目录已配置" : "未配置 GAME_ASSETS_ROOT"}
                  </Badge>
                  <Badge tone={state.enabled ? "ok" : "neutral"}>
                    {state.enabled ? "分发已开启" : "分发默认关闭"}
                  </Badge>
                  <span className="font-mono text-[11px] font-normal text-[var(--ink-muted)] tabular-nums">
                    revision #{state.revision}
                  </span>
                </div>
                <p className="text-xs text-[var(--ink-secondary)]">
                  仅分发经受控目录预导入并校验 SHA-256 的公开图片；与 H5
                  角色占用、单次 BIN 取件、功能脚本和登录完全隔离。管理端不接受任意文件路径、URL 或上传。
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  checked={state.enabled}
                  disabled={!state.configured || busyAction !== null}
                  onCheckedChange={(next) => void handleToggleMapping(next)}
                  label="切换 H5 共享资源分发"
                />
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={stateQuery.isFetching}
                  onClick={() => void stateQuery.refetch()}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${stateQuery.isFetching ? "animate-spin" : ""}`}
                  />
                  刷新
                </Button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 font-mono text-xs tabular-nums">
              <div className="rounded-[12px] bg-[var(--surface-fill)]/55 p-3 space-y-1">
                <div className="font-sans text-[11px] text-[var(--ink-muted)]">
                  当前 / 回退版本
                </div>
                <div className="font-semibold text-[var(--ink-primary)]">
                  {state.current ?? "无当前版本"}
                </div>
                <div className="text-[11px] text-[var(--ink-secondary)]">
                  上一版：{state.previous ?? "—"}
                </div>
              </div>
              <div className="rounded-[12px] bg-[var(--surface-fill)]/55 p-3 space-y-1">
                <div className="font-sans text-[11px] text-[var(--ink-muted)]">
                  去重对象与占用
                </div>
                <div className="font-semibold text-[var(--ink-primary)]">
                  {state.objects} 份 · {formatBytes(state.bytes)}
                </div>
                <div className="text-[11px] text-[var(--ink-secondary)]">
                  可用 {formatBytes(state.freeBytes)}（预留{" "}
                  {formatBytes(state.reserveBytes)}）
                </div>
              </div>
              <div className="rounded-[12px] bg-[var(--surface-fill)]/55 p-3 space-y-1">
                <div className="font-sans text-[11px] text-[var(--ink-muted)]">
                  本进程脱敏分发统计
                </div>
                <div className="font-semibold text-[var(--ink-primary)]">
                  放行 {state.delivery.allowed} · 未命中 {state.delivery.missed}
                </div>
                <div className="text-[11px] text-[var(--ink-secondary)]">
                  累计放行体积：{formatBytes(state.delivery.allowedBytes)}
                </div>
              </div>
              <div className="rounded-[12px] bg-[var(--surface-fill)]/55 p-3 space-y-1.5">
                <div className="font-sans text-[11px] text-[var(--ink-muted)]">
                  快捷运维操作
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!state.previous || busyAction !== null}
                    onClick={() => void handleRollback()}
                  >
                    <RotateCcw className="h-3 w-3" />
                    回退上一版
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!state.configured || busyAction !== null}
                    onClick={() => void handlePreviewCleanup()}
                  >
                    <Trash2 className="h-3 w-3" />
                    清理预览
                  </Button>
                </div>
              </div>
            </div>

            {/* Import from registered local source */}
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
              <FolderSync className="h-4 w-4 text-[var(--accent-primary)]" />
              <span className="text-xs font-medium text-[var(--ink-primary)]">
                受控登记来源：
              </span>
              {state.sources.length === 0 ? (
                <span className="text-xs text-[var(--ink-muted)]">
                  当前无已登记的本地来源清单
                </span>
              ) : (
                <>
                  <select
                    aria-label="选择已登记来源"
                    value={selectedSourceId}
                    disabled={busyAction !== null}
                    onChange={(e) => setSelectedSourceId(e.target.value)}
                    className="h-8 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 font-mono text-xs text-[var(--ink-primary)]"
                  >
                    {state.sources.map((src) => (
                      <option key={src} value={src}>
                        {src}
                      </option>
                    ))}
                  </select>
                  <Button
                    size="sm"
                    disabled={!selectedSourceId || busyAction !== null}
                    onClick={() => void handleImportSource()}
                  >
                    <UploadCloud className="h-3.5 w-3.5" />
                    {busyAction === "import" ? "提交中..." : "导入生成候选版"}
                  </Button>
                </>
              )}
            </div>
          </Panel>

          {/* Cleanup Preview Box */}
          {cleanupPreview && (
            <Panel className="border border-[var(--status-warn)]/40 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ink-primary)]">
                  <HardDrive className="h-4 w-4 text-[var(--status-warn)]" />
                  <span>清理计划预览（planId #{cleanupPreview.planId.slice(0, 10)}）</span>
                  {cleanupPreview.activeWindows && (
                    <Badge tone="warn">检测到活动 H5 窗口 · 已保护在用发布版</Badge>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setCleanupPreview(null)}
                  >
                    取消
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={
                      busyAction !== null ||
                      (cleanupPreview.releases.length === 0 &&
                        cleanupPreview.objects.length === 0)
                    }
                    onClick={() => void handleExecuteCleanup()}
                  >
                    确认清理（预计回收 {formatBytes(cleanupPreview.bytes)}）
                  </Button>
                </div>
              </div>
              <p className="text-xs text-[var(--ink-secondary)]">
                待删除版本：{cleanupPreview.releases.length} 个（
                {cleanupPreview.releases.join("、") || "无"}）；无引用对象：
                {cleanupPreview.objects.length} 份。清理静态对象不影响任何用户角色、BIN 或任务配置。
              </p>
            </Panel>
          )}

          {/* Releases Table */}
          <Panel className="overflow-hidden">
            <div className="border-b border-[var(--border-subtle)] px-4 py-3 text-sm font-semibold text-[var(--ink-primary)]">
              版本列表（{state.releases.length}）
            </div>
            {state.releases.length === 0 ? (
              <div className="p-6 text-center text-xs text-[var(--ink-muted)]">
                暂无候选或已发布版本。
              </div>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label="共享资源版本列表"
                className="overflow-x-auto"
              >
                <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--surface-fill)]/40 text-[11px] font-medium text-[var(--ink-secondary)]">
                      <th className="px-4 py-2.5">版本 / 状态</th>
                      <th className="px-4 py-2.5">目标匹配（platform / build / manifest）</th>
                      <th className="px-4 py-2.5">规模</th>
                      <th className="px-4 py-2.5">离线核对统计（非在线能力）</th>
                      <th className="px-4 py-2.5 text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {state.releases.map((rel) => {
                      const meta = RELEASE_STATUS_META[rel.status];
                      const isCurrent = state.current === rel.releaseId;
                      return (
                        <tr key={rel.releaseId}>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5 font-mono font-semibold text-[var(--ink-primary)]">
                              <span>{rel.releaseId}</span>
                              <Badge tone={meta.tone} className="font-sans">
                                {meta.label}
                              </Badge>
                              {isCurrent && (
                                <Badge tone="ok" className="font-sans">
                                  当前指针
                                </Badge>
                              )}
                            </div>
                            <div className="mt-0.5 font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
                              许可至 {formatShanghaiDateTime(rel.expiresAt)}
                              {rel.baseReleaseId
                                ? ` · 基线 ${rel.baseReleaseId}`
                                : ""}
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px] text-[var(--ink-secondary)]">
                            <div>
                              {rel.platform} / {rel.build}
                            </div>
                            <div className="text-[10px] text-[var(--ink-muted)]">
                              manifest: {rel.manifestVersion}
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px] tabular-nums text-[var(--ink-secondary)]">
                            <div>
                              {rel.bundles} 包 · {rel.images} 图
                            </div>
                            <div>{formatBytes(rel.bytes)}</div>
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px] tabular-nums text-[var(--ink-muted)]">
                            组 {rel.offline.groups} · 变体 {rel.offline.variants}{" "}
                            · 链 {rel.offline.chains}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex flex-wrap justify-end gap-1">
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busyAction !== null}
                                onClick={() => void handleShowDiff(rel.releaseId)}
                              >
                                <Diff className="h-3 w-3" />
                                差异
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busyAction !== null}
                                onClick={() =>
                                  void handleVerifyRelease(rel.releaseId, false)
                                }
                              >
                                <ShieldCheck className="h-3 w-3" />
                                复验
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busyAction !== null}
                                onClick={() =>
                                  void handleVerifyRelease(rel.releaseId, true)
                                }
                              >
                                修复
                              </Button>
                              {!isCurrent && rel.status !== "revoked" && (
                                <Button
                                  size="sm"
                                  disabled={busyAction !== null}
                                  onClick={() => void handlePublish(rel.releaseId)}
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  发布
                                </Button>
                              )}
                              {rel.status !== "revoked" && (
                                <Button
                                  size="sm"
                                  variant="danger"
                                  disabled={busyAction !== null}
                                  onClick={() => void handleRevoke(rel.releaseId)}
                                >
                                  <Archive className="h-3 w-3" />
                                  撤回
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          {/* Recent Jobs */}
          <Panel className="overflow-hidden">
            <div className="border-b border-[var(--border-subtle)] px-4 py-3 text-sm font-semibold text-[var(--ink-primary)]">
              近期资源任务（{state.jobs.length}）
            </div>
            {state.jobs.length === 0 ? (
              <div className="p-5 text-center text-xs text-[var(--ink-muted)]">
                暂无导入、复验或修复任务记录。
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)] text-xs">
                {state.jobs.map((job) => {
                  const st = JOB_STATE_META[job.state];
                  const active =
                    job.state === "running" || job.state === "cancelling";
                  return (
                    <div
                      key={job.jobId}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={st.tone}>{st.label}</Badge>
                        <span className="font-medium text-[var(--ink-primary)]">
                          {JOB_OP_LABELS[job.operation]} ·{" "}
                          <code className="font-mono">{job.target}</code>
                        </span>
                        <span className="font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
                          {job.completed}/{job.total}
                        </span>
                        {job.reason && (
                          <span className="text-[11px] text-[var(--status-danger)]">
                            原因：{job.reason}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                          {formatShanghaiDateTime(job.updatedAt)}
                        </span>
                        {active && (
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={busyAction !== null}
                            onClick={() => void handleCancelJob(job.jobId)}
                          >
                            <XCircle className="h-3 w-3" />
                            取消
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>
        </>
      )}

      {/* Bundle Diff Dialog */}
      <Dialog
        open={Boolean(diffModal)}
        onOpenChange={(open) => {
          if (!open) setDiffModal(null);
        }}
        title={
          diffModal ? `分包差异预览 · ${diffModal.releaseId}` : "分包差异预览"
        }
        description={
          diffModal
            ? `对照当前线上版本：${diffModal.current ?? "（尚无当前发布版本）"}`
            : undefined
        }
        maxWidthClassName="sm:max-w-[640px]"
      >
        {diffModal && (
          <div className="space-y-3">
            {diffModal.bundles.length === 0 ? (
              <p className="py-4 text-center text-xs text-[var(--ink-muted)]">
                与当前版本无分包差异。
              </p>
            ) : (
              <div className="max-h-72 overflow-auto rounded-[10px] border border-[var(--border-subtle)]">
                <table className="w-full border-collapse text-left text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--surface-fill)]/55 font-sans text-[11px] text-[var(--ink-secondary)]">
                      <th className="px-3 py-2">分包名</th>
                      <th className="px-3 py-2">版本变化</th>
                      <th className="px-3 py-2 text-right">+新增 / ~变更 / -删除</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] text-[11px]">
                    {diffModal.bundles.map((b) => (
                      <tr key={b.name}>
                        <td className="px-3 py-2 text-[var(--ink-primary)]">
                          {b.name}
                        </td>
                        <td className="px-3 py-2 text-[var(--ink-secondary)]">
                          {b.from ?? "—"} → {b.to ?? "—"}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <span className="text-[var(--status-ok)]">
                            +{b.added}
                          </span>{" "}
                          /{" "}
                          <span className="text-[var(--status-warn)]">
                            ~{b.changed}
                          </span>{" "}
                          /{" "}
                          <span className="text-[var(--status-danger)]">
                            -{b.removed}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex justify-end">
              <Button size="sm" onClick={() => setDiffModal(null)}>
                关闭
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

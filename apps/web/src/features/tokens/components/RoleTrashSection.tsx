import { useState } from "react";
import {
  AlertTriangle,
  RefreshCw,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Panel } from "@/components/ui/Panel";
import { ApiClientError } from "@/lib/api-client";
import {
  usePermanentDeleteRoleMutation,
  useRestoreRoleMutation,
  useRoleTrashQuery,
  type RoleTrashItem,
} from "@/features/tokens/api";
import { formatRoleCardPower } from "@/features/tokens/roleListUtils";
import { resolveGameRoleId } from "@/features/tokens/roleResourceCache";

interface RoleTrashSectionProps {
  onRoleRestored?: (roleName: string) => void;
}

export function RoleTrashSection({ onRoleRestored }: RoleTrashSectionProps) {
  const trashQuery = useRoleTrashQuery(true);
  const restoreMutation = useRestoreRoleMutation();
  const permanentDeleteMutation = usePermanentDeleteRoleMutation();

  const [busyRoleId, setBusyRoleId] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<RoleTrashItem | null>(null);
  const [notice, setNotice] = useState<{
    tone: "ok" | "warn" | "danger" | "info";
    message: string;
  } | null>(null);

  const items = trashQuery.data?.items ?? [];

  const handleRestore = async (item: RoleTrashItem) => {
    setNotice(null);
    setBusyRoleId(item.id);
    try {
      const restored = await restoreMutation.mutateAsync(item.id);
      setNotice({
        tone: "ok",
        message: `已恢复角色「${restored.name}」。为避免误上号，自动任务调度默认保持关闭，请按需在角色管理中重新开启。`,
      });
      onRoleRestored?.(restored.name);
    } catch (error) {
      const isConflict = error instanceof ApiClientError && error.status === 409;
      setNotice({
        tone: isConflict ? "warn" : "danger",
        message:
          error instanceof ApiClientError
            ? error.message
            : "恢复角色失败，请稍后重试。",
      });
    } finally {
      setBusyRoleId(null);
    }
  };

  const handlePermanentDelete = async () => {
    if (!confirmTarget) return;
    setNotice(null);
    setBusyRoleId(confirmTarget.id);
    try {
      await permanentDeleteMutation.mutateAsync(confirmTarget.id);
      const deletedName = confirmTarget.name;
      setConfirmTarget(null);
      setNotice({
        tone: "ok",
        message: `已永久删除角色「${deletedName}」。独立上传的 BIN 文件已保留并解除绑定。`,
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError
            ? error.message
            : "永久删除角色失败，请稍后重试。",
      });
    } finally {
      setBusyRoleId(null);
    }
  };

  return (
    <div className="space-y-4">
      <Panel className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--ink-primary)] md:text-[15px]">
                角色回收站
              </h3>
              <Badge tone="neutral" className="tabular-nums">
                {items.length} 个已移除
              </Badge>
            </div>
            <p className="text-[13px] leading-[18px] text-[var(--ink-secondary)] md:text-[12px]">
              移入回收站的角色已自动关闭定时调度与游戏占用。当前回收站暂不自动清空；恢复角色后默认关闭调度，需手动重新开启。
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={trashQuery.isFetching}
            onClick={() => void trashQuery.refetch()}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${trashQuery.isFetching ? "animate-spin" : ""}`}
            />
            刷新回收站
          </Button>
        </div>
      </Panel>

      {notice && (
        <div role="status" aria-live="polite">
          <Alert tone={notice.tone}>{notice.message}</Alert>
        </div>
      )}

      {trashQuery.isError && (
        <Alert tone="danger" title="加载回收站失败">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {trashQuery.error instanceof ApiClientError
                ? trashQuery.error.message
                : "无法读取 /api/v1/roles/trash，请稍后重试。"}
            </span>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void trashQuery.refetch()}
            >
              重试
            </Button>
          </div>
        </Alert>
      )}

      {trashQuery.isPending ? (
        <Panel className="p-8 text-center text-[13px] text-[var(--ink-muted)]">
          正在加载回收站列表...
        </Panel>
      ) : items.length === 0 ? (
        <Panel className="flex flex-col items-center gap-2.5 px-6 py-10 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-[14px] bg-[var(--surface-fill)] text-[var(--ink-muted)]">
            <Trash2 className="h-6 w-6" />
          </div>
          <div className="text-[15px] font-semibold text-[var(--ink-primary)]">
            回收站为空
          </div>
          <p className="max-w-sm text-[13px] leading-[18px] text-[var(--ink-secondary)]">
            在角色管理中移除的角色会先进入此处保留，可随时恢复或二次确认永久删除。
          </p>
        </Panel>
      ) : (
        <Panel className="overflow-hidden">
          <div className="divide-y divide-[var(--border-subtle)]">
            {items.map((item) => {
              const gameId = resolveGameRoleId(item);
              const isBusy = busyRoleId === item.id;
              return (
                <div
                  key={item.id}
                  className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-[14px] font-semibold text-[var(--ink-primary)]">
                        {item.name}
                      </span>
                      <Badge tone="neutral" className="font-mono text-[11px]">
                        {item.server}
                      </Badge>
                      <Badge tone="warn" className="text-[11px] tabular-nums">
                        {item.remainingDays === null
                          ? "暂不自动清空"
                          : `剩余 ${item.remainingDays} 天`}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[12px] text-[var(--ink-secondary)] tabular-nums">
                      <span>游戏ID {gameId ?? "待同步"}</span>
                      <span aria-hidden="true" className="text-[var(--border-strong)]">
                        ·
                      </span>
                      <span>战力 {formatRoleCardPower(item.power)}</span>
                      <span aria-hidden="true" className="text-[var(--border-strong)]">
                        ·
                      </span>
                      <span>
                        移除于 {new Date(item.deletedAt).toLocaleString()}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={isBusy}
                      onClick={() => void handleRestore(item)}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {isBusy && restoreMutation.isPending ? "恢复中..." : "恢复角色"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={isBusy}
                      className="text-[var(--status-danger)] hover:text-[var(--status-danger)]"
                      onClick={() => setConfirmTarget(item)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      永久删除
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>
      )}

      <Dialog
        open={Boolean(confirmTarget)}
        onOpenChange={(open) => {
          if (!open && !permanentDeleteMutation.isPending) {
            setConfirmTarget(null);
          }
        }}
        title="二次确认永久删除角色"
        description="此操作将彻底清除该角色的加密凭证、任务配置与运行记录，无法撤销。"
        maxWidthClassName="sm:max-w-[460px]"
      >
        {confirmTarget && (
          <div className="space-y-4">
            <Alert tone="danger">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="space-y-1">
                  <div>
                    即将永久删除角色「<strong>{confirmTarget.name}</strong>（
                    {confirmTarget.server}）」。
                  </div>
                  <div className="text-[12px] opacity-90">
                    独立上传的 BIN 文件将保留在 BIN 仓库并自动解除关联，其余角色数据将不可恢复。
                  </div>
                </div>
              </div>
            </Alert>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={permanentDeleteMutation.isPending}
                onClick={() => setConfirmTarget(null)}
              >
                取消
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={permanentDeleteMutation.isPending}
                onClick={() => void handlePermanentDelete()}
              >
                {permanentDeleteMutation.isPending ? "永久删除中..." : "确认永久删除"}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

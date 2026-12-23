import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import { AlertTriangle, CheckCircle2, Pin, RefreshCw, X } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ApiClientError } from "@/lib/api-client";
import { useAnnouncementsQuery } from "@/lib/system-api";
import {
  useConfirmNotificationMutation,
  useNotificationsQuery,
} from "@/features/account/api";
import { resolveAnnouncementSnapshot } from "@/features/tokens/announcementSnapshot";
import { useAuthStore } from "@/stores/auth.store";

interface AnnouncementDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AnnouncementDialog({
  open,
  onOpenChange,
}: AnnouncementDialogProps) {
  const user = useAuthStore((s) => s.user);
  const announcementsQuery = useAnnouncementsQuery(open);
  const notificationsQuery = useNotificationsQuery(open && Boolean(user));
  const confirmMutation = useConfirmNotificationMutation();
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const autoRefreshedMismatchRef = useRef<Set<string>>(new Set());

  const refreshBoth = useCallback(
    async (options?: { resetMismatchGuard?: boolean; preserveError?: boolean }) => {
      if (options?.resetMismatchGuard) {
        autoRefreshedMismatchRef.current.clear();
      }
      if (!options?.preserveError) {
        setConfirmError(null);
      }
      await Promise.all([
        announcementsQuery.refetch(),
        user ? notificationsQuery.refetch() : Promise.resolve(),
      ]);
    },
    [announcementsQuery, notificationsQuery, user]
  );

  useEffect(() => {
    if (!open) {
      autoRefreshedMismatchRef.current.clear();
      setConfirmError(null);
    }
  }, [open]);

  const resolvedItems = useMemo(() => {
    const items = announcementsQuery.data?.items ?? [];
    const notifById = new Map(
      (notificationsQuery.data?.items ?? []).map((n) => [n.id, n])
    );
    return items.map((item) =>
      resolveAnnouncementSnapshot(item, user ? notifById.get(item.id) : undefined, {
        authenticated: Boolean(user),
        notificationsLoading:
          Boolean(user) &&
          (notificationsQuery.isPending || notificationsQuery.isFetching),
        notificationsError: Boolean(user) && notificationsQuery.isError,
      })
    );
  }, [
    announcementsQuery.data?.items,
    notificationsQuery.data?.items,
    notificationsQuery.isError,
    notificationsQuery.isFetching,
    notificationsQuery.isPending,
    user,
  ]);

  const hasVersionMismatch = resolvedItems.some((entry) => entry.versionMismatch);
  const isSyncing =
    announcementsQuery.isFetching ||
    (Boolean(user) && notificationsQuery.isFetching);

  useEffect(() => {
    if (!open || isSyncing) return;
    const pendingSignatures = resolvedItems
      .map((entry) => entry.mismatchSignature)
      .filter(
        (sig): sig is string =>
          typeof sig === "string" &&
          sig.length > 0 &&
          !autoRefreshedMismatchRef.current.has(sig)
      );
    if (pendingSignatures.length === 0) return;
    for (const sig of pendingSignatures) {
      autoRefreshedMismatchRef.current.add(sig);
    }
    void refreshBoth({ resetMismatchGuard: false });
  }, [open, isSyncing, resolvedItems, refreshBoth]);

  const handleConfirm = async (id: string, expectedUpdatedAt: string) => {
    setConfirmError(null);
    try {
      await confirmMutation.mutateAsync({ id, expectedUpdatedAt });
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) {
        setConfirmError("公告内容已更新（409），正在同步最新版本，请阅览新正文后再确认。");
        void refreshBoth({ resetMismatchGuard: true, preserveError: true });
        return;
      }
      setConfirmError(
        err instanceof ApiClientError
          ? err.message
          : "确认公告失败，请稍后重试。"
      );
    }
  };

  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[1.5px] transition-opacity duration-150" />
        <RadixDialog.Content
          className="fixed inset-x-0 bottom-0 z-50 flex max-h-[88dvh] w-full flex-col rounded-t-[20px] bg-[var(--surface-panel)] text-[var(--ink-primary)] shadow-[0_24px_64px_rgba(0,0,0,0.22)] ring-1 ring-[var(--border-subtle)] focus:outline-none pb-safe sm:inset-y-0 sm:inset-x-auto sm:right-0 sm:max-h-none sm:w-[440px] sm:max-w-[92vw] sm:rounded-none sm:border-l sm:border-[var(--border-subtle)] sm:pb-0"
        >
          {/* Monster Right Drawer Header: × 公告通知 ... Refresh */}
          <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <RadixDialog.Close
                aria-label="关闭公告抽屉"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-fill)] hover:text-[var(--ink-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </RadixDialog.Close>
              <RadixDialog.Title className="truncate text-[15px] font-semibold text-[var(--ink-primary)]">
                公告通知
              </RadixDialog.Title>
              <RadixDialog.Description className="sr-only">
                系统升级动态、活动排期与维护提示。
              </RadixDialog.Description>
            </div>
            <button
              type="button"
              disabled={isSyncing}
              aria-label="刷新公告"
              onClick={() => void refreshBoth({ resetMismatchGuard: true })}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-fill)] hover:text-[var(--accent-primary)] disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw
                className={`h-4 w-4 ${isSyncing ? "animate-spin" : ""}`}
              />
            </button>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-4">
            {announcementsQuery.isError && (
              <Alert tone="danger">
                {announcementsQuery.error instanceof ApiClientError
                  ? announcementsQuery.error.message
                  : "加载公告失败，请稍后重试。"}
              </Alert>
            )}

            {Boolean(user) && notificationsQuery.isError && (
              <Alert tone="warn">
                {notificationsQuery.error instanceof ApiClientError
                  ? `个人通知状态同步失败：${notificationsQuery.error.message}`
                  : "个人通知状态同步失败，请点击右上角刷新重试后再确认公告。"}
              </Alert>
            )}

            {hasVersionMismatch && (
              <Alert tone="warn" title="检测到公告缓存版本不一致">
                公开公告列表与个人通知记录的版本不一致，已自动暂停对应条目的确认操作并尝试同步两份数据；请等待展示最新正文后再确认。
              </Alert>
            )}

            {confirmError && <Alert tone="danger">{confirmError}</Alert>}

            {announcementsQuery.isPending ? (
              <div className="py-10 text-center text-[13px] text-[var(--ink-muted)]">
                正在加载最新公告...
              </div>
            ) : resolvedItems.length === 0 ? (
              <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-6 text-center text-[13px] text-[var(--ink-secondary)]">
                暂无已发布的系统公告。
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {resolvedItems.map((entry) => {
                  const {
                    display: item,
                    displayRevision,
                    versionMismatch,
                    confirmationState,
                    confirmedAt,
                    confirmExpectedUpdatedAt,
                  } = entry;
                  return (
                    <article
                      key={item.id}
                      className="space-y-2 py-4 first:pt-1"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <h3 className="text-[14px] font-semibold leading-5 text-[var(--ink-primary)]">
                          {item.title}
                        </h3>
                        <div className="flex flex-wrap items-center gap-1">
                          {item.pinned && (
                            <Badge tone="accent">
                              <Pin className="mr-0.5 h-3 w-3" />
                              置顶
                            </Badge>
                          )}
                          <Badge tone="neutral" className="font-mono">
                            {item.version}
                          </Badge>
                          {versionMismatch ? (
                            <Badge tone="warn">待刷新</Badge>
                          ) : item.confirmationRequired ? (
                            <Badge
                              tone={
                                confirmationState === "confirmed"
                                  ? "ok"
                                  : "warn"
                              }
                            >
                              {confirmationState === "confirmed"
                                ? "已确认"
                                : confirmationState === "pending_sync"
                                  ? "核对中"
                                  : "需确认"}
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                      <div className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                        {new Date(displayRevision).toLocaleString()}
                      </div>
                      <p className="text-[13px] leading-[20px] text-[var(--ink-secondary)]">
                        {item.summary}
                      </p>
                      {item.highlights.length > 0 && (
                        <ul className="list-disc space-y-1 pl-4 text-[12px] text-[var(--ink-primary)]">
                          {item.highlights.map((h) => (
                            <li key={h}>{h}</li>
                          ))}
                        </ul>
                      )}
                      {confirmationState === "version_mismatch" && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-[var(--status-warn-soft)]/60 p-2.5">
                          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--status-warn)]">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            正文与个人通知版本不一致，请刷新同步后再确认。
                          </span>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={isSyncing}
                            onClick={() =>
                              void refreshBoth({ resetMismatchGuard: true })
                            }
                          >
                            刷新同步
                          </Button>
                        </div>
                      )}
                      {confirmationState === "confirmed" && confirmedAt && (
                        <div className="inline-flex items-center gap-1 text-[11px] text-[var(--status-ok)]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          已于 {new Date(confirmedAt).toLocaleString()} 确认当前版本
                        </div>
                      )}
                      {confirmationState === "actionable" &&
                        confirmExpectedUpdatedAt && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <span className="text-[11px] text-[var(--ink-muted)]">
                              仅确认已阅当前公告内容
                            </span>
                            <Button
                              size="sm"
                              disabled={confirmMutation.isPending || isSyncing}
                              onClick={() =>
                                void handleConfirm(
                                  item.id,
                                  confirmExpectedUpdatedAt
                                )
                              }
                            >
                              {confirmMutation.isPending
                                ? "确认中..."
                                : "我已阅读并确认"}
                            </Button>
                          </div>
                        )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

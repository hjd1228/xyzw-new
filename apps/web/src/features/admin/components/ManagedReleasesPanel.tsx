import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  Archive,
  CheckSquare,
  Edit3,
  Pin,
  RefreshCw,
  Users,
} from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { Panel } from "@/components/ui/Panel";
import { Switch } from "@/components/ui/Switch";
import { ApiClientError } from "@/lib/api-client";
import { formatShanghaiDateTime } from "@/features/game/warAnalytics";
import {
  evaluateConfirmationResponse,
  mergeConfirmationItems,
  shouldIgnoreConfirmationError,
} from "@/features/admin/releaseConfirmations";
import {
  fetchReleaseConfirmations,
  useAdminReleasesQuery,
  useEditReleaseMutation,
  useWithdrawReleaseMutation,
  type EditReleasePayload,
  type ManagedRelease,
  type NotificationConfirmationList,
} from "@/features/admin/api";

interface ManagedReleasesPanelProps {
  enabled: boolean;
  onNotice?: (notice: {
    tone: "info" | "ok" | "warn" | "danger";
    message: string;
  }) => void;
}

export function ManagedReleasesPanel({
  enabled,
  onNotice,
}: ManagedReleasesPanelProps) {
  const releasesQuery = useAdminReleasesQuery(enabled);
  const editMutation = useEditReleaseMutation();
  const withdrawMutation = useWithdrawReleaseMutation();

  const [editTarget, setEditTarget] = useState<ManagedRelease | null>(null);
  const [editVersion, setEditVersion] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const [editSummary, setEditSummary] = useState("");
  const [editHighlights, setEditHighlights] = useState("");
  const [editAnnounce, setEditAnnounce] = useState(true);
  const [editPinned, setEditPinned] = useState(false);
  const [editConfirmRequired, setEditConfirmRequired] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [confirmModalTarget, setConfirmModalTarget] =
    useState<ManagedRelease | null>(null);
  const [confirmItems, setConfirmItems] = useState<
    NotificationConfirmationList["items"]
  >([]);
  const [confirmNextCursor, setConfirmNextCursor] = useState<string | null>(
    null
  );
  const [confirmSnapshotUpdatedAt, setConfirmSnapshotUpdatedAt] = useState<
    string | null
  >(null);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirmNotice, setConfirmNotice] = useState<string | null>(null);

  const confirmAbortRef = useRef<AbortController | null>(null);
  const confirmReqSeqRef = useRef(0);
  const confirmTargetRef = useRef<ManagedRelease | null>(null);
  const confirmSnapshotUpdatedAtRef = useRef<string | null>(null);

  const cancelConfirmationsRequest = useCallback(() => {
    confirmReqSeqRef.current += 1;
    confirmAbortRef.current?.abort();
    confirmAbortRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      cancelConfirmationsRequest();
    };
  }, [cancelConfirmationsRequest]);

  const items = releasesQuery.data?.items ?? [];

  const openEdit = (item: ManagedRelease) => {
    setEditTarget(item);
    setEditVersion(item.version);
    setEditTitle(item.title);
    setEditSummary(item.summary);
    setEditHighlights(item.highlights.join("\n"));
    setEditAnnounce(item.announce);
    setEditPinned(item.pinned);
    setEditConfirmRequired(item.confirmationRequired);
    setEditError(null);
  };

  const handleSaveEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editTarget) return;
    setEditError(null);

    const highlights = editHighlights
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    const patch: EditReleasePayload = {
      expectedUpdatedAt: editTarget.updatedAt,
    };
    if (editVersion.trim() !== editTarget.version) {
      patch.version = editVersion.trim();
    }
    if (editTitle.trim() !== editTarget.title) {
      patch.title = editTitle.trim();
    }
    if (editSummary.trim() !== editTarget.summary) {
      patch.summary = editSummary.trim();
    }
    if (
      highlights.length !== editTarget.highlights.length ||
      highlights.some((h, i) => h !== editTarget.highlights[i])
    ) {
      patch.highlights = highlights;
    }
    if (editAnnounce !== editTarget.announce) {
      patch.announce = editAnnounce;
    }
    if (editPinned !== editTarget.pinned) {
      patch.pinned = editPinned;
    }
    if (editConfirmRequired !== editTarget.confirmationRequired) {
      patch.confirmationRequired = editConfirmRequired;
    }

    if (Object.keys(patch).length <= 1) {
      setEditError("未检测到任何字段修改。");
      return;
    }

    try {
      const updated = await editMutation.mutateAsync({
        id: editTarget.id,
        payload: patch,
      });
      setEditTarget(null);
      onNotice?.({
        tone: "ok",
        message: `已更新公告 ${updated.version}「${updated.title}」。若修改了正文、版本或确认要求，原有已读与确认时间已重置。`,
      });
    } catch (error) {
      setEditError(
        error instanceof ApiClientError
          ? error.status === 409
            ? "版本冲突（409）：该公告已被其他操作修改，请关闭并刷新列表后再编辑。"
            : error.message
          : "更新公告失败"
      );
    }
  };

  const handleTogglePin = async (item: ManagedRelease) => {
    try {
      const updated = await editMutation.mutateAsync({
        id: item.id,
        payload: {
          expectedUpdatedAt: item.updatedAt,
          pinned: !item.pinned,
        },
      });
      onNotice?.({
        tone: "ok",
        message: updated.pinned
          ? `已置顶公告「${updated.title}」（仅调整排序，不重置用户已读与确认记录）。`
          : `已取消置顶「${updated.title}」。`,
      });
    } catch (error) {
      onNotice?.({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "切换置顶失败",
      });
    }
  };

  const handleWithdraw = async (item: ManagedRelease) => {
    if (item.withdrawnAt) return;
    try {
      const updated = await withdrawMutation.mutateAsync({
        id: item.id,
        expectedUpdatedAt: item.updatedAt,
      });
      onNotice?.({
        tone: "warn",
        message: `已撤下公告「${updated.title}」。公开列表与个人通知已不可读取或确认，后台仍保留管理记录与确认明细。`,
      });
    } catch (error) {
      onNotice?.({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "撤下公告失败",
      });
    }
  };

  const closeConfirmations = useCallback(() => {
    cancelConfirmationsRequest();
    confirmTargetRef.current = null;
    confirmSnapshotUpdatedAtRef.current = null;
    setConfirmModalTarget(null);
    setConfirmItems([]);
    setConfirmNextCursor(null);
    setConfirmSnapshotUpdatedAt(null);
    setConfirmError(null);
    setConfirmNotice(null);
    setConfirmLoading(false);
  }, [cancelConfirmationsRequest]);

  const loadConfirmationsPage = async (
    item: ManagedRelease,
    cursor?: string,
    options?: { reloadDepth?: number; keepNotice?: boolean }
  ) => {
    if (confirmTargetRef.current?.id !== item.id) {
      return;
    }
    cancelConfirmationsRequest();
    const seq = confirmReqSeqRef.current;
    const ctrl = new AbortController();
    confirmAbortRef.current = ctrl;

    setConfirmLoading(true);
    setConfirmError(null);
    if (!options?.keepNotice) {
      setConfirmNotice(null);
    }

    try {
      const res = await fetchReleaseConfirmations(item.id, cursor, ctrl.signal);
      const outcome = evaluateConfirmationResponse({
        activeTarget: confirmTargetRef.current,
        activeRequestSeq: confirmReqSeqRef.current,
        responseSeq: seq,
        requestedReleaseId: item.id,
        requestedCursor: cursor,
        currentSnapshotUpdatedAt: confirmSnapshotUpdatedAtRef.current,
        response: res,
      });

      if (outcome.kind === "ignore") {
        return;
      }

      if (outcome.kind === "version_changed_reload") {
        confirmSnapshotUpdatedAtRef.current = null;
        setConfirmSnapshotUpdatedAt(null);
        setConfirmItems([]);
        setConfirmNextCursor(null);
        const depth = options?.reloadDepth ?? 0;
        if (depth < 1) {
          setConfirmNotice(
            "检测到该公告在翻页期间发生更新，已清空旧页并自动重新读取最新确认明细。"
          );
          void releasesQuery.refetch();
          void loadConfirmationsPage(item, undefined, {
            reloadDepth: depth + 1,
            keepNotice: true,
          });
          return;
        }
        setConfirmError("公告版本在读取期间持续变化，请稍后重新打开确认明细。");
        setConfirmLoading(false);
        return;
      }

      confirmSnapshotUpdatedAtRef.current = outcome.updatedAt;
      setConfirmSnapshotUpdatedAt(outcome.updatedAt);
      setConfirmItems((prev) =>
        mergeConfirmationItems(prev, outcome.items, outcome.append)
      );
      setConfirmNextCursor(outcome.nextCursor);
    } catch (error) {
      if (
        shouldIgnoreConfirmationError({
          activeTarget: confirmTargetRef.current,
          activeRequestSeq: confirmReqSeqRef.current,
          responseSeq: seq,
          requestedReleaseId: item.id,
          error,
        })
      ) {
        return;
      }
      setConfirmError(
        error instanceof ApiClientError ? error.message : "读取确认明细失败"
      );
    } finally {
      if (seq === confirmReqSeqRef.current) {
        confirmAbortRef.current = null;
        setConfirmLoading(false);
      }
    }
  };

  const openConfirmations = (item: ManagedRelease) => {
    cancelConfirmationsRequest();
    confirmTargetRef.current = item;
    confirmSnapshotUpdatedAtRef.current = null;
    setConfirmModalTarget(item);
    setConfirmItems([]);
    setConfirmNextCursor(null);
    setConfirmSnapshotUpdatedAt(null);
    setConfirmError(null);
    setConfirmNotice(null);
    void loadConfirmationsPage(item);
  };

  return (
    <Panel className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
        <div className="space-y-0.5">
          <div className="text-sm font-semibold text-[var(--ink-primary)]">
            公告与发布记录管理台账（最近 100 条，含已撤下项）
          </div>
          <p className="text-[11px] text-[var(--ink-muted)]">
            编辑不会重新广播或补发给新注册账号；修改正文、版本或确认要求会重置收件人已读与确认时间，仅调整置顶不重置。
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          disabled={releasesQuery.isFetching}
          onClick={() => void releasesQuery.refetch()}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${releasesQuery.isFetching ? "animate-spin" : ""}`}
          />
          刷新台账
        </Button>
      </div>

      {releasesQuery.isError ? (
        <div className="p-4">
          <Alert tone="danger">
            {releasesQuery.error instanceof ApiClientError
              ? releasesQuery.error.message
              : "无法读取公告管理台账"}
          </Alert>
        </div>
      ) : releasesQuery.isPending ? (
        <div className="p-6 text-center text-xs text-[var(--ink-muted)]">
          正在读取公告管理记录...
        </div>
      ) : items.length === 0 ? (
        <div className="p-6 text-center text-xs text-[var(--ink-muted)]">
          暂无历史发布记录。
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-subtle)]">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-start sm:justify-between"
            >
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone="accent" className="font-mono">
                    {item.version}
                  </Badge>
                  <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
                    {item.title}
                  </span>
                  {item.pinned && <Badge tone="accent">置顶</Badge>}
                  {item.announce && <Badge tone="neutral">公告弹窗</Badge>}
                  {item.confirmationRequired && (
                    <Badge tone="warn">需用户确认</Badge>
                  )}
                  {item.withdrawnAt && <Badge tone="danger">已撤下</Badge>}
                </div>
                <p className="text-xs leading-5 text-[var(--ink-secondary)]">
                  {item.summary}
                </p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                  <span>发布：{formatShanghaiDateTime(item.publishedAt)}</span>
                  <span>更新：{formatShanghaiDateTime(item.updatedAt)}</span>
                  {item.withdrawnAt && (
                    <span>撤下：{formatShanghaiDateTime(item.withdrawnAt)}</span>
                  )}
                  <span>
                    收件 {item.recipients} · 已读 {item.readCount} · 已确认{" "}
                    {item.confirmedCount}
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                {!item.withdrawnAt && (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={editMutation.isPending}
                      onClick={() => void handleTogglePin(item)}
                    >
                      <Pin className="h-3.5 w-3.5" />
                      {item.pinned ? "取消置顶" : "置顶"}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={editMutation.isPending}
                      onClick={() => openEdit(item)}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      编辑
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={withdrawMutation.isPending}
                      onClick={() => void handleWithdraw(item)}
                    >
                      <Archive className="h-3.5 w-3.5" />
                      撤下
                    </Button>
                  </>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => openConfirmations(item)}
                >
                  <Users className="h-3.5 w-3.5" />
                  确认明细
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Edit Release Dialog */}
      <Dialog
        open={Boolean(editTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setEditTarget(null);
            setEditError(null);
          }
        }}
        title={editTarget ? `编辑公告 · ${editTarget.version}` : "编辑公告"}
        description="修改正文、版本号或确认要求将重置全部收件人的已读与确认状态；仅调整置顶不会重置。"
      >
        <form onSubmit={handleSaveEdit} className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--ink-primary)]">
                版本号
              </label>
              <Input
                value={editVersion}
                onChange={(e) => setEditVersion(e.target.value)}
                className="font-mono"
                required
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--ink-primary)]">
                标题
              </label>
              <Input
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--ink-primary)]">
              摘要说明
            </label>
            <textarea
              rows={3}
              value={editSummary}
              onChange={(e) => setEditSummary(e.target.value)}
              required
              className="w-full rounded-[10px] border border-transparent bg-[var(--surface-fill)] p-3 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:bg-[var(--surface-panel)] focus:outline-none"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--ink-primary)]">
              亮点条目（每行一条）
            </label>
            <textarea
              rows={3}
              value={editHighlights}
              onChange={(e) => setEditHighlights(e.target.value)}
              className="w-full rounded-[10px] border border-transparent bg-[var(--surface-fill)] p-3 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:bg-[var(--surface-panel)] focus:outline-none"
            />
          </div>
          <div className="space-y-2 rounded-[10px] bg-[var(--surface-fill)]/55 p-3 text-xs">
            <div className="flex items-center justify-between">
              <span>展示在工作台公告弹窗（announce）</span>
              <Switch
                checked={editAnnounce}
                onCheckedChange={setEditAnnounce}
                label="展示在公告弹窗"
              />
            </div>
            <div className="flex items-center justify-between">
              <span>置顶优先显示（pinned）</span>
              <Switch
                checked={editPinned}
                onCheckedChange={setEditPinned}
                label="置顶公告"
              />
            </div>
            <div className="flex items-center justify-between">
              <span>要求用户显式确认（confirmationRequired）</span>
              <Switch
                checked={editConfirmRequired}
                onCheckedChange={setEditConfirmRequired}
                label="要求用户确认"
              />
            </div>
          </div>

          {editError && <Alert tone="danger">{editError}</Alert>}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setEditTarget(null)}
            >
              取消
            </Button>
            <Button type="submit" size="sm" disabled={editMutation.isPending}>
              {editMutation.isPending ? "保存中..." : "保存修改"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Confirmations Audit Dialog */}
      <Dialog
        open={Boolean(confirmModalTarget)}
        onOpenChange={(open) => {
          if (!open) {
            closeConfirmations();
          }
        }}
        title={
          confirmModalTarget
            ? `收件与确认明细 · ${confirmModalTarget.version}`
            : "收件与确认明细"
        }
        description="按游标分页展示收件人已读与显式确认时间（撤下后仍可查阅审计明细）。"
        maxWidthClassName="sm:max-w-[600px]"
      >
        <div className="space-y-3">
          {confirmNotice && <Alert tone="warn">{confirmNotice}</Alert>}
          {confirmError && <Alert tone="danger">{confirmError}</Alert>}
          {confirmSnapshotUpdatedAt && (
            <div className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
              明细快照版本：{formatShanghaiDateTime(confirmSnapshotUpdatedAt)}
            </div>
          )}

          {confirmItems.length === 0 && !confirmLoading ? (
            <div className="py-6 text-center text-xs text-[var(--ink-muted)]">
              暂无收件人记录。
            </div>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-label="收件人确认明细表"
              className="max-h-72 overflow-auto rounded-[10px] border border-[var(--border-subtle)]"
            >
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--surface-fill)]/55 text-[11px] text-[var(--ink-secondary)]">
                    <th className="px-3 py-2">用户 UUID</th>
                    <th className="px-3 py-2">已读时间</th>
                    <th className="px-3 py-2">确认时间</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] font-mono text-[11px] tabular-nums">
                  {confirmItems.map((row) => (
                    <tr key={row.userId}>
                      <td className="px-3 py-2 text-[var(--ink-primary)]">
                        {row.userId.slice(0, 12)}…
                      </td>
                      <td className="px-3 py-2 text-[var(--ink-secondary)]">
                        {row.readAt ? formatShanghaiDateTime(row.readAt) : "未读"}
                      </td>
                      <td className="px-3 py-2">
                        {row.confirmedAt ? (
                          <span className="inline-flex items-center gap-1 text-[var(--status-ok)]">
                            <CheckSquare className="h-3 w-3" />
                            {formatShanghaiDateTime(row.confirmedAt)}
                          </span>
                        ) : (
                          <span className="text-[var(--ink-muted)]">未确认</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            {confirmNextCursor && confirmModalTarget ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={confirmLoading}
                onClick={() =>
                  void loadConfirmationsPage(
                    confirmModalTarget,
                    confirmNextCursor
                  )
                }
              >
                {confirmLoading ? "加载中..." : "加载下一页 (最多 100 条)"}
              </Button>
            ) : (
              <span className="text-[11px] text-[var(--ink-muted)]">
                已加载 {confirmItems.length} 条记录
              </span>
            )}
            <Button
              type="button"
              size="sm"
              onClick={closeConfirmations}
            >
              关闭
            </Button>
          </div>
        </div>
      </Dialog>
    </Panel>
  );
}

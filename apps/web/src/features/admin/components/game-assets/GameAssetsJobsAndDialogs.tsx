import { HardDrive, XCircle } from "lucide-react";
import type { GameAssetCleanup, GameAssetJob } from "@xyzw/contracts";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Panel } from "@/components/ui/Panel";
import type { GameAssetDiff } from "@/features/admin/api";
import { formatShanghaiDateTime } from "@/features/game/warAnalytics";
import {
  JOB_OP_LABELS,
  JOB_STATE_META,
  canExecuteCleanupPlan,
  formatGameAssetBytes,
  isGameAssetJobActive,
} from "./gameAssetsViewModel";

interface GameAssetsCleanupPreviewPanelProps {
  plan: GameAssetCleanup;
  busy: boolean;
  onDismiss: () => void;
  onExecute: () => void;
}

export function GameAssetsCleanupPreviewPanel({
  plan,
  busy,
  onDismiss,
  onExecute,
}: GameAssetsCleanupPreviewPanelProps) {
  return (
    <Panel className="border border-[var(--status-warn)]/40 p-4 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ink-primary)]">
          <HardDrive className="h-4 w-4 text-[var(--status-warn)]" />
          <span>清理预览</span>
          {plan.activeWindows && (
            <Badge tone="warn">活动窗口保护中</Badge>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={onDismiss}>
            取消
          </Button>
          <Button
            size="sm"
            variant="danger"
            disabled={!canExecuteCleanupPlan(plan, busy)}
            onClick={onExecute}
          >
            确认清理（释放 {formatGameAssetBytes(plan.bytes)}）
          </Button>
        </div>
      </div>
      <p className="text-xs text-[var(--ink-secondary)]">
        可移除 {plan.releases.length} 个版本（{plan.releases.join("、") || "无"}）与{" "}
        {plan.objects.length} 个无引用对象，不影响用户数据。
      </p>
    </Panel>
  );
}

interface GameAssetsJobsPanelProps {
  jobs: GameAssetJob[];
  busy: boolean;
  onCancelJob: (jobId: string) => void;
}

export function GameAssetsJobsPanel({
  jobs,
  busy,
  onCancelJob,
}: GameAssetsJobsPanelProps) {
  return (
    <Panel className="overflow-hidden">
      <div className="border-b border-[var(--border-subtle)] px-4 py-3 text-sm font-semibold text-[var(--ink-primary)]">
        任务记录（{jobs.length}）
      </div>
      {jobs.length === 0 ? (
        <div className="p-5 text-center text-xs text-[var(--ink-muted)]">
          暂无任务记录
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-subtle)] text-xs">
          {jobs.map((job) => {
            const st = JOB_STATE_META[job.state];
            const active = isGameAssetJobActive(job);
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
                      disabled={busy}
                      onClick={() => onCancelJob(job.jobId)}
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
  );
}

interface GameAssetsDiffDialogProps {
  diff: GameAssetDiff | null;
  onClose: () => void;
}

export function GameAssetsDiffDialog({
  diff,
  onClose,
}: GameAssetsDiffDialogProps) {
  return (
    <Dialog
      open={Boolean(diff)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={diff ? `分包差异预览 · ${diff.releaseId}` : "分包差异预览"}
      description={
        diff
          ? `对照当前线上版本：${diff.current ?? "（尚无当前发布版本）"}`
          : undefined
      }
      maxWidthClassName="sm:max-w-[640px]"
    >
      {diff && (
        <div className="space-y-3">
          {diff.bundles.length === 0 ? (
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
                    <th className="px-3 py-2 text-right">
                      +新增 / ~变更 / -删除
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] text-[11px]">
                  {diff.bundles.map((b) => (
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
            <Button size="sm" onClick={onClose}>
              关闭
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

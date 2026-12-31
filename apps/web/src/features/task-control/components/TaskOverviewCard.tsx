import { useId } from "react";
import type { TaskOverview } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge, type BadgeProps } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { formatShanghaiDateTime } from "@/features/game/warAnalytics";
import { TaskOverviewInspection } from "./TaskOverviewInspection";

type Group = TaskOverview["groups"][number];
type Item = Group["items"][number];
const groupLabels: Record<Group["key"], string> = {
  daily: "自动任务 · 按日或轮次",
  weekly: "每周 / 指定日任务",
  monthly: "月度任务",
  event: "活动与条件任务",
};
const statuses: Record<Item["status"], { label: string; tone: NonNullable<BadgeProps["tone"]> }> = {
  completed: { label: "已确认完成", tone: "ok" },
  in_progress: { label: "进行中", tone: "accent" },
  failed: { label: "执行失败", tone: "danger" },
  pending_verification: { label: "结果待核对", tone: "warn" },
  no_evidence: { label: "暂无确认记录", tone: "neutral" },
  not_due: { label: "未到时间", tone: "neutral" },
  disabled: { label: "未开启", tone: "neutral" },
  not_applicable: { label: "本期不适用", tone: "neutral" },
};

function TaskOverviewGroup({ group }: { group: Group }) {
  const totalLabel = group.total === null
    ? "已核实完成 " + group.completed + " 项 · 历史计划不全"
    : group.total === 0 ? "暂无计入项" : "已完成 " + group.completed + " / " + group.total;
  return (
    <details className="min-w-0 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-fill)]/35">
      <summary className="cursor-pointer rounded-[10px] px-3 py-2 text-[12px] text-[var(--ink-primary)]">
        <span className="ml-1 font-semibold">{groupLabels[group.key]}</span>{" "}
        <Badge tone={group.total !== null && group.total > 0 && group.completed === group.total ? "ok" : "neutral"} className="text-[11px] tabular-nums">
          {totalLabel}
        </Badge>
      </summary>
      <div className="space-y-2 border-t border-[var(--border-subtle)] px-3 py-2 text-[12px]">
        {group.from !== group.to && (
          <p className="text-[11px] text-[var(--ink-muted)] tabular-nums">周期：{group.from} 至 {group.to}（北京时间）</p>
        )}
        {group.items.length ? (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {group.items.map((item) => {
              const { label, tone } = statuses[item.status];
              return (
                <li key={item.key} className="space-y-1 py-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium text-[var(--ink-primary)]">{item.label}</span>
                    <Badge tone={tone} className="text-[11px]">{label}</Badge>
                    {!item.counted && group.total !== null && (
                      <span className="text-[11px] text-[var(--ink-muted)]">
                        {item.status === "no_evidence" ? "资格未核实，暂不计入" : "不计入本期"}
                      </span>
                    )}
                    {item.progress && (
                      <span className="text-[11px] font-semibold tabular-nums text-[var(--ink-primary)]">
                        进度 {item.progress.current} / {item.progress.target}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-[var(--ink-muted)]">
                    <span>{item.periodLabel}</span>
                    {item.dueAt && <span>计划 {formatShanghaiDateTime(item.dueAt)}</span>}
                    {item.observedAt && <span>记录 {formatShanghaiDateTime(item.observedAt)}</span>}
                  </div>
                  {item.detail && <p className="break-words text-[var(--ink-secondary)]">{item.detail}</p>}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="py-1 text-[var(--ink-muted)]">
            {group.total === null ? "该周期暂无可核实的历史记录。" : "本期暂无可展示项目。"}
          </p>
        )}
      </div>
    </details>
  );
}

export function TaskOverviewCard({ data, date, today, roleId, loading, error, onDateChange, onRefresh }: {
  data?: TaskOverview;
  date: string;
  today: string;
  roleId?: string;
  loading: boolean;
  error?: string;
  onDateChange?: (date: string) => void;
  onRefresh?: () => void;
}) {
  const headingId = useId();
  const visibleData = data?.date === date ? data : undefined;
  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-2 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 id={headingId} className="m-0 text-[13px] font-semibold text-[var(--ink-primary)]">其他任务总览</h3>
          <Badge tone="neutral" className="text-[11px] tabular-nums">{date}（北京时间）</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {onDateChange && (
            <input
              type="date"
              aria-label="任务总览北京时间日期"
              value={date}
              max={today}
              onChange={(event) => onDateChange(event.target.value)}
              className="h-8 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-fill)] px-2 font-mono text-[11px] text-[var(--ink-primary)]"
            />
          )}
          {onRefresh && (
            <Button type="button" size="sm" variant="ghost" disabled={loading} onClick={onRefresh}>
              {loading ? "读取中…" : "刷新任务记录"}
            </Button>
          )}
        </div>
      </div>
      <p className="text-[11px] text-[var(--ink-muted)]">
        自动任务列表仅读取站内计划和执行记录，不连接游戏服。各周期单独统计，不影响官方日常；未到期或不适用的任务不计入。
      </p>
      {roleId && <TaskOverviewInspection key={roleId + ":" + date} roleId={roleId} date={date} today={today} />}
      {error && <Alert tone="danger">{error}</Alert>}
      {visibleData?.groups.map((group) => <TaskOverviewGroup key={date + group.key} group={group} />)}
      {!error && !visibleData && <p role="status" className="text-[12px] text-[var(--ink-muted)]">
        {loading ? "正在读取任务总览…" : "暂无可展示的任务记录。"}
      </p>}
    </section>
  );
}

import { useEffect, useId, useRef, useState } from "react";
import type { TaskOverviewInspection as Inspection } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge, type BadgeProps } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { getTodayShanghaiDate } from "@/features/game/reportCanvasExport";
import { formatShanghaiDateTime } from "@/features/game/warAnalytics";
import { formatTaskOverviewInspectionError, inspectRoleTaskOverview } from "../taskOverview";

const statuses: Record<Inspection["items"][number]["status"], { label: string; tone: NonNullable<BadgeProps["tone"]> }> = {
  completed: { label: "已确认完成", tone: "ok" },
  in_progress: { label: "进行中", tone: "accent" },
  available: { label: "有可用次数或条件已满足", tone: "accent" },
  not_applicable: { label: "当前不适用", tone: "neutral" },
  unknown: { label: "无法确认", tone: "neutral" },
};

export function TaskOverviewInspectionResults({ result }: { result: Inspection }) {
  return (
    <div className="space-y-1" aria-live="polite">
      <p className="m-0 text-[11px] text-[var(--ink-muted)]">游戏服查询时间：{formatShanghaiDateTime(result.checkedAt)}（北京时间）</p>
      <ul className="m-0 divide-y divide-[var(--border-subtle)]">
        {result.items.map(item => {
          const status = statuses[item.status];
          return (
            <li key={item.key} className="space-y-1 py-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-[12px] font-medium text-[var(--ink-primary)]">{item.label}</span>
                <Badge tone={status.tone} className="text-[11px]">{status.label}</Badge>
                {item.progress && (
                  <span className="text-[11px] font-semibold tabular-nums text-[var(--ink-primary)]">
                    进度 {item.progress.current} / {item.progress.target}
                  </span>
                )}
              </div>
              <p className="m-0 break-words text-[11px] text-[var(--ink-secondary)]">{item.detail}</p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function TaskOverviewInspection({ roleId, date, today }: { roleId: string; date: string; today: string }) {
  const headingId = useId();
  const warningId = useId();
  const request = useRef<AbortController | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<Inspection>();
  const isToday = date === today;

  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, []);

  async function inspect() {
    if (!isToday || request.current) return;
    setConfirming(false);
    setResult(undefined);
    if (date !== getTodayShanghaiDate()) {
      setError("北京时间已跨日，请刷新页面后查询今天的进度。");
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setError(undefined);
    setLoading(true);
    try {
      const inspected = await inspectRoleTaskOverview(roleId, date, controller.signal);
      if (request.current !== controller) return;
      if (date === getTodayShanghaiDate()) setResult(inspected);
      else setError("查询期间北京时间已跨日，请刷新页面后重试。");
    } catch (failure) {
      if (request.current === controller) setError(formatTaskOverviewInspectionError(failure));
    } finally {
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  }

  return (
    <section aria-labelledby={headingId} className="space-y-2 rounded-[10px] border border-[var(--border-subtle)] px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 id={headingId} className="m-0 text-[12px] font-semibold text-[var(--ink-primary)]">游戏服只读查询</h4>
        <Button type="button" size="sm" variant="ghost" disabled={!isToday || loading || confirming}
          aria-describedby={warningId} onClick={() => setConfirming(true)}>
          {loading ? "正在查询…" : "仅查询进度"}
        </Button>
      </div>
      <p id={warningId} className="m-0 text-[11px] text-[var(--ink-muted)]">
        {isToday
          ? "无需开启定时。仅在你确认后连接游戏服，可能打断当前游戏会话；不执行任务、不领奖、不消耗资源，也不改变自动任务统计。"
          : "历史日期仅能查看站内记录。切回今天后可以连接游戏服查询当前进度。"}
      </p>
      {confirming && isToday && (
        <Alert tone="warn">
          <p className="m-0">查询需要连接该角色，可能打断正在游戏的会话。确定继续吗？</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={() => void inspect()}>确认连接并查询</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(false)}>取消</Button>
          </div>
        </Alert>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      {isToday && result && <TaskOverviewInspectionResults result={result} />}
    </section>
  );
}

import { useEffect, useRef, useState } from "react";
import { useIsFetching, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { JarStatusSchema, TaskRunSummarySchema, type JarStatus } from "@xyzw/contracts";
import { Clock3, RefreshCw, RotateCcw } from "lucide-react";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { jarView, mergeJarStatus } from "./jarView";

export function JarStatusPanel({ roleId, compact = false, autoRefresh = false }: { roleId: string; compact?: boolean; autoRefresh?: boolean }) {
  const cache = useQueryClient(), key = queryKeys.gameJar(roleId);
  const path = `/api/v1/game/roles/${encodeURIComponent(roleId)}/jar`;
  const [now, setNow] = useState(Date.now()), [pendingRun, setPendingRun] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const requestId = useRef<string | null>(null);
  const manualRefresh = useMutation({ mutationFn: () => refreshJar(), onSuccess: () => setNotice("已同步游戏计时"),
    onError: error => setNotice(error instanceof Error ? error.message : "计时刷新失败") });
  async function refreshJar(signal?: AbortSignal) {
    const value = JarStatusSchema.parse(await apiFetch(path + "/refresh", { method: "POST", body: "{}", signal }));
    cache.setQueryData<JarStatus>(key, previous => mergeJarStatus(previous, value));
    return value;
  }
  const syncingResources = useIsFetching({ queryKey: queryKeys.gameResources(roleId), exact: true }) > 0;
  const query = useQuery({ queryKey: key, queryFn: async () => JarStatusSchema.parse(await apiFetch(path, { cache: "no-store" })),
    retry: false, staleTime: 30000,
    structuralSharing: (old, next) => mergeJarStatus(old as JarStatus | undefined, JarStatusSchema.parse(next)),
    refetchInterval: q => jarView(q.state.data).pollInterval });
  const tracked = useQuery({ queryKey: ["jar-run", roleId, pendingRun],
    enabled: !!pendingRun, retry: false,
    queryFn: async () => JarStatusSchema.parse(await apiFetch(path + "?runId=" + encodeURIComponent(pendingRun!), { cache: "no-store" })),
    refetchInterval: q => q.state.data?.requestedRun &&
      !["queued", "running"].includes(q.state.data.requestedRun.status) ? false : 1000,
  });
  const live = useQuery({ queryKey: ["jar-live", roleId], enabled: autoRefresh && query.isSuccess && !syncingResources && !pendingRun && !query.data?.activeRunId,
    queryFn: async ({ signal }) => {
      try {
        return await refreshJar(signal);
      } catch (error) {
        if (error instanceof ApiClientError && error.status === 409) return null;
        throw error;
      }
    }, staleTime: 0, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const pendingState = jarView(query.data, now, { runId: pendingRun,
    trackedRun: tracked.data?.requestedRun, error: tracked.isError, snapshot: tracked.data });
  useEffect(() => {
    if (pendingRun && pendingState.pendingFinished) {
      // The completed run response already includes the backend's verified
      // timer readback. Apply it immediately to every panel sharing this key;
      // an older in-flight GET must not return the visible timer to zero.
      if (pendingState.snapshotToApply) cache.setQueryData<JarStatus>(queryKeys.gameJar(roleId),
        current => mergeJarStatus(current, pendingState.snapshotToApply!));
      setNow(Date.now());
      setPendingRun(null);
      setNotice(pendingState.pendingMessage ? "本次操作：" + pendingState.pendingMessage : null);
      void query.refetch();
    }
  }, [pendingRun, pendingState.pendingFinished, pendingState.pendingMessage, tracked.data, query.refetch, cache, roleId]);
  const reset = useMutation({ mutationFn: async () => {
    requestId.current ??= crypto.randomUUID();
    return TaskRunSummarySchema.parse(await apiFetch(path + "/reset", { method: "POST", body: JSON.stringify({ requestId: requestId.current }) }));
  }, onSuccess: run => { setPendingRun(run.id); requestId.current = null; setNotice("已提交后台主动重置；关闭页面不会取消该任务"); void query.refetch(); },
  onError: error => setNotice((error instanceof Error ? error.message : "重置提交失败") + "；再次提交沿用原请求编号，避免重复重置") });
  const serverNow = query.data ? now + Date.parse(query.data.checkedAt) - query.dataUpdatedAt : now;
  const view = jarView(query.data, serverNow);
  const busy = reset.isPending || !!pendingRun || manualRefresh.isPending || live.isFetching || syncingResources;
  const disabled = view.disabled || busy;
  return <section className={`rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] ${compact ? "p-3" : "p-4"}`} aria-label="罐子发条状态">
    <div className="flex items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]"><Clock3 className="h-4 w-4 text-[var(--accent-primary)]" />罐子发条</h3>
      <Badge tone={view.unresolved && view.label !== "VIP 自动发条" ? "warn" : view.remaining === null ? "neutral" : view.remaining > 0 ? "ok" : "warn"}>{view.unresolved && view.label !== "VIP 自动发条" ? "结果待核验" : view.label}</Badge>
    </div>
    <div className="my-2 font-mono text-2xl font-semibold tabular-nums text-[var(--ink-primary)]">{view.timer}</div>
    {!compact && <div className="space-y-1 text-xs text-[var(--ink-secondary)]">
      <p>预计结束：{query.data?.helperStopTime ? new Date(query.data.helperStopTime * 1000).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false }) : "未确认"}</p>
      <p>最近同步：{query.data?.sampledAt ? new Date(query.data.sampledAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false }) : "尚无计时快照"}</p>
      <p>自动任务由“续杯罐子发条”开关控制；此处按钮仅操作一次，不领取罐子奖励。</p>
    </div>}
    <p className="my-2 text-[11px] text-[var(--ink-muted)]">快照倒计时 · 成功重置后冷却5分钟</p>
    {query.data?.operation && <p className="mb-2 text-xs text-[var(--ink-secondary)]">最近操作：{query.data.operation.message}</p>}
    {notice && <p role="status" className="mb-2 text-xs text-[var(--ink-secondary)]">{notice}</p>}
    {live.isFetching && <p role="status" className="mb-2 text-xs text-[var(--ink-secondary)]">正在同步游戏计时…</p>}
    {live.error && <p role="status" className="mb-2 text-xs text-[var(--ink-secondary)]">自动同步失败，保留最近计时快照：{live.error.message}</p>}
    {autoRefresh && !live.isFetching && live.data === null && <p role="status" className="mb-2 text-xs text-[var(--ink-secondary)]">角色正被占用或暂停，暂显示最近计时快照。</p>}
    {query.error && <p role="alert" className="mb-2 text-xs text-[var(--status-danger)]">{query.error.message}</p>}
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="secondary" disabled={busy || !!query.data?.activeRunId}
        onClick={() => { setNotice(null); manualRefresh.mutate(); }}><RefreshCw className="h-3.5 w-3.5" />{manualRefresh.isPending ? "读取中" : "刷新计时"}</Button>
      <Button size="sm" disabled={disabled} onClick={() => {
        setNotice(null); reset.mutate();
      }}><RotateCcw className="h-3.5 w-3.5" />{pendingRun || reset.isPending ? "后台处理中" : view.button}</Button>
    </div>
  </section>;
}

import type { JarStatus, TaskRunSummary } from "@xyzw/contracts";

export function mergeJarStatus(current: JarStatus | undefined, incoming: JarStatus): JarStatus {
  if (!current || current.roleId !== incoming.roleId) return { ...incoming, requestedRun: null };
  const metadata = Date.parse(incoming.checkedAt) >= Date.parse(current.checkedAt) ? incoming : current;
  const timer = incoming.sampledAt && (!current.sampledAt || Date.parse(incoming.sampledAt) >= Date.parse(current.sampledAt))
    ? incoming : current;
  return { ...metadata, helperStopTime: timer.helperStopTime, sampledAt: timer.sampledAt, requestedRun: null };
}

export function jarView(status: JarStatus | undefined, now = Date.now(), pending?: {
  runId: string | null; trackedRun?: Pick<TaskRunSummary, "id" | "status" | "summary"> | null; error?: boolean;
  snapshot?: JarStatus;
}) {
  const remaining = status?.helperStopTime == null ? null : Math.max(0, Math.floor(status.helperStopTime - now / 1000));
  const cooldown = status?.cooldownUntil ? Math.max(0, Math.ceil((Date.parse(status.cooldownUntil) - now) / 1000)) : 0;
  const hours = remaining === null ? null : Math.floor(remaining / 3600);
  const vip = remaining !== null && remaining > 8 * 3600;
  const timer = remaining === null ? "--:--:--" : `${String(hours).padStart(2, "0")}:${String(Math.floor(remaining % 3600 / 60)).padStart(2, "0")}:${String(remaining % 60).padStart(2, "0")}`;
  const phase = status?.operation?.phase;
  const unresolved = phase === "stop_sent" || phase === "stop_confirmed" || phase === "start_sent" || phase === "reserved";
  const tracked = pending?.trackedRun;
  const terminal = !!pending?.runId && tracked?.id === pending.runId &&
    tracked.status !== "running" && tracked.status !== "queued";
  const pendingFinished = terminal || (!!pending?.runId && !!pending.error);
  const pendingMessage = terminal ? tracked!.summary : pendingFinished
    ? "本次操作状态无法核验，已停止等待；未重复提交重置" : null;
  const snapshot = pending?.snapshot;
  const snapshotToApply = terminal && snapshot?.requestedRun?.id === pending?.runId &&
    snapshot.requestedRun.roleId === snapshot.roleId &&
    snapshot.requestedRun.status === tracked?.status && (!status || snapshot.roleId === status.roleId)
    ? mergeJarStatus(status, snapshot) : null;
  return { remaining, cooldown, timer, unresolved, pendingFinished, pendingMessage, snapshotToApply,
    pollInterval: pending?.runId ? 1000 : status?.activeRunId ? 5000 : 15000,
    label: vip ? "VIP 自动发条" : remaining === null ? "未同步" : remaining > 0 ? "计时中" : "已停止/到期",
    button: vip ? "无需续时" : status?.activeRunId ? "任务处理中" : cooldown ? `冷却 ${cooldown} 秒` : unresolved ? "核验并恢复" : remaining && remaining > 0 ? "主动续时" : "启动发条",
    disabled: vip || !!status?.activeRunId || cooldown > 0,
  };
}

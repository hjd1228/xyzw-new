import { QueryClient } from "@tanstack/react-query";
import test from "node:test";
import assert from "node:assert/strict";
import { jarView, mergeJarStatus } from "./jarView";
import type { JarStatus } from "@xyzw/contracts";
const now = Date.parse("2026-12-30T14:00:00+08:00");
const status = (extra: Partial<JarStatus> = {}): JarStatus => ({ roleId: "00000000-0000-4000-8000-000000000001",
  helperStopTime: now / 1000 + 3661, sampledAt: new Date(now).toISOString(), checkedAt: new Date(now).toISOString(),
  activeRunId: null, cooldownUntil: null, operation: null, requestedRun: null, ...extra });
test("jar display preserves unknown and separates sampled countdown from a stopped timer", () => {
  assert.deepEqual(jarView(undefined, now), { remaining: null, cooldown: 0, timer: "--:--:--", unresolved: false,
    pendingFinished: false, pendingMessage: null, snapshotToApply: null, pollInterval: 15000,
    label: "未同步", button: "启动发条", disabled: false });
  assert.equal(jarView(status(), now).timer, "01:01:01");
  assert.equal(jarView(status(), now + 3662000).timer, "00:00:00");
  assert.equal(jarView(status({ helperStopTime: 0 }), now).label, "已停止/到期");
});
test("remaining more than eight hours is VIP and does not offer renewal", () => {
  const vip = jarView(status({ helperStopTime: now / 1000 + 28801 }), now);
  assert.equal(vip.label, "VIP 自动发条");
  assert.equal(vip.button, "无需续时");
  assert.equal(vip.disabled, true);
  assert.equal(jarView(status({ helperStopTime: now / 1000 + 28800 }), now).disabled, false);
});

test("jar display disables an active job or success cooldown but exposes pending recovery", () => {
  const busy = jarView(status({ activeRunId: "00000000-0000-4000-8000-000000000002" }), now);
  assert.equal(busy.button, "任务处理中"); assert.equal(busy.disabled, true);
  const cooling = jarView(status({ cooldownUntil: new Date(now + 5000).toISOString() }), now);
  assert.equal(cooling.button, "冷却 5 秒"); assert.equal(cooling.disabled, true);
  const pending = jarView(status({ operation: { operationId: "00000000-0000-4000-8000-000000000002", runId: null,
    phase: "start_sent", beforeStopTime: 0, afterStopTime: null, message: "启动未确认", updatedAt: new Date(now).toISOString() } }), now);
  assert.equal(pending.button, "核验并恢复"); assert.equal(pending.unresolved, true);
});

test("pending A resolves from its own terminal run even if latest operation and active run are B", () => {
  const a = "00000000-0000-4000-8000-000000000002", b = "00000000-0000-4000-8000-000000000003";
  const trackedRun = { id: a, roleId: status().roleId, roleName: "A", trigger: "manual" as const, status: "failed" as const,
    startedAt: new Date(now).toISOString(), finishedAt: new Date(now).toISOString(), summary: "A操作失败" };
  const view = jarView(status({ activeRunId: b }), now, { runId: a, trackedRun });
  assert.equal(view.pendingFinished, true);
  assert.equal(view.pendingMessage, "A操作失败");
});

test("idle jar state still asks for a low-frequency cache-only poll", () => {
  const view = jarView(status(), now);
  assert.equal(view.pollInterval, 15000);
});

test("pending completion never consumes another run and query errors end waiting without claiming success", () => {
  const a = "00000000-0000-4000-8000-000000000002", b = "00000000-0000-4000-8000-000000000003";
  const other = jarView(status(), now, { runId: a, trackedRun: { id: b, status: "succeeded", summary: "B成功" } });
  assert.equal(other.pendingFinished, false); assert.equal(other.pendingMessage, null);
  const active = jarView(status(), now, { runId: a, trackedRun: { id: a, status: "running", summary: "A运行中" } });
  assert.equal(active.pendingFinished, false); assert.equal(active.pollInterval, 1000);
  const failed = jarView(status(), now, { runId: a, error: true });
  assert.equal(failed.pendingFinished, true);
  assert.equal(failed.pendingMessage, "本次操作状态无法核验，已停止等待；未重复提交重置");
});

test("a completed reset immediately supplies the verified timer to shared UI cache", () => {
  const id = "00000000-0000-4000-8000-000000000002";
  const current = status({ helperStopTime: 0 });
  const fresh = status({ helperStopTime: now / 1000 + 3600, sampledAt: new Date(now + 1000).toISOString(),
    checkedAt: new Date(now + 1000).toISOString(), requestedRun: { id, roleId: current.roleId, roleName: "A", trigger: "manual", status: "succeeded",
      startedAt: new Date(now).toISOString(), finishedAt: new Date(now + 1000).toISOString(), summary: "发条已重置" } });
  const pending = { runId: id, trackedRun: fresh.requestedRun, snapshot: fresh };
  const view = jarView(current, now, pending);
  assert.ok(view.snapshotToApply);
  const client = new QueryClient(); client.setQueryData(["jar", current.roleId], current);
  client.setQueryData(["jar", current.roleId], view.snapshotToApply);
  assert.equal(client.getQueryData<JarStatus>(["jar", current.roleId])?.helperStopTime, now / 1000 + 3600);
  assert.equal(jarView(client.getQueryData(["jar", current.roleId]), now).timer, "01:00:00");
  client.clear();
});

test("completion snapshot cannot overwrite a newer timer or apply a different role", () => {
  const id = "00000000-0000-4000-8000-000000000002";
  const current = status({ helperStopTime: now / 1000 + 7200, sampledAt: new Date(now + 2000).toISOString(), checkedAt: new Date(now + 2000).toISOString() });
  const older = status({ helperStopTime: 0, sampledAt: new Date(now).toISOString(), requestedRun: { id, roleId: current.roleId, roleName: "A", trigger: "manual", status: "failed",
    startedAt: new Date(now).toISOString(), finishedAt: new Date(now).toISOString(), summary: "未确认" } });
  const pending = { runId: id, trackedRun: older.requestedRun, snapshot: older };
  const view = jarView(current, now, pending);
  assert.equal(view.snapshotToApply?.helperStopTime, current.helperStopTime);
  const wrong = jarView(current, now, { ...pending, snapshot: { ...older, roleId: id } });
  assert.equal(wrong.snapshotToApply, null);
});

test("a delayed old cache GET cannot replace the completed reset timer with zero", async () => {
  const key = ["jar", status().roleId]; const client = new QueryClient();
  const old = status({ helperStopTime: 0 }); client.setQueryData(key, old);
  let finish!: (value: JarStatus) => void;
  const get = client.fetchQuery({ queryKey: key, queryFn: () => new Promise<JarStatus>(resolve => { finish = resolve; }),
    structuralSharing: (previous, incoming) => mergeJarStatus(previous as JarStatus | undefined, incoming as JarStatus) });
  const fresh = status({ helperStopTime: now / 1000 + 3600,
    sampledAt: new Date(now + 1000).toISOString(), checkedAt: new Date(now + 1000).toISOString() });
  client.setQueryData(key, fresh);
  finish(old); await get;
  assert.equal(client.getQueryData<JarStatus>(key)?.helperStopTime, fresh.helperStopTime);
  assert.equal(client.getQueryData<JarStatus>(key)?.sampledAt, fresh.sampledAt);
  client.clear();
});

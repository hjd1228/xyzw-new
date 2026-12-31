import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { type TestContext } from "node:test";
import { jarResetOperations } from "../../db/schema/jar.js";
import { runs } from "../../db/schema/workbench.js";
import { automationFixture } from "../../test/automation.js";
import { taskOverviewEvidence } from "./taskOverviewEvidence.js";

const date = "2026-12-28";
const ms = (time: string) => Date.parse(date + "T" + time + "+08:00");
const jarKey = "living.refillJarClock";

function setup(t: TestContext) {
  const f = automationFixture(t, date + "T18:00:00+08:00");
  function add(started: string, phase: typeof jarResetOperations.$inferSelect.phase, opts: {
    responseAt?: number; before?: number; after?: number;
    trigger?: typeof runs.$inferSelect.trigger; status?: typeof runs.$inferSelect.status;
    server?: string; gameRoleId?: string;
  } = {}) {
    const at = ms(started), runId = randomUUID();
    const time = new Date(opts.responseAt ?? (at + 2000)).toISOString();
    f.db.insert(runs).values({ id: runId, roleId: f.role.id, userId: f.role.userId,
      roleName: f.role.name, trigger: opts.trigger ?? "schedule", status: opts.status ?? "succeeded",
      startedAt: new Date(at).toISOString(), summary: "整个批次返回成功不等于该任务完成",
    }).run();
    f.db.insert(jarResetOperations).values({ roleId: f.role.id, runId, operationId: randomUUID(),
      server: opts.server ?? f.role.server, gameRoleId: opts.gameRoleId ?? f.role.gameRoleId!,
      phase, beforeStopTime: opts.before, afterStopTime: opts.after, message: "不用于推断结果", updatedAt: time,
    }).run();
  }
  const read = (from: string, until: string) => taskOverviewEvidence(f.db, f.role,
    { from: date, to: date, date, now: Date.now() })(jarKey, ms(from), ms(until));
  return { ...f, add, read };
}

test("jar completes only its own scheduled slot and doesn't credit a successful manual reset", (t) => {
  const f = setup(t);
  f.add("08:01:00", "completed", { before: ms("08:00:00") / 1000, after: ms("16:00:00") / 1000 });
  f.add("08:07:00", "failed");
  f.add("12:01:00", "completed", { before: ms("12:00:00") / 1000, after: ms("20:00:00") / 1000, trigger: "manual" });
  f.add("16:02:00", "start_sent");
  assert.equal(f.read("08:00:00", "08:15:00")?.status, "completed");
  assert.equal(f.read("12:00:00", "12:15:00"), undefined);
  assert.equal(f.read("16:00:00", "16:15:00")?.status, "pending_verification");
});

test("only structurally verified VIP timer resolution is excluded from a jar slot", (t) => {
  const f = setup(t);
  const stop = ms("17:00:00") / 1000;
  f.add("08:00:00", "resolved", { before: stop, after: stop });
  f.add("12:00:00", "resolved", { before: stop, after: stop });
  f.add("16:00:00", "completed", { before: stop, after: stop });
  assert.equal(f.read("08:00:00", "08:15:00")?.status, "not_applicable");
  assert.equal(f.read("12:00:00", "12:15:00")?.status, "pending_verification");
  assert.equal(f.read("16:00:00", "16:15:00")?.status, "pending_verification");
});

test("jar history must belong to the same identity and cannot use a future/successor-day result", (t) => {
  const f = setup(t);
  const before = ms("08:00:00") / 1000, after = ms("16:00:00") / 1000;
  f.add("04:00:00", "completed", { before, after, gameRoleId: "999" });
  f.add("08:00:00", "completed", { before, after, server: "1000" });
  f.add("12:00:00", "completed", { before, after, responseAt: ms("18:00:01") });
  f.add("16:00:00", "completed", { before, after, responseAt: ms("00:00:05") + 86400000 });
  assert.equal(f.read("00:00:00", "23:59:59"), undefined);
});

test("jar distinguishes an active operation from an ended or unconfirmed attempt", (t) => {
  const f = setup(t);
  f.add("08:00:00", "failed", { status: "failed" });
  f.add("12:00:00", "queued", { status: "queued" });
  f.add("16:00:00", "stop_confirmed", { status: "cancelled" });
  assert.equal(f.read("08:00:00", "08:15:00")?.status, "failed");
  assert.equal(f.read("12:00:00", "12:15:00")?.status, "in_progress");
  assert.equal(f.read("16:00:00", "16:15:00")?.status, "pending_verification");
});

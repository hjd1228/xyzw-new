import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { jarResetOperations } from "../../db/schema/jar.js";
import { roles, type Role } from "../../db/schema/roles.js";
import { runs } from "../../db/schema/workbench.js";
import { iso } from "../../plugins/auth.js";
import { conflict } from "../../plugins/errorHandler.js";
import type { ScheduleScope } from "../schedules/plan.js";
import { jarStatus } from "./jarResetStore.js";
import { resetJar } from "./jarReset.js";

export const JAR_SCHEDULE_KEY = "living.refillJarClock";

export function queueJarReset(db: Db, current: Role, runId: string) {
  db.insert(jarResetOperations).values({
    roleId: current.id, operationId: runId, runId,
    server: current.server, gameRoleId: current.gameRoleId ?? "",
    phase: "queued", message: "发条重置任务已排队", updatedAt: iso(),
  }).run();
}

export async function runScheduledJar(options: Parameters<typeof resetJar>[0]) {
  const result = await resetJar({ ...options, recover: true });
  if ("jar" in result || result.vip) return undefined;
  return "发条本轮未确认重置 · " + result.skipReason;
}

type StartManualRun = (
  current: Role,
  trigger: "manual",
  modules: ["daily-tasks"],
  scope: ScheduleScope,
  id: string,
) => typeof runs.$inferSelect;

export function createStartJarReset(db: Db, start: StartManualRun) {
  return (current: Role, requestId: string) => {
    const existing = db.select().from(jarResetOperations).where(and(
      eq(jarResetOperations.roleId, current.id),
      eq(jarResetOperations.operationId, requestId),
    )).get();
    if (existing) {
      if (existing.server !== current.server ||
          (existing.gameRoleId && current.gameRoleId && existing.gameRoleId !== current.gameRoleId))
        throw conflict();
      const run = db.select().from(runs).where(and(
        eq(runs.id, requestId), eq(runs.roleId, current.id), eq(runs.userId, current.userId),
      )).get();
      if (!run) throw conflict();
      return run;
    }
    if (jarStatus(db, current).cooldownUntil) throw conflict();
    return db.transaction(() => {
      queueJarReset(db, current, requestId);
      return start(current, "manual", ["daily-tasks"], {
        keys: new Set(["living.refillJarClock"]), daily: true, extras: false, manualJar: true,
      }, requestId);
    });
  };
}

// Called in the run transition transaction. A queued reset can fail
// before its first verified timer read; close only that run's placeholder.
export function failQueuedJarReset(db: Db, roleId: string, runId: string) {
  const identity = db.select({ gameRoleId: roles.gameRoleId }).from(roles)
    .where(eq(roles.id, roleId)).get()?.gameRoleId ?? "";
  db.update(jarResetOperations).set({
    phase: "failed", gameRoleId: identity,
    message: "发条资料或执行条件未核验，未完成重置", updatedAt: iso(),
  }).where(and(
    eq(jarResetOperations.roleId, roleId),
    eq(jarResetOperations.operationId, runId),
    eq(jarResetOperations.phase, "queued"),
  )).run();
}

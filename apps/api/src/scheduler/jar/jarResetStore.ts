import { and, eq, desc, inArray, isNotNull } from "drizzle-orm";
import { JarStatusSchema } from "@xyzw/contracts";
import type { Db } from "../../db/client.js";
import type { Role } from "../../db/schema/roles.js";
import { roles } from "../../db/schema/roles.js";
import { jarSnapshots, jarResetOperations } from "../../db/schema/jar.js";
import { runs } from "../../db/schema/workbench.js";
import { missing } from "../../plugins/errorHandler.js";
import { iso } from "../../plugins/auth.js";
export const JAR_RESET_COOLDOWN_MS = 300000;
export const pendingJarPhases = ["reserved", "stop_sent", "stop_confirmed", "start_sent"] as const;
export function jarRole(db: Db, roleId: string) {
  const role = db.select().from(roles).where(eq(roles.id, roleId)).get();
  if (!role || role.deletedAt) throw new Error("Jar role unavailable");
  return role;
}
export function jarStatus(db: Db, input: Role, requestedRunId?: string) {
  const role = jarRole(db, input.id);
  const same = and(eq(jarResetOperations.roleId, role.id), eq(jarResetOperations.server, role.server),
    eq(jarResetOperations.gameRoleId, role.gameRoleId ?? ""));
  const latest = db.select().from(jarResetOperations).where(same).orderBy(desc(jarResetOperations.updatedAt), desc(jarResetOperations.operationId)).get();
  const operation = latest?.phase === "failed" ? db.select().from(jarResetOperations)
    .where(and(same, inArray(jarResetOperations.phase, [...pendingJarPhases])))
    .orderBy(desc(jarResetOperations.updatedAt)).get() ?? latest : latest;
  const success = db.select().from(jarResetOperations).where(and(same, eq(jarResetOperations.phase, "completed")))
    .orderBy(desc(jarResetOperations.updatedAt)).get();
  const snapshot = db.select().from(jarSnapshots).where(and(eq(jarSnapshots.roleId, role.id),
    eq(jarSnapshots.server, role.server), eq(jarSnapshots.gameRoleId, role.gameRoleId ?? ""))).get();
  const active = db.select({ id: runs.id }).from(runs).where(and(eq(runs.roleId, role.id), isNotNull(runs.activeRole))).get();
  const requestedRun = requestedRunId ? db.select().from(runs).where(and(
    eq(runs.id, requestedRunId), eq(runs.roleId, role.id), eq(runs.userId, role.userId))).get() : null;
  if (requestedRunId && !requestedRun) throw missing();
  return JarStatusSchema.parse({ roleId: role.id, requestedRun: requestedRun ?? null,
    helperStopTime: snapshot?.helperStopTime ?? null,
    sampledAt: snapshot?.sampledAt ?? null, checkedAt: iso(),
    cooldownUntil: success && Date.parse(success.updatedAt) + JAR_RESET_COOLDOWN_MS > Date.now()
      ? iso(Date.parse(success.updatedAt) + JAR_RESET_COOLDOWN_MS) : null,
    activeRunId: active?.id ?? null,
    operation: operation ? { operationId: operation.operationId, runId: operation.runId, phase: operation.phase,
      beforeStopTime: operation.beforeStopTime, afterStopTime: operation.afterStopTime,
      message: operation.message, updatedAt: operation.updatedAt } : null,
  });
}
export function saveJarSnapshot(db: Db, input: Role, gameRoleId: string, helperStopTime: number) {
  const role = jarRole(db, input.id);
  if (role.userId !== input.userId || role.server !== input.server ||
      (role.gameRoleId && role.gameRoleId !== gameRoleId)) throw new Error("Jar identity changed");
  const values = { roleId: role.id, server: role.server, gameRoleId, helperStopTime, sampledAt: iso() };
  db.insert(jarSnapshots).values(values).onConflictDoUpdate({ target: jarSnapshots.roleId, set: values }).run();
}

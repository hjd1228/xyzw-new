import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gte, lte } from "drizzle-orm";
import { TaskOverviewProgressSchema, type TaskOverviewEvidenceStatus } from "@xyzw/contracts";
import type { Db } from "../../db/client.js";
import { roles, type Role } from "../../db/schema/roles.js";
import { taskObservations } from "../../db/schema/taskOverview.js";
import { iso } from "../../plugins/auth.js";
import { shanghaiDay } from "../game/reports.js";

export type TaskObservation = {
  status: TaskOverviewEvidenceStatus;
  progress?: { current: number; target: number };
  detail?: string;
};
export type ObserveTask = (key: string, result: TaskObservation) => void;
const retentionMs = 100 * 86400000;

// The evidence ledger is display-only. Never use its observations as a write
// reservation, and never let telemetry failure cause a game command replay.
export function observeTasks(db: Db, original: (Pick<Role, "id" | "encrypted" | "server"> | string | undefined),
  onFailure?: () => void,
): ObserveTask {
  if (typeof original === "string") {
    try { original = db.select().from(roles).where(eq(roles.id, original)).get(); }
    catch { onFailure?.(); return () => {}; }
  }
  const bound = original;
  const startDay = shanghaiDay();
  const batch = randomUUID();
  return (key, result) => {
    if (!bound || startDay !== shanghaiDay()) return;
    try {
      const role = db.select().from(roles).where(eq(roles.id, bound.id)).get();
      if (!role || role.deletedAt || !role.gameRoleId || role.server !== bound.server ||
        role.encrypted !== bound.encrypted) return;
      const progress = TaskOverviewProgressSchema.safeParse(result.progress).data;
      // In particular, do not persist inferred completion for a partial goal.
      if (result.status === "completed" && progress && progress.current < progress.target) return;
      const observation = { roleId: role.id, server: role.server, gameRoleId: role.gameRoleId,
        key, batch, status: result.status, observedAt: iso(), detail: result.detail?.slice(0, 200) || null,
        current: progress?.current ?? null, target: progress?.target ?? null };
      const prior = db.select().from(taskObservations).where(and(eq(taskObservations.roleId, role.id),
        eq(taskObservations.server, role.server), eq(taskObservations.gameRoleId, role.gameRoleId),
        eq(taskObservations.key, key), eq(taskObservations.batch, batch),
      )).orderBy(desc(taskObservations.id)).get();
      if (!prior || prior.status !== observation.status || prior.detail !== observation.detail ||
        prior.current !== observation.current || prior.target !== observation.target)
        db.insert(taskObservations).values(observation).run();
    } catch { onFailure?.(); }
  };
}

export function pruneTaskObservations(db: Db, now = Date.now()) {
  db.delete(taskObservations).where(lte(taskObservations.observedAt, iso(now - retentionMs))).run();
}

export function observeMonthly(observe: ObserveTask, key: string, current: number, target: number) {
  observe(key, { status: current >= target ? "completed" : "in_progress", progress: { current, target } });
}

export function readTaskObservations(db: Db, role: Role, from: number, until: number) {
  type Observation = TaskObservation & { observedAt: string; batch: string };
  const byKey = new Map<string, Observation[]>();
  if (!role.gameRoleId) return byKey;
  const records = db.select().from(taskObservations).where(and(eq(taskObservations.roleId, role.id),
    eq(taskObservations.server, role.server), eq(taskObservations.gameRoleId, role.gameRoleId),
    gte(taskObservations.observedAt, iso(from)), lte(taskObservations.observedAt, iso(until)),
  )).orderBy(asc(taskObservations.observedAt), asc(taskObservations.id)).all();
  for (const row of records) {
    const evidence: Observation = { status: row.status, observedAt: row.observedAt, batch: row.batch,
      detail: row.detail ?? undefined,
      progress: row.current === null || row.target === null ? undefined : { current: row.current, target: row.target } };
    const list = byKey.get(row.key);
    if (list) list.push(evidence);
    else byKey.set(row.key, [evidence]);
  }
  return byKey;
}

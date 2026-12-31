import { and, desc, eq, gte, lt } from "drizzle-orm";
import type { TaskOverviewEvidenceStatus } from "@xyzw/contracts";
import type { Db } from "../../db/client.js";
import { jarResetOperations } from "../../db/schema/jar.js";
import type { Role } from "../../db/schema/roles.js";
import { runs } from "../../db/schema/workbench.js";
import { iso } from "../../plugins/auth.js";

export type TaskOverviewEvidence = {
  status: TaskOverviewEvidenceStatus;
  observedAt: string;
  progress?: { current: number; target: number };
  detail?: string;
};

const midnight = (date: string) => Date.parse(date + "T00:00:00+08:00");
const dayMs = 86400000;
const jarMaximumOrdinarySeconds = 8 * 3600;

type JarRow = Pick<typeof jarResetOperations.$inferSelect, "phase" | "beforeStopTime" | "afterStopTime" | "updatedAt"> & {
  status: typeof runs.$inferSelect.status;
  startedAt: string;
};

function jarObservation(row: JarRow, historical: boolean): TaskOverviewEvidence {
  const observedAt = row.updatedAt;
  const seconds = Math.floor(Date.parse(observedAt) / 1000);
  const { phase, beforeStopTime: before, afterStopTime: after } = row;
  if (phase === "completed" && before !== null && after !== null && after > Math.max(before, seconds))
    return { status: "completed", observedAt, detail: "已回读确认发条计时延长" };
  // 'resolved' also covers cooling down, recovery and historical attempts.
  // Only the unchanged timer with more than eight hours proves the VIP skip.
  if (phase === "resolved" && before === after && after !== null && after - seconds > jarMaximumOrdinarySeconds)
    return { status: "not_applicable", observedAt, detail: "回读剩余超过 8 小时，属于 VIP 自动发条" };
  if (phase === "failed")
    return { status: "failed", observedAt, detail: "本轮未完成重置，查看发条执行记录" };
  if (!historical && ["queued", "running"].includes(row.status) && phase !== "resolved" && phase !== "completed")
    return { status: "in_progress", observedAt, detail: "本轮发条正在排队或执行" };
  return { status: "pending_verification", observedAt, detail: "本轮没有发条重置完成的回读依据" };
}

// Legacy receipts, batch snapshots and reward checkpoints only know the
// local role UUID. This alone isn't sufficient to attribute them to a game
// character when coordinates or credentials have since changed. A jar
// operation is explicitly bound to the server and verified game role ID.
export function taskOverviewEvidence(
  db: Db,
  role: Role,
  input: { from: string; to: string; date: string; now: number },
) {
  const dayEnd = midnight(input.date) + dayMs;
  const start = Math.max(midnight(input.date), midnight(input.from));
  const end = Math.min(dayEnd, midnight(input.to) + dayMs, input.now + 1);
  const jarRows = start < end ? db.select({
    phase: jarResetOperations.phase,
    beforeStopTime: jarResetOperations.beforeStopTime,
    afterStopTime: jarResetOperations.afterStopTime,
    updatedAt: jarResetOperations.updatedAt,
    status: runs.status,
    startedAt: runs.startedAt,
  }).from(jarResetOperations).innerJoin(runs, and(
    eq(jarResetOperations.runId, runs.id), eq(jarResetOperations.roleId, runs.roleId),
    eq(runs.trigger, "schedule"), eq(runs.userId, role.userId),
  )).where(and(
    eq(jarResetOperations.roleId, role.id), eq(jarResetOperations.server, role.server),
    eq(jarResetOperations.gameRoleId, role.gameRoleId ?? ""),
    gte(runs.startedAt, iso(start)), lt(runs.startedAt, iso(end)),
    gte(jarResetOperations.updatedAt, runs.startedAt), lt(jarResetOperations.updatedAt, iso(end)),
  )).orderBy(desc(runs.startedAt), desc(jarResetOperations.updatedAt)).all() : [];

  const read = (key: string, fromMs: number, untilMs: number): TaskOverviewEvidence | undefined => {
    if (key !== "living.refillJarClock") return;
    const candidates = jarRows.filter(entry => {
      const at = Date.parse(entry.startedAt);
      return at >= fromMs && at < untilMs;
    }).map(entry => jarObservation(entry, input.now >= dayEnd));
    const observation = candidates.find(entry => entry.status === "completed") ?? candidates[0];
    if (!role.gameRoleId && (observation?.status === "completed" || observation?.status === "not_applicable")) return;
    return observation;
  };
  return Object.assign(read, { jarHistory: () => !role.gameRoleId ? [] :
    [...jarRows].reverse().map(row => jarObservation(row, input.now >= dayEnd)) });
}

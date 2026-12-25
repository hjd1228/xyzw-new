import { and, desc, eq } from "drizzle-orm";
import * as c from "@xyzw/contracts";
import type { Db } from "../../db/client.js";
import { resourceBatches as table } from "../../db/schema/game.js";
import { iso } from "../../plugins/auth.js";
import { conflict, missing } from "../../plugins/errorHandler.js";
import type { Scheduler } from "../../scheduler/tasks.js";
import { operationBatch } from "../task-control/operationLogs.js";
import { readArenaRecords } from "./arena/store.js";
import { hasArenaOptions } from "./arena/targeting.js";
import { defaultPaceWait, type PaceWait } from "./battles.js";
import {
  executeResourceBatch,
  newResourceBatch,
} from "./resourceBatchExecution.js";

type Role = ReturnType<Scheduler["role"]>;
const active = (batch: c.ResourceBatch) =>
  batch.status === "running" || batch.status === "stopping";
function saveBatch(db: Db, batch: c.ResourceBatch) {
  batch.version++;
  batch.updatedAt = iso(Math.max(Date.now(), Date.parse(batch.updatedAt)));
  db.update(table)
    .set({
      active: active(batch),
      snapshot: c.ResourceBatchSchema.parse(batch),
    })
    .where(eq(table.batchId, batch.batchId))
    .run();
}
function finishBatch(
  db: Db,
  batch: c.ResourceBatch,
  reason: c.ResourceBatchReason | null,
) {
  batch.reason = reason;
  batch.status = !reason
    ? "completed"
    : reason === "user_stop"
      ? "stopped"
      : "failed";
  saveBatch(db, batch);
}
// A previous process may have stopped after sending but before recording the result.
export function interruptAbandonedBatches(db: Db) {
  for (const row of db.select().from(table).where(eq(table.active, true)).all())
    finishBatch(db, c.ResourceBatchSchema.parse(row.snapshot), "interrupted");
}

export function resourceBatchService(
  db: Db,
  tasks: Scheduler,
  reportFailure: () => void,
  wait: PaceWait = defaultPaceWait,
) {
  const running = new Map<
    string,
    { batch: c.ResourceBatch; controller: AbortController; done: Promise<void> }
  >();
  const save = (batch: c.ResourceBatch) => saveBatch(db, batch);
  const finish = (
    batch: c.ResourceBatch,
    reason: c.ResourceBatchReason | null,
  ) => finishBatch(db, batch, reason);
  interruptAbandonedBatches(db);

  function lookup(roleId: string, requestId?: string) {
    const row = db
      .select()
      .from(table)
      .where(
        and(
          eq(table.roleId, roleId),
          requestId ? eq(table.requestId, requestId) : undefined,
        ),
      )
      .orderBy(desc(table.id))
      .limit(1)
      .get();
    return row ? c.ResourceBatchSchema.parse(row.snapshot) : null;
  }
  function read(roleId: string, batchId: string) {
    const row = db
      .select()
      .from(table)
      .where(and(eq(table.roleId, roleId), eq(table.batchId, batchId)))
      .get();
    if (!row) throw missing();
    return c.ResourceBatchSchema.parse(row.snapshot);
  }
  function start(role: Role, input: c.ResourceBatchStart) {
    const existing = lookup(role.id, input.requestId);
    if (existing) {
      if (!c.matchesResourceBatchAction(existing.action, input.action))
        throw conflict();
      return existing;
    }
    const receipts = operationBatch(db, role.id);
    const batch = newResourceBatch(role.id, receipts.batchId, input);
    const { batchId } = batch;
    const controller = new AbortController();
    const action = input.action;
    const history = hasArenaOptions(action)
      ? readArenaRecords(db, role.id).items
      : [];
    // While a temporary team may be active, an orderly shutdown must let the
    // same authorized session finish restoration. No reconnect or fight retry.
    const restoring =
      (action.actionId === "monthly.fill" || action.actionId === "arena") &&
      action.teamId !== undefined;
    const transport = restoring ? new AbortController() : controller;
    let forceClose: NodeJS.Timeout | undefined;
    if (restoring)
      controller.signal.addEventListener(
        "abort",
        () => {
          // Bound draining one in-flight command plus the save and readback.
          forceClose = setTimeout(() => transport.abort(), 31000).unref();
        },
        { once: true },
      );
    return new Promise<c.ResourceBatch>((resolve, reject) => {
      let reserved = false;
      const done = tasks
        .withGame(
          role,
          (send) =>
            executeResourceBatch(
              receipts.wrap(send, input.action.actionId),
              batch,
              () => save(batch),
              controller.signal,
              wait,
              { selfId: role.gameRoleId, history },
            ),
          transport.signal,
          {
            onReserved: () => {
              const snapshot = c.ResourceBatchSchema.parse(batch);
              db.insert(table)
                .values({
                  roleId: role.id,
                  requestId: input.requestId,
                  batchId,
                  active: true,
                  snapshot,
                })
                .run();
              reserved = true;
              resolve(snapshot);
            },
          },
        )
        .then(
          (reason) =>
            finish(
              batch,
              controller.signal.aborted && reason !== "lineup_unconfirmed"
                ? "interrupted"
                : reason,
            ),
          (error) => {
            if (!reserved) reject(error);
            else
              finish(
                batch,
                controller.signal.aborted ? "interrupted" : "upstream_error",
              );
          },
        )
        .catch(reportFailure)
        .finally(() => {
          clearTimeout(forceClose);
          running.delete(batchId);
        });
      if (reserved) running.set(batchId, { batch, controller, done });
    });
  }
  function stop(roleId: string, batchId: string) {
    const snapshot = read(roleId, batchId);
    if (snapshot.status !== "running") return snapshot;
    const job = running.get(batchId);
    if (!job) throw conflict();
    snapshot.status = "stopping";
    save(snapshot);
    job.batch.status = "stopping";
    job.batch.version = snapshot.version;
    job.batch.updatedAt = snapshot.updatedAt;
    return snapshot;
  }
  async function settled(roleId: string, batchId: string) {
    await running.get(batchId)?.done;
    return read(roleId, batchId);
  }
  function abort(roleId: string, batchId: string) {
    const job = running.get(batchId);
    if (job?.batch.roleId === roleId) job.controller.abort();
  }
  async function close() {
    const jobs = [...running.values()];
    for (const job of jobs) job.controller.abort();
    await Promise.allSettled(jobs.map((job) => job.done));
  }
  return { lookup, read, start, stop, settled, abort, close };
}

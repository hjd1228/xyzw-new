import { z } from "zod";
import {
  resourceBatchPlan,
  type ResourceBatch,
  type ResourceBatchReason,
  type ResourceBatchStart,
} from "@xyzw/contracts";
import { iso } from "../../plugins/auth.js";
import { consumeResourceGroup, type Send } from "./actions.js";
import { formation, FormationUnconfirmed } from "./formation.js";
import { monthlyPeriod, opponent, readProgress } from "./monthly.js";
import { shanghaiDay } from "./reports.js";
import { readBatchBalances } from "./resources.js";

type Line = ResourceBatch["lines"][number];
function lines(
  action: ResourceBatch["action"],
  initial: ResourceBatch["initial"],
) {
  return resourceBatchPlan(action, initial).map(({ key, planned }) => ({
    key,
    planned,
    completed: 0,
    unconfirmed: 0,
    remaining: planned,
    before: null,
    balance: null,
  }));
}
export function newResourceBatch(
  roleId: string,
  batchId: string,
  input: ResourceBatchStart,
): ResourceBatch {
  const startedAt = iso();
  return {
    ...input,
    roleId,
    batchId,
    version: 1,
    status: "running",
    reason: null,
    startedAt,
    updatedAt: startedAt,
    initial: null,
    progress: null,
    lines: lines(input.action, null),
  };
}

export async function verifyBatch(send: Send, batch: ResourceBatch) {
  const balances = readBatchBalances(
    await send("role_getroleinfo"),
    batch.lines.map((line) => line.key),
  );
  const progress =
    batch.action.actionId === "monthly.fill" ? await readProgress(send) : null;
  return {
    roleId: batch.roleId,
    batchId: batch.batchId,
    checkedAt: iso(),
    balances,
    progress,
  };
}

class Halt extends Error {
  constructor(readonly reason: ResourceBatchReason) {
    super(reason);
  }
}
const acknowledgment = z.object({ success: z.boolean().optional() });
export async function executeResourceBatch(
  send: Send,
  batch: ResourceBatch,
  persist: () => void,
): Promise<ResourceBatchReason | null> {
  const { action } = batch;
  const monthly = action.actionId === "monthly.fill";
  const month = shanghaiDay(Date.parse(batch.startedAt)).slice(0, 7);
  function sameMonth() {
    if (shanghaiDay().slice(0, 7) !== month) throw new Halt("period_changed");
  }
  function check(arena = false) {
    if (batch.status === "stopping") throw new Halt("user_stop");
    sameMonth();
    if (arena && !monthlyPeriod().arenaOpen) throw new Halt("arena_closed");
  }
  async function balance(line: Line) {
    return readBatchBalances(await send("role_getroleinfo"), [line.key])[0]!
      .value;
  }
  function consume(n: number, targetId?: number) {
    if (targetId !== undefined)
      return send("fight_startareaarena", { targetId });
    return consumeResourceGroup(
      send,
      action.actionId === "monthly.fill"
        ? { actionId: "fish", type: 1, count: n }
        : action,
      n,
    );
  }
  async function run(line: Line, arena: boolean) {
    while (line.remaining) {
      check(arena);
      const n = Math.min(line.remaining, arena ? 1 : 10);
      const before = line.balance!;
      if (before < n) throw new Halt("insufficient_balance");
      const target = arena ? await opponent(send) : undefined;
      check(arena);
      // Persist the maximum uncertain quantity before handing off to the transport.
      line.remaining -= n;
      line.unconfirmed = n;
      persist();
      let failed = false;
      try {
        const result = acknowledgment.parse(await consume(n, target));
        failed = result.success === false;
      } catch {
        failed = true;
      }
      // No repeat writes, including when an acknowledgement was lost.
      sameMonth();
      const after = await balance(line).catch(() => null);
      sameMonth();
      const previous = batch.progress;
      const progress = monthly
        ? await readProgress(send).catch(() => null)
        : null;
      sameMonth();
      if (after !== null) line.balance = after;
      if (progress) batch.progress = progress;
      if (after === null || (monthly && !progress))
        throw new Halt("upstream_error");
      if (before - after !== n) throw new Halt("balance_mismatch");
      if (
        progress &&
        previous &&
        (progress.fish - previous.fish !== (arena ? 0 : n) ||
          progress.arena - previous.arena !== (arena ? 1 : 0))
      )
        throw new Halt("progress_mismatch");
      line.completed += n;
      line.unconfirmed = 0;
      persist();
      if (failed) throw new Halt("upstream_error");
    }
  }
  try {
    check();
    if (monthly) {
      const initial = await readProgress(send);
      sameMonth();
      batch.initial = batch.progress = initial;
      batch.lines = lines(action, initial);
      persist();
    }
    for (const line of batch.lines) {
      if (!line.remaining) continue;
      const arena = line.key === "arena-ticket";
      check(arena);
      line.before = line.balance = await balance(line);
      persist();
      check(arena);
      if (line.balance < Math.min(line.remaining, arena ? 1 : 10))
        throw new Halt("insufficient_balance");
      if (arena && action.actionId === "monthly.fill" && action.teamId)
        await formation(
          send,
          action.teamId,
          () => run(line, true),
          () => check(true),
        );
      else await run(line, arena);
    }
    return null;
  } catch (error) {
    if (error instanceof Halt) return error.reason;
    if (error instanceof FormationUnconfirmed) return "lineup_unconfirmed";
    return "upstream_error";
  }
}

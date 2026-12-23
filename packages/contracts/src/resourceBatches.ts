import { z } from "zod";
import {
  MonthlySchema,
  ResourceActionSchema,
  type ResourceAction,
} from "./gameplay.js";
import { RoleParamsSchema } from "./workbench.js";
import { onShanghaiDate } from "./resources.js";

export const ResourceBatchStartSchema = z.strictObject({
  requestId: z.uuid(),
  action: ResourceActionSchema.refine(
    (a) => a.actionId !== "monthly.fill" || a.fish + a.arena > 0,
  ),
});
export type ResourceBatchStart = z.infer<typeof ResourceBatchStartSchema>;
export const ResourceBatchParamsSchema = RoleParamsSchema.extend({
  batchId: z.uuid(),
});
export const ResourceBatchQuerySchema = z.strictObject({
  requestId: z.uuid().optional(),
});
export const ResourceBatchControlSchema = z.strictObject({}).nullish();
const chests = [
  "wooden-chest",
  "bronze-chest",
  "golden-chest",
  "platinum-chest",
  "diamond-chest",
] as const;
const keySchema = z.enum([
  ...chests,
  "recruit-token",
  "normal-fishing-rod",
  "gold-fishing-rod",
  "arena-ticket",
]);
export type BatchResource = z.infer<typeof keySchema>;
export function resourceBatchPlan(
  action: ResourceAction,
  initial: z.infer<typeof MonthlySchema> | null,
) {
  const line = (key: BatchResource, planned: number | null) => ({
    key,
    planned,
  });
  switch (action.actionId) {
    case "chest":
      return [line(chests[action.itemId - 2001]!, action.count)];
    case "fish":
      return [
        line(
          action.type === 1 ? "normal-fishing-rod" : "gold-fishing-rod",
          action.count,
        ),
      ];
    case "recruit":
      return [line("recruit-token", action.count)];
    case "arena":
      return [line("arena-ticket", action.count)];
    case "monthly.fill":
      return [
        ...(action.fish
          ? [
              line(
                "normal-fishing-rod",
                initial
                  ? Math.min(action.fish, Math.max(0, 320 - initial.fish))
                  : null,
              ),
            ]
          : []),
        ...(action.arena
          ? [
              line(
                "arena-ticket",
                initial
                  ? Math.min(action.arena, Math.max(0, 240 - initial.arena))
                  : null,
              ),
            ]
          : []),
      ];
  }
}
const amount = z.int().nonnegative();
const freeCount = amount.max(3);
const fishingCheck = z.strictObject({
  date: z.iso.date(),
  freeRemaining: freeCount.nullable(),
  progress: amount,
});
export const FishingEvidenceSchema = fishingCheck.extend({
  freeBefore: freeCount.positive(),
  freeCompleted: freeCount,
  rodsUsed: amount,
  progressBefore: amount,
});
const lineSchema = z.strictObject({
  key: keySchema,
  planned: amount.nullable(),
  completed: amount,
  unconfirmed: amount.max(10),
  remaining: amount.nullable(),
  before: amount.nullable(),
  balance: amount.nullable(),
  fishing: FishingEvidenceSchema.optional(),
});
const reason = z.enum([
  "user_stop",
  "insufficient_balance",
  "balance_mismatch",
  "progress_mismatch",
  "period_changed",
  "arena_closed",
  "no_eligible_target",
  "upstream_error",
  "interrupted",
  "lineup_unconfirmed",
]);
export type ResourceBatchReason = z.infer<typeof reason>;
export const ResourceBatchSchema = ResourceBatchStartSchema.extend({
  roleId: z.uuid(),
  batchId: z.uuid(),
  version: amount.positive(),
  status: z.enum(["running", "stopping", "completed", "stopped", "failed"]),
  reason: reason.nullable(),
  startedAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  initial: MonthlySchema.strict().nullable(),
  progress: MonthlySchema.strict().nullable(),
  lines: z.array(lineSchema).min(1).max(2),
}).refine((b) => {
  const plan = resourceBatchPlan(b.action, b.initial);
  const monthly = b.action.actionId === "monthly.fill";
  if (
    plan.length !== b.lines.length ||
    (!monthly && b.initial) ||
    !!b.initial !== !!b.progress ||
    Date.parse(b.updatedAt) < Date.parse(b.startedAt) ||
    b.lines.filter((l) => l.unconfirmed).length > 1
  )
    return false;
  if (
    b.status === "stopped"
      ? b.reason !== "user_stop"
      : b.status === "failed"
        ? !b.reason || b.reason === "user_stop"
        : b.reason !== null
  )
    return false;
  return b.lines.every((l, i) => {
    const expected = plan[i]!;
    if (
      l.key !== expected.key ||
      l.planned !== expected.planned ||
      (l.before === null) !== (l.balance === null)
    )
      return false;
    if (
      i > 0 &&
      l.before !== null &&
      b.lines[i - 1]!.completed !== b.lines[i - 1]!.planned
    )
      return false;
    const fish = l.fishing;
    if (
      fish &&
      (l.key !== "normal-fishing-rod" ||
        !l.planned ||
        l.before === null ||
        !onShanghaiDate(b.startedAt, fish.date) ||
        fish.freeCompleted !== Math.min(fish.freeBefore, l.completed) ||
        fish.rodsUsed !== l.completed - fish.freeCompleted ||
        (fish.freeCompleted < fish.freeBefore && l.unconfirmed > 1) ||
        (monthly &&
          (fish.progressBefore !== b.initial?.fish ||
            (fish.progress !== b.progress?.fish &&
              !b.lines.some(
                (v) => v.key === "arena-ticket" && v.unconfirmed,
              )))) ||
        (!l.unconfirmed &&
          (fish.freeBefore - fish.freeCompleted !== fish.freeRemaining ||
            fish.progressBefore + l.completed !== fish.progress)))
    )
      return false;
    if (l.planned === null)
      return (
        l.before === null &&
        l.remaining === null &&
        !l.completed &&
        !l.unconfirmed &&
        b.status !== "completed"
      );
    if (
      l.remaining !== l.planned - l.completed - l.unconfirmed ||
      (l.key === "arena-ticket" && l.unconfirmed > 1)
    )
      return false;
    if (
      (l.completed || l.unconfirmed) &&
      (l.before === null ||
        l.completed + l.unconfirmed - (fish?.freeBefore ?? 0) > l.before)
    )
      return false;
    if (b.status === "completed" && (l.remaining || l.unconfirmed))
      return false;
    if (b.status === "stopped" && l.unconfirmed) return false;
    if (
      !l.unconfirmed &&
      l.before !== null &&
      l.before - (fish?.rodsUsed ?? l.completed) !== l.balance
    )
      return false;
    const field = l.key === "arena-ticket" ? "arena" : "fish";
    return (
      !monthly ||
      (b.status === "failed" && b.lines.some((row) => row.unconfirmed > 0)) ||
      b.progress![field] === b.initial![field] + l.completed
    );
  });
});
export type ResourceBatch = z.infer<typeof ResourceBatchSchema>;
export const ResourceBatchLookupSchema = z
  .strictObject({
    roleId: z.uuid(),
    batch: ResourceBatchSchema.nullable(),
  })
  .refine((v) => !v.batch || v.roleId === v.batch.roleId);
export const ResourceBatchVerificationSchema = z
  .strictObject({
    roleId: z.uuid(),
    batchId: z.uuid(),
    checkedAt: z.iso.datetime(),
    balances: z
      .array(z.strictObject({ key: keySchema, value: amount }))
      .min(1)
      .max(2)
      .refine(
        (rows) => new Set(rows.map((row) => row.key)).size === rows.length,
      ),
    progress: MonthlySchema.strict().nullable(),
    fishing: fishingCheck.optional(),
  })
  .refine(
    (value) =>
      !value.fishing ||
      (value.balances.some((row) => row.key === "normal-fishing-rod") &&
        onShanghaiDate(value.checkedAt, value.fishing.date) &&
        (!value.progress || value.progress.fish === value.fishing.progress)),
  );
export type ResourceBatchVerification = z.infer<
  typeof ResourceBatchVerificationSchema
>;

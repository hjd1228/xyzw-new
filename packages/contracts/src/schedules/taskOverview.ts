import { z } from "zod";

export const TaskOverviewGroupKeySchema = z.enum(["daily", "weekly", "monthly", "event"]);
export const TaskOverviewEvidenceStatusSchema = z.enum([
  "completed", "in_progress", "failed", "pending_verification", "not_applicable",
]);
export const TaskOverviewStatusSchema = TaskOverviewEvidenceStatusSchema.or(
  z.enum(["no_evidence", "not_due", "disabled"]),
);
export const TaskOverviewProgressSchema = z.strictObject({
  current: z.int().nonnegative(),
  target: z.int().positive(),
});
const item = z.strictObject({
  key: z.string().min(1).max(128),
  label: z.string().min(1).max(80),
  periodLabel: z.string().min(1).max(80),
  status: TaskOverviewStatusSchema,
  counted: z.boolean(),
  dueAt: z.iso.datetime().nullable(),
  observedAt: z.iso.datetime().nullable(),
  progress: TaskOverviewProgressSchema.nullable(),
  detail: z.string().min(1).max(200).nullable(),
}).refine(row => {
  if (["disabled", "not_applicable", "not_due"].includes(row.status) && row.counted) return false;
  if (row.status === "completed" && (!row.observedAt || (row.progress && row.progress.current < row.progress.target))) return false;
  return !row.progress || row.observedAt !== null;
});
const group = z.strictObject({
  key: TaskOverviewGroupKeySchema,
  from: z.iso.date(),
  to: z.iso.date(),
  total: z.int().nonnegative().nullable(),
  completed: z.int().nonnegative(),
  items: z.array(item).max(1200),
}).refine(g => {
  if (g.from > g.to || new Set(g.items.map(row => row.key)).size !== g.items.length) return false;
  if (g.total === null) return g.items.every(row => !row.counted) && g.completed === g.items.filter(row => row.status === "completed").length;
  return g.total === g.items.filter(row => row.counted).length &&
    g.completed === g.items.filter(row => row.counted && row.status === "completed").length;
});
export const TaskOverviewQuerySchema = z.strictObject({ date: z.iso.date().optional() });
export const TaskOverviewSchema = z.strictObject({
  roleId: z.uuid(),
  date: z.iso.date(),
  groups: z.array(group).length(TaskOverviewGroupKeySchema.options.length),
}).refine(summary => new Set(summary.groups.map(g => g.key)).size === summary.groups.length &&
  summary.groups.every(g => g.from <= summary.date && summary.date <= g.to));
export type TaskOverview = z.infer<typeof TaskOverviewSchema>;
export type TaskOverviewItem = z.infer<typeof item>;
export type TaskOverviewGroupKey = z.infer<typeof TaskOverviewGroupKeySchema>;
export type TaskOverviewEvidenceStatus = z.infer<typeof TaskOverviewEvidenceStatusSchema>;

export const TaskOverviewInspectRequestSchema = z.strictObject({ date: z.iso.date() });
export const TaskOverviewInspectionSchema = z.strictObject({
  roleId: z.uuid(),
  date: z.iso.date(),
  checkedAt: z.iso.datetime(),
  items: z.array(z.strictObject({
    key: z.string().min(1).max(128),
    label: z.string().min(1).max(80),
    status: z.enum(["completed", "in_progress", "available", "not_applicable", "unknown"]),
    progress: TaskOverviewProgressSchema.nullable(),
    detail: z.string().min(1).max(200),
  })).min(1).max(24),
}).refine(r => new Set(r.items.map(item => item.key)).size === r.items.length &&
  new Date(Date.parse(r.checkedAt) + 8 * 3600000).toISOString().slice(0, 10) === r.date &&
  r.items.every(item => !item.progress || (item.status === "completed" ? item.progress.current >= item.progress.target :
    item.status === "in_progress" && item.progress.current < item.progress.target)));
export type TaskOverviewInspection = z.infer<typeof TaskOverviewInspectionSchema>;

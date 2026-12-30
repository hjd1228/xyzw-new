import { z } from "zod";
import { TaskRunSummarySchema } from "../workbench.js";
export const JarPhaseSchema = z.enum(["queued", "reserved", "stop_sent", "stop_confirmed", "start_sent", "completed", "resolved", "failed"]);
export const JarOperationSchema = z.strictObject({
  operationId: z.uuid(), runId: z.uuid().nullable(), phase: JarPhaseSchema,
  beforeStopTime: z.int().nonnegative().nullable(), afterStopTime: z.int().nonnegative().nullable(),
  message: z.string().max(240), updatedAt: z.iso.datetime(),
});
export const JarStatusSchema = z.strictObject({
  roleId: z.uuid(), helperStopTime: z.int().nonnegative().nullable(), sampledAt: z.iso.datetime().nullable(),
  checkedAt: z.iso.datetime(), cooldownUntil: z.iso.datetime().nullable(),
  activeRunId: z.uuid().nullable(), operation: JarOperationSchema.nullable(),
  requestedRun: TaskRunSummarySchema.nullable().default(null),
});
export type JarStatus = z.infer<typeof JarStatusSchema>;
export const JarResetRequestSchema = z.strictObject({ requestId: z.uuid() });

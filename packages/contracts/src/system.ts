import { z } from "zod";
import { TaskLogEntrySchema } from "./workbench.js";

export const SystemHealthSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  version: z.string(),
  protocolStatus: z.enum(["unconfigured", "ready"]),
  maintenanceMode: z.boolean(),
  uptimeSeconds: z.number().nonnegative(),
});

export type SystemHealth = z.infer<typeof SystemHealthSchema>;

// A normal access-cookie rotation closes the old socket without requesting
// another token refresh. The next connection must authenticate independently.
export const WS_CLOSE_CODES = {
  rotated: 1000,
  policy: 1008,
} as const;

export const WsEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("task.log.appended"),
    ts: z.iso.datetime(),
    payload: TaskLogEntrySchema.extend({
      roleId: z.uuid(),
      position: z.int().nonnegative(),
    }),
  }),
  z.object({
    type: z.literal("notification.created"),
    ts: z.iso.datetime(),
    payload: z.strictObject({ id: z.uuid(), title: z.string().max(120) }),
  }),
  z.object({
    type: z.literal("system.ping"),
    ts: z.string().datetime(),
    payload: z.object({}),
  }),
  z.object({
    type: z.literal("system.pong"),
    ts: z.string().datetime(),
    payload: z.object({}),
  }),
  z.object({
    type: z.literal("system.maintenance.changed"),
    ts: z.string().datetime(),
    payload: z.object({
      enabled: z.boolean(),
      message: z.string().optional(),
    }),
  }),
  z.object({
    type: z.literal("role.connection.changed"),
    ts: z.string().datetime(),
    payload: z.object({
      roleId: z.string(),
      reconnectAfter: z.iso.datetime().optional(),
      state: z.enum([
        "unconfigured",
        "disconnected",
        "connecting",
        "connected",
        "error",
      ]),
    }),
  }),
  z.object({
    type: z.literal("task.run.updated"),
    ts: z.string().datetime(),
    payload: z.object({
      runId: z.string(),
      roleId: z.string(),
      status: z.enum(["queued", "running", "succeeded", "failed", "cancelled"]),
      message: z.string(),
    }),
  }),
]);

export type WsEvent = z.infer<typeof WsEventSchema>;

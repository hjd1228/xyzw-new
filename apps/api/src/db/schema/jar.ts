import { sqliteTable, text, integer, primaryKey } from "drizzle-orm/sqlite-core";
import type { z } from "zod";
import type { JarPhaseSchema } from "@xyzw/contracts";
import { roles } from "./roles.js";
export const jarSnapshots = sqliteTable("jar_snapshots", {
  roleId: text("role_id").primaryKey().references(() => roles.id, { onDelete: "cascade" }),
  server: text("server").notNull(), gameRoleId: text("game_role_id").notNull(),
  helperStopTime: integer("helper_stop_time").notNull(), sampledAt: text("sampled_at").notNull(),
});
export const jarResetOperations = sqliteTable("jar_reset_operations", {
  roleId: text("role_id").notNull().references(() => roles.id, { onDelete: "cascade" }),
  operationId: text("operation_id").notNull(), runId: text("run_id"),
  server: text("server").notNull(), gameRoleId: text("game_role_id").notNull(),
  phase: text("phase").$type<z.infer<typeof JarPhaseSchema>>().notNull(),
  beforeStopTime: integer("before_stop_time"), afterStopTime: integer("after_stop_time"),
  message: text("message").notNull(), updatedAt: text("updated_at").notNull(),
}, t => [primaryKey({ columns: [t.roleId, t.operationId] })]);

import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { TaskOverviewEvidenceStatus } from "@xyzw/contracts";
import { roles } from "./roles.js";

export const taskObservations = sqliteTable("task_observations", {
  id: integer().primaryKey({ autoIncrement: true }),
  roleId: text("role_id").notNull().references(() => roles.id, { onDelete: "cascade" }),
  key: text().notNull(),
  batch: text().notNull(),
  status: text().$type<TaskOverviewEvidenceStatus>().notNull(),
  server: text().notNull(),
  gameRoleId: text("game_role_id"),
  observedAt: text("observed_at").notNull(),
  current: integer(),
  target: integer(),
  detail: text(),
}, t => [index("task_observation_role_time").on(t.roleId, t.observedAt),
  index("task_observation_time").on(t.observedAt)]);

import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { roles } from "./roles.js";

export const dailyChestSteps = sqliteTable("daily_chest_steps", {
  roleId: text("role_id").notNull().references(() => roles.id, { onDelete: "cascade" }),
  day: text().notNull(),
  step: text().notNull(),
  itemId: integer("item_id").notNull(),
  number: integer().notNull(),
  status: text({ enum: ["in_flight", "unknown", "rejected", "confirmed"] }).notNull(),
  beforeDiamond: integer("before_diamond").notNull(),
  beforeWood: integer("before_wood").notNull(),
  beforeRemaining: integer("before_remaining").notNull(),
  updatedAt: text("updated_at").notNull(),
}, t => [primaryKey({ columns: [t.roleId, t.day, t.step] })]);

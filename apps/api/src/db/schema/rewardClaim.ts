import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { roles } from "./roles.js";

export const rewardClaims = sqliteTable("reward_claim_checkpoints", {
  roleId: text("role_id").notNull().references(() => roles.id, { onDelete: "cascade" }),
  kind: text({ enum: ["gongfa", "hangup"] }).notNull(),
  day: text().notNull(),
  beforeTimer: integer("before_timer").notNull(),
  beforeCount: integer("before_count"),
  stamp: integer(),
  confirmedTimer: integer("confirmed_timer"),
}, t => [primaryKey({ columns: [t.roleId, t.kind] })]);

import {
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { isNull } from "drizzle-orm";
import { users } from "./auth.js";
export const roles = sqliteTable(
  "roles",
  {
    id: text().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text().notNull(),
    server: text().notNull(),
    encrypted: text().notNull(),
    power: integer(),
    sortOrder: integer("sort_order"),
    orderUpdatedAt: text("order_updated_at"),
    deletedAt: text("deleted_at"),
    gameRoleId: text("game_role_id"),
    avatarUrl: text("avatar_url"),
    vipUntil: text("vip_until"),
    autoTaskEnabled: integer("auto_task_enabled", { mode: "boolean" })
      .notNull()
      .default(false),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("owner_server_name")
      .on(t.userId, t.server, t.name)
      .where(isNull(t.deletedAt)),
  ],
);
export type Role = typeof roles.$inferSelect;

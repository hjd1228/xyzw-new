import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import type { RoleSettingValues } from "@xyzw/contracts";
import { users } from "./auth.js";
import { roles } from "./roles.js";

export const settings = sqliteTable("role_settings", {
  roleId: text("role_id")
    .primaryKey()
    .references(() => roles.id, { onDelete: "cascade" }),
  values: text("settings", { mode: "json" })
    .$type<RoleSettingValues>()
    .notNull(),
  pausedUntil: text("paused_until"),
  reconnectAfter: text("reconnect_after"),
  groupLabel: text("group_label"),
  updatedAt: text("updated_at").notNull(),
});
export const releases = sqliteTable(
  "changelogs",
  {
    id: text().primaryKey(),
    version: text().notNull(),
    title: text().notNull(),
    summary: text().notNull(),
    highlights: text({ mode: "json" }).$type<string[]>().notNull(),
    announce: integer({ mode: "boolean" }).notNull(),
    publishedAt: text("published_at").notNull(),
  },
  (t) => [index("changelog_time").on(t.publishedAt)],
);
export const notifications = sqliteTable(
  "notifications",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    releaseId: text("release_id")
      .notNull()
      .references(() => releases.id, { onDelete: "cascade" }),
    readAt: text("read_at"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.releaseId] })],
);

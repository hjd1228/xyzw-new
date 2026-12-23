import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import type { RoleSettingValues, CreateTaskShare } from "@xyzw/contracts";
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
    updatedAt: text("updated_at"),
    withdrawnAt: text("withdrawn_at"),
    pinned: integer({ mode: "boolean" }).notNull().default(false),
    confirmationRequired: integer("confirmation_required", { mode: "boolean" })
      .notNull()
      .default(false),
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
    confirmedAt: text("confirmed_at"),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.releaseId] }),
    index("notification_release_user").on(t.releaseId, t.userId),
  ],
);

export const taskShares = sqliteTable(
  "task_shares",
  {
    id: text().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeDigest: text("code_digest").notNull().unique(),
    values: text({ mode: "json" }).$type<CreateTaskShare["values"]>().notNull(),
    createdAt: text("created_at").notNull(),
    expiresAt: text("expires_at").notNull(),
  },
  (t) => [
    index("task_shares_owner_expiry").on(t.userId, t.expiresAt),
    index("task_shares_expiry").on(t.expiresAt),
  ],
);

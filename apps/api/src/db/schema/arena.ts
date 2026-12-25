import { index, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { ArenaPreferencesPayload, ArenaRecordItem } from "@xyzw/contracts";
import { roles } from "./roles.js";

// Separate revision clocks: a record sync must not invalidate an open edit.
export const arenaWorkspaces = sqliteTable("arena_workspaces", {
  roleId: text("role_id")
    .primaryKey()
    .references(() => roles.id, { onDelete: "cascade" }),
  preferences: text({ mode: "json" }).$type<ArenaPreferencesPayload>(),
  preferencesUpdatedAt: text("preferences_updated_at"),
  recordsUpdatedAt: text("records_updated_at"),
});
export const arenaRecords = sqliteTable(
  "arena_records",
  {
    roleId: text("role_id")
      .notNull()
      .references(() => arenaWorkspaces.roleId, { onDelete: "cascade" }),
    id: text().notNull(),
    foughtAt: text("fought_at").notNull(),
    item: text({ mode: "json" }).$type<ArenaRecordItem>().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.roleId, t.id] }),
    index("arena_history").on(t.roleId, t.foughtAt, t.id),
    index("arena_retention").on(t.foughtAt),
  ],
);

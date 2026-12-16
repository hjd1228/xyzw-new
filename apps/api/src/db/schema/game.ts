import {
  index,
  uniqueIndex,
  integer,
  sqliteTable,
  text,
  primaryKey,
} from "drizzle-orm/sqlite-core";
import type {
  CampStrategy,
  PushLineups,
  CloudLineup,
  Report,
  ResourceKey,
  ResourceSources,
  CommandReceipt,
  ResourceBatch,
} from "@xyzw/contracts";
import { roles } from "./roles.js";
const owner = () =>
  text("role_id")
    .notNull()
    .references(() => roles.id, { onDelete: "cascade" });
const amounts = () =>
  text({ mode: "json" }).$type<Record<ResourceKey, number | null>>().notNull();
export const dailyActions = sqliteTable(
  "daily_actions",
  {
    roleId: owner(),
    key: text().notNull(),
    day: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.key] })],
);
export const samples = sqliteTable("resource_samples", {
  roleId: owner().primaryKey(),
  day: text().notNull(),
  sampledAt: text("sampled_at"),
  baseline: amounts(),
  latest: amounts(),
  sampleId: text("sample_id"),
  sources: text({ mode: "json" }).$type<ResourceSources>(),
  unavailable: text({ mode: "json" }).$type<ResourceKey[]>(),
});
export const changes = sqliteTable(
  "resource_logs",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    roleId: owner(),
    sampleId: text("sample_id"),
    key: text().$type<ResourceKey>().notNull(),
    value: integer().notNull(),
    delta: integer().notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("resource_role_time").on(t.roleId, t.id)],
);
export const lineups = sqliteTable(
  "lineups",
  {
    roleId: owner(),
    id: text().primaryKey(),
    preset: text({ mode: "json" }).$type<CloudLineup>().notNull(),
  },
  (t) => [index("lineup_role").on(t.roleId)],
);
export const reports = sqliteTable(
  "battle_reports",
  {
    roleId: owner(),
    id: text().primaryKey(),
    report: text({ mode: "json" }).$type<Report>().notNull(),
    mode: text().$type<Report["mode"]>(),
    foughtAt: text("fought_at").notNull(),
  },
  (t) => [index("battle_role_time").on(t.roleId, t.foughtAt)],
);
export const presets = sqliteTable("h5_presets", {
  roleId: owner().primaryKey(),
  enabled: text({ mode: "json" }).$type<string[]>().notNull(),
});
export const bindings = sqliteTable("game_bindings", {
  roleId: owner().primaryKey(),
  encrypted: text().notNull(),
});
export const scannedRoles = sqliteTable("scanned_roles", {
  roleId: owner().primaryKey(),
  gameRoleId: text("game_role_id").notNull(),
  serverId: integer("server_id").notNull(),
  accountDigest: text("account_digest"),
});

export const dailySnapshots = sqliteTable(
  "daily_snapshots",
  {
    roleId: owner(),
    day: text().notNull(),
    verification: text({ mode: "json" }).$type<{
      version: string;
      rewards: Record<string, number>;
    }>(),
    progress: text({ mode: "json" }).$type<Record<string, number>>().notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.day] })],
);
export const dailyOutcomes = sqliteTable(
  "daily_outcomes",
  {
    roleId: owner(),
    day: text().notNull(),
    key: text().notNull(),
    status: text({ enum: ["skipped", "failed", "pending"] }).notNull(),
    detail: text().notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.day, t.key] })],
);

export const campStrategies = sqliteTable("camp_strategies", {
  roleId: owner().primaryKey(),
  strategy: text({ mode: "json" }).$type<CampStrategy>().notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const pushLineups = sqliteTable("push_lineups", {
  roleId: owner().primaryKey(),
  lineups: text({ mode: "json" }).$type<PushLineups>().notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const operations = sqliteTable(
  "operation_logs",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    roleId: owner(),
    batchId: text("batch_id").notNull(),
    runId: text("run_id"),
    sequence: integer().notNull(),
    source: text({ enum: ["action", "manual", "schedule"] }).notNull(),
    action: text().notNull(),
    createdAt: text("created_at").notNull(),
    receipt: text({ mode: "json" }).$type<CommandReceipt>().notNull(),
  },
  (t) => [
    index("operation_role_id").on(t.roleId, t.id),
    index("operation_role_batch").on(t.roleId, t.batchId, t.id),
    index("operation_role_time").on(t.roleId, t.createdAt),
  ],
);

export const resourceBatches = sqliteTable(
  "resource_batches",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    roleId: owner(),
    batchId: text("batch_id").notNull().unique(),
    requestId: text("request_id").notNull(),
    active: integer({ mode: "boolean" }).notNull(),
    snapshot: text({ mode: "json" }).$type<ResourceBatch>().notNull(),
  },
  (t) => [
    uniqueIndex("resource_batch_request").on(t.roleId, t.requestId),
    index("resource_batch_latest").on(t.roleId, t.id),
    index("resource_batch_active").on(t.active),
  ],
);

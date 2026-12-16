import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { USER_ROLES } from "@xyzw/shared";

export const users = sqliteTable("users", {
  id: text().primaryKey(),
  username: text().notNull(),
  usernameKey: text("username_key").notNull().unique(),
  email: text().notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text({ enum: USER_ROLES }).notNull().default("user"),
  status: text({ enum: ["active", "suspended"] })
    .notNull()
    .default("active"),
  lastLoginAt: text("last_login_at"),
  vipUntil: text("vip_until"),
  mfaEnabled: integer("mfa_enabled", { mode: "boolean" })
    .notNull()
    .default(false),
  gameAccessEnabled: integer("game_access_enabled", { mode: "boolean" })
    .notNull()
    .default(false),
  createdAt: text("created_at").notNull(),
});

const owner = () =>
  text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" });
const expiry = () => text("expires_at").notNull();

export const sessions = sqliteTable(
  "sessions",
  {
    id: text().primaryKey(),
    userId: owner(),
    family: text().notNull(),
    accessHash: text("access_hash").notNull().unique(),
    refreshHash: text("refresh_hash").notNull().unique(),
    accessUntil: text("access_until").notNull(),
    expiresAt: expiry(),
    revokedAt: text("revoked_at"),
  },
  (t) => [
    index("session_family").on(t.family),
    index("session_user").on(t.userId),
    index("session_expiry").on(t.expiresAt),
  ],
);

export const mfaSecrets = sqliteTable("mfa_secrets", {
  userId: owner().primaryKey(),
  encrypted: text().notNull(),
  pendingFamily: text("pending_family"),
  pendingUntil: text("pending_until"),
  lastStep: integer("last_step").notNull().default(-1),
});

export const recoveryCodes = sqliteTable(
  "mfa_recovery_codes",
  {
    digest: text().primaryKey(),
    userId: owner(),
  },
  (t) => [index("recovery_user").on(t.userId)],
);

export const challenges = sqliteTable(
  "mfa_challenges",
  {
    digest: text().primaryKey(),
    userId: owner(),
    expiresAt: expiry(),
    attempts: integer().notNull().default(0),
  },
  (t) => [
    index("challenge_user").on(t.userId),
    index("challenge_expiry").on(t.expiresAt),
  ],
);

export const resets = sqliteTable("password_resets", {
  userId: owner().primaryKey(),
  digest: text().notNull(),
  expiresAt: expiry(),
  attempts: integer().notNull().default(0),
});

export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: text().primaryKey(),
    userId: text("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    action: text().notNull(),
    status: integer().notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("audit_user_time").on(t.userId, t.createdAt)],
);

export type User = typeof users.$inferSelect;
export type Session = typeof sessions.$inferSelect;

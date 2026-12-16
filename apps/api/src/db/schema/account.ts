import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { users } from "./auth.js";
const owner = () =>
  text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" });
export const profiles = sqliteTable("profiles", {
  userId: owner(),
  displayName: text("display_name").notNull(),
  bio: text().notNull(),
});
export const referrals = sqliteTable(
  "referrals",
  {
    userId: owner(),
    referrer: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    registeredAt: text("registered_at").notNull(),
    convertedAt: text("converted_at"),
  },
  (t) => [index("referral_owner").on(t.referrer, t.registeredAt)],
);
export const contacts = sqliteTable("wechat_contacts", {
  slug: text().primaryKey(),
  label: text().notNull(),
  wechatId: text("wechat_id").notNull(),
  enabled: integer({ mode: "boolean" }).notNull(),
});

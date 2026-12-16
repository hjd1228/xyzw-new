import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

export function openDatabase(path: string) {
  if (path !== ":memory:")
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const client = new Database(path);
  try {
    client.pragma("foreign_keys = ON");
    client.pragma("journal_mode = WAL");
    const db = drizzle(client);
    migrate(db, {
      migrationsFolder: fileURLToPath(
        new URL("../../src/db/migrations/", import.meta.url),
      ),
    });
    return db;
  } catch (error) {
    client.close();
    throw error;
  }
}
export type Db = ReturnType<typeof openDatabase>;

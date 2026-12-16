import { randomUUID } from "node:crypto";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { openDatabase } from "./client.js";
import { users } from "./schema/auth.js";
import { roles } from "./schema/roles.js";
import {
  readPushLineups,
  savePushLineups,
} from "../modules/game/pushLineups.js";
import { readPushLogs } from "../modules/game/pushLogs.js";
import {
  campStrategies,
  pushLineups,
  samples,
  changes,
  dailySnapshots,
  operations,
} from "./schema/game.js";
import {
  readCampStrategy,
  saveCampStrategy,
} from "../modules/game/campStrategy.js";
import { bins } from "./schema/workbench.js";

test("upgrade from 0014 retains roles and BINs and enforces uniqueness only for active roles", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "xyzw-upgrade-"));
  const dbPath = join(dir, "test.sqlite"),
    folder = join(dir, "migrations");
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  cpSync(fileURLToPath(new URL("./migrations", import.meta.url)), folder, {
    recursive: true,
  });
  const path = join(folder, "meta/_journal.json");
  const journal = z
    .looseObject({ entries: z.array(z.looseObject({ idx: z.int() })) })
    .parse(JSON.parse(readFileSync(path, "utf8")));
  writeFileSync(
    path,
    JSON.stringify({
      ...journal,
      entries: journal.entries.filter((r) => r.idx <= 14),
    }),
  );
  const legacy = new Database(dbPath);
  const owner = randomUUID(),
    roleId = randomUUID(),
    binId = randomUUID(),
    created = new Date().toISOString();
  try {
    const db = drizzle(legacy);
    migrate(db, { migrationsFolder: folder });
    db.insert(users)
      .values({
        id: owner,
        username: "old",
        usernameKey: "old",
        email: "old@example.org",
        passwordHash: "fixture",
        createdAt: created,
      })
      .run();
    legacy
      .prepare(
        "INSERT INTO roles(id,user_id,name,server,encrypted,created_at) VALUES(?,?,?,?,?,?)",
      )
      .run(roleId, owner, "same", "S", "fixture", created);
    const runId = randomUUID();
    legacy
      .prepare(
        "INSERT INTO task_runs (id,user_id,role_id,role_name,trigger,status,started_at,summary,has_push) VALUES(?,?,?,?,?,?,?,?,?)",
      )
      .run(
        runId,
        owner,
        roleId,
        "same",
        "manual",
        "succeeded",
        created,
        "done",
        1,
      );
    const insertLog = legacy.prepare(
      "INSERT INTO task_logs(id,run_id,level,message,created_at,position) VALUES(?,?,?,?,?,?)",
    );
    for (let i = 1; i <= 101; i++)
      insertLog.run(randomUUID(), runId, "info", `通过第 ${i} 关`, created, i);
    insertLog.run(
      randomUUID(),
      runId,
      "info",
      "已完成 club_getinfo",
      created,
      102,
    );
    legacy
      .prepare(
        "INSERT INTO bin_files(id,user_id,role_id,filename,size_bytes,sha256,uploaded_at,encrypted) VALUES(?,?,?,?,?,?,?,?)",
      )
      .run(
        binId,
        owner,
        roleId,
        "old.bin",
        1,
        "0".repeat(64),
        created,
        Buffer.alloc(1),
      );
  } finally {
    legacy.close();
  }
  const db = openDatabase(dbPath);
  try {
    const old = db.select().from(roles).get()!;
    assert.equal(old.id, roleId);
    assert.equal(old.power, null);
    assert.equal(old.deletedAt, null);
    const file = db.select().from(bins).get()!;
    assert.equal(file.roleId, roleId);
    assert.equal(file.fileServerId, null);
    const original = readPushLineups(db, old);
    assert.equal(original.lineups.enabled, false);
    assert.equal(original.updatedAt, created);
    assert.deepEqual(db.select().from(pushLineups).all(), []);
    savePushLineups(db, old, {
      lineups: { ...original.lineups, main: 3 },
      expectedUpdatedAt: created,
    });
    assert.equal(readPushLineups(db, old).lineups.main, 3);
    const history = readPushLogs(db, old, {
      order: "asc",
      detail: "true",
      includeCsv: "true",
    });
    assert.ok(history.truncated);
    assert.equal(history.items.length, 100);
    assert.equal(history.items[0]?.message, "通过第 2 关");
    assert.equal(history.items.at(-1)?.message, "通过第 101 关");
    assert.equal(history.items[0]?.stage, null);
    assert.ok(!history.csv?.includes("club_getinfo"));
    assert.equal(
      readPushLogs(db, old, { keyword: "通过第 1 关" }).items.length,
      0,
    );
    const strategy = readCampStrategy(db, old);
    assert.equal(strategy.strategy.enabled, false);
    assert.equal(strategy.updatedAt, created);
    assert.deepEqual(db.select().from(campStrategies).all(), []);
    saveCampStrategy(db, old, {
      strategy: { ...strategy.strategy, reserveCount: 3 },
      expectedUpdatedAt: created,
    });
    assert.equal(readCampStrategy(db, old).strategy.reserveCount, 3);
    const replacement = { ...old, id: randomUUID() };
    assert.throws(() => db.insert(roles).values(replacement).run(), /UNIQUE/);
    db.update(roles)
      .set({ deletedAt: created })
      .where(eq(roles.id, roleId))
      .run();
    db.insert(roles).values(replacement).run();
    db.delete(roles).where(eq(roles.id, roleId)).run();
    assert.equal(db.select().from(bins).get()?.roleId, null);
    assert.deepEqual(db.select().from(campStrategies).all(), []);
    assert.deepEqual(db.select().from(pushLineups).all(), []);
    assert.deepEqual(db.$client.pragma("foreign_key_check"), []);
  } finally {
    db.$client.close();
  }
});

test("C2 upgrading 0018 preserves daily snapshots, sample baselines and unbatched resource history", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "xyzw-c2-upgrade-")),
    folder = join(dir, "migrations"),
    dbPath = join(dir, "test.sqlite");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(fileURLToPath(new URL("./migrations", import.meta.url)), folder, {
    recursive: true,
  });
  const path = join(folder, "meta/_journal.json");
  const journal = z
    .looseObject({ entries: z.array(z.looseObject({ idx: z.int() })) })
    .parse(JSON.parse(readFileSync(path, "utf8")));
  writeFileSync(
    path,
    JSON.stringify({
      ...journal,
      entries: journal.entries.filter((r) => r.idx <= 18),
    }),
  );
  const legacy = new Database(dbPath),
    uid = randomUUID(),
    id = randomUUID(),
    stamp = "2026-12-15T12:00:00.000Z";
  try {
    const db = drizzle(legacy);
    migrate(db, { migrationsFolder: folder });
    db.insert(users)
      .values({
        id: uid,
        username: "old",
        usernameKey: "old",
        email: "old@example.org",
        passwordHash: "fixture",
        createdAt: stamp,
      })
      .run();
    legacy
      .prepare(
        "INSERT INTO roles(id,user_id,name,server,encrypted,created_at) VALUES(?,?,?,?,?,?)",
      )
      .run(id, uid, "甲", "S", "fixture", stamp);
    legacy
      .prepare(
        "INSERT INTO resource_samples(role_id,day,baseline,latest,sampled_at) VALUES(?,?,?,?,?)",
      )
      .run(
        id,
        "2026-12-15",
        JSON.stringify({ gold: 10 }),
        JSON.stringify({ gold: 16 }),
        stamp,
      );
    legacy
      .prepare(
        "INSERT INTO resource_logs(role_id,key,value,delta,created_at) VALUES(?,?,?,?,?)",
      )
      .run(id, "gold", 16, 6, stamp);
    legacy
      .prepare(
        "INSERT INTO daily_snapshots(role_id,day,progress,updated_at) VALUES(?,?,?,?)",
      )
      .run(id, "2026-12-15", JSON.stringify({ 13: 1 }), stamp);
  } finally {
    legacy.close();
  }
  const db = openDatabase(dbPath);
  try {
    const row = db.select().from(samples).get()!;
    assert.equal(row.baseline.gold, 10);
    assert.equal(row.latest.gold, 16);
    assert.equal(row.sampleId, null);
    assert.equal(db.select().from(changes).get()?.sampleId, null);
    const daily = db.select().from(dailySnapshots).get()!;
    assert.equal(daily.progress[13], 1);
    assert.equal(daily.verification, null);
    assert.deepEqual(db.select().from(operations).all(), []);
  } finally {
    db.$client.close();
  }
});

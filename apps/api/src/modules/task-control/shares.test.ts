import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import * as c from "@xyzw/contracts";
import { account, fixture, env, key } from "../../test/client.js";
import { openDatabase } from "../../db/client.js";
import { auditLogs, users } from "../../db/schema/auth.js";
import { roles } from "../../db/schema/roles.js";
import { settings, taskShares } from "../../db/schema/persistence.js";
import { eq } from "drizzle-orm";

async function setup(t: TestContext) {
  const db = openDatabase(":memory:"),
    client = fixture(t, undefined, { db, env: env() });
  const a = await client(),
    b = await client(),
    guest = await client();
  const owner = c.RegisterResponseSchema.parse(
    await a.call("register", 200, account()),
  ).user;
  const reader = c.RegisterResponseSchema.parse(
    await b.call("register", 200, {
      ...account(),
      username: "Reader",
      email: "reader@example.org",
    }),
  ).user;
  const path = "/tasks/shares";
  const input = {
    values: {
      "daily.loginOnce": true,
      "daily.recruitTimes": "3",
      "dungeon.lampAuto": false,
    },
    expiresInHours: 1,
  };
  const create = async () =>
    c.CreatedTaskShareSchema.parse(await a.call(path, 200, input));
  return { a, b, guest, owner, reader, db, path, input, create };
}
test("ten-character shares reveal only the selected patch, survive 100-role preview and require independent confirmation", async (t) => {
  const { a, b, db, owner, reader, path, input, create } = await setup(t);
  const created = await create(),
    ids = Array.from({ length: 100 }, () => randomUUID());
  db.insert(roles)
    .values(
      ids.map((id, n) => ({
        id,
        userId: reader.id,
        name: "R" + n,
        server: "1",
        encrypted: key(),
        createdAt: new Date().toISOString(),
      })),
    )
    .run();
  const lookup = c.TaskSharePreviewSchema.parse(
    await b.call(path + "/preview", 200, { code: created.code.toLowerCase() }),
  );
  assert.deepEqual(lookup.values, input.values);
  assert.equal(created.keyCount, 3);
  assert.ok(!JSON.stringify(lookup).includes(owner.id));
  assert.equal(db.select().from(settings).all().length, 0);
  const listing = c.TaskShareListSchema.parse(
    await a.call(path, 200, undefined, "GET"),
  );
  assert.equal(listing.items.length, 1);
  assert.ok(
    !JSON.stringify([
      listing,
      db.select().from(taskShares).all(),
      db.select().from(auditLogs).all(),
    ]).includes(created.code),
  );
  assert.deepEqual(await b.call(path, 200, undefined, "GET"), { items: [] });
  const preview = c.SettingsPreviewSchema.parse(
    await b.call("/roles/settings/batch/preview", 200, {
      roleIds: ids,
      patch: lookup.values,
    }),
  );
  assert.equal(preview.totalRoles, 100);
  assert.equal(db.select().from(settings).all().length, 0);
  const body = {
    roleIds: ids,
    values: lookup.values,
    expectedUpdatedAt: preview.versions,
  };
  const wrong = {
    ...body,
    expectedUpdatedAt: {
      ...preview.versions,
      [ids[29]!]: new Date(0).toISOString(),
    },
  };
  await b.call("/roles/settings/batch", 409, wrong, "PUT");
  assert.equal(db.select().from(settings).all().length, 0);
  const applied = c.BatchRoleSettingsResponseSchema.parse(
    await b.call("/roles/settings/batch", 200, body, "PUT"),
  );
  assert.equal(applied.items.length, 100);
  assert.ok(
    applied.items.every(
      (row) =>
        row.values["daily.recruitTimes"] === "3" &&
        row.values["daily.loginOnce"],
    ),
  );
});
test("only the creator may revoke, and a missing, expired, suspended or revoked code gives no contents", async (t) => {
  const { a, b, db, owner, path, create } = await setup(t);
  const share = await create(),
    lookup = { code: share.code };
  const single = path + "/" + share.id;
  await b.call(single, 404, undefined, "DELETE");
  await b.call(path + "/preview", 200, lookup);
  db.update(users)
    .set({ status: "suspended" })
    .where(eq(users.id, owner.id))
    .run();
  await b.call(path + "/preview", 404, lookup);
  db.update(users)
    .set({ status: "active" })
    .where(eq(users.id, owner.id))
    .run();
  await a.call(single, 200, undefined, "DELETE");
  await a.call(single, 404, undefined, "DELETE");
  await b.call(path + "/preview", 404, lookup);
  const second = await create();
  db.update(taskShares)
    .set({ expiresAt: new Date(0).toISOString() })
    .run();
  await b.call(path + "/preview", 404, { code: second.code });
  assert.deepEqual(await a.call(path, 200, undefined, "GET"), { items: [] });
  await create();
  assert.equal(db.select().from(taskShares).all().length, 1);
});
test("shares enforce authentication, CSRF, scope, active-count cap and lookup rate limits", async (t) => {
  const { a, b, db, owner, guest, path, input } = await setup(t);
  await guest.call(path, 401, input);
  await guest.call(path + "/preview", 401, { code: "23456789AA" });
  const res = await a.app.inject({
    url: "/api/v1" + path,
    method: "POST",
    payload: input,
    cookies: a.cookies,
  });
  assert.equal(res.statusCode, 403);
  for (const value of [
    { values: {} },
    { ...input, schedule: {} },
    { ...input, roleId: randomUUID() },
    { ...input, grants: [] },
    { ...input, expiresInHours: 8760 },
    { values: { "push.torch": true } },
    { values: { "daily.loginOnce": 42 } },
  ])
    await a.call(path, 400, value);
  const schema = c.CreateTaskShareSchema.parse(input);
  db.insert(taskShares)
    .values(
      Array.from({ length: c.TASK_SHARE_LIMIT }, () => ({
        id: randomUUID(),
        userId: owner.id,
        codeDigest: key(),
        values: schema.values,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 60000).toISOString(),
      })),
    )
    .run();
  await a.call(path, 409, input);
  for (let n = 0; n < 12; n++)
    await b.call(path + "/preview", 404, { code: "23456789AA" });
  await b.call(path + "/preview", 429, { code: "23456789AA" });
});

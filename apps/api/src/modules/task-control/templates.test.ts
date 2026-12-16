import test from "node:test";
import assert from "node:assert/strict";
import * as c from "@xyzw/contracts";
import { account, fixture } from "../../test/client.js";

test("task templates preserve partial settings, check ownership and reject stale edits", async (t) => {
  const client = fixture(t),
    a = await client(),
    b = await client();
  const path = "/tasks/templates";
  await a.call(path, 401, undefined, "GET");
  await a.call("register", 200, account());
  await b.call("register", 200, {
    ...account(),
    username: "Another",
    email: "second@example.org",
  });
  const payload = {
    name: "日常",
    values: { "daily.shareOnce": true },
    schedule: { cronExpression: "0 8 * * *", enabledModules: ["daily-tasks"] },
  };
  assert.equal(
    (
      await a.app.inject({
        url: "/api/v1" + path,
        method: "POST",
        cookies: a.cookies,
        payload,
      })
    ).statusCode,
    403,
  );
  for (const bad of [
    { values: {} },
    { values: { fake: true } },
    { schedule: { ...payload.schedule, cronExpression: "88 8 * * *" } },
    {
      schedule: {
        ...payload.schedule,
        enabledModules: ["daily-tasks", "daily-tasks"],
      },
    },
  ])
    await a.call(path, 400, { ...payload, ...bad });
  const row = c.RoleTaskTemplateSchema.parse(await a.call(path, 200, payload));
  assert.deepEqual(row.values, payload.values);
  const item = path + "/" + row.id;
  await b.call(item, 404, { name: "changed" }, "PATCH");
  await b.call(item, 404, undefined, "DELETE");
  assert.deepEqual(await b.call(path, 200, undefined, "GET"), { items: [] });
  const next = c.RoleTaskTemplateSchema.parse(
    await a.call(
      item,
      200,
      { name: "updated", expectedUpdatedAt: row.updatedAt },
      "PATCH",
    ),
  );
  assert.deepEqual(next.schedule, payload.schedule);
  assert.deepEqual(next.values, row.values);
  await a.call(
    item,
    409,
    { name: "old", expectedUpdatedAt: row.updatedAt },
    "PATCH",
  );
  const values = { "daily.friendGold": false };
  const cleared = c.RoleTaskTemplateSchema.parse(
    await a.call(item, 200, { values, schedule: null }, "PATCH"),
  );
  assert.deepEqual(cleared.values, values);
  assert.equal(cleared.schedule, undefined);
  assert.deepEqual(await a.call(path, 200, undefined, "GET"), {
    items: [cleared],
  });
  await a.call(item, 200, undefined, "DELETE");
  assert.deepEqual(await a.call(path, 200, undefined, "GET"), { items: [] });
});

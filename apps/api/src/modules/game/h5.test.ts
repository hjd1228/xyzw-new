import { randomUUID } from "node:crypto";
import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import * as c from "@xyzw/contracts";
import { H5_BIN_MAX_BYTES, bon, pack } from "@xyzw/protocol";
import { fixture, account, key } from "../../test/client.js";

async function setup(t: TestContext) {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-12-14T12:00:00+08:00"),
  });
  const client = fixture(t, undefined, {
    exchange: async () => assert.fail("H5 must be local"),
  });
  const a = await client();
  const owner = account();
  await a.call("register", 200, owner);
  const { id } = c.RoleSummarySchema.parse(
    await a.call("/roles", 200, { name: "Test", server: "1", rawToken: key() }),
  );
  const base = "/game/roles/" + id + "/h5/";
  const status = async () =>
    c.H5StatusSchema.parse(await a.call(base + "status", 200, undefined, "GET"))
      .state;
  return { ...a, client, owner, id, base, status };
}

test("local H5 checks auth, CSRF, role ownership, saved preset and pause", async (t) => {
  const { app, call, cookies, client, base, id, status } = await setup(t);
  const b = await client();
  const path = base + "launch";
  await b.call(path, 401);
  const noCsrf = await app.inject({
    method: "POST",
    url: "/api/v1" + path,
    cookies,
  });
  assert.equal(noCsrf.statusCode, 403);
  await b.call("register", 200, {
    ...account(),
    username: "Other",
    email: "other@example.org",
  });
  await b.call(path, 404);
  await b.call(base + "close", 404, { leaseId: randomUUID() });
  await call(path, 400, { enabled: [], url: "https://example.org" });
  const preset = { enabled: ["d1"] };
  await call(path, 409, preset);
  await call(base + "preset", 200, preset, "PUT");
  const ticket = c.H5LaunchSchema.parse(await call(path, 200, preset));
  assert.deepEqual(ticket.role, { id, name: "Test", server: "1" });
  assert.equal(await status(), "busy");
  await call(
    "/roles/" + id + "/settings",
    200,
    { pausedUntil: new Date(Date.now() + 60000).toISOString() },
    "PUT",
  );
  assert.equal(await status(), "paused");
  await call(path, 409);
  await call(base + "renew", 409, { leaseId: ticket.leaseId });
});

test("only the launching login may renew or release a local player", async (t) => {
  const { call, client, owner, base, status } = await setup(t);
  const b = await client();
  await b.call("login", 200, {
    identifier: owner.username,
    password: owner.password,
  });
  const { leaseId } = c.H5LaunchSchema.parse(await call(base + "launch"));
  await b.call(base + "renew", 409, { leaseId });
  await b.call(base + "close", 200, { leaseId });
  assert.equal(await status(), "busy");
  await call("refresh");
  await call(base + "renew", 200, { leaseId });
  await call(base + "close", 200, { leaseId });
  assert.equal(await status(), "ready");
});

test("H5 expiry, delayed close and renew cannot take over a newer player", async (t) => {
  const { call, base, status } = await setup(t);
  const open = async () => c.H5LaunchSchema.parse(await call(base + "launch"));
  const { leaseId } = await open();
  t.mock.timers.tick(40000);
  const renewed = c.H5LaunchSchema.parse(
    await call(base + "renew", 200, { leaseId }),
  );
  assert.equal(Date.parse(renewed.expiresAt), Date.now() + 60000);
  t.mock.timers.tick(20001);
  assert.equal(await status(), "busy");
  t.mock.timers.tick(40000);
  assert.equal(await status(), "ready");
  const next = await open();
  assert.notEqual(next.leaseId, leaseId);
  await call(base + "renew", 409, { leaseId });
  await call(base + "close", 200, { leaseId });
  assert.equal(await status(), "busy");
  await call(base + "close", 200, { leaseId: next.leaseId });
  assert.equal(await status(), "ready");
});

test("a task stop cannot free the player and the arena protection window blocks renewal", async (t) => {
  const { call, base, id, status } = await setup(t);
  await call(
    "/roles/" + id + "/settings",
    200,
    {
      values: { "login.noKickArenaWindow": true },
    },
    "PUT",
  );
  t.mock.timers.tick((9 * 60 + 44) * 60000 + 59000);
  await call("refresh");
  const { leaseId } = c.H5LaunchSchema.parse(await call(base + "launch"));
  await call("/tasks/" + id + "/stop");
  assert.equal(await status(), "busy");
  t.mock.timers.tick(1000);
  assert.equal(await status(), "paused");
  await call(base + "renew", 409, { leaseId });
  await call(base + "launch", 409);
});

type Client = Awaited<ReturnType<typeof setup>>;

// Two distinct test files with the same name, containing { a: true/false }.
const firstFile = Buffer.from([112, 120, 17, 68, 82, 91, 95, 91, 59, 92, 91]);
const secondFile = Buffer.from(firstFile);
secondFile[secondFile.length - 1] = 90;

async function upload(
  a: Client,
  roleId: string | null,
  bytes: Buffer = firstFile,
) {
  const res = await a.app.inject({
    method: "POST",
    url: "/api/v1/bins/upload",
    cookies: a.cookies,
    headers: {
      "content-type": "multipart/form-data; boundary=h5test",
      "x-csrf-token": a.token,
    },
    payload: Buffer.concat([
      Buffer.from(
        '--h5test\r\nContent-Disposition: form-data; name="file"; filename="test.bin"\r\n\r\n',
      ),
      bytes,
      Buffer.from(
        (roleId
          ? '\r\n--h5test\r\nContent-Disposition: form-data; name="roleId"\r\n\r\n' +
            roleId
          : "") + "\r\n--h5test--\r\n",
      ),
    ]),
  });
  assert.equal(res.statusCode, 200);
  return c.BinFileSummarySchema.parse(res.json().data).id;
}

function collect(a: Client, leaseId: string) {
  return a.app.inject({
    method: "POST",
    url: "/api/v1" + a.base + "bin",
    cookies: a.cookies,
    headers: { "x-csrf-token": a.token },
    payload: { leaseId },
  });
}

test("H5 binary delivery is private, single use and stable across refresh and renew", async (t) => {
  const a = await setup(t);
  const { app, base, call, client, owner, cookies } = a;
  const binId = await upload(a, a.id);
  const launch = c.H5LaunchSchema.parse(await call(base + "launch"));
  assert.equal(launch.binId, binId);
  const lease = { leaseId: launch.leaseId };
  const path = base + "bin";
  const b = await client();
  await b.call(path, 401, lease);
  const missingCsrf = await app.inject({
    method: "POST",
    url: "/api/v1" + path,
    cookies,
    payload: lease,
  });
  assert.equal(missingCsrf.statusCode, 403);
  await b.call("login", 200, {
    identifier: owner.username,
    password: owner.password,
  });
  await b.call(path, 409, lease);
  await call(path, 400, { ...lease, binId });
  await call(path, 409, { leaseId: randomUUID() });
  await call("refresh");
  const downloads = await Promise.all([
    collect(a, lease.leaseId),
    collect(a, lease.leaseId),
  ]);
  assert.deepEqual(downloads.map((res) => res.statusCode).sort(), [200, 409]);
  const res = downloads.find((res) => res.statusCode === 200)!;
  assert.equal(res.headers["cache-control"], "no-store");
  assert.equal(res.headers["content-type"], "application/octet-stream");
  assert.match(String(res.headers["content-disposition"]), /^attachment/);
  assert.ok(c.H5BinSchema.safeParse(res.rawPayload).success);
  assert.equal(res.rawPayload.readUInt16BE(), 0x706c);
  const renewed = c.H5LaunchSchema.parse(
    await call(base + "renew", 200, lease),
  );
  assert.equal(renewed.binId, binId);
  await call(path, 409, lease);
  await call(base + "close", 200, lease);
  const nextId = await upload(a, a.id, res.rawPayload);
  const next = c.H5LaunchSchema.parse(
    await call(base + "launch", 200, { binId: nextId, enabled: [] }),
  );
  const second = await collect(a, next.leaseId);
  assert.equal(second.statusCode, 200);
  assert.ok(second.rawPayload.equals(res.rawPayload));
});

test("H5 selection requires both ownership and a role link and never changes on renew", async (t) => {
  const a = await setup(t);
  const { base, call, id, client } = a;
  const other = c.RoleSummarySchema.parse(
    await call("/roles", 200, { name: "Other", server: "1", rawToken: key() }),
  );
  const unlinked = await upload(a, null);
  const wrongRole = await upload(a, other.id);
  for (const binId of [unlinked, wrongRole, randomUUID()])
    await call(base + "launch", 404, { binId });
  await call(base + "launch", 400, { binId: "invalid" });
  const b = await client();
  await b.call("register", 200, {
    ...account(),
    username: "Other",
    email: "other@example.org",
  });
  const binId = await upload(a, id);
  await b.call(base + "launch", 404, { binId });
  const bRole = c.RoleSummarySchema.parse(
    await b.call("/roles", 200, { name: "Test", server: "1", rawToken: key() }),
  );
  await b.call("/game/roles/" + bRole.id + "/h5/launch", 404, { binId });
  const second = await upload(a, id, secondFile);
  assert.notEqual(second, binId);
  const manual = c.H5LaunchSchema.parse(await call(base + "launch"));
  assert.equal(manual.binId, undefined);
  const lease = { leaseId: manual.leaseId };
  await call("/bins/" + second, 200, undefined, "DELETE");
  const renewed = c.H5LaunchSchema.parse(
    await call(base + "renew", 200, lease),
  );
  assert.equal(renewed.binId, undefined);
  await call(base + "bin", 409, lease);
  await call(base + "close", 200, lease);
  const pinned = c.H5LaunchSchema.parse(await call(base + "launch"));
  assert.equal(pinned.binId, binId);
  await b.call(base + "bin", 404, { leaseId: pinned.leaseId });
  await upload(a, id, secondFile);
  await call("/bins/" + binId, 200, undefined, "DELETE");
  await call(base + "bin", 404, { leaseId: pinned.leaseId });
});

test("H5 BIN rejects malformed data and stale or paused leases", async (t) => {
  const a = await setup(t);
  const { base, call, id } = a;
  const start = async (binId: string) => {
    const { leaseId } = c.H5LaunchSchema.parse(
      await call(base + "launch", 200, { binId }),
    );
    return { leaseId };
  };
  const oversized = await start(
    await upload(a, id, Buffer.alloc(H5_BIN_MAX_BYTES + 1)),
  );
  await call(base + "bin", 413, oversized);
  await call(base + "close", 200, oversized);
  const bad = await start(await upload(a, id, Buffer.from("invalid")));
  await call(base + "bin", 400, bad);
  await call(base + "close", 200, bad);
  const binId = await upload(a, id);
  const old = await start(binId);
  t.mock.timers.tick(60000);
  await call(base + "bin", 409, old);
  const current = await start(binId);
  await call(base + "bin", 409, old);
  await call(
    "/roles/" + id + "/settings",
    200,
    { pausedUntil: new Date(Date.now() + 60000).toISOString() },
    "PUT",
  );
  await call(base + "bin", 409, current);
});

test("H5 OpenAPI describes a binary success and JSON failures", async (t) => {
  const { app } = await setup(t);
  const spec = await app.inject("/api/v1/openapi.json");
  assert.equal(spec.statusCode, 200);
  const route = spec.json().paths["/api/v1/game/roles/{roleId}/h5/bin"].post;
  assert.equal(
    route.responses["200"].content["application/octet-stream"].schema.format,
    "binary",
  );
  assert.ok(route.responses["4XX"].content["application/json"]);
});

test("H5 context pins the selected role, preset and BIN until a new launch", async (t) => {
  const a = await setup(t);
  const { base, call, id } = a;
  const binId = await upload(a, id);
  const preset = { enabled: ["e2", "d3"] };
  await call(base + "preset", 200, preset, "PUT");
  const first = c.H5LaunchSchema.parse(await call(base + "launch"));
  const lease = { leaseId: first.leaseId };
  await call(base + "preset", 200, { enabled: [] }, "PUT");
  await call("/roles/" + id, 200, { name: "Renamed" }, "PATCH");
  await upload(a, id, secondFile);
  const read = async () =>
    c.H5ContextSchema.parse(await call(base + "context", 200, lease));
  t.mock.timers.tick(20000);
  assert.deepEqual(await read(), {
    role: first.role,
    preset,
    binId,
    expiresAt: first.expiresAt,
  });
  const renewed = c.H5LaunchSchema.parse(
    await call(base + "renew", 200, lease),
  );
  assert.deepEqual(renewed.role, first.role);
  assert.equal((await read()).expiresAt, renewed.expiresAt);
  assert.equal((await collect(a, first.leaseId)).statusCode, 200);
  await read();
  await call(base + "bin", 409, lease);
  t.mock.timers.tick(59999);
  await read();
  t.mock.timers.tick(1);
  await call(base + "context", 409, lease);
  const next = c.H5LaunchSchema.parse(await call(base + "launch"));
  const current = await call(base + "context", 200, { leaseId: next.leaseId });
  assert.deepEqual(current, {
    role: { ...first.role, name: "Renamed" },
    expiresAt: next.expiresAt,
    preset: { enabled: [] },
  });
  await call(base + "context", 409, lease);
});

test("H5 context requires CSRF, current lease, role owner and login family", async (t) => {
  const { app, call, cookies, base, client, owner, id } = await setup(t);
  const path = base + "context";
  const { leaseId } = c.H5LaunchSchema.parse(await call(base + "launch"));
  const lease = { leaseId };
  const b = await client();
  await b.call(path, 401, lease);
  await b.call("register", 200, {
    ...account(),
    username: "Second",
    email: "second@example.org",
  });
  await b.call(path, 404, lease);
  const otherLogin = await client();
  await otherLogin.call("login", 200, {
    identifier: owner.username,
    password: owner.password,
  });
  await otherLogin.call(path, 409, lease);
  const rejected = await app.inject({
    method: "POST",
    url: "/api/v1" + path,
    cookies,
    payload: lease,
  });
  assert.equal(rejected.statusCode, 403);
  await call(path, 400, { ...lease, enabled: [] });
  await call(path, 409, { leaseId: randomUUID() });
  await call("refresh");
  await call(path, 200, lease);
  await call(
    "/roles/" + id + "/settings",
    200,
    {
      pausedUntil: new Date(Date.now() + 60000).toISOString(),
    },
    "PUT",
  );
  await call(path, 409, lease);
});

test("linked upload retries keep one H5 choice and preserve the complete original", async (t) => {
  const a = await setup(t);
  const { base, call, id } = a;
  const data = pack(
    bon.encode({ payload: new Uint8Array(8192).fill(42) }),
    false,
  );
  const first = await upload(a, id, data);
  t.mock.timers.tick(250);
  assert.equal(await upload(a, id, data), first);
  const files = c.BinListSchema.parse(
    await call("/bins", 200, undefined, "GET"),
  );
  assert.equal(files.items.length, 1);
  assert.equal(files.items[0]?.sizeBytes, data.length);
  const original = await a.app.inject({
    url: "/api/v1/bins/" + first + "/download",
    cookies: a.cookies,
  });
  assert.ok(original.rawPayload.equals(data));
  const launch = c.H5LaunchSchema.parse(await call(base + "launch"));
  assert.equal(launch.binId, first);
  const context = c.H5ContextSchema.parse(
    await call(base + "context", 200, { leaseId: launch.leaseId }),
  );
  assert.equal(context.binId, first);
});

import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import * as c from "@xyzw/contracts";
import { prepareH5Bin } from "@xyzw/protocol";
import { fixture, account, key, env } from "../../test/client.js";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { gameData } from "../../config/gameData.js";

const DEVICE = "device-0123456789abcdef";
const OTHER_DEVICE = "device-fedcba9876543210";
const bin = Buffer.from([112, 120, 17, 68, 82, 91, 95, 91, 59, 92, 91]);
const origin = "http://localhost:5173";

async function setup(t: TestContext, manifest?: string) {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-12-14T12:00:00+08:00"),
  });
  const client = fixture(t, undefined, {
    env: { ...env(), H5_FEATURE_MANIFEST: manifest },
    exchange: async () => assert.fail("H5 must be local"),
  });
  const a = await client();
  const owner = account();
  await a.call("register", 200, owner);
  const { id } = c.RoleSummarySchema.parse(
    await a.call("/roles", 200, { name: "Test", server: "1", rawToken: key() }),
  );
  return { ...a, client, owner, id, base: "/game/roles/" + id + "/h5/" };
}

type Client = Awaited<ReturnType<typeof setup>>;

async function upload(a: Client, roleId: string | null, bytes = bin) {
  const res = await a.app.inject({
    method: "POST",
    url: "/api/v1/bins/upload",
    cookies: a.cookies,
    headers: {
      "content-type": "multipart/form-data; boundary=h5auth",
      "x-csrf-token": a.token,
      origin,
    },
    payload: Buffer.concat([
      Buffer.from(
        '--h5auth\r\nContent-Disposition: form-data; name="file"; filename="test.bin"\r\n\r\n',
      ),
      bytes,
      Buffer.from(
        (roleId
          ? '\r\n--h5auth\r\nContent-Disposition: form-data; name="roleId"\r\n\r\n' +
            roleId
          : "") + "\r\n--h5auth--\r\n",
      ),
    ]),
  });
  assert.equal(res.statusCode, 200, res.body);
  return c.BinFileSummarySchema.parse(res.json().data).id;
}

test("H5 runtime session delivers one BIN and heartbeats within the lease", async (t) => {
  const a = await setup(t);
  const binId = await upload(a, a.id);
  const launch = c.H5LaunchSchema.parse(await a.call(a.base + "launch"));
  const lease = { leaseId: launch.leaseId };
  const path = "/api/v1" + a.base + "session";
  const noCsrf = await a.app.inject({
    method: "POST",
    url: path,
    cookies: a.cookies,
    payload: lease,
  });
  assert.equal(noCsrf.statusCode, 403);
  const res = await a.app.inject({
    method: "POST",
    url: path,
    cookies: a.cookies,
    headers: { "x-csrf-token": a.token, origin },
    payload: lease,
  });
  assert.equal(res.statusCode, 200, res.body);
  const bootstrap = c.H5SessionBootstrapSchema.parse(res.json().data);
  assert.equal(bootstrap.type, "xyfb-h5-session-bootstrap");
  const { cookieName } = bootstrap.session;
  assert.equal(bootstrap.session.serverId, "1");
  assert.equal(bootstrap.session.heartbeatIntervalSeconds, 20);
  assert.deepEqual(bootstrap.session.scripts, []);
  assert.equal(bootstrap.session.expiresAt, Date.now() + 60000);
  const cookie = res.cookies.find((item) => item.name === cookieName);
  assert.ok(cookie);
  assert.equal(cookie.path, "/api/h5");
  assert.ok(cookie.httpOnly);
  const jars = { ...a.cookies, [cookieName]: cookie.value };
  const headers = {
    origin,
    "x-h5-cookie": cookieName,
    "x-h5-device": DEVICE,
  };

  // The workbench session is what authorises /api/h5, not the H5 cookie alone.
  const anonymous = await a.app.inject({
    method: "GET",
    url: "/api/h5/sessions/context",
    cookies: { [cookieName]: cookie.value },
    headers,
  });
  assert.equal(anonymous.statusCode, 401);

  const read = () =>
    a.app.inject({
      method: "GET",
      url: "/api/h5/sessions/context",
      cookies: jars,
      headers,
    });
  const first = await read();
  assert.equal(first.statusCode, 200, first.body);
  const context = c.H5AuthContextSchema.parse(first.json());
  assert.equal(context.data.filename, binId + ".bin");
  assert.deepEqual(context.data.scripts, []);
  const delivered = Buffer.from(context.data.accountBase64, "base64");
  assert.equal(delivered.readUInt16BE(), 0x706c);
  // prepareH5Bin validates the BON payload and keeps an existing LX intact.
  assert.ok(prepareH5Bin(delivered).equals(delivered));
  assert.equal((await read()).statusCode, 409);

  // The workbench download shares the same single-read allowance.
  await a.call(a.base + "bin", 409, lease);

  t.mock.timers.tick(20000);
  const heartbeat = () =>
    a.app.inject({
      method: "POST",
      url: "/api/h5/sessions/heartbeat",
      cookies: jars,
      headers,
      payload: {},
    });
  const beat = await heartbeat();
  assert.equal(beat.statusCode, 200, beat.body);
  assert.equal(
    c.H5AuthHeartbeatSchema.parse(beat.json()).data.expiresAt,
    Date.now() + 60000,
  );
  t.mock.timers.tick(61000);
  assert.equal((await heartbeat()).statusCode, 401);
  assert.equal((await read()).statusCode, 401);
});

test("H5 runtime session requires the launching login, an active lease and a linked BIN", async (t) => {
  const a = await setup(t);
  await upload(a, a.id);
  const launch = c.H5LaunchSchema.parse(await a.call(a.base + "launch"));
  const mint = (client: Pick<Client, "app" | "cookies" | "token">) =>
    client.app.inject({
      method: "POST",
      url: "/api/v1" + a.base + "session",
      cookies: client.cookies,
      headers: { "x-csrf-token": client.token, origin },
      payload: { leaseId: launch.leaseId },
    });
  const b = await a.client();
  await b.call("login", 200, {
    identifier: a.owner.username,
    password: a.owner.password,
  });
  assert.equal((await mint(b)).statusCode, 409);
  const first = await mint(a);
  assert.equal(first.statusCode, 200, first.body);
  const cookieName = c.H5SessionBootstrapSchema.parse(first.json().data).session
    .cookieName;
  const cookie = first.cookies.find((item) => item.name === cookieName)!;
  const headers = { origin, "x-h5-cookie": cookieName, "x-h5-device": DEVICE };
  const jars = { ...a.cookies, [cookieName]: cookie.value };

  // A missing device header is a validation failure, not an auth assumption.
  assert.equal(
    (
      await a.app.inject({
        method: "GET",
        url: "/api/h5/sessions/context",
        cookies: jars,
        headers: { origin, "x-h5-cookie": cookieName },
      })
    ).statusCode,
    400,
  );

  const context = await a.app.inject({
    method: "GET",
    url: "/api/h5/sessions/context",
    cookies: jars,
    headers,
  });
  assert.equal(context.statusCode, 200, context.body);

  // Device binding: a different frame cannot keep the session alive, and a
  // mismatch revokes the whole runtime session.
  const stolen = await a.app.inject({
    method: "POST",
    url: "/api/h5/sessions/heartbeat",
    cookies: jars,
    headers: { ...headers, "x-h5-device": OTHER_DEVICE },
    payload: {},
  });
  assert.equal(stolen.statusCode, 401);
  assert.equal(
    (
      await a.app.inject({
        method: "GET",
        url: "/api/h5/sessions/context",
        cookies: jars,
        headers,
      })
    ).statusCode,
    401,
  );

  const noBin = c.RoleSummarySchema.parse(
    await a.call("/roles", 200, {
      name: "NoBin",
      server: "2",
      rawToken: key(),
    }),
  );
  const empty = c.H5LaunchSchema.parse(
    await a.call("/game/roles/" + noBin.id + "/h5/launch"),
  );
  assert.equal(
    (
      await a.app.inject({
        method: "POST",
        url: "/api/v1/game/roles/" + noBin.id + "/h5/session",
        cookies: a.cookies,
        headers: { "x-csrf-token": a.token, origin },
        payload: { leaseId: empty.leaseId },
      })
    ).statusCode,
    409,
  );

  // Pausing revokes the player, which also drops its runtime session.
  const paused = c.RoleSummarySchema.parse(
    await a.call("/roles", 200, {
      name: "Paused",
      server: "3",
      rawToken: key(),
    }),
  );
  await upload(a, paused.id);
  const pausedLease = c.H5LaunchSchema.parse(
    await a.call("/game/roles/" + paused.id + "/h5/launch"),
  );
  const third = await a.app.inject({
    method: "POST",
    url: "/api/v1/game/roles/" + paused.id + "/h5/session",
    cookies: a.cookies,
    headers: { "x-csrf-token": a.token, origin },
    payload: { leaseId: pausedLease.leaseId },
  });
  assert.equal(third.statusCode, 200, third.body);
  const thirdCookie = c.H5SessionBootstrapSchema.parse(third.json().data)
    .session.cookieName;
  const thirdValue = third.cookies.find((item) => item.name === thirdCookie)!;
  await a.call(
    "/roles/" + paused.id + "/settings",
    200,
    { pausedUntil: new Date(Date.now() + 60000).toISOString() },
    "PUT",
  );
  const pausedBeat = await a.app.inject({
    method: "POST",
    url: "/api/h5/sessions/heartbeat",
    cookies: { ...a.cookies, [thirdCookie]: thirdValue.value },
    headers: { origin, "x-h5-cookie": thirdCookie, "x-h5-device": DEVICE },
    payload: {},
  });
  assert.equal(pausedBeat.statusCode, 401, pausedBeat.body);
});

test("H5 runtime context rejects unknown cookies and closed leases", async (t) => {
  const a = await setup(t);
  await upload(a, a.id);
  const launch = c.H5LaunchSchema.parse(await a.call(a.base + "launch"));
  const res = await a.app.inject({
    method: "POST",
    url: "/api/v1" + a.base + "session",
    cookies: a.cookies,
    headers: { "x-csrf-token": a.token, origin },
    payload: { leaseId: launch.leaseId },
  });
  const bootstrap = c.H5SessionBootstrapSchema.parse(res.json().data);
  const cookieName = bootstrap.session.cookieName;
  const cookie = res.cookies.find((item) => item.name === cookieName)!;
  const headers = { origin, "x-h5-cookie": cookieName, "x-h5-device": DEVICE };
  const jars = { ...a.cookies, [cookieName]: cookie.value };
  await a.call(a.base + "close", 200, { leaseId: launch.leaseId });
  assert.equal(
    (
      await a.app.inject({
        method: "GET",
        url: "/api/h5/sessions/context",
        cookies: jars,
        headers,
      })
    ).statusCode,
    401,
  );
  assert.equal(
    (
      await a.app.inject({
        method: "GET",
        url: "/api/h5/sessions/context",
        cookies: { ...a.cookies },
        headers: { ...headers, "x-h5-cookie": "XYFB_H5_AAAAAAAAAAAAAAAA" },
      })
    ).statusCode,
    401,
  );
});

test("H5 feature bundles are disabled and invalid names are rejected", async (t) => {
  const a = await setup(t);
  const feature = (name: string) =>
    a.app.inject({
      method: "GET",
      url: "/api/h5/features/" + name + "/bundle",
      cookies: a.cookies,
      headers: { origin },
    });
  assert.equal((await feature("d1.js")).statusCode, 404);
  assert.equal((await feature("no-extension")).statusCode, 400);
});

test("H5 serves the approved preset intersection during an active launch", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "xyzw-h5-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const manifest = join(dir, "approved.json");
  const script = "/* test feature */";
  const hash = createHash("sha256").update(script).digest("hex");
  for (const id of ["e1", "e2"]) writeFileSync(join(dir, id + ".js"), script);
  writeFileSync(manifest, JSON.stringify({ e1: hash, e2: hash }));
  const a = await setup(t, manifest);
  const features = c.H5FeaturesSchema.parse(
    await a.call("/game/h5/features", 200, undefined, "GET"),
  );
  assert.deepEqual(
    features.items.map((f) => f.id),
    ["e1", "e2"],
  );
  assert.ok(!JSON.stringify(features).includes(hash));
  await upload(a, a.id);
  await a.call(a.base + "preset", 200, { enabled: ["e1", "e3"] }, "PUT");
  const { leaseId } = c.H5LaunchSchema.parse(await a.call(a.base + "launch"));
  const issued = await a.app.inject({
    method: "POST",
    url: "/api/v1" + a.base + "session",
    cookies: a.cookies,
    headers: { "x-csrf-token": a.token, origin },
    payload: { leaseId },
  });
  const { session } = c.H5SessionBootstrapSchema.parse(issued.json().data);
  assert.deepEqual(session.scripts, ["e1.js"]);
  const cookie = issued.cookies.find((v) => v.name === session.cookieName)!;
  const read = (id: string) =>
    a.app.inject({
      url: "/api/h5/features/" + id + ".js/bundle",
      cookies: { ...a.cookies, [cookie.name]: cookie.value },
      headers: { origin, "x-h5-cookie": cookie.name, "x-h5-device": DEVICE },
    });
  const file = await read("e1");
  assert.equal(file.statusCode, 200);
  assert.equal(file.body, script);
  assert.equal((await read("e2")).statusCode, 404);
  assert.equal((await read("e3")).statusCode, 404);
  await a.call(a.base + "close", 200, { leaseId });
  assert.equal((await read("e1")).statusCode, 401);
  writeFileSync(join(dir, "e1.js"), "changed");
  assert.throws(() => gameData({ H5_FEATURE_MANIFEST: manifest }));
});

test("H5 runtime routes are part of the generated OpenAPI document", async (t) => {
  const a = await setup(t);
  const spec = await a.app.inject("/api/v1/openapi.json");
  assert.equal(spec.statusCode, 200);
  const paths = spec.json().paths as Record<string, Record<string, unknown>>;
  assert.ok(paths["/api/h5/sessions/context"]?.get);
  assert.ok(paths["/api/h5/sessions/heartbeat"]?.post);
  assert.ok(paths["/api/h5/features/{name}/bundle"]?.get);
});

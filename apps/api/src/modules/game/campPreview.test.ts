import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createStubProtocolAdapter } from "@xyzw/shared";
import * as c from "@xyzw/contracts";
import { fixture, account, key, env } from "../../test/client.js";

const snapshot = (
  attackCnt = 6,
  defenders: unknown = {
    1: { roleId: 100, defeated: true },
    2: { roleId: 101, extra: "omit" },
    3: { roleId: 101 },
    4: { roleId: 102 },
    5: { roleId: 103 },
    6: { roleId: 104 },
  },
) => ({
  siege: { attackMap: { 261215: { attackCnt } } },
  club: {
    oppoMap: { 1: { defenders: { 1: { roleId: 999 } } }, 2: { defenders } },
  },
});
async function setup(t: TestContext, time = "2026-12-15T12:00:00+08:00") {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(time) });
  const calls: string[] = [];
  let source: () => unknown = () => snapshot();
  const client = fixture(t, undefined, {
    env: { ...env(), TASK_CRON_ENABLED: "false" },
    adapter: {
      ...createStubProtocolAdapter(),
      getStatus: () => "disconnected",
      async connect() {
        calls.push("connect");
      },
      async disconnect() {
        calls.push("disconnect");
      },
      async sendCommand(_, { command }) {
        calls.push(command);
        return { ok: true, command, data: await source() };
      },
    },
  });
  const a = await client();
  await a.call("register", 200, account());
  const { id } = c.RoleSummarySchema.parse(
    await a.call("/roles", 200, { name: "camp", server: "1", rawToken: key() }),
  );
  const path = "/game/roles/" + id + "/camp/preview";
  const preview = async (reserveCount?: number) =>
    c.CampPreviewSchema.parse(await a.call(path, 200, { reserveCount }));
  return {
    a,
    id,
    path,
    client,
    calls,
    preview,
    reply: (next: () => unknown) => {
      source = next;
    },
  };
}

test("camp preview is isolated from scheduled actions and reports, including when automation is enabled", async (t) => {
  const { a, id, preview, calls } = await setup(t);
  const settings = "/roles/" + id + "/settings";
  const saved = await a.call(
    settings,
    200,
    { values: { "club.campAutoChallenge": true, "club.campClaimTasks": true } },
    "PUT",
  );
  const sample = await preview();
  assert.equal(sample.roleId, id);
  assert.equal(sample.date, "2026-12-15");
  assert.equal(sample.windowSource, "estimated");
  assert.deepEqual(
    [sample.used, sample.remaining, sample.plannedCount, sample.status],
    [6, 4, 3, "ready"],
  );
  assert.deepEqual(
    sample.targets.map((x) => x.reason),
    ["defeated", "candidate", "duplicate", "candidate", "candidate", "limit"],
  );
  assert.deepEqual(sample.targets[1], {
    targetId: 101,
    nodeId: 2,
    reason: "candidate",
  });
  assert.deepEqual(calls, ["connect", "club_getinfo", "disconnect"]);
  assert.deepEqual(await a.call(settings, 200, undefined, "GET"), saved);
  assert.deepEqual(await a.call("/tasks/runs", 200, undefined, "GET"), {
    items: [],
  });
  assert.deepEqual(
    await a.call("/game/battle-reports", 200, undefined, "GET"),
    { items: [] },
  );
  const partial = await preview(3);
  assert.equal(partial.plannedCount, 1);
  assert.equal(partial.targets[3]?.reason, "reserved");
  assert.equal((await preview(4)).status, "reserved");
  assert.equal((await preview(10)).plannedCount, 0);
  assert.deepEqual(
    calls.filter((s) => s.startsWith("club_")),
    Array(4).fill("club_getinfo"),
  );
});

test("camp preview distinguishes no target, no attempts, absent, stale and malformed game data", async (t) => {
  const { a, path, preview, reply } = await setup(t);
  reply(() => snapshot(9));
  const last = await preview();
  assert.equal(last.plannedCount, 1);
  assert.equal(last.targets[3]?.reason, "exhausted");
  reply(() => snapshot(10));
  assert.equal((await preview()).status, "exhausted");
  reply(() => snapshot(0, {}));
  assert.equal((await preview()).status, "no_target");
  reply(() => snapshot(0, { 1: { roleId: 33, defeated: true } }));
  assert.equal((await preview()).status, "no_target");
  reply(() => ({ club: snapshot().club }));
  const missing = await preview();
  assert.equal(missing.status, "incomplete");
  assert.equal(missing.remaining, null);
  reply(() => ({
    siege: snapshot().siege,
    club: { oppoMap: { 3: { defenders: { 1: { roleId: 9 } } } } },
  }));
  assert.equal((await preview()).status, "incomplete");
  reply(() => ({
    siege: { attackMap: { 261214: { attackCnt: 0 } } },
    club: snapshot().club,
  }));
  assert.equal((await preview()).status, "stale");
  reply(() => snapshot(-1));
  assert.equal(
    c.ApiErrorBodySchema.shape.error.parse(await a.call(path, 502, {})).code,
    "PROTOCOL_ERROR",
  );
  reply(() => snapshot(0));
  assert.equal((await preview()).remaining, 10);
});

test("camp preview checks ownership, CSRF, pause and strict input before connecting", async (t) => {
  const { a, id, path, calls, client } = await setup(t);
  const b = await client();
  await b.call(path, 401, {});
  await b.call("register", 200, {
    ...account(),
    username: "Other",
    email: "other@example.org",
  });
  await b.call(path, 404, {});
  const noCsrf = await a.app.inject({
    method: "POST",
    url: "/api/v1" + path,
    cookies: a.cookies,
    payload: {},
  });
  assert.equal(noCsrf.statusCode, 403);
  for (const bad of [
    { reserveCount: -1 },
    { reserveCount: 11 },
    { reserveCount: 1.5 },
    { reserveCount: "1" },
    { targetId: 1 },
  ])
    await a.call(path, 400, bad);
  await a.call(
    "/roles/" + id + "/settings",
    200,
    { pausedUntil: new Date(Date.now() + 60000).toISOString() },
    "PUT",
  );
  await a.call(path, 409, {});
  assert.ok(!calls.includes("connect"));
  const spec = await a.app.inject("/api/v1/openapi.json");
  assert.equal(spec.statusCode, 200);
  const route =
    spec.json().paths["/api/v1/game/roles/{roleId}/camp/preview"].post;
  assert.ok(route.responses["200"].content["application/json"]);
  assert.ok(route.responses["4XX"]);
});

test("estimated window skips connections before 10:00 Shanghai", async (t) => {
  const { preview, calls } = await setup(t, "2026-12-15T09:59:59+08:00");
  assert.equal((await preview()).status, "outside_window");
  assert.deepEqual(calls, []);
  t.mock.timers.tick(1000);
  assert.equal((await preview()).status, "ready");
});
test("preview discards replies crossing the estimated close at 22:00 Shanghai", async (t) => {
  const { preview, calls, reply } = await setup(
    t,
    "2026-12-15T21:59:59.999+08:00",
  );
  reply(() => {
    t.mock.timers.tick(1);
    return snapshot();
  });
  const late = await preview();
  assert.equal(late.status, "stale");
  assert.deepEqual(late.targets, []);
  assert.equal(late.used, null);
  assert.equal((await preview()).status, "outside_window");
  assert.equal(calls.filter((x) => x === "connect").length, 1);
});

test("preview throttle applies even when the estimated window is closed", async (t) => {
  const { a, path, calls } = await setup(t, "2026-12-14T12:00:00+08:00");
  for (let i = 0; i < 12; i++) await a.call(path, 200, {});
  await a.call(path, 429, {});
  assert.deepEqual(calls, []);
});

test("two role previews cannot share a result or reserve a busy role twice", async (t) => {
  const { a, id, path, preview, reply } = await setup(t);
  const second = c.RoleSummarySchema.parse(
    await a.call("/roles", 200, { name: "B", server: "2", rawToken: key() }),
  );
  let enter!: () => void, release!: (data: unknown) => void;
  const entered = new Promise<void>((resolve) => {
    enter = resolve;
  });
  const gate = new Promise<unknown>((resolve) => {
    release = resolve;
  });
  reply(() => {
    enter();
    return gate;
  });
  const first = preview(2);
  await entered;
  try {
    await a.call(path, 409, {});
    reply(() => snapshot(9, { 8: { roleId: 888 } }));
    const other = c.CampPreviewSchema.parse(
      await a.call("/game/roles/" + second.id + "/camp/preview", 200, {}),
    );
    assert.equal(other.roleId, second.id);
    assert.equal(other.targets[0]?.targetId, 888);
    assert.equal(other.remaining, 1);
  } finally {
    release(snapshot(5));
  }
  const resolved = await first;
  assert.equal(resolved.roleId, id);
  assert.equal(resolved.remaining, 5);
  assert.equal(resolved.reserveCount, 2);
  assert.ok(!resolved.targets.some((row) => row.targetId === 888));
});

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as next } from "node:timers/promises";
import { createStubProtocolAdapter } from "@xyzw/shared";
import * as c from "@xyzw/contracts";
import { commands } from "@xyzw/protocol";
import { account, env, fixture, key } from "../../test/client.js";

const when = "2026-12-15T12:00:00+08:00";
const defender = (roleId: number, wins = 0) => ({
  roleId,
  challengeCnt: wins + 1,
  failCnt: 1,
});
const roster = () => ({
  siege: { attackMap: { 261215: { attackCnt: 6 } } },
  club: {
    dan: 5,
    members: [],
    oppoMap: {
      2: {
        defenders: {
          1: defender(101, 4),
          2: defender(102, 3),
          3: defender(103),
          4: defender(104, 5),
          12: defender(105),
          23: defender(106, 3),
          24: defender(102, 3),
        },
      },
    },
  },
});
const draft = (patch: Partial<c.CampStrategy> = {}) => ({
  ...c.defaultCampStrategy(),
  ...patch,
});
const team = (id: number) => ({
  roleBattleTeam: {
    role: { id },
    heroes: [
      { heroId: id === 103 ? 109 : 102, power: 200 - id },
      { id: 117, power: "9007199254740993" },
    ],
  },
});
async function setup(t: TestContext, now = when) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(now) });
  const calls: string[] = [],
    attacks: number[] = [];
  const state = {
    info: (): unknown => roster(),
    team: (id: number): unknown => team(id),
    used: 6,
    attackedNodes: new Map<number, number>(),
  };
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
      async sendCommand(_id, { command, payload }) {
        calls.push(command);
        commands[command as keyof typeof commands].payload.parse(payload ?? {});
        let data: unknown;
        switch (command) {
          case "club_getinfo":
            data = state.info();
            break;
          case "club_gettargetteam":
            data = state.team(Number(payload?.targetId));
            break;
          case "presetteam_getinfo":
            data = {
              presetTeamInfo: {
                useTeamId: 1,
                presetTeamInfo: { 1: { teamInfo: { 0: { id: 107 } } } },
              },
            };
            break;
          case "role_getroleinfo":
            data = { role: { lordWeaponId: 5 } };
            break;
          case "club_attack": {
            attacks.push(Number(payload?.targetId));
            const node = Number(payload?.nodeId);
            state.attackedNodes.set(node, (state.attackedNodes.get(node) ?? 0) + 1);
            state.used++;
            data = {};
            break;
          }
          case "club_getdefenserecord":
            data = { records: [] };
            break;
          default:
            throw Error("Unexpected command");
        }
        return { ok: true, command, data };
      },
    },
  });
  const a = await client();
  await a.call("register", 200, account());
  const { id } = c.RoleSummarySchema.parse(
    await a.call("/roles", 200, { name: "A", server: "1", rawToken: key() }),
  );
  const path = `/game/roles/${id}/camp/strategy`;
  const get = async () =>
    c.CampStrategyRecordSchema.parse(await a.call(path, 200, undefined, "GET"));
  const preview = async (patch: Partial<c.CampStrategy> = {}) =>
    c.CampStrategyPreviewSchema.parse(
      await a.call(path + "/preview", 200, { strategy: draft(patch) }),
    );
  return { a, client, path, get, preview, state, calls, id, attacks };
}
const candidates = (data: c.CampStrategyPreview) =>
  data.targets.filter((r) => r.reason === "candidate").map((r) => r.targetId);

test("B1 per-role strategy needs ownership, CSRF and exact version; saving never runs tasks", async (t) => {
  const { a, client, id, path, get, calls } = await setup(t);
  const before = await get();
  assert.deepEqual(before.strategy, c.defaultCampStrategy());
  assert.equal(before.roleId, id);
  const body = {
    strategy: draft({ enabled: true, lanes: ["top"], reserveCount: 2 }),
    expectedUpdatedAt: before.updatedAt,
  };
  const b = await client();
  await b.call(path, 401, undefined, "GET");
  await b.call("register", 200, {
    ...account(),
    username: "Other",
    email: "other@example.org",
  });
  await b.call(path, 404, undefined, "GET");
  await b.call(path, 404, body, "PUT");
  await b.call(path + "/preview", 404, { strategy: body.strategy });
  for (const method of ["PUT", "POST"] as const) {
    const res = await a.app.inject({
      url: "/api/v1" + path + (method === "POST" ? "/preview" : ""),
      method,
      cookies: a.cookies,
      payload: method === "POST" ? { strategy: body.strategy } : body,
    });
    assert.equal(res.statusCode, 403);
  }
  await a.call(path, 400, { strategy: body.strategy }, "PUT");
  const saved = c.CampStrategyRecordSchema.parse(
    await a.call(path, 200, body, "PUT"),
  );
  assert.ok(saved.updatedAt > before.updatedAt);
  assert.deepEqual(saved.strategy, body.strategy);
  const conflict = c.ApiErrorBodySchema.shape.error.parse(
    await a.call(path, 409, { ...body, strategy: draft() }, "PUT"),
  );
  assert.deepEqual(conflict.details, [saved]);
  assert.deepEqual(await get(), saved);
  const fresh = c.CampStrategyRecordSchema.parse(
    await a.call(
      path,
      200,
      { strategy: draft(), expectedUpdatedAt: saved.updatedAt },
      "PUT",
    ),
  );
  assert.ok(fresh.updatedAt > saved.updatedAt);
  assert.equal(calls.length, 0);
  assert.deepEqual(await a.call("/tasks/runs", 200, undefined, "GET"), {
    items: [],
  });
  const spec = await a.app.inject("/api/v1/openapi.json");
  assert.equal(spec.statusCode, 200);
  const routes = spec.json().paths;
  const base = "/api/v1/game/roles/{roleId}/camp/strategy";
  assert.ok(
    routes[base].get && routes[base].put && routes[base + "/preview"].post,
  );
});
test("B1 malformed scopes, fallback and invalid reserves fail before game connection", async (t) => {
  const { a, path, calls, get } = await setup(t);
  const { updatedAt } = await get();
  for (const invalid of [
    { lanes: [] },
    { ranks: ["general", "general"] },
    { difficulties: ["other"] },
    { reserveCount: 11 },
    { reserveCount: 1.5 },
    { targetLineups: [[]] },
    { targetLineups: [[102, 102]] },
    { targetLineups: [[1, 2, 3, 4, 5, 6]] },
    { petFallback: true },
    { targetId: 1 },
    { order: "random" },
  ]) {
    const strategy = { ...draft(), ...invalid };
    await a.call(path, 400, { strategy, expectedUpdatedAt: updatedAt }, "PUT");
    await a.call(path + "/preview", 400, { strategy });
  }
  assert.equal(calls.length, 0);
});
test("B1 preview ranks candidates, applies AND across dimensions, deduplicates and reserves attempts", async (t) => {
  const { get, preview, calls, a } = await setup(t);
  const before = await get();
  const basic = await preview();
  assert.deepEqual(candidates(basic), [101, 102, 103]);
  assert.equal(basic.targets.find((t) => t.nodeId === 24)?.reason, "duplicate");
  assert.equal(basic.targets.find((t) => t.nodeId === 4)?.reason, "defeated");
  const filter = await preview({
    difficulties: ["hard"],
    ranks: ["general"],
    lanes: ["top"],
  });
  assert.deepEqual(candidates(filter), [102]);
  assert.equal(filter.targets[0]?.lane, "top");
  assert.equal(filter.targets[0]?.wins, 3);
  assert.equal(
    (await preview({ difficulties: ["hard"], ranks: ["vanguard"] })).status,
    "no_target",
  );
  const fire = await preview({ order: "highest_campfire" });
  assert.deepEqual(candidates(fire), [106, 101, 102]);
  assert.equal(fire.targets[0]?.estimatedCampfire, 7);
  assert.deepEqual(
    candidates(await preview({ order: "closest_break", reserveCount: 3 })),
    [101],
  );
  assert.equal(
    (await preview({ reserveCount: 4, order: "lowest_power" })).status,
    "reserved",
  );
  assert.equal(calls.filter((x) => x === "club_gettargetteam").length, 0);
  assert.deepEqual(await get(), before);
  assert.deepEqual(
    await a.call("/game/battle-reports", 200, undefined, "GET"),
    { items: [] },
  );
});
test("B1 lineup groups and exact team power use only bounded read commands, fail closed on unknown data", async (t) => {
  const { preview, calls, state, a, path } = await setup(t);
  const strategy = draft({
    targetLineups: [
      [109, 117],
      [102, 117],
    ],
    order: "lowest_power",
  });
  const result = await preview(strategy);
  assert.deepEqual(candidates(result), [106, 105, 103]);
  assert.equal(result.targets[0]?.teamPower, "9007199254741087");
  assert.equal(calls.filter((x) => x === "club_gettargetteam").length, 5);
  assert.ok(
    calls.every((x) =>
      ["connect", "disconnect", "club_getinfo", "club_gettargetteam"].includes(
        x,
      ),
    ),
  );
  assert.deepEqual(candidates(await preview({ targetLineups: [[109, 117]] })), [
    103,
  ]);
  assert.equal((await preview({ targetLineups: [[107]] })).status, "no_target");
  state.team = (id) => (id === 105 ? team(199) : team(id));
  const wrong = await preview(strategy);
  assert.equal(wrong.status, "incomplete");
  assert.deepEqual(candidates(wrong), []);
  state.team = (id) => ({ targetId: id, team: { heroes: [102, 117] } });
  assert.equal((await preview(strategy)).status, "incomplete");
  state.team = () => ({ team: { heroes: [-1] } });
  await a.call(path + "/preview", 502, { strategy });
  state.info = () => ({
    siege: roster().siege,
    club: { oppoMap: { 2: { defenders: { 1: { roleId: 1 } } } } },
  });
  assert.equal((await preview()).status, "incomplete");
  state.info = () => ({ ...roster(), club: { ...roster().club, dan: 0 } });
  assert.equal(
    (await preview({ order: "highest_campfire" })).status,
    "incomplete",
  );
});
test("B1 preview outside estimated hours never connects and late team replies clear the plan", async (t) => {
  const { preview, calls, state } = await setup(t, "2026-12-15T09:59:59+08:00");
  assert.equal((await preview()).status, "outside_window");
  assert.equal(calls.length, 0);
  t.mock.timers.tick(1000);
  state.team = (id) => {
    t.mock.timers.tick(12 * 3600000);
    return team(id);
  };
  const stale = await preview({ order: "lowest_power" });
  assert.equal(stale.status, "stale");
  assert.equal(stale.remaining, null);
  assert.deepEqual(stale.targets, []);
  assert.equal(calls.filter((x) => x === "club_gettargetteam").length, 1);
});
test("camp preview with today's counter and last week's opponent returns stale", async (t) => {
  const { preview, calls, state } = await setup(t);
  state.info = () => {
    const r = roster();
    return { ...r, club: { ...r.club, phase: "261207" } };
  };
  const stale = await preview({ order: "lowest_power" });
  assert.equal(stale.status, "stale");
  assert.equal(stale.used, null);
  assert.deepEqual(stale.targets, []);
  assert.deepEqual(calls, ["connect", "club_getinfo", "disconnect"]);
});

test("camp task uses the same four saved filters and reserve as the preview", async (t) => {
  const { a, id, path, get, state, attacks, preview, calls } = await setup(t);
  state.info = () => {
    const r = roster();
    r.siege.attackMap[261215].attackCnt = state.used;
    for (const [node, entry] of Object.entries(r.club.oppoMap[2].defenders))
      entry.challengeCnt += state.attackedNodes.get(Number(node)) ?? 0;
    return r;
  };
  const strategy = draft({
    enabled: true,
    difficulties: ["hard"],
    ranks: ["commander"],
    lanes: ["bottom"],
    order: "lowest_power",
    reserveCount: 3,
    targetLineups: [[102, 117]],
  });
  await a.call(
    path,
    200,
    { strategy, expectedUpdatedAt: (await get()).updatedAt },
    "PUT",
  );
  const plan = await preview(strategy);
  assert.deepEqual(candidates(plan), [106]);
  assert.equal((await preview({ ...strategy, targetLineups: [[109, 117]] })).status, "no_target");
  assert.deepEqual(attacks, []);
  await a.saveSettings(
    "/roles/" + id + "/settings",
    { values: { "club.campAutoChallenge": true } },
  );
  await a.call("/tasks/" + id + "/run", 200, { modules: ["camp-challenge"] });
  await next();
  const runs = c.TaskRunListSchema.parse(
    await a.call("/tasks/runs", 200, undefined, "GET"),
  );
  assert.equal(runs.items[0]?.status, "succeeded");
  assert.deepEqual(attacks, candidates(plan));
  assert.equal(state.used, 7);
  assert.ok(!calls.includes("club_taskclaim"));
});

test("B1 persistent strategies are isolated by role and unavailable in trash", async (t) => {
  const { a, id, path, get, calls } = await setup(t);
  const prior = await get(),
    strategy = draft({ enabled: true, reserveCount: 8 });
  await a.call(
    path,
    200,
    { strategy, expectedUpdatedAt: prior.updatedAt },
    "PUT",
  );
  const other = c.RoleSummarySchema.parse(
    await a.call("/roles", 200, { name: "B", server: "2", rawToken: key() }),
  );
  const otherGet = async () =>
    c.CampStrategyRecordSchema.parse(
      await a.call(path.replace(id, other.id), 200, undefined, "GET"),
    );
  assert.deepEqual((await otherGet()).strategy, c.defaultCampStrategy());
  assert.equal(calls.length, 0);
  await a.call("/roles/" + id, 200, undefined, "DELETE");
  await a.call(path, 404, undefined, "GET");
  await a.call(path + "/preview", 404, { strategy });
  await a.call("/roles/" + id + "/restore", 200, {});
  assert.deepEqual((await get()).strategy, strategy);
});
test("B1 preview honors pause, zero attempts, missing count, estimated close and route limit", async (t) => {
  const { a, id, path, preview, state, calls } = await setup(t);
  const settings = "/roles/" + id + "/settings";
  await a.saveSettings(
    settings,
    { pausedUntil: new Date(Date.now() + 60000).toISOString() },
  );
  await a.call(path + "/preview", 409, { strategy: draft() });
  assert.equal(calls.length, 0);
  await a.saveSettings(settings, { pausedUntil: null });
  state.info = () => ({
    ...roster(),
    siege: { attackMap: { 261215: { attackCnt: 10 } } },
  });
  const out = await preview({ order: "lowest_power" });
  assert.equal(out.status, "exhausted");
  assert.equal(out.remaining, 0);
  state.info = () => ({
    ...roster(),
    siege: { attackMap: { 261214: { attackCnt: 0 } } },
  });
  assert.equal((await preview()).status, "stale");
  state.info = () => ({ club: roster().club });
  assert.equal((await preview()).status, "incomplete");
  state.info = () => ({
    ...roster(),
    club: { oppoMap: { 2: { defenders: { 31: defender(9) } } } },
  });
  assert.equal((await preview({ order: "lowest_power" })).status, "incomplete");
  for (let i = 0; i < 7; i++) await preview();
  await a.call(path + "/preview", 429, { strategy: draft() });
  assert.ok(!calls.includes("club_gettargetteam"));
});

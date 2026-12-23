import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as next } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { createStubProtocolAdapter } from "@xyzw/shared";
import * as c from "@xyzw/contracts";
import { commands, type CommandName } from "@xyzw/protocol";
import { account, env, fixture, key } from "../../test/client.js";
import { pushCsv } from "./pushLogs.js";

const mapping = { enabled: true, main: 1, huatuo: 2, dongzhuo: 3, weiweiyu: 4 };
const slots = (active: number) => ({
  presetTeamInfo: {
    useTeamId: active,
    presetTeamInfo: {
      1: { unlocked: true, teamInfo: { 0: 101 } },
      2: { unlocked: true, teamInfo: { 0: 102 } },
      3: { locked: false, teamInfo: { 0: 103 } },
      4: { unlocked: 1, teamInfo: { 0: 104 } },
      5: { locked: true, teamInfo: { 0: 105 } },
      6: { unlocked: true, teamInfo: {} },
    },
  },
});
async function setup(t: TestContext) {
  const sent: string[] = [],
    changes: number[] = [],
    fought: number[] = [];
  const state = {
    active: 1,
    level: 290,
    boss: "华佗" as string | undefined,
    ignore: false,
    version: 0,
    calc: 0,
    teams: slots,
    afterCalc: () => {},
    win: false,
    advanceOnWin: true,
  };
  const client = fixture(t, undefined, {
    env: { ...env(), TASK_CRON_ENABLED: "false" },
    adapter: {
      ...createStubProtocolAdapter(),
      getStatus: () => "disconnected",
      async connect() {
        sent.push("connect");
      },
      async disconnect() {
        sent.push("disconnect");
      },
      async sendCommand(_, { command, payload }) {
        sent.push(command);
        commands[command as CommandName].payload.parse(payload ?? {});
        let data: unknown;
        switch (command) {
          case "role_getroleinfo":
            data = { role: { levelId: state.level, bossName: state.boss } };
            break;
          case "presetteam_getinfo":
            data = state.teams(state.active);
            break;
          case "presetteam_saveteam":
            changes.push(Number(payload?.teamId));
            if (!state.ignore) state.active = Number(payload?.teamId);
            data = {};
            break;
          case "fight_startlevel":
            data = { battleData: { version: ++state.version } };
            break;
          case "fight_calcleveltime":
            state.calc++;
            state.afterCalc();
            data = {
              currLevel: state.level,
              bossName: state.boss,
              battleTime: 1,
            };
            break;
          case "fight_level":
            assert.equal(payload?.battleVersion, state.version);
            fought.push(state.active);
            data = { success: state.win };
            if (state.win) {
              if (state.advanceOnWin) {
                state.level++;
                state.boss = "关羽";
              }
              state.win = false;
            }
            break;
          default:
            throw Error("unexpected command");
        }
        return { ok: true, command, data };
      },
    },
  });
  const a = await client();
  await a.call("register", 200, account());
  const create = async (name: string) =>
    c.RoleSummarySchema.parse(
      await a.call("/roles", 200, { name, server: "S1", rawToken: key() }),
    ).id;
  const id = await create("A"),
    base = `/game/roles/${id}`,
    path = base + "/push/lineups";
  const get = async () =>
    c.PushLineupRecordSchema.parse(await a.call(path, 200, undefined, "GET"));
  const save = async (lineups: c.PushLineups = mapping) =>
    c.PushLineupRecordSchema.parse(
      await a.call(
        path,
        200,
        { lineups, expectedUpdatedAt: (await get()).updatedAt },
        "PUT",
      ),
    );
  const preview = async (lineups: c.PushLineups = mapping) =>
    c.PushLineupPreviewSchema.parse(
      await a.call(path + "/preview", 200, { lineups }),
    );
  const action = async (actionId: string) =>
    c.ActionResponseSchema.parse(
      await a.call(base + "/actions", 200, { actionId }),
    );
  const start = async () => {
    const run = await action("push.start");
    await next();
    return run.runId!;
  };
  const status = async () =>
    c.PushStatusSchema.parse(
      await a.call(base + "/push/status", 200, undefined, "GET"),
    );
  const logs = async (query = "") =>
    c.PushLogsSchema.parse(
      await a.call(base + "/push/logs" + query, 200, undefined, "GET"),
    );
  return {
    a,
    client,
    create,
    id,
    base,
    path,
    get,
    save,
    preview,
    action,
    start,
    status,
    logs,
    sent,
    changes,
    fought,
    state,
  };
}

async function waitUntilFinished(
  status: Awaited<ReturnType<typeof setup>>["status"],
) {
  for (let i = 0; i < 65; i++) {
    const snapshot = await status();
    if (snapshot.run?.finishedAt) return snapshot;
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error("Expected a terminal push run");
}

test("B2 role scoped versioning, CSRF, strict bodies, no game calls on save or logs", async (t) => {
  const { a, client, path, base, get, save, logs, sent, create, id } =
    await setup(t);
  const original = await get();
  assert.deepEqual(original.lineups, c.defaultPushLineups());
  const b = await client();
  await b.call(path, 401, undefined, "GET");
  await b.call("register", 200, {
    ...account(),
    username: "Other",
    email: "other@example.org",
  });
  const body = { lineups: mapping, expectedUpdatedAt: original.updatedAt };
  await b.call(path, 404, undefined, "GET");
  await b.call(path, 404, body, "PUT");
  await b.call(path + "/preview", 404, { lineups: mapping });
  await b.call(base + "/push/logs", 404, undefined, "GET");
  for (const method of ["PUT", "POST"] as const) {
    const res = await a.app.inject({
      url: "/api/v1" + path + (method === "POST" ? "/preview" : ""),
      method,
      cookies: a.cookies,
      payload: method === "POST" ? { lineups: mapping } : body,
    });
    assert.equal(res.statusCode, 403);
  }
  for (const lineups of [
    { ...mapping, main: 0 },
    { ...mapping, huatuo: 7 },
    { ...mapping, dongzhuo: "3" },
    { ...mapping, torch: true },
    { ...c.defaultPushLineups(), enabled: true },
  ])
    await a.call(path, 400, { ...body, lineups }, "PUT");
  await a.call(path, 400, { lineups: mapping }, "PUT");
  await a.call(path + "/preview", 400, { lineups: mapping, execute: true });
  const saved = await save();
  assert.ok(saved.updatedAt > original.updatedAt);
  const error = c.ApiErrorBodySchema.shape.error.parse(
    await a.call(
      path,
      409,
      { ...body, lineups: c.defaultPushLineups() },
      "PUT",
    ),
  );
  assert.deepEqual(error.details, [saved]);
  assert.deepEqual(await get(), saved);
  const second = await create("B");
  assert.deepEqual(
    c.PushLineupRecordSchema.parse(
      await a.call(path.replace(id, second), 200, undefined, "GET"),
    ).lineups,
    c.defaultPushLineups(),
  );
  assert.deepEqual(await logs(), {
    roleId: id,
    runId: null,
    items: [],
    csv: null,
    truncated: false,
  });
  assert.equal(sent.length, 0);
  const spec = await a.app.inject("/api/v1/openapi.json");
  assert.equal(spec.statusCode, 200);
  const paths = spec.json().paths,
    prefix = "/api/v1/game/roles/{roleId}/push/";
  assert.ok(
    paths[prefix + "lineups"].get &&
      paths[prefix + "lineups"].put &&
      paths[prefix + "lineups/preview"].post &&
      paths[prefix + "logs"].get,
  );
  await a.call("/roles/" + id, 200, undefined, "DELETE");
  await a.call(path, 404, undefined, "GET");
  await a.call(base + "/push/logs", 404, undefined, "GET");
});
test("B2 manual preview resolves four slot mappings without starting, saving or changing a team", async (t) => {
  const { preview, state, sent, get, changes, fought } = await setup(t);
  const before = await get();
  for (const [name, slot] of [
    ["华佗", 2],
    ["董卓", 3],
    ["畏尾鱼", 4],
    ["关羽", 1],
    ["机甲·华佗", 1],
  ] as const) {
    state.boss = name;
    const data = await preview({ ...mapping, enabled: false });
    assert.equal(data.target, slot);
    assert.equal(data.status, slot === 1 ? "keep" : "switch");
    assert.equal(data.active, 1);
    assert.equal(data.returnTo, 1);
    assert.equal(data.slots.length, 6);
  }
  state.boss = undefined;
  assert.equal((await preview()).status, "unknown_stage");
  assert.equal(
    (await preview({ ...c.defaultPushLineups(), main: 2 })).target,
    2,
  );
  state.boss = "董卓";
  for (const dongzhuo of [5, 6])
    assert.equal(
      (await preview({ ...mapping, dongzhuo })).status,
      "unavailable",
    );
  assert.equal(
    (await preview({ ...mapping, main: null, dongzhuo: null })).target,
    1,
  );
  assert.deepEqual(await get(), before);
  assert.deepEqual(changes, []);
  assert.deepEqual(fought, []);
  assert.ok(
    sent.every((v) =>
      [
        "connect",
        "disconnect",
        "role_getroleinfo",
        "presetteam_getinfo",
      ].includes(v),
    ),
  );
});
test("B2 boss fight refreshes battle version and ETA, restores main team, logs reflect actual result and exact CSV selection", async (t) => {
  const {
    save,
    start,
    status,
    logs,
    state,
    changes,
    fought,
    sent,
    a,
    base,
    id,
    create,
  } = await setup(t);
  await save();
  state.win = true;
  const run = await start();
  assert.equal((await status()).running, true);
  assert.equal(state.calc, 2);
  assert.deepEqual(changes, [2]);
  const summary = await waitUntilFinished(status);
  assert.equal(summary.run?.status, "failed");
  assert.equal(summary.level, 291);
  assert.deepEqual(changes, [2, 1]);
  assert.deepEqual(fought, [2, 1]);
  assert.equal(state.active, 1);
  const n = sent.length;
  const results = await logs("?category=result&includeCsv=true&order=asc");
  assert.equal(results.runId, run);
  assert.deepEqual(
    results.items.map((row) => row.stage),
    [290, 291],
  );
  assert.equal(results.csv, pushCsv(results.items));
  assert.equal((await logs("?keyword=290&category=result")).items.length, 1);
  assert.equal((await logs("?category=connection")).items.length, 1);
  assert.ok((await logs("?category=lineup")).items.length >= 4);
  assert.ok((await logs()).items.every((x) => x.category !== "detail"));
  assert.ok(
    (await logs("?detail=true")).items.some((x) => x.category === "detail"),
  );
  assert.deepEqual(
    (await logs("?category=result")).items,
    results.items.slice().reverse(),
  );
  assert.equal(sent.length, n);
  const roleB = await create("Other");
  await a.call(
    base.replace(id, roleB) + "/push/logs?runId=" + run,
    404,
    undefined,
    "GET",
  );
  await a.call(
    base + "/push/logs?runId=" + randomUUID(),
    404,
    undefined,
    "GET",
  );
  for (const query of [
    "category=invalid",
    "detail=1",
    "keyword=" + "x".repeat(101),
    "extra=bad",
  ])
    await a.call(base + "/push/logs?" + query, 400, undefined, "GET");
});

test("B2 no fallback on unknown opponent, locked slots, ignored switches, changed team or changed stage", async (t) => {
  const { save, start, state, status, changes, fought, logs } = await setup(t);
  await save();
  const failed = async (pattern: RegExp) => {
    await start();
    const latest = await status();
    assert.equal(latest.run?.status, "failed");
    assert.match(latest.run?.summary ?? "", pattern);
    assert.equal(fought.length, 0);
  };
  state.boss = undefined;
  await failed(/无法核实/);
  state.boss = "华佗";
  await save({ ...mapping, huatuo: 5 });
  await failed(/不可用/);
  assert.equal(changes.length, 0);
  await save();
  state.ignore = true;
  await failed(/不一致/);
  assert.deepEqual(changes, [2]);
  state.ignore = false;
  state.teams = (active) => {
    const snapshot = slots(active);
    if (active === 2)
      snapshot.presetTeamInfo.presetTeamInfo[2].teamInfo[0] = 110;
    return snapshot;
  };
  await failed(/不一致/);
  assert.deepEqual(changes, [2, 2]);
  state.active = 1;
  state.teams = slots;
  state.afterCalc = () => {
    if (state.active === 2) state.boss = "董卓";
  };
  await failed(/关卡或对手变化/);
  assert.deepEqual(changes, [2, 2, 2]);
  assert.ok(
    (await logs("?category=lineup")).items.some((x) => x.level === "error"),
  );
});
test("B2 manual stop after switching never challenges or restores in the background", async (t) => {
  const { save, start, action, status, changes, fought, a, path } =
    await setup(t);
  await save();
  await start();
  assert.deepEqual(changes, [2]);
  await a.call(path + "/preview", 409, { lineups: mapping });
  await action("push.stop");
  await next();
  assert.equal((await status()).run?.status, "cancelled");
  assert.deepEqual(changes, [2]);
  assert.deepEqual(fought, []);
});
test("B2 changes to strategy and live level during wait stop further writes", async (t) => {
  const { save, start, status, state, changes, fought } = await setup(t);
  await save();
  await start();
  await save({ ...mapping, huatuo: 3 });
  await waitUntilFinished(status);
  assert.match((await status()).run?.summary ?? "", /配置已变化/);
  assert.deepEqual(changes, [2]);
  assert.deepEqual(fought, []);
  state.active = 1;
  await start();
  state.level++;
  await waitUntilFinished(status);
  assert.match((await status()).run?.summary ?? "", /等待期间/);
  assert.deepEqual(changes, [2, 3]);
  assert.deepEqual(fought, []);
});
test("default push rechecks the stage before a fight and never repeats an unconfirmed win", async (t) => {
  const { start, status, state, fought, changes, logs } = await setup(t);
  await start();
  state.level++;
  const changed = await waitUntilFinished(status);
  assert.match(changed.run?.summary ?? "", /等待期间关卡变化/);
  assert.deepEqual(fought, []);

  state.win = true;
  state.advanceOnWin = false;
  await start();
  const unconfirmed = await waitUntilFinished(status);
  assert.match(unconfirmed.run?.summary ?? "", /挑战后关卡进度未确认/);
  assert.equal(unconfirmed.level, state.level);
  assert.deepEqual(fought, [1]);
  assert.deepEqual(changes, []);
  assert.ok(!(await logs()).items.some((entry) => entry.message.startsWith("通过")));
});
test("B2 a loss restores the initial slot when main is null, with no second fight", async (t) => {
  const { save, start, status, state, changes, fought } = await setup(t);
  state.active = 3;
  await save({ ...mapping, main: null });
  await start();
  await waitUntilFinished(status);
  assert.equal((await status()).run?.summary, "第 290 关挑战未通过");
  assert.deepEqual(changes, [2, 3]);
  assert.deepEqual(fought, [2]);
});
test("B2 preview honors pauses, request limits and invalid game responses without any game writes", async (t) => {
  const { a, id, path, state, sent, changes, fought } = await setup(t);
  const settings = "/roles/" + id + "/settings";
  await a.saveSettings(
    settings,
    { pausedUntil: new Date(Date.now() + 120000).toISOString() },
  );
  const check = (status: number) =>
    a.call(path + "/preview", status, { lineups: mapping });
  await check(409);
  assert.equal(sent.length, 0);
  await a.saveSettings(settings, { pausedUntil: null });
  state.active = 9;
  await check(502);
  state.active = 1;
  for (let i = 0; i < 10; i++) await check(200);
  await check(429);
  assert.deepEqual([changes, fought], [[], []]);
});
test("B2 CSV escapes delimiters, quotes, newlines and formula-like cells and preserves zero", () => {
  const row = {
    id: randomUUID(),
    runId: randomUUID(),
    createdAt: new Date().toISOString(),
    level: "info" as const,
    category: "progress" as const,
    stage: 0,
  };
  const csv = pushCsv(
    ["=2+2", "  @value", "+value", "-value", "\tvalue", 'a,"b"\nc'].map(
      (message) => ({ ...row, message }),
    ),
  );
  assert.ok(csv.startsWith('\uFEFF"序号"'));
  for (const text of ["=2+2", "  @value", "+value", "-value", "\tvalue"])
    assert.ok(csv.includes(`"'${text}","0"`));
  assert.ok(csv.endsWith('"a,""b""\nc","0"\r\n'));
});

test("B2 a failed main restoration stops a winning run without replaying the switch or starting the next stage", async (t) => {
  const { save, start, status, state, changes, fought, logs } = await setup(t);
  await save();
  state.win = true;
  await start();
  state.ignore = true;
  const end = await waitUntilFinished(status);
  assert.equal(end.run?.status, "failed");
  assert.match(end.run?.summary ?? "", /不一致/);
  assert.deepEqual(changes, [2, 1]);
  assert.deepEqual(fought, [2]);
  assert.equal(state.active, 2);
  assert.equal(state.calc, 2);
  assert.equal((await logs("?category=result")).items.length, 1);
});
test("B2 a different unrecognized opponent at the same level aborts a pending challenge", async (t) => {
  const { save, start, status, state, changes, fought } = await setup(t);
  await save();
  await start();
  state.boss = "未知";
  const end = await waitUntilFinished(status);
  assert.match(end.run?.summary ?? "", /等待期间/);
  assert.deepEqual(changes, [2]);
  assert.deepEqual(fought, []);
});

test("B2 a changed return lineup during the wait blocks the fight and any blind restoration", async (t) => {
  const { save, start, status, state, changes, fought } = await setup(t);
  await save();
  await start();
  state.teams = (active) => {
    const data = slots(active);
    data.presetTeamInfo.presetTeamInfo[1].teamInfo[0] = 113;
    return data;
  };
  const end = await waitUntilFinished(status);
  assert.match(end.run?.summary ?? "", /阵容已变化/);
  assert.deepEqual(changes, [2]);
  assert.deepEqual(fought, []);
});

test("B2 logs reject rows without a run or with a different run ID", () => {
  const roleId = randomUUID(),
    runId = randomUUID();
  const item = {
    id: randomUUID(),
    runId,
    level: "info",
    createdAt: new Date().toISOString(),
    category: "lineup",
    stage: 0,
    message: "切换至卡槽 2",
  };
  const response = {
    roleId,
    runId,
    items: [item],
    csv: null,
    truncated: false,
  };
  assert.ok(c.PushLogsSchema.safeParse(response).success);
  for (const patch of [
    { runId: null },
    { runId: randomUUID() },
    { runId: null, items: [], truncated: true },
  ])
    assert.equal(
      c.PushLogsSchema.safeParse({ ...response, ...patch }).success,
      false,
    );
  assert.ok(
    c.PushLogsSchema.safeParse({ ...response, runId: null, items: [] }).success,
  );
});

test("B2 log search and CSV agree with the visible category names and Shanghai times", async (t) => {
  const { save, start, action, logs, sent } = await setup(t);
  await save();
  await start();
  await action("push.stop");
  const before = sent.length;
  const all = await logs("?detail=true");
  for (const [category, label] of [
    ["progress", "推图进度"],
    ["connection", "连接事件"],
    ["lineup", "阵容切换"],
    ["detail", "协议明细"],
  ] as const) {
    const expected = all.items.filter((r) => r.category === category);
    assert.ok(expected.length);
    const subset = await logs(
      "?includeCsv=true&detail=true&keyword=" + encodeURIComponent(label),
    );
    assert.deepEqual(subset.items, expected);
    assert.ok(subset.csv?.includes(`"${label}"`));
  }
  const first = all.items[0]!;
  for (const keyword of [
    first.createdAt,
    new Date(first.createdAt).toLocaleString("zh-CN", {
      timeZone: "Asia/Shanghai",
      hour12: false,
    }),
  ]) {
    assert.ok(
      (
        await logs("?detail=true&keyword=" + encodeURIComponent(keyword))
      ).items.some((row) => row.id === first.id),
    );
  }
  assert.deepEqual(
    (await logs("?detail=true&keyword=" + encodeURIComponent("详细日志")))
      .items,
    all.items.filter((row) => row.category === "detail"),
  );
  assert.equal(sent.length, before);
});

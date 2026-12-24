import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import * as c from "@xyzw/contracts";
import { createStubProtocolAdapter } from "@xyzw/shared";
import { account, fixture, key } from "../../test/client.js";
import { operationState, operationTables } from "../../test/gameOperations.js";
import { openDatabase } from "../../db/client.js";
import { reports } from "../../db/schema/game.js";

async function until<T>(read: () => Promise<T>, done: (item: T) => boolean) {
  for (let i = 0; i < 100; i++) {
    const item = await read();
    if (done(item)) return item;
    await delay(25);
  }
  throw new Error("workflow did not finish");
}

test("role series send each battle once, drain the current round on stop and reject unrelated roles", async (t) => {
  let fights = 0;
  let wait: Promise<void> | undefined;
  const client = fixture(t, undefined, {
    adapter: {
      ...createStubProtocolAdapter(),
      getStatus: () => "disconnected",
      async sendCommand(_, { command, payload }) {
        let data: unknown;
        if (command === "role_getroleinfo") data = { role: { roleId: 1 } };
        else if (command === "fight_startlevel") data = { battleVersion: 44 };
        else if (command === "fight_startpvp") {
          fights++;
          if (wait) await wait;
          data = {
            oppositeId: payload?.targetId,
            battleData: { result: { round: 2, isWin: fights % 2 === 1 } },
          };
        } else throw new Error(command);
        return { ok: true, command, data };
      },
    },
  });
  const a = await client(),
    b = await client(),
    guest = await client();
  await a.call("register", 200, account());
  await b.call("register", 200, {
    ...account(),
    username: "Second",
    email: "second@example.org",
  });
  const role = c.RoleSummarySchema.parse(
    await a.call("/roles", 200, { name: "One", server: "1", rawToken: key() }),
  );
  const base = "/game/roles/" + role.id + "/duel-series";
  const input = {
    requestId: randomUUID(),
    selection: { source: "player", targetId: 2, count: 2 },
  };
  const path = base + "/" + input.requestId;
  await guest.call(base, 401, input);
  await b.call(base, 404, input);
  assert.equal(
    (
      await a.app.inject({
        url: "/api/v1" + base,
        method: "POST",
        cookies: a.cookies,
        payload: input,
      })
    ).statusCode,
    403,
  );
  await a.call(base, 400, {
    ...input,
    selection: { ...input.selection, count: 501 },
  });
  await a.call(base, 200, input);
  await a.call(base, 200, input);
  await a.call(base, 409, {
    ...input,
    selection: { ...input.selection, count: 3 },
  });
  const completed = await until(
    async () =>
      c.DuelSeriesSchema.parse(await a.call(path, 200, undefined, "GET")),
    (s) => s.status !== "running",
  );
  assert.equal(completed.status, "completed");
  assert.deepEqual(
    completed.rounds.map((r) => r.outcome),
    ["win", "loss"],
  );
  assert.equal(new Set(completed.rounds.map((r) => r.reportId)).size, 2);
  await b.call(path, 404, undefined, "GET");
  let release!: () => void;
  wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const next = { ...input, requestId: randomUUID() };
  const nextPath = base + "/" + next.requestId;
  await a.call(base, 200, next);
  await until(
    async () => fights,
    (n) => n === 3,
  );
  await a.call(nextPath + "/stop", 200);
  release();
  const stopped = await until(
    async () =>
      c.DuelSeriesSchema.parse(await a.call(nextPath, 200, undefined, "GET")),
    (s) => s.status === "stopped",
  );
  assert.equal(stopped.rounds.length, 1);
  assert.equal(fights, 3);
});

test("one full lineup confirmation restores a collected legacy slot and is scoped and replayable", async (t) => {
  let active = 1,
    hero = 101;
  const writes: string[] = [];
  const client = fixture(t, undefined, {
    adapter: {
      ...createStubProtocolAdapter(),
      getStatus: () => "disconnected",
      async sendCommand(_, { command, payload }) {
        let data: unknown = {};
        if (command === "presetteam_getinfo")
          data = {
            presetTeamInfo: {
              useTeamId: active,
              presetTeamInfo: {
                1: { teamInfo: { 0: { id: 102 } } },
                2: { teamInfo: { 0: { id: hero } } },
              },
            },
          };
        else if (command === "role_getroleinfo")
          data = { role: { heroes: { 101: {}, 102: {} } } };
        else if (command === "presetteam_saveteam") {
          writes.push(command);
          active = Number(payload?.teamId);
        } else if (command === "hero_gointobattle") {
          writes.push(command);
          hero = Number(payload?.heroId);
        } else throw new Error(command);
        return { ok: true, command, data };
      },
    },
  });
  const a = await client(),
    b = await client(),
    guest = await client();
  await a.call("register", 200, account());
  await b.call("register", 200, {
    ...account(),
    username: "Another",
    email: "another@example.org",
  });
  const role = c.RoleSummarySchema.parse(
    await a.call("/roles", 200, { name: "One", server: "1", rawToken: key() }),
  );
  const base = "/game/roles/" + role.id + "/lineups";
  const saved = c.CloudLineupSchema.parse(
    await a.call(base, 200, { teamId: 2, name: "旧阵容", scenario: "推图" }),
  );
  const path = base + "/" + saved.id + "/restore";
  hero = 102;
  const pbody = { expectedUpdatedAt: saved.updatedAt };
  await guest.call(path + "/preview", 401, pbody);
  await b.call(path + "/preview", 404, pbody);
  await a.call(path + "/preview", 400, {});
  const preview = c.FullLineupPreviewSchema.parse(
    await a.call(path + "/preview", 200, pbody),
  );
  assert.deepEqual(writes, []);
  const input = {
    requestId: randomUUID(),
    previewHash: preview.previewHash,
    updatedAt: preview.updatedAt,
  };
  assert.equal(
    (
      await a.app.inject({
        url: "/api/v1" + path,
        cookies: a.cookies,
        method: "POST",
        payload: input,
      })
    ).statusCode,
    403,
  );
  await a.call(path, 200, input);
  const receipt = base + "/restores/" + input.requestId;
  const result = await until(
    async () =>
      c.FullLineupReceiptSchema.parse(
        await a.call(receipt, 200, undefined, "GET"),
      ),
    (r) => r.status !== "running",
  );
  assert.equal(result.status, "applied", result.message ?? "");
  assert.deepEqual(writes, ["presetteam_saveteam", "hero_gointobattle"]);
  assert.deepEqual(await a.call(path, 200, input), result);
  await a.call(path, 409, { ...input, requestId: randomUUID() });
  await a.call(path, 409, { ...input, previewHash: "f".repeat(64) });
  assert.deepEqual(
    result.stages.map((s) => [s.stage, s.writes]),
    [
      ["team", 1],
      ["battle", 1],
    ],
  );
  await b.call(receipt, 404, undefined, "GET");
});

test("full restoration verifies live growth, technology, crystals and skill swaps with one confirmation", async (t) => {
  const { role } = operationState();
  const tables = operationTables();
  const writes: string[] = [];
  const client = fixture(t, undefined, {
    dailyConfigTransport: async (request) => {
      const table = request.url.pathname
        .split("/")
        .at(-1)
        ?.replace(".json", "");
      if (table !== "level" && table !== "config" && table !== "config_ap")
        throw new Error("unexpected game table");
      return {
        status: 200,
        headers: {},
        body: Buffer.from(JSON.stringify(tables[table])),
      };
    },
    adapter: {
      ...createStubProtocolAdapter(),
      getStatus: () => "disconnected",
      async sendCommand(_, { command }) {
        let data: unknown = { success: true };
        if (command === "presetteam_getinfo")
          data = {
            presetTeamInfo: {
              useTeamId: 1,
              presetTeamInfo: {
                1: { teamInfo: { 0: { heroId: 101, pearlId: 11 } } },
              },
            },
          };
        else if (command === "role_getroleinfo")
          data = {
            role: {
              ...structuredClone(role),
              serverId: 1028,
              artifactBooks: { 81: { artifactId: 61 } },
            },
          };
        else if (command === "system_getdatabundlever")
          data = { dataBundleVer: "test_operations" };
        else {
          writes.push(command);
          if (command === "hero_batchsetlevel") {
            role.heroes[101].level = 80;
            role.gold -= 85;
          } else if (command === "legion_research") {
            role.legionResearch[101] = 3;
            role.gold -= 30000;
            role.items[1014].quantity -= 72;
          } else if (command === "trump_change")
            Object.assign(role.heroes[101], {
              trumpId: 17,
              trumpId2: 73,
              curTrump: 1,
            });
          else if (command === "pearl_exchangeskill") {
            role.pearlMap[11].skillId = 9;
            role.pearlMap[12].skillId = 14;
          } else throw new Error(command);
        }
        return { ok: true, command, data };
      },
    },
  });
  const a = await client();
  await a.call("register", 200, account());
  const player = c.RoleSummarySchema.parse(
    await a.call("/roles", 200, {
      name: "测试",
      server: "1001",
      rawToken: key(),
    }),
  );
  const base = "/game/roles/" + player.id + "/lineups";
  role.legionResearch[101] = 3;
  const saved = c.CloudLineupSchema.parse(
    await a.call(base, 200, { teamId: 1, name: "阵容", scenario: "推图" }),
  );
  assert.deepEqual(saved.snapshot?.heroes[0]?.growth, { level: 80, order: 0 });
  role.heroes[101].level = 75;
  role.legionResearch[101] = 1;
  Object.assign(role.heroes[101], { trumpId: 73, trumpId2: 17, curTrump: 2 });
  role.pearlMap[11].skillId = 14;
  role.pearlMap[12].skillId = 9;
  const path = base + "/" + saved.id + "/restore";
  const prepare = async () =>
    c.FullLineupPreviewSchema.parse(
      await a.call(path + "/preview", 200, {
        expectedUpdatedAt: saved.updatedAt,
      }),
    );
  const run = async (preview: c.FullLineupPreview) => {
    const requestId = randomUUID();
    await a.call(path, 200, {
      requestId,
      previewHash: preview.previewHash,
      updatedAt: saved.updatedAt,
    });
    return until(
      async () =>
        c.FullLineupReceiptSchema.parse(
          await a.call(base + "/restores/" + requestId, 200, undefined, "GET"),
        ),
      (r) => r.status !== "running",
    );
  };
  const stale = await prepare();
  role.heroes[101].level = 77;
  assert.equal((await run(stale)).status, "rejected");
  assert.deepEqual(writes, []);
  role.heroes[101].level = 75;
  const result = await run(await prepare());
  assert.equal(result.status, "applied", JSON.stringify(result));
  assert.deepEqual(writes, [
    "legion_research",
    "hero_batchsetlevel",
    "trump_change",
    "pearl_exchangeskill",
  ]);
  assert.ok(result.stages.every((s) => s.status === "verified"));
  role.heroes[101].level = 75;
  role.gold = 0;
  const blocked = await run(await prepare());
  assert.ok(["interrupted", "rejected"].includes(blocked.status));
  assert.equal(writes.length, 4);
});

test("peach sparring verifies the stored opponent roster before sending battles", async (t) => {
  const db = openDatabase(":memory:");
  const battles: number[] = [];
  const client = fixture(t, undefined, {
    db,
    adapter: {
      ...createStubProtocolAdapter(),
      getStatus: () => "disconnected",
      async sendCommand(_, { command, payload }) {
        let data: unknown;
        if (command === "role_getroleinfo") data = { role: { roleId: 1 } };
        else if (command === "fight_startlevel") data = { battleVersion: 1 };
        else if (command === "fight_startpvp") {
          battles.push(Number(payload?.targetId));
          data = {
            oppositeId: payload?.targetId,
            battleData: { result: { isWin: true } },
          };
        } else throw new Error(command);
        return { ok: true, command, data };
      },
    },
  });
  const a = await client();
  await a.call("register", 200, account());
  const player = c.RoleSummarySchema.parse(
    await a.call("/roles", 200, { name: "测试", server: "1", rawToken: key() }),
  );
  const club = (id: string, ids: string[]) => ({
    id,
    name: "俱乐部",
    memberCount: ids.length,
    kills: 0,
    members: ids.map((id) => ({ id, name: "成员", kills: 0 })),
  });
  const report = c.WarReportSchema.parse({
    id: randomUUID(),
    roleId: player.id,
    mode: "peach",
    kind: "standings",
    date: "2026-12-20",
    updatedAt: new Date().toISOString(),
    own: club("12", ["1"]),
    opponent: club("34", ["2", "3"]),
  });
  db.insert(reports)
    .values({
      report,
      id: report.id,
      roleId: player.id,
      mode: "peach",
      foughtAt: report.updatedAt,
    })
    .run();
  const path = "/game/roles/" + player.id + "/duel-series";
  const run = async (targetIds: number[]) => {
    const requestId = randomUUID();
    await a.call(path, 200, {
      requestId,
      selection: {
        source: "peach",
        date: report.date,
        opponentClubId: "34",
        reportId: report.id,
        targetIds,
      },
    });
    return until(
      async () =>
        c.DuelSeriesSchema.parse(
          await a.call(path + "/" + requestId, 200, undefined, "GET"),
        ),
      (s) => s.status !== "running",
    );
  };
  assert.equal((await run([2, 4])).status, "interrupted");
  assert.deepEqual(battles, []);
  assert.equal((await run([2, 3])).status, "completed");
  assert.deepEqual(battles, [2, 3]);
});

test("full lineup unloads current toy with weaponId=0 before equipping target and runs toy before battle", async (t) => {
  let active = 1;
  let hero = 101;
  let lordWeaponId = 8;
  const writes: Array<[string, Record<string, unknown> | undefined]> = [];
  const client = fixture(t, undefined, {
    adapter: {
      ...createStubProtocolAdapter(),
      getStatus: () => "disconnected",
      async sendCommand(_, { command, payload }) {
        let data: unknown = { success: true };
        if (command === "presetteam_getinfo") {
          data = {
            presetTeamInfo: {
              useTeamId: active,
              presetTeamInfo: {
                1: { teamInfo: { 0: { id: 102 } }, weapon: { weaponId: 8 } },
                2: {
                  teamInfo: { 0: { id: hero } },
                  weapon: { weaponId: lordWeaponId },
                },
              },
            },
          };
        } else if (command === "role_getroleinfo") {
          data = {
            role: {
              heroes: { 101: {}, 102: {} },
              lordWeaponId,
              lordWeapon: { 8: { weaponId: 8 }, 9: { weaponId: 9 } },
            },
          };
        } else if (command === "presetteam_saveteam") {
          writes.push([command, payload]);
          active = Number(payload?.teamId);
        } else if (command === "lordweapon_changedefaultweapon") {
          writes.push([command, payload]);
          lordWeaponId = Number(payload?.weaponId);
        } else if (command === "hero_gointobattle") {
          writes.push([command, payload]);
          hero = Number(payload?.heroId);
        } else {
          throw new Error(command);
        }
        return { ok: true, command, data };
      },
    },
  });
  const a = await client();
  await a.call("register", 200, account());
  const role = c.RoleSummarySchema.parse(
    await a.call("/roles", 200, { name: "ToyOrder", server: "1", rawToken: key() }),
  );
  const base = "/game/roles/" + role.id + "/lineups";
  lordWeaponId = 9;
  const saved = c.CloudLineupSchema.parse(
    await a.call(base, 200, { teamId: 2, name: "玩具顺序", scenario: "推图" }),
  );
  lordWeaponId = 8;
  hero = 102;
  const path = base + "/" + saved.id + "/restore";
  const preview = c.FullLineupPreviewSchema.parse(
    await a.call(path + "/preview", 200, { expectedUpdatedAt: saved.updatedAt }),
  );
  assert.deepEqual(
    preview.stages.map((s) => s.stage),
    ["team", "toy", "battle"],
  );
  const requestId = randomUUID();
  await a.call(path, 200, {
    requestId,
    previewHash: preview.previewHash,
    updatedAt: preview.updatedAt,
  });
  const result = await until(
    async () =>
      c.FullLineupReceiptSchema.parse(
        await a.call(base + "/restores/" + requestId, 200, undefined, "GET"),
      ),
    (r) => r.status !== "running",
  );
  assert.equal(result.status, "applied", result.message ?? "");
  assert.deepEqual(writes, [
    ["presetteam_saveteam", { teamId: 2 }],
    ["lordweapon_changedefaultweapon", { weaponId: 0 }],
    ["lordweapon_changedefaultweapon", { weaponId: 9 }],
    ["hero_gointobattle", { heroId: 101, slot: 0 }],
  ]);
});

import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { randomUUID } from "node:crypto";
import * as c from "@xyzw/contracts";
import { commands, type CommandName } from "@xyzw/protocol";
import {
  createStubProtocolAdapter,
  type GameProtocolAdapter,
} from "@xyzw/shared";
import { fixture, account, env, key } from "../../test/client.js";

async function setup(t: TestContext) {
  const calls: string[] = [],
    writes: string[] = [];
  const state = {
    active: 1,
    toy: 8,
    fish: 55,
    pearl: 11,
    otherFish: 0,
    otherPearl: 0,
    skill: 9,
    pearlBinding: 55,
    missingHero: false,
    missingSlot: false,
    unknownRole: false,
    unknownPearl: false,
    unknownSlot: false,
    duplicate: false,
    missingAssets: false,
    itemId: 55,
    equip: 10,
    tech: 0,
    ignoreToy: false,
    ignoreLoad: false,
    locked: false,
    afterToy: false,
    swap: false,
    failLoad: false,
    omitSkill: false,
    duplicateOwner: false,
    onRead: undefined as (() => Promise<void>) | undefined,
  };
  function clear() {
    state.toy = 2;
    state.fish = 0;
    state.pearl = 0;
    state.pearlBinding = 0;
  }
  const adapter: GameProtocolAdapter = {
    ...createStubProtocolAdapter(),
    getStatus: () => "disconnected",
    async connect() {
      calls.push("connect");
    },
    async sendCommand(_, request) {
      const { command, payload } = request;
      commands[command as CommandName].payload.parse(payload ?? {});
      calls.push(command);
      let data: unknown = {};
      switch (command) {
        case "presetteam_getinfo": {
          const slot = {
            heroId: 101,
            ...(!state.unknownSlot && { pearlId: state.pearl }),
          };
          const second = { heroId: 102, pearlId: state.otherPearl };
          data = {
            presetTeamInfo: {
              useTeamId: state.active,
              presetTeamInfo: {
                ...(!state.missingSlot && {
                  1: {
                    locked: state.locked,
                    weapon: { weaponId: state.toy },
                    teamInfo: state.swap
                      ? { 0: second, 1: slot }
                      : { 0: slot, 1: second },
                  },
                }),
                2: { teamInfo: {} },
              },
            },
          };
          break;
        }
        case "role_getroleinfo":
          if (state.onRead) await state.onRead();
          data = {
            role: state.unknownRole
              ? {}
              : {
                  heroes: {
                    ...(!state.missingHero && {
                      101: {
                        heroId: 101,
                        artifactId: state.fish,
                        equipment: {
                          1: {
                            level: state.equip,
                            quenchTimes: 0,
                            curEnchantUId: 37,
                            private: "omit-me",
                          },
                        },
                      },
                    }),
                    102: { artifactId: state.otherFish },
                    103: { artifactId: state.duplicateOwner ? 55 : 0 },
                  },
                  lordWeapon: state.missingAssets ? {} : { 8: { weaponId: 8 } },
                  artifactBooks: state.missingAssets
                    ? {}
                    : {
                        33: { artifactId: state.itemId },
                        ...(state.duplicate && {
                          44: { artifactId: state.itemId },
                        }),
                      },
                  ...(!state.unknownPearl && {
                    pearlMap: state.missingAssets
                      ? {}
                      : {
                          11: {
                            ...(!state.omitSkill && { skillId: state.skill }),
                            slotMap: { 1: 0 },
                            artifactId: state.pearlBinding,
                          },
                        },
                  }),
                  legionResearch: { 2: state.tech },
                  private: "omit-me",
                },
          };
          break;
        case "lordweapon_changedefaultweapon":
          writes.push(command);
          if (!state.ignoreToy) state.toy = Number(payload?.weaponId);
          if (state.afterToy) state.otherFish = 55;
          break;
        case "artifact_load":
          writes.push(command);
          assert.deepEqual(payload, { heroId: 101, itemId: 55, pearlId: 11 });
          if (state.failLoad) throw new Error("failed");
          if (!state.ignoreLoad) {
            state.fish = 55;
            state.pearl = 11;
            state.pearlBinding = 55;
          }
          break;
        case "hero_gointobattle":
          writes.push(command);
          state.swap = false;
          break;
        case "presetteam_saveteam":
          writes.push(command);
          state.active = Number(payload?.teamId);
          break;
        default:
          throw Error("Unexpected command");
      }
      return { ok: true, command, data };
    },
  };
  const create = fixture(t, undefined, {
    adapter,
    env: { ...env(), TASK_CRON_ENABLED: "false" },
  });
  const a = await create(),
    b = await create(),
    guest = await create();
  await a.call("register", 200, account());
  await b.call("register", 200, {
    ...account(),
    username: "OtherUser",
    email: "other@example.org",
  });
  const add = async (name = "甲") =>
    c.RoleSummarySchema.parse(
      await a.call("/roles", 200, { name, server: "S1", rawToken: key() }),
    ).id;
  const roleId = await add(),
    base = "/game/roles/" + roleId + "/lineups";
  const save = async () =>
    c.CloudLineupSchema.parse(
      await a.call(base, 200, {
        name: "我的快照",
        scenario: "推图",
        teamId: 1,
      }),
    );
  const saved = await save(),
    path = base + "/" + saved.id,
    read = path + "/preview",
    apply = path + "/apply";
  const body = { expectedUpdatedAt: saved.updatedAt };
  const preview = async () =>
    c.LineupPreviewSchema.parse(await a.call(read, 200, body));
  const input = (p: c.LineupPreview, restoreAssets = true) => ({
    preview: { previewHash: p.previewHash, expectedUpdatedAt: p.updatedAt },
    expected: p.current,
    restoreAssets,
  });
  const run = async (p: c.LineupPreview, restore = true) =>
    c.TeamsSchema.parse(await a.call(apply, 200, input(p, restore)));
  calls.length = 0;
  return {
    a,
    b,
    guest,
    roleId,
    add,
    save,
    base,
    path,
    saved,
    read,
    apply,
    preview,
    input,
    run,
    body,
    calls,
    writes,
    state,
    clear,
  };
}
function item(review: c.LineupReview, key: c.LineupAssetDiff["field"]) {
  const row = review.assets.find((row) => row.field === key);
  assert.ok(row);
  return row;
}
test("C1 preview requires owner, CSRF, saved version and a real captured lineup", async (t) => {
  const { a, b, guest, add, roleId, base, read, apply, body, calls } =
    await setup(t);
  await guest.call(read, 401, body);
  await b.call(read, 404, body);
  await a.call(read.replace(roleId, await add("乙")), 404, body);
  assert.equal(
    (
      await a.app.inject({
        method: "POST",
        url: "/api/v1" + read,
        cookies: a.cookies,
        payload: body,
      })
    ).statusCode,
    403,
  );
  for (const bad of [
    {},
    { expectedUpdatedAt: "bad" },
    { ...body, restoreAssets: true },
    { ...body, roleId: randomUUID() },
  ])
    await a.call(read, 400, bad);
  await a.call(read, 409, { expectedUpdatedAt: "2000-01-01T00:00:00.000Z" });
  await a.call(apply, 400, {
    preview: { ...body, previewHash: "0".repeat(64) },
  });
  await a.call(apply, 409, { restoreAssets: true });
  const draft = c.CloudLineupSchema.parse(
    await a.call(base, 200, {
      name: "草稿",
      scenario: "推图",
      slots: [{ slot: 1, heroName: "甲", roleTag: "主C" }],
    }),
  );
  await a.call(base + "/" + draft.id + "/preview", 409, {
    expectedUpdatedAt: draft.updatedAt,
  });
  assert.deepEqual(calls, []);
});
test("C1 preview compares a single live slot and six bounded asset fields without writes", async (t) => {
  const { preview, roleId, saved, state, calls, writes, clear } =
    await setup(t);
  clear();
  state.active = 2;
  state.swap = true;
  state.equip = 20;
  state.tech = 1;
  const p = await preview();
  assert.equal(p.roleId, roleId);
  assert.equal(p.lineupId, saved.id);
  assert.deepEqual(p.saved, saved.snapshot);
  assert.equal(p.active, 2);
  assert.equal(p.canApply, true);
  assert.equal(p.assetResult, "partial");
  assert.equal(p.assets.length, 6);
  assert.deepEqual(
    p.positions.map((r) => [r.saved, r.current]),
    [
      [101, 102],
      [102, 101],
    ],
  );
  assert.deepEqual(item(p, "equip").current, {
    1: { level: 20, quenchTimes: 0 },
  });
  assert.deepEqual(item(p, "clubTech").saved, { 2: 0 });
  assert.equal(item(p, "enchant").status, "matched");
  assert.equal(item(p, "fish").operation, "load_pair");
  assert.equal(item(p, "pearls").operation, "load_pair");
  assert.equal(item(p, "toyId").operation, "switch_toy");
  assert.ok(p.assets.every((x) => !x.attempted));
  assert.deepEqual(calls, [
    "connect",
    "presetteam_getinfo",
    "role_getroleinfo",
  ]);
  assert.deepEqual(writes, []);
  assert.doesNotMatch(JSON.stringify(p), /omit-me|artifactBooks|artifactId/);
  assert.equal((await preview()).previewHash, p.previewHash);
  for (const bad of [
    { assetResult: "matched" },
    { assets: p.assets.slice(1) },
    { positions: [] },
    { current: { ...p.current, teamId: 2 } },
    { assets: [...p.assets, p.assets[0]] },
  ])
    assert.equal(
      c.LineupPreviewSchema.safeParse({ ...p, ...bad }).success,
      false,
    );
});
test("C1 explicit restore activates and moves, loads a pair once, and returns actual state", async (t) => {
  const { preview, run, state, writes, clear, saved } = await setup(t);
  clear();
  state.active = 2;
  state.swap = true;
  const first = await run(await preview(), false);
  assert.deepEqual(writes, ["presetteam_saveteam", "hero_gointobattle"]);
  assert.equal(item(first.review!, "fish").reason, "not_requested");
  assert.equal(first.review?.assetResult, "partial");
  const applied = await run(await preview());
  assert.equal(applied.review?.assetResult, "matched");
  assert.equal(applied.assetChecks?.length, 6);
  assert.ok(applied.review?.assets.every((x) => x.status === "matched"));
  assert.deepEqual(applied.review?.current, saved.snapshot);
  assert.equal(applied.review?.assets.filter((r) => r.attempted).length, 3);
  assert.deepEqual(writes.slice(2), [
    "lordweapon_changedefaultweapon",
    "artifact_load",
  ]);
  await run(await preview());
  assert.equal(writes.length, 4);
});
test("C1 occupied, missing, unknown, conflicting or changed pairs never cause disassembly", async (t) => {
  const { preview, run, state, clear, writes } = await setup(t);
  clear();
  state.toy = 8;
  state.otherFish = 55;
  state.otherPearl = 11;
  state.pearlBinding = 55;
  const busy = await preview();
  for (const key of ["fish", "pearls"] as const) {
    assert.equal(item(busy, key).reason, "occupied");
    assert.equal(item(busy, key).holderHeroId, 102);
  }
  assert.equal((await run(busy)).review?.assetResult, "partial");
  state.otherFish = 0;
  state.otherPearl = 0;
  state.pearlBinding = 0;
  state.duplicate = true;
  assert.equal(item(await preview(), "fish").reason, "ambiguous");
  state.duplicate = false;
  state.missingAssets = true;
  const absent = await preview();
  assert.equal(item(absent, "fish").reason, "missing");
  assert.equal(item(absent, "pearls").reason, "missing");
  state.missingAssets = false;
  state.unknownPearl = true;
  const unknown = await preview();
  assert.equal(item(unknown, "pearls").status, "unavailable");
  assert.equal(item(unknown, "fish").reason, "pair_blocked");
  state.unknownPearl = false;
  state.skill = 7;
  const changed = await preview();
  assert.equal(item(changed, "pearls").reason, "pair_blocked");
  await run(changed);
  state.skill = 9;
  state.unknownSlot = true;
  assert.equal(item(await preview(), "fish").reason, "unverified");
  state.unknownSlot = false;
  state.fish = 71;
  assert.equal(item(await preview(), "fish").reason, "target_occupied");
  state.fish = 55;
  state.duplicateOwner = true;
  assert.equal(item(await preview(), "fish").status, "unavailable");
  assert.deepEqual(writes, []);
});
test("C1 stale previews reject changed availability, item identity, slot, version or expected data before writing", async (t) => {
  const { a, preview, state, input, apply, path, clear, writes } =
    await setup(t);
  clear();
  const p = await preview(),
    body = input(p);
  state.otherFish = 55;
  await a.call(apply, 409, body);
  state.otherFish = 0;
  state.itemId = 56;
  await a.call(apply, 409, body);
  state.itemId = 55;
  state.active = 2;
  await a.call(apply, 409, body);
  state.active = 1;
  state.equip = 12;
  await a.call(apply, 409, body);
  await a.call(apply, 409, { expected: p.current, restoreAssets: true });
  state.equip = 10;
  await a.call(apply, 409, {
    ...body,
    preview: { ...body.preview, previewHash: "0".repeat(64) },
  });
  await a.call(path, 200, { name: "已更新" }, "PATCH");
  await a.call(apply, 409, body);
  assert.deepEqual(writes, []);
});
test("C1 missing heroes, incomplete metadata and missing target slots are distinct", async (t) => {
  const { state, preview, read, body, a, input, apply, writes } =
    await setup(t);
  state.omitSkill = true;
  assert.equal(item(await preview(), "pearls").status, "unavailable");
  state.swap = true;
  state.missingHero = true;
  const missing = await preview();
  assert.equal(missing.canApply, false);
  assert.equal(item(missing, "equip").reason, "hero_missing");
  await a.call(apply, 409, input(missing, false));
  state.unknownRole = true;
  const unknown = await preview();
  assert.equal(unknown.canApply, false);
  assert.equal(unknown.positions[0]?.status, "unverified");
  state.locked = true;
  await a.call(read, 409, body);
  state.locked = false;
  state.missingSlot = true;
  await a.call(read, 409, body);
  assert.deepEqual(writes, []);
});
test("C1 ignored and failed writes stop processing, no retries and no invented success", async (t) => {
  const { a, apply, input, preview, run, state, clear, writes } =
    await setup(t);
  clear();
  state.ignoreToy = true;
  const first = await run(await preview());
  assert.equal(item(first.review!, "toyId").reason, "readback_failed");
  assert.equal(item(first.review!, "fish").reason, "stopped");
  assert.deepEqual(writes, ["lordweapon_changedefaultweapon"]);
  state.ignoreToy = false;
  state.afterToy = true;
  const second = await run(await preview());
  assert.equal(item(second.review!, "fish").reason, "occupied");
  assert.equal(writes.length, 2);
  state.otherFish = 0;
  state.afterToy = false;
  state.ignoreLoad = true;
  const third = await run(await preview());
  assert.equal(item(third.review!, "fish").reason, "readback_failed");
  state.failLoad = true;
  await a.call(apply, 502, input(await preview()));
  assert.deepEqual(writes.slice(2), ["artifact_load", "artifact_load"]);
});
test("C1 a rename during application invalidates the pending operation", async (t) => {
  const { a, apply, path, preview, input, state, clear, writes } =
    await setup(t);
  clear();
  const p = await preview();
  state.onRead = async () => {
    await a.call(path, 200, { name: "新版本" }, "PATCH");
  };
  await a.call(apply, 409, input(p));
  assert.deepEqual(writes, []);
});

test("C1 preview rechecks the version during a read and limits requests before connection", async (t) => {
  const { a, path, preview, read, body, state, calls, writes } = await setup(t);
  for (let i = 0; i < 11; i++) await preview();
  state.onRead = async () => {
    await a.call(path, 200, { name: "更新中的阵容" }, "PATCH");
  };
  await a.call(read, 409, body);
  const count = calls.length;
  await a.call(read, 429, body);
  assert.equal(calls.length, count);
  assert.deepEqual(writes, []);
});
test("C1 an empty toy slot differs from unavailable data, comparison-only differences never schedule writes", async (t) => {
  const { preview, run, state, writes } = await setup(t);
  state.toy = 0;
  state.equip = 0;
  state.tech = 1;
  const live = await preview();
  assert.equal(item(live, "toyId").reason, "ready");
  const review = (await run(live)).review!;
  assert.equal(review.assetResult, "partial");
  for (const key of ["clubTech", "equip"] as const) {
    assert.equal(item(review, key).reason, "compare_only");
    assert.equal(item(review, key).attempted, false);
  }
  assert.deepEqual(writes, ["lordweapon_changedefaultweapon"]);
});

test("C1 inconsistent receipt values cannot be presented as fully matched", async (t) => {
  const { preview, run, state, clear } = await setup(t);
  clear();
  state.tech = 1;
  state.equip = 20;
  const result = await run(await preview());
  assert.equal(result.review?.assetResult, "partial");
  for (const key of [
    "saved",
    "current",
    "items",
    "row",
    "matched",
    "checks",
    "duplicate",
  ]) {
    const bad = structuredClone(result),
      review = bad.review!;
    if (key === "saved") review.saved.toyId = 55;
    if (key === "current") review.current.toyId = 77;
    if (key === "items") bad.items[0]!.toyId = 77;
    if (key === "row") review.assets[0]!.current = 99;
    if (key === "matched") {
      for (const row of review.assets) {
        row.status = "matched";
        row.reason = "matched";
        row.current = row.saved;
      }
      review.assetResult = "matched";
      delete bad.assetChecks;
    }
    if (key === "checks") bad.assetChecks![0]!.status = "different";
    if (key === "duplicate") bad.items.push(bad.items[0]!);
    assert.equal(c.TeamsSchema.safeParse(bad).success, false, key);
  }
});

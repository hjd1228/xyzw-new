import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import * as c from "@xyzw/contracts";
import { arenaFixture, arenaNow } from "../../../test/arena.js";

const manual = {
  key: "9007199254740993",
  roleId: "9007199254740993",
  name: "甲",
  lineupType: "典韦",
  updatedAt: new Date(arenaNow).toISOString(),
};

test("shared arena builder snapshots all authorized fields without leaking preference metadata or truncating IDs", () => {
  const prefs = c.defaultArenaPreferences();
  prefs.formationId = 4;
  prefs.preferredWinRate = 0;
  prefs.avoidRoleIds = Array.from({ length: 100 }, (_, i) => i + 1);
  prefs.avoidHeroIds = [117];
  prefs.manualLineups = [
    manual,
    { ...manual, roleId: null, key: "name:乙", name: "乙", lineupType: "关羽" },
  ];
  const full = c.ArenaPreferencesSchema.parse({
    ...prefs,
    roleId: randomUUID(),
    updatedAt: manual.updatedAt,
  });
  const opts = { count: 7, refreshOnAllSkipped: true, restoreTeamAfter: false };
  const action = c.buildArenaBatchAction(full, opts);
  assert.deepEqual(action, c.buildArenaBatchAction(prefs, opts));
  assert.deepEqual(action, {
    actionId: "arena",
    count: 7,
    teamId: 4,
    restoreTeamAfter: false,
    refreshOnAllSkipped: true,
    preferredWinRate: 0,
    manualLineups: [
      { key: manual.key, lineupType: "典韦" },
      { key: "name:乙", lineupType: "关羽" },
    ],
    avoid: {
      roleIds: prefs.avoidRoleIds,
      heroIds: [117],
      lineupTypes: ["吕赵", "关羽"],
    },
  });
  full.avoidRoleIds.length = 0;
  full.skipLineups.length = 0;
  full.manualLineups[0]!.lineupType = "关羽";
  assert.equal(action.avoid?.roleIds?.length, 100);
  assert.equal(action.manualLineups?.[0]?.lineupType, "典韦");
  assert.equal(action.avoid?.lineupTypes?.length, 2);
  assert.ok(!c.RoleActionSchema.safeParse(action).success);
  assert.ok(
    c.ResourceBatchStartSchema.safeParse({ requestId: randomUUID(), action })
      .success,
  );
});

test("default and current-team actions never introduce refresh, stale classification, or empty avoid arrays", () => {
  const defaults = c.defaultArenaPreferences();
  const first = c.buildArenaBatchAction(defaults);
  assert.equal(first.restoreTeamAfter, true);
  assert.equal(first.teamId, 1);
  assert.equal(first.refreshOnAllSkipped, false);
  defaults.skipLineups.length = 0;
  defaults.formationId = null;
  assert.deepEqual(c.buildArenaBatchAction(defaults), {
    actionId: "arena",
    count: 3,
    preferredWinRate: null,
    refreshOnAllSkipped: false,
    manualLineups: [],
  });
  assert.deepEqual(c.defaultArenaPreferences().skipLineups, ["吕赵", "关羽"]);
  for (const count of [0, 1.5, 101, NaN])
    assert.throws(() => c.buildArenaBatchAction(defaults, { count }));
  assert.throws(() =>
    c.buildArenaBatchAction({ ...defaults, manualLineups: [manual, manual] }),
  );
  assert.throws(() => c.buildArenaBatchAction({ ...defaults, formationId: 7 }));
});

test("shared equivalence and server idempotency compare each strategy field regardless of JSON key order", async (t) => {
  const { a, batches, state, start, end } = await arenaFixture(t);
  const action = c.buildArenaBatchAction({
    ...c.defaultArenaPreferences(),
    formationId: 4,
    preferredWinRate: 0,
    fightCount: 1,
    manualLineups: [manual],
    avoidRoleIds: [191, 192],
    avoidHeroIds: [121],
  });
  const rearranged = Object.fromEntries(Object.entries(action).reverse());
  rearranged.manualLineups = [{ lineupType: "典韦", key: manual.key }];
  assert.ok(c.matchesResourceBatchAction(action, rearranged));
  const completed = await end(await start(action));
  assert.equal(completed.status, "completed");
  const replay = { requestId: completed.requestId, action: rearranged };
  assert.deepEqual(await a.call(batches, 200, replay), completed);
  const { preferredWinRate: _omitted, ...missing } = action;
  for (const other of [
    missing,
    { ...action, preferredWinRate: null },
    { ...action, teamId: 5 },
    { ...action, restoreTeamAfter: false },
    { ...action, refreshOnAllSkipped: true },
    { ...action, manualLineups: [{ key: manual.key, lineupType: "吴" }] },
    {
      ...action,
      manualLineups: [{ key: "9007199254740994", lineupType: "典韦" }],
    },
    { ...action, avoid: { ...action.avoid, roleIds: [192, 191] } },
  ]) {
    assert.equal(c.matchesResourceBatchAction(action, other), false);
    await a.call(batches, 409, { ...replay, action: other });
  }
  assert.deepEqual(state.targets, [90]);
  assert.deepEqual(state.changes, [4, 2]);
  assert.equal(c.matchesResourceBatchAction(null, null), false);
  assert.equal(
    c.matchesResourceBatchAction({ ...action, unknown: 1 }, action),
    false,
  );
});

test("shared server and client ordering respects threshold, total evidence, score direction and duplicate names", () => {
  const ids = ["8", "7", "6", "5", "4", "3", "2", "1"];
  const candidates = ids.map((roleId) => ({
    roleId,
    name: roleId === "7" || roleId === "6" ? "同名" : roleId,
    extra: true,
  }));
  const records: c.ArenaRecordItem[] = [];
  function add(id: string | null, win: boolean | null, delta: number | null) {
    records.push({
      id: String(records.length),
      roleId: "11111111-1111-4111-8111-111111111111",
      opponentRoleId: id,
      opponentName: id ?? "同名",
      isWin: win,
      scoreDelta: delta,
      direction: "attack",
      foughtAt: manual.updatedAt,
      source: "game",
      opponentAvatarUrl: null,
      detectedLineupType: null,
    });
  }
  add("1", true, 1);
  add("1", null, 2);
  add("2", true, 4);
  add("3", true, 3);
  add("3", false, -2);
  add("4", null, 0);
  add("5", false, -1);
  add(null, true, 2);
  const ordered = (threshold: number | null) =>
    c
      .sortArenaTargetsByWinRatePreference(candidates, threshold, records)
      .map((p) => p.roleId);
  assert.deepEqual(ordered(70), ["1", "2", "8", "7", "6", "4", "5", "3"]);
  assert.deepEqual(ordered(50), ["1", "2", "3", "8", "7", "6", "4", "5"]);
  assert.deepEqual(ordered(null), ["1", "2", "3", "5", "8", "7", "6", "4"]);
  assert.deepEqual(
    candidates.map((p) => p.roleId),
    ids,
  );
});

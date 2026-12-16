import test from "node:test";
import assert from "node:assert/strict";
import { parseLineupSlots, parsePushSlots, parsePushStage } from "./push.js";

test("B2 exact stage names and conflicting or incomplete evidence", () => {
  for (const [name, key] of [
    ["华佗", "huatuo"],
    ["董卓", "dongzhuo"],
    ["畏尾鱼", "weiweiyu"],
    ["机甲·华佗", "main"],
    ["吕布", "main"],
    ["华佗分身", null],
  ] as const) {
    const v = parsePushStage({ currLevel: 50, role: { bossName: name } });
    assert.equal(v.boss, key);
    assert.equal(v.level, 50);
  }
  assert.equal(parsePushStage({ levelId: 50 }).boss, null);
  assert.equal(
    parsePushStage({ currLevel: 50, levelId: 51, bossName: "董卓" }).level,
    null,
  );
  assert.equal(
    parsePushStage({
      levelId: 50,
      bossName: "华佗",
      body: { bossName: "董卓" },
    }).boss,
    null,
  );
  assert.equal(parsePushStage({ bossName: "董卓" }).boss, null);
  assert.throws(() => parsePushStage({ levelId: -1 }));
});
test("B2 active, empty, locked, unknown and unlocked slots stay distinct", () => {
  const t = { teamInfo: { 0: { heroId: 102 }, 2: 107 } };
  const data = {
    presetTeamInfo: {
      useTeamId: 1,
      presetTeamInfo: {
        1: t,
        2: { ...t, locked: "1", unlocked: true },
        3: { teamInfo: {} },
        4: t,
        5: { ...t, unlocked: true },
        6: { teamInfo: { 0: 40, 1: 40 }, unlocked: true },
      },
    },
  };
  const parsed = parsePushSlots(data);
  assert.deepEqual(
    parsed.slots.map((s) => s.status),
    ["usable", "locked", "empty", "unknown", "usable", "unknown"],
  );
  assert.equal(parsed.slots[0]?.heroCount, 2);
  assert.equal(parsed.slots[2]?.heroCount, 0);
  assert.equal(
    parsePushSlots({
      presetTeamInfo: { ...data.presetTeamInfo, unlockTeamCnt: 4 },
    }).slots[3]?.status,
    "usable",
  );
  assert.equal(
    parsePushSlots({
      presetTeamInfo: { ...data.presetTeamInfo, unlockTeamCnt: 4 },
    }).slots[4]?.status,
    "locked",
  );
  assert.throws(() =>
    parsePushSlots({
      presetTeamInfo: { ...data.presetTeamInfo, useTeamId: 7 },
    }),
  );
  assert.throws(() =>
    parsePushSlots({
      presetTeamInfo: {
        useTeamId: 1,
        presetTeamInfo: { 1: { ...t, locked: "maybe" } },
      },
    }),
  );
});

test("C1 explicit locks are excluded, manual slot reads never relax automatic selection", () => {
  const data = {
    presetTeamInfo: {
      useTeamId: 1,
      presetTeamInfo: {
        1: { teamInfo: {} },
        2: { teamInfo: { 2: { id: 10 } } },
        3: { isLock: 1, teamInfo: { 0: 31 } },
        4: { open: false, teamInfo: { 0: 41 } },
      },
    },
  };
  assert.deepEqual(parseLineupSlots(data).items, [
    { teamId: 1, heroes: [] },
    { teamId: 2, heroes: [{ heroId: 10, position: 2 }] },
  ]);
  assert.equal(parsePushSlots(data).slots[1]?.status, "unknown");
});
test("C1 conflicting team, hero and position identifiers are not trusted", () => {
  for (const entry of [
    { teamId: 2, teamInfo: {} },
    { teamInfo: { 0: { heroId: 1, id: 2 } } },
    { teamInfo: { 0: 1, 5: 2 } },
    { teamInfo: { 0: 1, 2: 1 } },
    { teamInfo: { 6: 2 } },
  ])
    assert.throws(() =>
      parseLineupSlots({
        presetTeamInfo: { useTeamId: 1, presetTeamInfo: { 1: entry } },
      }),
    );
});

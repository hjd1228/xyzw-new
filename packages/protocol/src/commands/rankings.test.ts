import assert from "node:assert/strict";
import test from "node:test";
import { requestSchema } from "./registry.js";
import {
  parseOpponent,
  parseClubRanking,
  parsePlayerRanking,
  parseTowerRanking,
  parseClubRoster,
} from "./rankings.js";
import { parseDuel } from "./reports.js";

test("B4 command payloads admit only fixed boards and five nonoverlapping groups", () => {
  const command = "legionwar_getgoldmonthwarrank";
  for (let i = 1; i <= 5; i++)
    assert.ok(
      requestSchema.safeParse({
        command,
        payload: { startRank: i * 100 - 99, endRank: i * 100 },
      }).success,
    );
  for (const payload of [
    { startRank: 1, endRank: 500 },
    { startRank: 101, endRank: 100 },
    { startRank: 0, endRank: 100 },
    { startRank: 501, endRank: 600 },
  ])
    assert.ok(!requestSchema.safeParse({ command, payload }).success);
  for (const [cmd, payload] of [
    ["arena_getarearank", { rankType: 2 }],
    ["legion_getarearank", { legionId: 7 }],
    ["evotower_getlegionjoinmembers", { roleId: 7 }],
    ["fight_startpvp", { targetId: 1, count: 2 }],
  ])
    assert.ok(!requestSchema.safeParse({ command: cmd, payload }).success);
});

test("B4 player identity, ties, unknown ranks, zero scores and exact power", () => {
  const list = [
    { roleId: 10, rank: 0 },
    {
      roleId: 12n,
      rank: 3,
      score: 0,
      power: 9007199254740993n,
      red: 0,
      private: "omit",
    },
    { roleId: "14", rank: 3, red: "22" },
    { roleId: 15, rank: 1, red: "bad" },
  ];
  const players = parsePlayerRanking(
    { list: { 1: list[0], 2: list[1], 3: list[2], 4: list[3] } },
    "peak",
  );
  assert.deepEqual(
    players.map((p) => p.rank),
    [1, 3, 3, null],
  );
  assert.deepEqual(players[1], {
    playerId: "12",
    serverId: null,
    name: null,
    avatarUrl: null,
    power: "9007199254740993",
    score: 0,
    redQuench: 0,
    rank: 3,
  });
  assert.deepEqual(players.map((p) => p.redQuench), [null, 0, 22, null]);
  assert.equal(
    parsePlayerRanking({ list: [{ roleId: 9, rank: 1, score: 1850.99991 }] }, "peak")[0]?.score,
    1850,
  );
  for (const data of [
    { rankType: 2, list },
    { list: [{ id: 10 }] },
    { list: [list[0], list[0]] },
    { list: [{ roleId: Number.MAX_SAFE_INTEGER + 1 }] },
    { list: Array(1001).fill(list[0]) },
    { list: [{ roleId: 7, power: "1e9" }] },
  ])
    assert.throws(() => parsePlayerRanking(data, "peak"));
});
test("B4 gold and club containers are distinct and group echoes cannot redirect ranks", () => {
  const range = { startRank: 101, endRank: 200 };
  const legionList = [{ legionId: 8, score: 0, rank: 101, redQuench: "19" }];
  assert.equal(parseClubRanking({ legionList }, range)[0]?.clubId, "8");
  assert.equal(parseClubRanking({ legionList }, range)[0]?.redQuench, 19);
  assert.throws(() => parseClubRanking({ legionList }));
  for (const data of [
    { list: legionList },
    { legionList, startRank: 1 },
    { legionList: [{ id: 9, legionId: 8 }] },
    { legionList: [{ id: 9, rank: 201 }] },
    { legionList: [{ id: 9, rank: 1 }] },
    { legionList: Array(101).fill(legionList[0]) },
  ])
    assert.throws(() => parseClubRanking(data, range));
  assert.equal(parseClubRanking({ list: [{ id: 7 }] })[0]?.rank, null);
  assert.equal(
    parseClubRanking({ list: [{ id: 7, redQuench: 0 }] })[0]?.redQuench,
    0,
  );
});
test("B4 tower scores join by current member ID, preserving zero and unknown separately", () => {
  const group = parseClubRoster({
    info: {
      id: 6,
      members: {
        10: { name: "甲" },
        11: { roleId: 11, custom: { power: 9007199254740993n } },
        12: { power: 9007199254740992n },
        13: { power: 0 },
      },
    },
  });
  const board = parseTowerRanking(group, {
    legionId: "6",
    memberScores: { 13: 0, 11: 42, 12: 42, 15: 999 },
  });
  assert.deepEqual(
    board.items.map((m) => m.playerId),
    ["11", "12", "13", "10"],
  );
  assert.deepEqual(
    board.items.map((m) => m.progress?.towerId),
    [42, 42, 0, undefined],
  );
  assert.deepEqual(board.items[2]?.progress, {
    towerId: 0,
    chapter: 1,
    floor: 1,
  });
  assert.equal(board.unmatchedCount, 1);
  assert.deepEqual(
    parseClubRoster({ legionData: { id: 6, members: [{ roleId: 8 }] } })
      .items[0]?.playerId,
    "8",
  );
  const emptyBoard = parseTowerRanking(group, {});
  assert.equal(emptyBoard.unmatchedCount, 0);
  assert.ok(emptyBoard.items.every((item) => item.progress === null));
  for (const raw of [
    { extra: 1 },
    { memberScores: [] },
    { memberScores: { 10: -1 } },
    { memberScores: {}, legionId: 9 },
    { memberScores: { "01": 5 } },
  ])
    assert.throws(() => parseTowerRanking(group, raw));
  for (const members of [
    { 10: { roleId: 11 } },
    [{ roleId: 10 }, { id: 10 }],
    [{}],
    Array(501).fill({ id: 1 }),
  ])
    assert.throws(() => parseClubRoster({ info: { id: 6, members } }));
});
test("B4 duel summary drops private data and rejects inconsistent participants or outcome", () => {
  const at = "2026-12-15T00:00:00.000Z";
  const battleData = {
    leftTeam: { name: "甲", roleId: 1, power: 9007199254740993n },
    rightTeam: { name: "乙", roleId: 2, power: 0 },
    result: {
      isWin: false,
      round: 2,
      sponsor: { teamInfo: [{ hp: 0 }, { hp: 1n }] },
      accept: { teamInfo: [{ hp: "0" }, {}] },
      private: "omit",
    },
  };
  const row = parseDuel({ battleData }, "1", 2, at);
  assert.equal(row.result, "loss");
  assert.equal(row.powerOpponent, "0");
  assert.equal(row.powerSelf, "9007199254740993");
  assert.equal(row.duel.selfDefeated, 1);
  assert.equal(row.duel.opponentDefeated, null);
  assert.equal(row.duel.targetVerified, true);
  assert.equal(row.duel.selfVerified, true);
  assert.ok(!JSON.stringify(row).includes("omit"));
  const flat = parseDuel(
    {
      result: JSON.stringify({ accept: { roleId: 2 }, isWin: true }),
      created: 1736013600,
    },
    "1",
    2,
    at,
  );
  assert.equal(flat.duel.timeSource, "game");
  assert.equal(flat.result, "win");
  const sparse = parseDuel(
    { battleData: { result: { accept: { name: "乙" } } } },
    "1",
    2,
    at,
  );
  assert.equal(sparse.result, null);
  assert.equal(sparse.duel.targetVerified, false);
  assert.equal(sparse.duel.selfVerified, false);
  for (const bad of [
    { battleData, isWin: true },
    { battleData, oppositeId: 3 },
    { battleData: { ...battleData, result: { accept: { roleId: 3 } } } },
    { battleData: { result: {} } },
    { list: [battleData, battleData] },
  ])
    assert.throws(() => parseDuel(bad, "1", 2, at));
  assert.throws(() => parseDuel({ battleData }, "3", 2, at));
});

test("B4 opponent lookup checks all available owner IDs and distinguishes legacy replies", () => {
  const battleTeam = { 0: { heroId: 117, power: 9007199254740993n } };
  const roleBattleTeam = { roleId: "21", battleTeam };
  const good = parseOpponent({ roleBattleTeam, targetId: 21n }, 21);
  assert.equal(good.verified, true);
  assert.equal(good.heroes[0]?.power, "9007199254740993");
  assert.equal(
    parseOpponent({ teamInfo: { team: battleTeam } }, 21).verified,
    false,
  );
  for (const raw of [
    { roleBattleTeam, roleId: 22 },
    { roleBattleTeam, teamInfo: { team: battleTeam } },
    { teamInfo: { team: battleTeam, role: { id: 22 } } },
    {
      roleBattleTeam: {
        battleTeam: { 0: { heroId: 117 }, 1: { heroId: 117 } },
      },
    },
  ])
    assert.throws(() => parseOpponent(raw, 21));
});

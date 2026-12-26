import assert from "node:assert/strict";
import test from "node:test";
import { commands, requestSchema } from "./registry.js";
import { parseFishingCounters } from "./fishing.js";
import {
  parseCampAttacks,
  parseCampDraws,
  parseCampRanking,
} from "./campRecords.js";
import { parseContacts, parseContactProfile } from "./contacts.js";
import { operationParticipants } from "./operationEvents.js";
import {
  checkWarScope,
  parseSaltGroup,
  parseWarScores,
  parsePeachField,
  parseSaltPhase,
} from "./warGroups.js";

test("inspection commands expose fixed read payloads, without gifts, paid refresh or reward replacement", () => {
  for (const command of [
    "friend_list",
    "club_getattackrecord",
    "club_getgrouprank",
    "club_getrolerank",
    "legion_getpayloadbf",
  ]) {
    assert.ok(requestSchema.safeParse({ command, payload: {} }).success);
    assert.ok(
      !requestSchema.safeParse({ command, payload: { targetId: 17 } }).success,
    );
  }
  for (const [command, payload] of [
    ["club_getdrawrecord", { replace: true, page: 1 }],
    ["club_getdrawrecord", { replace: false, page: 0 }],
    ["club_getdrawrecord", { replace: false, page: 101 }],
    ["club_replacereward", { rewardIdx: 10 }],
    ["legion_getopponent", { phase: "", battlefieldId: "a" }],
    ["legion_getopponent", { phase: "12", battlefieldId: "" }],
    ["legion_getwarrank", { date: "2026/02/29" }],
    ["warguess_getlegionwarresult", { battlefieldId: "a", phase: "123" }],
    ["friend_batch", { listType: 0 }],
    ["friend_getfollowinfo", { friendId: 0 }],
    [
      "rank_getroleinfo",
      {
        roleId: 1,
        includeBottleTeam: false,
        isSearch: true,
        bottleType: 0,
        includeHero: true,
        includeHeroDetail: true,
      },
    ],
  ] as const)
    assert.ok(!requestSchema.safeParse({ command, payload }).success);
  assert.ok(
    commands.legion_getwarrank.payload.safeParse({ date: "2028/02/29" })
      .success,
  );
});

test("fishing accepts consistent seconds, milliseconds and BON dates but never invents missing counters", () => {
  const sec = 1797811200;
  const when = "artifact:normal:lottery:time",
    count = "ar:normal:lo:cnt";
  for (const value of [sec, sec * 1000, String(sec), new Date(sec * 1000)]) {
    assert.deepEqual(
      parseFishingCounters({
        role: {
          statistics: { [count]: "0" },
          statisticsTime: { [when]: value },
        },
      }),
      { used: 0, lastAt: sec * 1000 },
    );
  }
  for (const role of [
    {},
    { statistics: {} },
    { statistics: { [when]: sec } },
    { statistics: { [count]: 1 } },
    { statistics: { [count]: -1, [when]: sec } },
    { statistics: { [count]: 2, [when]: sec }, stat: { [count]: 0 } },
    {
      statistics: { [count]: 2, [when]: sec },
      statisticsTime: { [when]: sec + 1 },
    },
    { statistics: { [count]: 2, [when]: new Date(NaN) } },
  ]) {
    assert.equal(parseFishingCounters({ role }), null);
  }
});

test("attack and gift history are bounded, minimised and have no fabricated rewards", () => {
  const row = {
    roleId: "7",
    created: 1797811200,
    rewards: [{ type: 3, value: "25" }],
    secret: "omitted",
  };
  const [attack] = parseCampAttacks({ data: { records: [row] } });
  assert.equal(attack?.foughtAt, new Date(row.created * 1000).toISOString());
  assert.equal(attack?.rewards, null);
  assert.equal(attack?.isWin, null);
  assert.ok(!JSON.stringify(attack).includes("omitted"));
  assert.throws(() => parseCampAttacks({ records: Array(1001).fill(row) }));
  assert.throws(() =>
    parseCampAttacks({ records: [{ name: "A", isWin: false }] }),
  );
  assert.throws(() => parseCampDraws({ records: [] }));
  assert.throws(() =>
    parseCampDraws({
      records: [{ created: 1797811200, time: 1797811190 }],
      last: true,
    }),
  );
  assert.throws(() =>
    parseCampRanking({ list: [], rankData: { list: [] } }, "player"),
  );
  assert.throws(() =>
    parseCampRanking({ rankList: [{ legionId: 7, id: 8 }] }, "group"),
  );
});

test("salt and peach data cannot be attached to a mismatched scope or ambiguous side", () => {
  const date = "2026-12-19";
  checkWarScope(
    { info: { date: "2026/12/19", battlefieldId: "same" } },
    date,
    "same",
  );
  checkWarScope({ date: "261219" }, date);
  for (const bad of [
    { date: "261220" },
    { info: { battleFieldId: "other" } },
    { date, info: { date } },
  ])
    assert.throws(() => checkWarScope(bad, date, "same"));
  assert.equal(
    parseSaltPhase({
      info: { phase: "p", endTime: 1797811200, battlefieldId: "test" },
    }).endsAt,
    1797811200000,
  );
  assert.throws(() =>
    parseSaltGroup({ opponentList: [{ id: 1 }, { id: "1" }] }, "live"),
  );
  assert.throws(() =>
    parseSaltGroup({ legionRankList: [{ id: 1, legionId: 2 }] }, "history"),
  );
  assert.throws(() => parseWarScores({ list: [{ id: 7, score: -1 }] }));
  assert.equal(
    parseWarScores({ info: { list: [{ id: 8, score: 0 }] } }).get("8"),
    0,
  );
  const own = { firstLegionId: 7 };
  assert.equal(parsePeachField(own, { legions: [{ id: 7 }] }), null);
  for (const legions of [
    [{ id: 7 }, { id: 7 }],
    [{ id: 8 }, { id: 9 }],
    [{ id: 7 }, { id: 8 }, { id: 9 }],
  ])
    assert.throws(() => parsePeachField(own, { legions }));
});

test("opponent summaries must prove identity and never invent a formation from a hero inventory", () => {
  const row = {
    roleId: 7,
    roleInfo: { roleId: 7, heroes: { 101: { heroId: 101 } } },
  };
  assert.equal(parseContactProfile(row, 7).heroes, null);
  assert.throws(() => parseContactProfile(row, 8));
  assert.throws(() =>
    parseContactProfile(
      { roleInfo: { roleId: 7, battleTeam: { 0: 101, 1: 101 } } },
      7,
    ),
  );
  assert.deepEqual(parseSaltGroup({}, "history"), []);
  assert.equal(operationParticipants({}, "6787038"), 0);
  assert.equal(
    operationParticipants({ memberScores: { "440462810": 0 } }, "6787038"),
    1,
  );
  assert.throws(() =>
    operationParticipants(
      { legionId: 999, memberScores: { "440462810": 0 } },
      "6787038",
    ),
  );
  assert.deepEqual(parseContacts({ followCnt: 0 }, "following"), []);
  assert.throws(() =>
    parseContacts({ friendList: [{ id: 9, roleId: 8 }] }, "friends"),
  );
  assert.throws(() =>
    parseContacts({ follows: [{ roleId: 8 }, { roleId: "8" }] }, "following"),
  );
  assert.throws(() =>
    parseContacts({ friendList: Array(501).fill({ roleId: 9 }) }, "friends"),
  );
});

import test from "node:test";
import assert from "node:assert/strict";
import { parseCampTeam, parseCampRoster } from "./camp.js";

test("B1 camp roster retains counters, nulls and tier without raw profiles", () => {
  const rows = {
    siege: { attackMap: { 261215: { attackCnt: 0 } } },
    club: {
      dan: 4,
      oppoMap: {
        2: {
          defenders: {
            12: { roleId: 21, challengeCnt: 4, failCnt: 0, name: "private" },
            13: { roleId: 22 },
          },
        },
      },
    },
  };
  const result = parseCampRoster(rows, "261215", 2);
  assert.equal(result.dan, 4);
  assert.equal(result.used, 0);
  assert.deepEqual(result.targets, [
    { nodeId: 12, roleId: 21, defeated: false, challengeCnt: 4, failCnt: 0 },
    {
      nodeId: 13,
      roleId: 22,
      defeated: false,
      challengeCnt: null,
      failCnt: null,
    },
  ]);
  assert.equal(parseCampRoster(rows, "261215", 3).targets, null);
  rows.club.dan = 9;
  assert.equal(parseCampRoster(rows, "261215", 2).dan, null);
});
test("B1 team power preserves large integers, rejects ambiguous hero and owner identities", () => {
  const team = (heroes: unknown) => ({
    roleBattleTeam: { role: { id: 42 }, heroes },
  });
  assert.deepEqual(
    parseCampTeam(
      team([
        { id: 117, power: "9007199254740993" },
        { heroId: 102, power: 10n },
      ]),
      42,
    ),
    { heroes: [102, 117], teamPower: "9007199254741003" },
  );
  assert.deepEqual(
    parseCampTeam(
      { targetId: 42, team: { battleTeam: { 0: 102, 3: 117 } } },
      42,
    ),
    { heroes: [102, 117], teamPower: null },
  );
  assert.equal(
    parseCampTeam(team([{ id: 102, power: 0 }]), 42)?.teamPower,
    "0",
  );
  for (const input of [
    {},
    { ...team([102]), team: { heroes: [103] } },
    { targetId: 42, team: { heroes: [102], battleTeam: [103] } },
    { team: { heroes: [102] } },
    team([102, 102]),
    team([{ id: 102, heroId: 103 }]),
    { ...team([102]), targetId: 43 },
    team([{}]),
  ])
    assert.equal(parseCampTeam(input, 42), null);
  assert.equal(parseCampTeam(team([102]), 43), null);
  for (const rows of [
    [1, 2, 3, 4, 5, 6],
    [{ id: 1, power: -1 }],
    [{ id: 1, power: "7".repeat(41) }],
    { 5: 1 },
  ])
    assert.throws(() => parseCampTeam(team(rows), 42));
});

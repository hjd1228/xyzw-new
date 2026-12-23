import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import {
  defaultCampStrategy,
  RoleSettingValuesSchema,
  type CampStrategyRecord,
} from "@xyzw/contracts";
import { automationFixture } from "../../test/automation.js";
import { previewStrategy } from "../campStrategy.js";
import { runCamp } from "../camp.js";
import { reserveOnce } from "./reservation.js";

function setup(t: TestContext) {
  const f = automationFixture(t);
  const strategy: CampStrategyRecord = {
    roleId: f.role.id,
    updatedAt: f.role.createdAt,
    strategy: {
      ...defaultCampStrategy(),
      petFallback: true,
      enabled: true,
      reserveCount: 1,
    },
  };
  const settings = RoleSettingValuesSchema.parse({
    "club.campAutoChallenge": true,
  });
  const counts = { attackCnt: 8, aSuccessCnt: 1, buyCnt: 0 };
  const opponent = {
    roleId: 8001,
    challengeCnt: 5,
    failCnt: 0,
    defeated: true,
  };
  const camp = {
    club: {
      phase: "261214",
      legionId: 401,
      dan: 3,
      members: { 1: { roleId: 7001 } },
      oppoMap: { 2: { defenders: { 1: opponent } } },
    },
    siege: { roleId: 7001, attackMap: { 261215: counts } },
  };
  let reads = 0;
  const hook = { beforeRefresh: () => {} };
  f.handlers.club_getinfo = () => {
    if (++reads === 2) hook.beforeRefresh();
    return camp;
  };
  f.handlers.presetteam_getinfo = () => ({
    presetTeamInfo: {
      useTeamId: 1,
      presetTeamInfo: { 1: { teamInfo: { 0: 101, 2: 110 } } },
    },
  });
  f.handlers.club_attackmonster = () => {
    counts.attackCnt++;
    counts.aSuccessCnt++;
  };
  const run = () =>
    runCamp(
      f.send,
      () => settings,
      () => strategy,
      (s) => f.logs.push(s),
      undefined,
      undefined,
      (id, day) =>
        id === f.role.gameRoleId &&
        reserveOnce(f.db, f.role.id, "club.campPetFallback", day),
    );
  const preview = () =>
    previewStrategy(f.role.id, strategy.strategy, (work) =>
      work(structuredClone(camp), async () => {
        throw Error("unexpected team");
      }),
    );
  return {
    ...f,
    run,
    preview,
    counts,
    camp,
    opponent,
    settings,
    strategy,
    hook,
  };
}
test("the opt-in pet fallback plans independently, never uses an item, and will not run twice", async (t) => {
  const f = setup(t);
  const p = await f.preview();
  assert.equal(p.status, "no_target");
  assert.equal(p.petFallbackEligible, true);
  assert.equal(f.actions.length, 0);
  await f.run();
  f.counts.attackCnt = 8;
  await f.run();
  assert.deepEqual(f.actions, [
    {
      command: "club_attackmonster",
      payload: {
        useItem: false,
        teamSetParams: {
          battleTeam: { 0: 101, 2: 110 },
          petUId: "",
          lordWeaponId: 0,
        },
      },
    },
  ]);
});
test("a new candidate or a changed strategy at the last read cancels the pet fallback", async (t) => {
  const f = setup(t);
  f.hook.beforeRefresh = () => {
    f.opponent.defeated = false;
    f.opponent.challengeCnt = 0;
  };
  await f.run();
  assert.equal(f.actions.length, 0);
});
test("pet fallback checks the role, clan, victory cap, retained attempts, paid attempts and exact week", async (t) => {
  const f = setup(t);
  f.actor.roleId = 7002;
  await f.run();
  f.actor.roleId = 7001;
  f.actor.legionId = 402;
  await f.run();
  f.actor.legionId = 401;
  f.camp.club.phase = "261207";
  await f.run();
  f.camp.club.phase = "261214";
  f.counts.aSuccessCnt = 3;
  await f.run();
  f.counts.aSuccessCnt = 1;
  f.counts.attackCnt = 9;
  await f.run();
  f.counts.attackCnt = 8;
  f.counts.buyCnt = 1;
  await f.run();
  f.counts.buyCnt = 0;
  f.camp.club.members[1].roleId = 7002;
  await f.run();
  f.camp.club.members[1].roleId = 7001;
  f.strategy.strategy.petFallback = false;
  await f.run();
  assert.equal(f.actions.length, 0);
});
test("pet fallback refuses unknown targets and has durable protection after ambiguous results", async (t) => {
  const f = setup(t);
  f.handlers.club_getinfo = () => ({
    club: { ...f.camp.club, oppoMap: {} },
    siege: f.camp.siege,
  });
  await f.run();
  assert.equal(f.actions.length, 0);
  f.handlers.club_getinfo = () => f.camp;
  f.handlers.club_attackmonster = () => {};
  await assert.rejects(f.run(), /Unconfirmed camp fallback/);
  await f.run();
  assert.equal(f.actions.length, 1);
});

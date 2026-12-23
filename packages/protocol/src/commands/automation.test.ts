import { test } from "node:test";
import assert from "node:assert/strict";
import { commands, requestSchema } from "./registry.js";
import { automationReadNames, automationCommands } from "./automation.js";

test("automation allows only the reviewed item, stage, exchange and reward forms", () => {
  const allowed = {
    club_getsignupcnt: {},
    club_signup: {},
    club_upgradelevel: {},
    club_claimlevelreward: {},
    club_draw: {},
    role_getfirstmonthdate: {},
    legionwar_getmajoreventslist: { date: "2026/12/27" },
    legion_claimwarrankreward: { date: "2026/12/27" },
    warguess_getrank: { bfId: "" },
    warguess_getguessinfo: {},
    warguess_startguess: { legionId: 99, guessCoin: 1 },
    system_buyitem: { itemId: 1001, buyNum: 1 },
    activity_buystoregoods: { activityId: 42, goodsIndex: 0, buyNum: 1 },
    apex_taskclaim: { confId: 7 },
    apex_guessclaim: { scheduleId: 202, teamId: "" },
    apex_buy: { shopId: 3, buyCnt: 1 },
    activity_recyclewarorderrewardclaim: { actId: 1 },
    activity_claimrolluppack: { id: 17 },
    gacha_getinfo: {},
    gacha_claimstagereward: { stageId: 10 },
    activity_upgradequenchcarnivallevel: {},
    study_unlockskin: { id: 10250 },
  } satisfies Record<keyof typeof automationCommands, object>;
  for (const [command, payload] of Object.entries(allowed)) {
    assert.ok(requestSchema.safeParse({ command, payload }).success, command);
    assert.equal(
      requestSchema.safeParse({ command, payload: { ...payload, extra: 1 } })
        .success,
      false,
    );
  }
  for (const command of automationReadNames) assert.ok(commands[command]);
  assert.equal(new Set(automationReadNames).size, automationReadNames.length);
});
test("automation refuses paid packs, substituted ids, arbitrary dates and batch counts", () => {
  const bad = [
    ["system_buyitem", { itemId: 1001, buyNum: 2 }],
    ["system_buyitem", { itemId: 41004, buyNum: 1 }],
    ["warguess_startguess", { legionId: 1, guessCoin: 2 }],
    ["club_taskclaim", { confId: 3 }],
    ["legion_claimwarrankreward", { date: "2026/02/29" }],
    ["warguess_getrank", { bfId: "foreign" }],
    ["activity_buystoregoods", { activityId: 1, goodsIndex: 100, buyNum: 1 }],
    ["activity_buystoregoods", { activityId: 1, goodsIndex: 1, buyNum: 2 }],
    ["activity_recyclewarorderrewardclaim", { actId: 1003 }],
    ["activity_claimrolluppack", { id: 18 }],
    ["activity_claimrolluppack", { id: 19 }],
    ["apex_guessclaim", { scheduleId: 1, teamId: "x" }],
    ["apex_buy", { shopId: 4, buyCnt: 1 }],
    ["apex_buy", { shopId: 3, buyCnt: 2 }],
    ["apex_taskclaim", { confId: 8 }],
    ["gacha_claimstagereward", { stageId: 11 }],
    ["study_unlockskin", { id: 10150 }],
    ["mail_delete", {}],
    ["payment_buy", {}],
    ["store_buy", { goodsId: 17 }],
  ] as const;
  for (const [command, payload] of bad)
    assert.equal(
      requestSchema.safeParse({ command, payload }).success,
      false,
      command,
    );
});

test("camp fallback never buys attempts, uses items, changes pet, or duplicates a hero", () => {
  const team = { battleTeam: { 0: 101, 1: 102 }, lordWeaponId: 1, petUId: "" };
  const valid = { useItem: false, teamSetParams: team };
  assert.ok(commands.club_attackmonster.payload.safeParse(valid).success);
  for (const bad of [
    { ...valid, useItem: true },
    { ...valid, useDiamond: 10 },
    { ...valid, teamSetParams: { ...team, petUId: "auto" } },
    { ...valid, teamSetParams: { ...team, battleTeam: { 0: 101, 1: 101 } } },
  ])
    assert.equal(
      commands.club_attackmonster.payload.safeParse(bad).success,
      false,
    );
  const consume = commands.item_consume.payload;
  assert.ok(consume.safeParse({ itemId: 1008, quantity: 1 }).success);
  for (const value of [
    { itemId: 1008, quantity: 2 },
    { itemId: 1001, quantity: 1 },
    { itemId: 1011, quantity: 1 },
  ])
    assert.equal(consume.safeParse(value).success, false);
});

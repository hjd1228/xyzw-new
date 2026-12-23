import test from "node:test";
import assert from "node:assert/strict";
import { bon } from "../bon/codec.js";
import { requestSchema, commands } from "./registry.js";
import {
  roleOperationCommands,
  type RoleOperationCommand,
} from "./roleOperations.js";
import { automationReadNames } from "./automation.js";

const cases = {
  artifact_unload: { heroId: 101 },
  book_upgrade: { heroId: 102 },
  club_replacereward: { rewardIdx: 0 },
  equipment_cancelenchant: {
    heroId: 103,
    part: 2,
    enchantUId: "9007199254740993",
  },
  equipment_changequench: { heroId: 104, part: 1 },
  equipment_enchant: {
    tarHeroId: 105,
    oriHeroId: 106,
    oriPart: 3,
    oriQuenchId: 0,
  },
  evotower_buyenergy: { energy: 5 },
  evotower_claimlegionprivilege: {},
  evotower_claimtask: { taskId: 2 },
  hero_batchsetlevel: { levelMap: { "101": 20, "102": 50 } },
  hero_exchange: { heroId: 101, targetHeroId: 102 },
  hero_heroupgradelevel: { heroId: 101, upgradeNum: 10 },
  hero_heroupgradeorder: { heroId: 101 },
  hero_heroupgradestar: { heroId: 101 },
  hero_rebirth: { heroId: 102 },
  legion_research: { researchId: 614, isMax: true },
  legion_resetresearch: { advanced: false, type: 3 },
  mergebox_automergeitem: { actType: 1 },
  mergebox_claimcostprogress: { actType: 1 },
  pearl_exchangeskill: { pearlId1: 3, pearlId2: 5 },
  pearl_replaceskill: { pearlId: 3, skillId: 1002 },
  pearl_unloadskill: { pearlId: 4 },
  trump_change: { heroId: 109 },
} satisfies Record<RoleOperationCommand, object>;
test("23 mutations have exact allowlisted BON payloads and never join read-only inspection", () => {
  assert.equal(Object.keys(roleOperationCommands).length, 23);
  assert.deepEqual(
    Object.keys(roleOperationCommands).sort(),
    Object.keys(cases).sort(),
  );
  for (const [key, payload] of Object.entries(cases)) {
    const command = key as RoleOperationCommand;
    assert.ok(requestSchema.safeParse({ command, payload }).success, command);
    assert.equal(
      requestSchema.safeParse({ command, payload: { ...payload, extra: 1 } })
        .success,
      false,
      command,
    );
    assert.ok(!(automationReadNames as readonly string[]).includes(key));
    const body = commands[command].payload.parse(payload);
    const wire = bon.decode(bon.encode(body));
    assert.deepEqual(
      wire,
      command === "equipment_cancelenchant"
        ? { ...payload, enchantUId: 9007199254740993n }
        : payload,
    );
    assert.deepEqual(
      commands[command].response.parse({
        success: true,
        role: { credentials: "omit" },
        extra: true,
      }),
      { success: true },
    );
    assert.throws(() => commands[command].response.parse({ code: 1 }));
  }
  const map = commands.hero_batchsetlevel.payload.parse(
    cases.hero_batchsetlevel,
  ).levelMap;
  assert.ok(map instanceof Map);
  assert.deepEqual(
    [...map],
    [
      [101, 20],
      [102, 50],
    ],
  );
});
test("zero scope, duplicate identities, unsafe numbers and optional-cost flags are rejected", () => {
  const invalid: Record<RoleOperationCommand, object> = {
    artifact_unload: { heroId: 0 },
    book_upgrade: { heroId: 600 },
    club_replacereward: { rewardIdx: -1 },
    equipment_cancelenchant: {
      heroId: 101,
      part: 2,
      enchantUId: "9223372036854775808",
    },
    equipment_changequench: { heroId: 101, part: 5 },
    equipment_enchant: {
      tarHeroId: 101,
      oriHeroId: 101,
      oriPart: 1,
      oriQuenchId: 0,
    },
    evotower_buyenergy: { energy: 10000 },
    evotower_claimlegionprivilege: { level: 4 },
    evotower_claimtask: { taskId: 4 },
    hero_batchsetlevel: {
      levelMap: { 101: 1, 102: 2, 103: 3, 104: 4, 105: 5, 106: 6 },
    },
    hero_exchange: { heroId: 101, targetHeroId: 101 },
    hero_heroupgradelevel: { heroId: 101, upgradeNum: 1000 },
    hero_heroupgradeorder: { heroId: 101, order: 4 },
    hero_heroupgradestar: { heroId: 101, quantity: 2 },
    hero_rebirth: { heroId: 101, confirm: true },
    legion_research: { researchId: 199, isMax: true },
    legion_resetresearch: { type: 1, advanced: true },
    mergebox_automergeitem: { actType: 2 },
    mergebox_claimcostprogress: { actType: 1, taskId: 3 },
    pearl_exchangeskill: { pearlId1: 3, pearlId2: 3 },
    pearl_replaceskill: { pearlId: 1, skillId: 0 },
    pearl_unloadskill: { pearlId: 0 },
    trump_change: { heroId: 101, unlock: true },
  };
  for (const [command, payload] of Object.entries(invalid))
    assert.equal(
      requestSchema.safeParse({ command, payload }).success,
      false,
      command,
    );
  for (const levelMap of [
    {},
    { "0101": 200 },
    { "101": 0 },
    { "102": 6001 },
    { "101": "2" },
    { 101: 2.2 },
    { constructor: 90 },
  ])
    assert.ok(
      !commands.hero_batchsetlevel.payload.safeParse({ levelMap }).success,
    );
});

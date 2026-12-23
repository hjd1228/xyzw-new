import { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { openDatabase } from "../db/client.js";
import { gameOperations } from "../db/schema/game.js";
import { createStubProtocolAdapter } from "@xyzw/shared";
import * as c from "@xyzw/contracts";
import {
  commands,
  isRoleOperation,
  type CommandName,
  type RoleOperationCommand,
} from "@xyzw/protocol";
import { fixture, account, env, key } from "./client.js";

export const operationTime = "2026-12-26T14:00:00+08:00";
const epoch = (date: string) => Date.parse(date) / 1000;
export function operationTables() {
  return {
    config: {
      COMMIT_ID: "test_operations",
      HeroOrder: {
        0: { id: 0, heroLv: 100, orderSpend: 50 },
        1: { id: 1, heroLv: 200, orderSpend: 200 },
        2: { id: 2, heroLv: 300, orderSpend: 500 },
      },
      HeroStarSpend: {
        4: {
          id: 4,
          starSpend: Array.from({ length: 30 }, (_, i) =>
            i < 5 ? 8 : 40,
          ),
        },
      },
      ConstantConf: {
        heroOrderItemId: 1003,
        legionCoin: 1014,
        researchResetCost: 20,
        evoTowerEnergyPrice: 20,
      },
      ClubWarScheduleConf: {
        5: { id: 5, startDate: "2026/12/18", endDate: "2027/01/14" },
      },
      ClubWarChestConf: {
        1: {
          id: 1,
          changeCost: { type: 3, itemId: 41004, value: 10 },
          drawCost: { type: 3, itemId: 41004, value: 90 },
        },
      },
      ClubWarConstantConf: { chestItemId: 41004 },
      EvoTowerScheduleConf: {
        20: {
          id: 20,
          evoTowerStart: epoch("2026-12-25T12:00:00+08:00"),
          evoTowerEnd: epoch("2026-12-31T23:59:59+08:00"),
        },
      },
      EvoTowerTaskConf: {
        1: { Id: 1, evoTowerTaskGroup: 1, evoTowerTaskType: 1, taskPara: 3 },
      },
      EvoTowerClubPrivilegeConf: {
        1: { Id: 1, memberNeed: 10 },
        2: { Id: 2, memberNeed: 15 },
      },
      ActMergeProgressConf: {
        251212207: { id: 251212207, actId: 251212, mergeItemId: 8 },
      },
      ActMergeItemCostProgressConf: {
        251212301: { id: 251212301, actId: 251212, costNum: 5 },
        251212302: { id: 251212302, actId: 251212, costNum: 10 },
      },
      ActMergeItemConf: Object.fromEntries(
        Array.from({ length: 12 }, (_, i) => [
          i + 1,
          {
            mergeItemId: i + 1,
            groupId: 1,
            nextLevelMergeItemId: i === 11 ? 0 : i + 2,
          },
        ]),
      ),
    },
    config_ap: {
      BookConf: { 1: { id: 1, heroId: 101, star: [3, 3, 3, 3] } },
      ResearchConf: {
        101: { ID: 101, work: 1, researchType: 0, researchMaxLevel: 3 },
        201: { ID: 201, work: 4, researchType: 0, researchMaxLevel: 2 },
      },
      LegionResearchConf: {
        1: {
          ID: 1,
          researchID: 101,
          researchLv: 1,
          researchCoinCost: 5000,
          researchCost: 12,
        },
        2: {
          ID: 2,
          researchID: 101,
          researchLv: 2,
          researchCoinCost: 10000,
          researchCost: 24,
        },
        3: {
          ID: 3,
          researchID: 101,
          researchLv: 3,
          researchCoinCost: 20000,
          researchCost: 48,
        },
      },
    },
    level: {
      HeroLvSpend: Object.fromEntries(
        Array.from({ length: 300 }, (_, i) => [
          i + 1,
          { id: i + 1, LvSpend: 17 },
        ]),
      ),
    },
  };
}
function equipment(base: number) {
  return {
    1: {
      curQuenchId: 0,
      enchantUId: base,
      enchantUId2: base + 1,
      level: base,
      quenches: Array.from({ length: 5 }, (_, i) => ({ colorId: i + 2 })),
      quenches2: [],
    },
  };
}
export function operationState() {
  const role = {
    roleId: 542,
    legionId: 77,
    lord: { level: 120 },
    gold: 500000,
    diamond: 2000,
    items: {
      701: { quantity: 80 },
      1003: { quantity: 200 },
      1014: { quantity: 500 },
      41004: { quantity: 100 },
    },
    heroes: {
      101: {
        heroId: 101,
        level: 80,
        order: 0,
        star: 4,
        color: 4,
        heroFragmentId: 701,
        maxStar: 30,
        bookStar: 1,
        artifactId: 61,
        pearlId: 11,
        equipment: equipment(21),
        trumpId: 17,
        trumpId2: 73,
        curTrump: 1,
      },
      102: { heroId: 102, level: 65, order: 0, equipment: equipment(41) },
      103: { heroId: 103, level: 100, order: 0, equipment: equipment(51) },
      104: {
        heroId: 104,
        level: 55,
        order: 0,
        equipment: equipment(71),
        battleTeamSlot: -1,
      },
    },
    battleTeam: { 0: { heroId: 101 }, 1: { heroId: 102 }, 2: { heroId: 103 } },
    pearlMap: {
      11: { skillId: 9, artifactId: 61 },
      12: { skillId: 14, artifactId: 0 },
    },
    pearlSkillStorage: { 15: 2 } as Record<number, number>,
    enchantMap: {} as Record<string, number>,
    legionResearch: { 101: 1, 201: 2 },
    private: "hidden-game-details",
  };
  const tower = {
    roleId: 542,
    energy: 5,
    towerId: 400,
    taskMap: { "261226": { 1: 3 } },
    taskClaimMap: { "261226": { 1: 0 } },
    legionPrivilege: { 1: 0 },
  };
  const camp = {
    club: { legionId: 77, phase: "261221" },
    siege: {
      roleId: 542,
      boxId: 1,
      poolRewards: [
        { type: 3, itemId: 1001, value: 8 },
        { type: 3, itemId: 1011, value: 12 },
      ],
    },
  };
  const members = {
    legionId: 77,
    memberScores: Object.fromEntries(
      Array.from({ length: 10 }, (_, i) => [i + 21, 10]),
    ),
  };
  const cell = (id: number) => ({
    gridType: 2,
    gridItemId: id,
    gridConfId: 0,
    isLock: false,
  });
  const board = {
    actType: 1,
    actId: 251212,
    roleId: 542,
    taskMap: { 251212207: 1 },
    costTotalCnt: 8,
    costClaimCnt: 0,
    gridMap: { 0: { 0: cell(1), 1: cell(1) } },
  };
  return { role, tower, camp, members, board };
}
export type SimulatedGame = ReturnType<typeof operationState>;
export type Example = {
  operation: c.GameOperation;
  command: RoleOperationCommand;
  payload: Record<string, unknown>;
  prepare?: (game: SimulatedGame) => void;
  apply: (game: SimulatedGame) => void;
};
export const examples: Example[] = [
  {
    operation: { kind: "artifact.unload", heroId: 101 },
    command: "artifact_unload",
    payload: { heroId: 101 },
    apply: ({ role }) => {
      role.heroes[101].artifactId = 0;
      role.heroes[101].pearlId = 0;
      role.pearlMap[11].artifactId = 0;
    },
  },
  {
    operation: { kind: "book.upgrade", heroId: 101 },
    command: "book_upgrade",
    payload: { heroId: 101 },
    apply: ({ role }) => {
      role.heroes[101].bookStar++;
    },
  },
  {
    operation: { kind: "hero.upgradeStar", heroId: 101 },
    command: "hero_heroupgradestar",
    payload: { heroId: 101 },
    apply: ({ role }) => {
      role.heroes[101].star++;
      role.items[701].quantity -= 8;
    },
  },
  {
    operation: { kind: "camp.replaceReward", index: 1 },
    command: "club_replacereward",
    payload: { rewardIdx: 1 },
    apply: ({ role, camp }) => {
      camp.siege.poolRewards[1]!.itemId = 1012;
      role.items[41004].quantity -= 10;
    },
  },
  {
    operation: {
      kind: "equipment.cancelEnchant",
      heroId: 101,
      part: 1,
      face: 0,
    },
    command: "equipment_cancelenchant",
    payload: { heroId: 101, part: 1, enchantUId: "21" },
    prepare: ({ role }) => {
      role.enchantMap[21] = 41;
    },
    apply: ({ role }) => {
      delete role.enchantMap[21];
    },
  },
  {
    operation: { kind: "equipment.switchQuench", heroId: 101, part: 1 },
    command: "equipment_changequench",
    payload: { heroId: 101, part: 1 },
    apply: ({ role }) => {
      role.heroes[101].equipment[1].curQuenchId = 1;
    },
  },
  {
    operation: {
      kind: "equipment.enchant",
      heroId: 101,
      targetHeroId: 102,
      part: 1,
      face: 0,
    },
    command: "equipment_enchant",
    payload: { oriHeroId: 101, tarHeroId: 102, oriPart: 1, oriQuenchId: 0 },
    apply: ({ role }) => {
      role.enchantMap[21] = 41;
    },
  },
  {
    operation: { kind: "tower.buyEnergy", energy: 3 },
    command: "evotower_buyenergy",
    payload: { energy: 3 },
    apply: ({ role, tower }) => {
      tower.energy += 3;
      role.diamond -= 60;
    },
  },
  {
    operation: { kind: "tower.claimPrivilege" },
    command: "evotower_claimlegionprivilege",
    payload: {},
    apply: ({ tower }) => {
      tower.legionPrivilege[1] = 1;
    },
  },
  {
    operation: { kind: "tower.claimTask", taskId: 1 },
    command: "evotower_claimtask",
    payload: { taskId: 1 },
    apply: ({ tower }) => {
      tower.taskClaimMap["261226"][1] = 1;
    },
  },
  {
    operation: {
      kind: "hero.setLevels",
      levels: [
        { heroId: 101, level: 85 },
        { heroId: 102, level: 70 },
      ],
    },
    command: "hero_batchsetlevel",
    payload: { levelMap: { "101": 85, "102": 70 } },
    apply: ({ role }) => {
      role.gold -= 170;
      role.heroes[101].level = 85;
      role.heroes[102].level = 70;
    },
  },
  {
    operation: { kind: "hero.exchange", heroId: 101, targetHeroId: 102 },
    command: "hero_exchange",
    payload: { heroId: 101, targetHeroId: 102 },
    apply: ({ role }) => {
      const a = role.heroes[101],
        b = role.heroes[102];
      [a.level, b.level] = [b.level, a.level];
      [a.equipment, b.equipment] = [b.equipment, a.equipment];
    },
  },
  {
    operation: { kind: "hero.upgradeLevel", heroId: 101, levels: 5 },
    command: "hero_heroupgradelevel",
    payload: { heroId: 101, upgradeNum: 5 },
    apply: ({ role }) => {
      role.gold -= 85;
      role.heroes[101].level += 5;
    },
  },
  {
    operation: { kind: "hero.upgradeOrder", heroId: 103 },
    command: "hero_heroupgradeorder",
    payload: { heroId: 103 },
    apply: ({ role }) => {
      role.heroes[103].order = 1;
      role.items[1003].quantity -= 50;
    },
  },
  {
    operation: { kind: "hero.rebirth", heroId: 104 },
    command: "hero_rebirth",
    payload: { heroId: 104 },
    apply: ({ role }) => {
      role.heroes[104].level = 1;
    },
  },
  {
    operation: { kind: "research.upgrade", researchId: 101, mode: "max" },
    command: "legion_research",
    payload: { researchId: 101, isMax: true },
    apply: ({ role }) => {
      role.legionResearch[101] = 3;
      role.gold -= 30000;
      role.items[1014].quantity -= 72;
    },
  },
  {
    operation: { kind: "research.reset", type: 4 },
    command: "legion_resetresearch",
    payload: { type: 4, advanced: false },
    apply: ({ role }) => {
      role.legionResearch[201] = 0;
      role.diamond -= 20;
    },
  },
  {
    operation: { kind: "merge.auto" },
    command: "mergebox_automergeitem",
    payload: { actType: 1 },
    apply: ({ board }) => {
      board.gridMap[0][0].gridItemId = 2;
      board.gridMap[0][1].gridItemId = 0;
    },
  },
  {
    operation: { kind: "merge.claimCost" },
    command: "mergebox_claimcostprogress",
    payload: { actType: 1 },
    apply: ({ board }) => {
      board.costClaimCnt = 5;
    },
  },
  {
    operation: { kind: "pearl.exchangeSkill", pearlId: 11, targetPearlId: 12 },
    command: "pearl_exchangeskill",
    payload: { pearlId1: 11, pearlId2: 12 },
    apply: ({ role }) => {
      role.pearlMap[11].skillId = 14;
      role.pearlMap[12].skillId = 9;
    },
  },
  {
    operation: { kind: "pearl.replaceSkill", pearlId: 11, skillId: 15 },
    command: "pearl_replaceskill",
    payload: { pearlId: 11, skillId: 15 },
    apply: ({ role }) => {
      role.pearlMap[11].skillId = 15;
      role.pearlSkillStorage[15]!--;
    },
  },
  {
    operation: { kind: "pearl.unloadSkill", pearlId: 11 },
    command: "pearl_unloadskill",
    payload: { pearlId: 11 },
    apply: ({ role }) => {
      role.pearlMap[11].skillId = 0;
      role.pearlSkillStorage[9] = 1;
    },
  },
  {
    operation: { kind: "crystal.switch", heroId: 101 },
    command: "trump_change",
    payload: { heroId: 101 },
    apply: ({ role }) => {
      const h = role.heroes[101];
      [h.trumpId, h.trumpId2] = [h.trumpId2, h.trumpId];
      h.curTrump = 2;
    },
  },
];
export const example = (kind: c.GameOperationKind) =>
  examples.find((sample) => sample.operation.kind === kind)!;
export function confirmation(
  preview: c.GameOperationReady,
): c.GameOperationExecute {
  return {
    requestId: preview.requestId,
    operation: preview.operation,
    expectedGameRoleId: preview.gameRoleId,
    confirm: true,
    acceptedRisk: preview.risk,
    acceptedCosts: preview.costs.map(({ balance: _, ...rest }) => rest),
  };
}

export async function setupOperations(
  t: TestContext,
  sample: Example = example("tower.buyEnergy"),
) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(operationTime) });
  const db = openDatabase(":memory:");
  const game = operationState(),
    tables = operationTables();
  sample.prepare?.(game);
  const state = {
    version: "test_operations",
    calls: [] as string[],
    loads: [] as string[],
    connections: 0,
    writes: [] as { command: string; payload: unknown }[],
    sentPending: false,
    mutate: true,
    drop: false,
    reject: false,
    breakRead: false,
    noTables: false,
    hook: async (_cmd: string) => {},
    apply: sample.apply,
  };
  const client = fixture(t, undefined, {
    env: { ...env(), TASK_CRON_ENABLED: "false" },
    db,
    dailyConfigTransport: async (req) => {
      assert.equal(req.url.origin, "https://xxz-xyzw-res.hortorgames.com");
      assert.equal(req.redirects, 0);
      const name = req.url.pathname.split("/").at(-1)?.replace(".json", "");
      if (name !== "config" && name !== "config_ap" && name !== "level")
        throw new Error("unexpected table");
      state.loads.push(name);
      return {
        status: state.noTables ? 503 : 200,
        headers: {},
        body: Buffer.from(JSON.stringify(tables[name])),
      };
    },
    adapter: {
      ...createStubProtocolAdapter(),
      getStatus: () => "disconnected",
      async connect() {
        state.connections++;
      },
      async sendCommand(_id, { command, payload }) {
        state.calls.push(command);
        commands[command as CommandName].payload.parse(payload ?? {});
        if (isRoleOperation(command)) {
          const row = db
            .select()
            .from(gameOperations)
            .orderBy(gameOperations.id)
            .all()
            .at(-1);
          state.sentPending =
            row?.pending === true && row.receipt.status === "pending";
          state.writes.push({ command, payload });
          await state.hook(command);
          if (state.mutate) state.apply(game);
          if (state.drop)
            return { command, ok: false, errorMessage: "hidden-game-details" };
          return {
            command,
            ok: true,
            data: {
              success: !state.reject,
              extra: "hidden-game-details",
              reward: [{ type: 3, itemId: 1013, value: 1 }],
            },
          };
        }
        await state.hook(command);
        if (state.breakRead && state.writes.length)
          throw new Error("hidden-game-details");
        let data: unknown;
        switch (command) {
          case "role_getroleinfo":
            data = { role: game.role };
            break;
          case "system_getdatabundlever":
            data = { dataBundleVer: state.version };
            break;
          case "club_getinfo":
            data = game.camp;
            break;
          case "evotower_getinfo":
            data = { evoTower: game.tower };
            break;
          case "evotower_getlegionjoinmembers":
            data = game.members;
            break;
          case "mergebox_getinfo":
            data = { mergeBox: game.board };
            break;
          default:
            throw new Error("Unexpected command");
        }
        return { command, ok: true, data: structuredClone(data) };
      },
    },
  });
  const a = await client();
  const user = account();
  await a.call("register", 200, user);
  const add = async (name: string) =>
    c.RoleSummarySchema.parse(
      await a.call("/roles", 200, { name, server: "1服", rawToken: key() }),
    ).id;
  const id = await add("Subject");
  const base = "/game/roles/" + id + "/operations";
  const preview = async (operation: c.GameOperation = sample.operation) =>
    c.GameOperationPreviewSchema.parse(
      await a.call(base + "/preview", 200, { operation }),
    );
  const ready = async (operation: c.GameOperation = sample.operation) => {
    const result = await preview(operation);
    assert.equal(
      result.status,
      "ready",
      operation.kind + " " + ("reason" in result ? result.reason : ""),
    );
    return result;
  };
  const execute = async (p: c.GameOperationReady) =>
    c.GameOperationReceiptSchema.parse(
      await a.call(base + "/execute", 200, confirmation(p)),
    );
  const get = async (requestId: string) =>
    c.GameOperationReceiptSchema.parse(
      await a.call(base + "/" + requestId, 200, undefined, "GET"),
    );
  const verify = async (requestId: string) =>
    c.GameOperationVerificationSchema.parse(
      await a.call(base + "/" + requestId + "/verify", 200, {}),
    );
  return {
    a,
    user,
    client,
    db,
    state,
    game,
    tables,
    base,
    add,
    id,
    preview,
    ready,
    execute,
    get,
    verify,
  };
}

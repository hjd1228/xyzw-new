import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { defaultCampStrategy, RoleSettingValuesSchema } from "@xyzw/contracts";
import { commands } from "@xyzw/protocol";
import type { Send } from "../modules/game/actions.js";
import { runCamp } from "./camp.js";

function setup(t: TestContext) {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-12-15T12:00:00+08:00"),
  });
  const stored = {
    roleId: randomUUID(),
    strategy: { ...defaultCampStrategy(), enabled: true },
    updatedAt: new Date().toISOString(),
  };
  const settings = RoleSettingValuesSchema.parse({
    "club.campAutoChallenge": true,
  });
  const defender = (roleId: number) => ({
    roleId,
    challengeCnt: 1,
    failCnt: 0,
  });
  const state = {
    used: 6,
    advance: 1,
    nodeAdvance: 1,
    failAdvance: 0,
    first: defender(101),
    phase: "261214",
    teamId: 102,
    onTeam: () => {},
    onRead: () => {},
    onAttack: () => {},
  };
  const calls: string[] = [],
    attacks: number[] = [],
    messages: string[] = [];
  const nodeProgress = new Map<number, { challenges: number; failures: number }>();
  const withProgress = (node: number, entry: ReturnType<typeof defender>) => {
    const progress = nodeProgress.get(node);
    return {
      ...entry,
      challengeCnt: entry.challengeCnt + (progress?.challenges ?? 0),
      failCnt: entry.failCnt + (progress?.failures ?? 0),
    };
  };
  const send: Send = async (command, payload) => {
    calls.push(command);
    commands[command].payload.parse(payload ?? {});
    switch (command) {
      case "club_getinfo":
        state.onRead();
        return {
          siege: { attackMap: { 261215: { attackCnt: state.used } } },
          club: {
            dan: 4,
            phase: state.phase,
            oppoMap: {
              1: { defenders: { 1: defender(999) } },
              2: {
                defenders: {
                  1: withProgress(1, state.first),
                  2: withProgress(2, defender(102)),
                  3: withProgress(3, defender(103)),
                  4: withProgress(4, defender(104)),
                },
              },
            },
          },
        };
      case "club_gettargetteam":
        state.onTeam();
        return {
          targetId: payload?.targetId,
          team: { heroes: [state.teamId] },
        };
      case "presetteam_getinfo":
        return {
          presetTeamInfo: {
            useTeamId: 1,
            presetTeamInfo: { 1: { teamInfo: { 0: 108 } } },
          },
        };
      case "role_getroleinfo":
        return { role: { lordWeaponId: 3 } };
      case "club_attack": {
        attacks.push(Number(payload?.targetId));
        assert.equal(payload?.useItem, false);
        state.used += state.advance;
        const node = Number(payload?.nodeId);
        const previous = nodeProgress.get(node);
        nodeProgress.set(node, {
          challenges: (previous?.challenges ?? 0) + state.nodeAdvance,
          failures: (previous?.failures ?? 0) + state.failAdvance,
        });
        state.onAttack();
        return {};
      }
      default:
        throw Error("unexpected command");
    }
  };
  const run = () =>
    runCamp(
      send,
      () => settings,
      () => structuredClone(stored),
      (m) => messages.push(m),
    );
  return { run, stored, settings, state, calls, attacks, messages };
}

test("default and custom strategies use only today and at most three unique candidates", async (t) => {
  const s = setup(t);
  await s.run();
  assert.deepEqual(s.attacks, [101, 102, 103]);
  s.state.used = 9;
  s.stored.strategy.enabled = false;
  await s.run();
  assert.deepEqual(s.attacks, [101, 102, 103, 101]);
});
test("B1 never falls back after empty filters, insufficient attempts or disabled automation", async (t) => {
  const s = setup(t);
  s.stored.strategy.lanes = ["bottom"];
  await s.run();
  s.stored.strategy.lanes = ["top"];
  s.stored.strategy.reserveCount = 4;
  await s.run();
  s.stored.strategy.reserveCount = 0;
  s.settings["club.campAutoChallenge"] = false;
  await s.run();
  assert.deepEqual(s.calls, ["club_getinfo", "club_getinfo", "club_getinfo"]);
  assert.ok(s.messages.some((m) => m.includes("没有符合条件的目标")));
});
test("B1 rechecks target, counters, settings version, lineup and reserve before each attempt", async (t) => {
  const s = setup(t);
  const { state, settings, stored } = s;
  for (const change of [
    () => {
      state.first.roleId = 111;
    },
    () => {
      state.first.challengeCnt++;
    },
    () => {
      state.used = 9;
    },
    () => {
      settings["club.campAutoChallenge"] = false;
    },
    () => {
      settings["club.campFormation"] = "2";
    },
    () => {
      stored.updatedAt = new Date(Date.now() + 1).toISOString();
    },
  ]) {
    state.first = { roleId: 101, challengeCnt: 1, failCnt: 0 };
    state.used = 6;
    settings["club.campAutoChallenge"] = true;
    settings["club.campFormation"] = "1";
    stored.strategy.reserveCount = 1;
    state.onTeam = change;
    await s.run();
    assert.deepEqual(s.attacks, []);
  }
  let count = 0;
  stored.strategy.targetLineups = [[102]];
  state.onTeam = () => {
    if (++count === 5) state.teamId = 107;
  };
  await s.run();
  assert.deepEqual(s.attacks, []);
  assert.equal(count, 5);
});
test("B1 stale result or an ambiguous progress change stops before a second attempt", async (t) => {
  const s = setup(t);
  s.state.advance = 0;
  await assert.rejects(s.run(), /Unconfirmed/);
  assert.deepEqual(s.attacks, [101]);
  s.state.advance = 2;
  await assert.rejects(s.run(), /Unconfirmed/);
  assert.deepEqual(s.attacks, [101, 101]);
  s.state.onTeam = () => t.mock.timers.tick(10 * 3600000);
  await s.run();
  assert.deepEqual(s.attacks, [101, 101]);
});
test("B1 plan never substitutes a new target after the first confirmed attempt", async (t) => {
  const s = setup(t);
  s.state.onAttack = () => {
    s.stored.updatedAt = new Date(Date.now() + 1).toISOString();
  };
  await s.run();
  assert.deepEqual(s.attacks, [101]);
  assert.equal(s.state.used, 7);
});
test("camp stops when the week or selected target cannot be read back", async (t) => {
  for (const [nodeAdvance, failAdvance] of [[0, 0], [2, 0], [1, 2]]) {
    await t.test(`node/failure counters ${nodeAdvance}/${failAdvance}`, async (child) => {
      const { run, state, attacks } = setup(child);
      Object.assign(state, { nodeAdvance, failAdvance });
      await assert.rejects(run(), /Unconfirmed camp progress/);
      assert.deepEqual(attacks, [101]);
    });
  }
  await t.test("node identity changes", async (child) => {
    const current = setup(child);
    current.state.onAttack = () => {
      current.state.first.roleId = 150;
    };
    await assert.rejects(current.run(), /Unconfirmed camp progress/);
    assert.deepEqual(current.attacks, [101]);
  });
  await t.test("the read explicitly belongs to the previous week", async (child) => {
    const stale = setup(child);
    stale.state.phase = "261207";
    await stale.run();
    assert.deepEqual(stale.attacks, []);
    assert.ok(stale.messages.some((message) => message.includes("资料已过期")));
  });
});
test("camp logs the selected node and result once personal and node counters agree", async (t) => {
  const { run, state, attacks, messages } = setup(t);
  state.used = 8;
  state.onAttack = () => {
    state.failAdvance = 1;
  };
  await run();
  assert.deepEqual(attacks, [101, 102]);
  assert.deepEqual(messages, [
    "营地节点 1 目标 101 已确认胜利",
    "营地节点 2 目标 102 已确认失败",
  ]);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { commands } from "@xyzw/protocol";
import { RoleSettingValuesSchema } from "@xyzw/contracts";
import { runCamp } from "./camp.js";
import type { Send } from "../modules/game/actions.js";
import { shanghaiDay } from "../modules/game/reports.js";

function setup(initial: number, advance = true) {
  const settings = RoleSettingValuesSchema.parse({
    "club.campAutoChallenge": true,
    "club.campClaimTasks": true,
    "club.campFormation": "3",
  });
  const day = shanghaiDay().slice(2).replaceAll("-", "");
  let attacks = initial;
  const targets: number[] = [],
    claimed: number[] = [];
  const send: Send = async (command, payload) => {
    commands[command].payload.parse(payload ?? {});
    switch (command) {
      case "club_getinfo":
        return {
          siege: { attackMap: { [day]: { attackCnt: attacks } } },
          club: {
            oppoMap: {
              1: {
                defenders: {
                  1: { roleId: 11, defeated: true },
                  2: { roleId: 12 },
                  3: { roleId: 13 },
                  4: { roleId: 14 },
                  5: { roleId: 15 },
                },
              },
            },
          },
        };
      case "presetteam_getinfo":
        return {
          presetTeamInfo: {
            presetTeamInfo: { 3: { teamInfo: { 1: { heroId: 99 } } } },
          },
        };
      case "role_getroleinfo":
        return {
          role: {
            lordWeaponId: 5,
            siege: {
              taskProgress: { 1: 1, 2: 0, 3: 1, 4: 3 },
              taskClaimedMap: { 1: 1 },
            },
          },
        };
      case "club_gettargetteam":
        return {};
      case "club_attack":
        assert.equal(payload?.useItem, false);
        assert.deepEqual(payload?.teamSetParams, {
          battleTeam: { 1: 99 },
          petUId: "",
          lordWeaponId: 5,
        });
        targets.push(Number(payload?.targetId));
        if (advance) attacks++;
        return {};
      case "club_taskclaim":
        claimed.push(Number(payload?.confId));
        return {};
      default:
        throw new Error("Unexpected command");
    }
  };
  return {
    invoke: () => runCamp(send, () => settings),
    targets,
    claimed,
    settings,
  };
}
test("camp respects available attempts and claim progress", async () => {
  const last = setup(9);
  await last.invoke();
  assert.deepEqual(last.targets, [12]);
  assert.deepEqual(last.claimed, [3, 4]);
  const many = setup(0);
  await many.invoke();
  assert.deepEqual(many.targets, [12, 13, 14]);
  const off = setup(0);
  off.settings["club.campAutoChallenge"] = false;
  off.settings["club.campClaimTasks"] = false;
  await off.invoke();
  assert.deepEqual(off.targets, []);
  assert.deepEqual(off.claimed, []);
});
test("camp stops after an unconfirmed challenge", async () => {
  const stale = setup(0, false);
  await assert.rejects(stale.invoke(), /did not increase/);
  assert.deepEqual(stale.targets, [12]);
  assert.deepEqual(stale.claimed, []);
});

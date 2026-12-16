import test from "node:test";
import assert from "node:assert/strict";
import { commands } from "@xyzw/protocol";
import { fillMonthly, monthlyPeriod } from "./monthly.js";
import type { Send } from "./actions.js";

function setup() {
  const state = { fish: 302, arena: 238, active: 2, partial: false };
  const calls: string[] = [];
  const send: Send = async (command, payload) => {
    commands[command].payload.parse(payload ?? {});
    calls.push(command);
    switch (command) {
      case "activity_get":
        return {
          body: {
            activity: {
              myMonthInfo: { 2: { num: state.fish } },
              myArenaInfo: { num: state.arena },
            },
          },
        };
      case "presetteam_getinfo":
        return { presetTeamInfo: { useTeamId: state.active } };
      case "presetteam_saveteam":
        state.active = Number(payload?.teamId);
        break;
      case "arena_getareatarget":
        return { list: [{ roleId: 123 }] };
      case "fight_startareaarena":
        assert.equal(state.active, 4);
        state.arena++;
        break;
      case "artifact_lottery":
        state.fish += state.partial ? 3 : Number(payload?.lotteryNumber);
        break;
      default:
        throw new Error("Unexpected command");
    }
    return {};
  };
  return { state, calls, send };
}
const request = {
  actionId: "monthly.fill",
  fish: 320,
  arena: 240,
  teamId: 4,
} as const;
test("month length, batch caps and arena lineup restoration", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2028-02-29T06:00:00+08:00"),
  });
  const { state, calls, send } = setup();
  assert.deepEqual(monthlyPeriod(), {
    day: 29,
    days: 29,
    date: "2028-02-29",
    arenaOpen: true,
  });
  const result = await fillMonthly(send, request);
  assert.deepEqual(result.completed, { fish: 18, arena: 2 });
  assert.equal(result.stoppedReason, undefined);
  assert.equal(state.active, 2);
  assert.equal(calls.filter((c) => c === "presetteam_saveteam").length, 2);
  assert.equal(calls.filter((c) => c === "artifact_lottery").length, 2);
  calls.length = 0;
  await fillMonthly(send, request);
  assert.deepEqual(calls, ["activity_get"]);
});
test("partial progress is reported once without resending or switching teams", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-12-14T12:00:00+08:00"),
  });
  const { state, calls, send } = setup();
  state.partial = true;
  const result = await fillMonthly(send, request);
  assert.deepEqual(result.completed, { fish: 3, arena: 0 });
  assert.equal(result.stoppedReason, "progress_mismatch");
  assert.deepEqual(calls, ["activity_get", "artifact_lottery", "activity_get"]);
});
test("arena closes during target lookup and the original team is restored", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-12-14T21:59:59+08:00"),
  });
  const { state, calls, send } = setup();
  const result = await fillMonthly(
    async (cmd, payload) => {
      if (cmd === "arena_getareatarget") t.mock.timers.tick(1000);
      return send(cmd, payload);
    },
    { ...request, fish: 0 },
  );
  assert.equal(result.stoppedReason, "arena_closed");
  assert.equal(result.period.arenaOpen, false);
  assert.equal(state.active, 2);
  assert.ok(!calls.includes("fight_startareaarena"));
  calls.length = 0;
  await fillMonthly(send, { ...request, fish: 0 });
  assert.deepEqual(calls, ["activity_get"]);
});
test("month change after sending halts consumption without counting unconfirmed progress", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-12-31T23:59:59+08:00"),
  });
  const { calls, send } = setup();
  const result = await fillMonthly(async (cmd, payload) => {
    if (cmd === "artifact_lottery") t.mock.timers.tick(1000);
    return send(cmd, payload);
  }, request);
  assert.equal(result.stoppedReason, "period_changed");
  assert.equal(result.progress.fish, 302);
  assert.equal(result.completed.fish, 0);
  assert.deepEqual(calls, ["activity_get", "artifact_lottery"]);
});

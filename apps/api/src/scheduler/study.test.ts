import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { commands } from "@xyzw/protocol";
import { weeklyQuiz } from "./study.js";
import { mapById } from "../test/automation.js";
import type { Send } from "../modules/game/actions.js";

function setup(t: TestContext) {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-12-15T12:00:00+08:00"),
  });
  const rows = [
    {
      id: 201,
      question: "Example",
      questionType: 1,
      optionA: "",
      optionB: "",
      correctOption: 2,
    },
    {
      id: 202,
      question: "Second",
      questionType: 1,
      optionA: "",
      optionB: "",
      correctOption: 1,
    },
  ];
  const current = {
    COMMIT_ID: "approved",
    StudyConf: mapById(rows),
    StudyRewardConf: mapById(
      Array.from({ length: 10 }, (_, i) => ({
        id: i + 1,
        actId: 1,
        correctNum: i + 1,
        periodType: 2,
      })),
    ),
  };
  const questions = rows.map(({ id, question }) => ({ id, question }));
  const state = {
    active: true,
    count: 0,
    reservations: 0,
    ver: "approved",
    available: true,
  };
  const calls: string[] = [],
    warnings: string[] = [];
  const send: Send = async (command, payload) => {
    calls.push(command);
    commands[command].payload.parse(payload ?? {});
    if (command === "role_getroleinfo")
      return {
        role: {
          study: {
            beginTime: Math.floor(Date.now() / 1000),
            maxCorrectNum: state.count,
          },
        },
      };
    if (command === "system_getdatabundlever")
      return { dataBundleVer: state.ver };
    if (command === "study_startgame")
      return { role: { study: { id: 7 } }, questionList: questions };
    if (command === "study_answer") {
      assert.deepEqual(payload?.option, [state.count === 0 ? 2 : 1]);
      state.count++;
      return {};
    }
    if (command === "study_claimreward") return {};
    assert.fail(command);
  };
  const run = (local = new Map<string, number>(), useTable = true) =>
    weeklyQuiz(
      send,
      local,
      () => state.active,
      () => ++state.reservations === 1,
      (msg) => warnings.push(msg),
      useTable
        ? async () => {
            if (!state.available) throw Error("no table");
            return current;
          }
        : undefined,
    );
  return { run, current, questions, state, calls, warnings };
}
test("optional versioned weekly quiz verifies every ID and text before the first answer", async (t) => {
  const f = setup(t);
  await f.run(new Map(), false);
  assert.equal(f.calls.length, 0);
  await f.run();
  assert.equal(f.state.count, 2);
  assert.deepEqual(f.calls.slice(-5), [
    "study_answer",
    "study_answer",
    "role_getroleinfo",
    "study_claimreward",
    "study_claimreward",
  ]);
});
for (const bad of [
  "conflict",
  "text",
  "id",
  "release",
  "missing",
  "reward",
  "duplicate",
] as const)
  test("an ambiguous quiz is never answered: " + bad, async (t) => {
    const f = setup(t);
    if (bad === "text") f.questions[1]!.question = "Changed";
    if (bad === "id") f.questions[1]!.id = 203;
    if (bad === "release") f.state.ver = "other";
    if (bad === "missing") f.state.available = false;
    if (bad === "reward") f.current.StudyRewardConf[3]!.correctNum = 4;
    if (bad === "duplicate") f.current.StudyConf[202]!.question = "e x ample";
    await f.run(new Map(bad === "conflict" ? [["second", 2]] : []));
    assert.equal(f.state.count, 0);
    assert.ok(!f.calls.includes("study_claimreward"));
    assert.ok(f.warnings.length);
    if (["release", "missing", "reward", "duplicate"].includes(bad)) {
      assert.equal(f.state.reservations, 0);
      assert.ok(!f.calls.includes("study_startgame"));
    }
  });

import { test } from "node:test";
import assert from "node:assert/strict";
import { GameFailure } from "../gameFailure.js";
import { taskCommands } from "./commands.js";
import { taskFailure } from "./report.js";
import type { InitialProfileSession } from "./initialProfile.js";

const fast = "游戏服务拒绝请求（操作太快，请稍后再试）";
const reject = () => new GameFailure(fast, true);
const startupRejected = new GameFailure("游戏服务拒绝请求（错误码 200350）", true);

test("startup recovery stays bounded and does not chain into a throttle retry", async () => {
  const waits: number[] = [];
  let reads = 0;
  const session: InitialProfileSession = {
    connected: () => true, check: () => {}, reconnect: async () => assert.fail("do not reconnect on 200350"),
  };
  const trace = taskCommands(() => {}, new AbortController().signal, async ms => { waits.push(ms); }, session);
  const send = trace.forModule("daily-tasks", async () => { throw ++reads === 1 ? startupRejected : reject(); });
  await assert.rejects(send("role_getroleinfo"), { message: fast });
  assert.equal(reads, 2);
  assert.equal(waits.length, 1);
  assert.ok(waits[0]! >= 10000 && waits[0]! <= 20000);
});

test("startup recovery revalidates original connection, cancellation, local guard and Shanghai day", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T23:59:55+08:00") });
  for (const mode of ["socket", "cancel", "role", "day"]) {
    const controller = new AbortController();
    let connected = true, valid = true, reads = 0;
    const session: InitialProfileSession = {
      connected: () => connected,
      check: () => { if (!valid) throw new Error("disabled"); },
      reconnect: async () => assert.fail("do not reconnect on 200350"),
    };
    const trace = taskCommands(() => {}, controller.signal, async ms => {
      if (mode === "socket") connected = false;
      else if (mode === "cancel") controller.abort();
      else if (mode === "role") valid = false;
      else t.mock.timers.tick(ms);
    }, session);
    const send = trace.forModule("daily-tasks", async () => { reads++; throw startupRejected; });
    await assert.rejects(send("role_getroleinfo"));
    assert.equal(reads, 1, mode);
  }
});

test("an ambiguous write or an earlier query permanently disqualifies startup recovery", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T08:00:00+08:00") });
  const session: InitialProfileSession = {
    connected: () => true, check: () => {}, reconnect: async () => assert.fail("no reconnect"),
  };
  for (const before of ["role_getroleinfo", "system_claimhangupreward"] as const) {
    const calls: string[] = [];
    const trace = taskCommands(() => {}, new AbortController().signal, async () => assert.fail("no recovery wait"), session);
    const send = trace.forModule("daily-tasks", async command => {
      calls.push(command);
      if (calls.length > 1 || command === "system_claimhangupreward") throw startupRejected;
      return {};
    });
    if (before === "system_claimhangupreward") await assert.rejects(send(before));
    else await send(before);
    t.mock.timers.tick(4000);
    await assert.rejects(send("role_getroleinfo"));
    assert.deepEqual(calls, [before, "role_getroleinfo"]);
  }
});

test("unknown profile refusals report write context without retrying or reclassifying", async () => {
  for (const [code, afterWrite] of [["200350", false], ["400340", true]] as const) {
    let profiles = 0;
    const logs: string[] = [];
    const trace = taskCommands(message => logs.push(message), new AbortController().signal, async () => {});
    const send = trace.forModule("daily-tasks", async command => {
      if (command !== "role_getroleinfo") return {};
      profiles++;
      throw new GameFailure("游戏服务拒绝请求（错误码 " + code + "）", true);
    });
    if (afterWrite) await send("system_claimhangupreward");
    await assert.rejects(send("role_getroleinfo"));
    assert.equal(profiles, 1);
    assert.ok(logs.at(-1)?.includes(afterWrite ? "本轮不重放" : "尚未下发写操作"));
  }
});

test("camp defense lookups are reads even when a battle was skipped", async () => {
  const trace = taskCommands(() => {}, new AbortController().signal);
  const send = trace.forModule("camp-challenge", async () => ({}));
  await send("club_getinfo");
  await send("club_getdefenserecord", { targetId: 1, targetIsMirror: false });
  assert.equal(trace.readsOnly, true);
  await send("club_claimlevelreward");
  assert.equal(trace.readsOnly, false);
});

test("profile pacing spans modules but not roles, and calls always return fresh data", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-12-29T08:00:00+08:00"),
  });
  const delays: number[] = [];
  const create = () =>
    taskCommands(
      () => {},
      new AbortController().signal,
      async (delay) => {
        delays.push(delay);
        t.mock.timers.tick(delay);
      },
    );
  const one = create(),
    two = create();
  let count = 0;
  const read = async () => ++count;
  assert.equal(await one.forModule("daily-tasks", read)("role_getroleinfo"), 1);
  t.mock.timers.tick(80);
  assert.equal(await two.forModule("daily-tasks", read)("role_getroleinfo"), 2);
  assert.equal(
    await one.forModule("apex-challenge", read)("role_getroleinfo"),
    3,
  );
  assert.deepEqual(delays, [3420]);
  assert.equal(one.readsOnly, true);
});

test("profile pacing keeps a burst of 25 fresh reads outside the observed limit", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-30T08:00:00+08:00") });
  const at: number[] = [];
  const trace = taskCommands(() => {}, new AbortController().signal, async (ms) => {
    t.mock.timers.tick(ms);
  });
  const send = trace.forModule("daily-tasks", async () => {
    at.push(Date.now());
    return { revision: at.length };
  });
  for (let n = 1; n <= 25; n++)
    assert.deepEqual(await send("role_getroleinfo"), { revision: n });
  assert.ok(at[20]! - at[0]! >= 60000);
  assert.ok(at.slice(1).every((time, n) => time - at[n]! >= 3000));
});

test("confirmed profile throttling has two bounded increasing read-only retries", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-30T08:00:00+08:00") });
  const delays: number[] = [];
  const messages: string[] = [];
  let calls = 0;
  const trace = taskCommands((s) => messages.push(s), new AbortController().signal, async (ms) => {
    delays.push(ms);
    t.mock.timers.tick(ms);
  });
  const read = trace.forModule("daily-tasks", async () => {
    if (++calls < 3) throw reject();
    return { revision: 3 };
  });
  assert.deepEqual(await read("role_getroleinfo"), { revision: 3 });
  assert.equal(calls, 3);
  assert.deepEqual(delays, [5000, 10000]);
  assert.deepEqual(messages, [
    "角色查询被限流，等待 5 秒后仅重试本次查询（1/2）",
    "角色查询被限流，等待 10 秒后仅重试本次查询（2/2）",
    "已收到回包 role_getroleinfo",
  ]);
});

test("only a confirmed throttle on a profile query has bounded retries", async () => {
  for (const [command, error, attempts] of [
    ["role_getroleinfo", reject(), 3],
    ["role_getroleinfo", new GameFailure(fast), 1],
    ["role_getroleinfo", new GameFailure("指令超时"), 1],
    [
      "role_getroleinfo",
      new GameFailure("游戏服务拒绝请求（错误码 123）", true),
      1,
    ],
    ["item_openbox", reject(), 1],
    ["apex_guessclaim", reject(), 1],
    ["bottlehelper_claim", reject(), 1],
    ["book_claimpointreward", reject(), 1],
  ] as const) {
    const delays: number[] = [];
    let calls = 0;
    const trace = taskCommands(
      () => {},
      new AbortController().signal,
      async (delay) => {
        delays.push(delay);
      },
    );
    const send = trace.forModule("daily-tasks", async () => {
      calls++;
      throw error;
    });
    await assert.rejects(send(command), (reason) => reason === error);
    assert.equal(calls, attempts);
    assert.deepEqual(delays, attempts === 3 ? [5000, 10000] : []);
  }
});

test("cancellation or Shanghai midnight during backoff prevents another request", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-12-29T23:59:59+08:00"),
  });
  for (const mode of ["cancel", "midnight"]) {
    const controller = new AbortController();
    let calls = 0;
    const trace = taskCommands(
      () => {},
      controller.signal,
      async (delay, signal) => {
        assert.equal(signal, controller.signal);
        if (mode === "cancel") controller.abort();
        else t.mock.timers.tick(delay);
      },
    );
    const send = trace.forModule("daily-tasks", async () => {
      calls++;
      throw reject();
    });
    await assert.rejects(
      send("role_getroleinfo"),
      mode === "cancel" ? /abort/i : /day changed/,
    );
    assert.equal(calls, 1);
  }
});

test("known verification failures have safe specific diagnostics", () => {
  for (const [message, detail] of [
    ["Dream progress unconfirmed", "梦境关卡进度未确认"],
    ["Unconfirmed automation", "自动化结果未确认"],
    ["Automation rejected", "动作回执明确拒绝"],
    ["Automation identity changed", "自动化角色身份变化"],
    ["Automation day changed", "自动化日期或周期变化"],
  ]) {
    assert.equal(taskFailure(new Error(message), "daily-tasks / role_getroleinfo"),
      "daily-tasks / role_getroleinfo · " + detail + "，已停止后续操作");
  }
  assert.equal(taskFailure(new Error("private-token-should-never-be-logged"), "daily-tasks"),
    "daily-tasks · 任务执行失败，请核对本轮操作记录");
});

test("a refused bet claim retains its own command after successful readbacks", async () => {
  const trace = taskCommands(
    () => {},
    new AbortController().signal,
    async () => {},
  );
  const refusal = new GameFailure(
    "游戏服务拒绝请求（出了点小问题，请尝试重启游戏解决）",
    true,
  );
  const send = trace.forModule("apex-challenge", async (command) => {
    if (command === "apex_guessclaim") throw refusal;
    return {};
  });
  await assert.rejects(send("apex_guessclaim"), (error) => error === refusal);
  await send("role_getroleinfo");
  await send("apex_getroleinfo");
  assert.equal(
    taskFailure(refusal, trace.failedAt(refusal)),
    "apex-challenge / apex_guessclaim · " + refusal.message,
  );
  assert.equal(trace.readsOnly, false);
});

test("failure reporting saves the phase of the failed query, not later cleanup writes", async () => {
  const trace = taskCommands(() => {}, new AbortController().signal, async () => {});
  const failed = new GameFailure("指令超时");
  const send = trace.forModule("daily-tasks", async command => {
    if (command === "role_getroleinfo") throw failed;
    return {};
  });
  await assert.rejects(send("role_getroleinfo"));
  await send("presetteam_saveteam", { teamId: 1 });
  assert.equal(trace.readFailurePhase(failed), "before-write");
  assert.equal(trace.readFailurePhase(new Error("local validation")), undefined);
});

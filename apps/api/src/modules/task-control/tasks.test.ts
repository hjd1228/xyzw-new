import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { setImmediate as next } from "node:timers/promises";
import cron from "node-cron";
import { createStubProtocolAdapter } from "@xyzw/shared";
import * as c from "@xyzw/contracts";
import { fixture, account, key, env } from "../../test/client.js";
import { buildApp } from "../../app.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("process-level cron suspension preserves settings, allows manual tasks and resumes on restart", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "xyzw-cron-"));
  const base = { ...env(), DB_PATH: join(dir, "test.sqlite") };
  const getTimers = () =>
    [...cron.getTasks().values()].filter(
      (timer) => timer.getPattern() === "47 3 * * 2",
    );
  const input = account();
  const app = await fixture(t, undefined, {
    env: { ...base, TASK_CRON_ENABLED: "false" },
  })();
  await app.call("register", 200, input);
  const { id } = c.RoleSummarySchema.parse(
    await app.call("/roles", 200, {
      name: "One",
      server: "1",
      rawToken: key(),
      autoTaskEnabled: true,
    }),
  );
  const plan = {
    enabled: true,
    cronExpression: "47 3 * * 2",
    enabledModules: ["daily-tasks"],
  };
  await app.call("/tasks/configs/" + id, 200, plan, "PUT");
  assert.equal(getTimers().length, 0);
  const manual = c.TaskRunSummarySchema.parse(
    await app.call("/tasks/" + id + "/run", 200, {}),
  );
  assert.equal(manual.trigger, "manual");
  await next();
  await app.app.close();
  const resume = await fixture(t, undefined, { env: base })();
  t.after(async () => {
    await resume.app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  await resume.call("login", 200, {
    identifier: input.username,
    password: input.password,
  });
  assert.equal(getTimers().length, 1);
  assert.equal(
    c.TaskConfigListSchema.parse(
      await resume.call("/tasks/configs", 200, undefined, "GET"),
    ).items[0]?.enabled,
    true,
  );
  assert.equal(
    c.TaskRunListSchema.parse(
      await resume.call("/tasks/runs", 200, undefined, "GET"),
    ).items.length,
    1,
  );
});

test(
  "a lost stage is recorded as a failed push with the last confirmed level",
  { timeout: 5000 },
  async (t) => {
    const adapter = {
      ...createStubProtocolAdapter(),
      getStatus: () => "disconnected" as const,
      async sendCommand(_id: string, { command }: { command: string }) {
        const data =
          command === "fight_startlevel"
            ? { version: 3 }
            : command === "fight_calcleveltime"
              ? { currLevel: 105, battleTime: 1 }
              : command === "role_getroleinfo"
                ? { role: { levelId: 105 } }
                : { success: false };
        return { ok: true, command, data };
      },
    };
    const a = await fixture(t, undefined, { adapter })();
    await a.call("register", 200, account());
    const { id } = c.RoleSummarySchema.parse(
      await a.call("/roles", 200, { name: "A", server: "1", rawToken: key() }),
    );
    const base = "/game/roles/" + id;
    const ws = await a.connect();
    const result = new Promise<string>((resolve) =>
      ws.on("message", (raw) => {
        const event = c.WsEventSchema.parse(JSON.parse(raw.toString()));
        if (
          event.type === "task.run.updated" &&
          event.payload.roleId === id &&
          ["failed", "cancelled", "succeeded"].includes(event.payload.status)
        )
          resolve(event.payload.status);
      }),
    );
    await a.call(base + "/actions", 200, { actionId: "push.start" });
    assert.equal(await result, "failed");
    const status = c.PushStatusSchema.parse(
      await a.call(base + "/push/status", 200, undefined, "GET"),
    );
    assert.equal(status.running, false);
    assert.equal(status.level, 105);
    assert.equal(status.run?.status, "failed");
    assert.equal(status.run?.summary, "第 105 关挑战未通过");
    assert.equal(status.logs.at(-1)?.level, "error");
    const closed = once(ws, "close");
    ws.close();
    await closed;
  },
);

test("a login exclusion window cancels a sleeping push at the minute boundary", async (t) => {
  const calls: string[] = [];
  let disconnected = false;
  const adapter = {
    ...createStubProtocolAdapter(),
    getStatus: () => "disconnected" as const,
    async disconnect() {
      disconnected = true;
    },
    async sendCommand(_id: string, { command }: { command: string }) {
      calls.push(command);
      return {
        ok: true,
        command,
        data:
          command === "fight_startlevel"
            ? { version: 1 }
            : { battleTime: 300, currLevel: 50 },
      };
    },
  };
  const a = await fixture(t, undefined, { adapter })();
  t.mock.timers.enable({
    apis: ["Date", "setTimeout"],
    now: Date.parse("2026-12-14T21:44:59+08:00"),
  });
  await a.call("register", 200, account());
  const id = c.RoleSummarySchema.parse(
    await a.call("/roles", 200, {
      name: "Test",
      server: "S1",
      rawToken: key(),
    }),
  ).id;
  await a.saveSettings(
    "/roles/" + id + "/settings",
    { values: { "login.noKickArenaWindow": true } },
  );
  const base = "/game/roles/" + id;
  await a.call(base + "/actions", 200, { actionId: "push.start" });
  await next();
  assert.deepEqual(calls, ["fight_startlevel", "fight_calcleveltime"]);
  t.mock.timers.tick(1000);
  await next();
  const state = c.PushStatusSchema.parse(
    await a.call(base + "/push/status", 200, undefined, "GET"),
  );
  assert.equal(state.run?.status, "cancelled");
  assert.ok(disconnected);
  await a.call(base + "/actions", 409, { actionId: "push.start" });
  assert.ok(!calls.includes("fight_level"));
});

test("saved schedules survive restart and protocol failures are visible", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "xyzw-schedule-"));
  const config = { ...env(), DB_PATH: join(dir, "test.sqlite") };
  const a = await fixture(t, undefined, { env: config })();
  await a.call("register", 200, account());
  const role = c.RoleSummarySchema.parse(
    await a.call("/roles", 200, { name: "T", server: "1", rawToken: key() }),
  );
  const cronExpression = "0 8,20 * * *";
  await a.call(
    "/tasks/configs/" + role.id,
    200,
    { enabled: true, cronExpression, enabledModules: ["daily-tasks"] },
    "PUT",
  );
  await a.app.close();
  const app = buildApp({ env: config });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  await app.ready();
  const task = [...cron.getTasks().values()].find(
    (task) => task.getPattern() === cronExpression,
  );
  assert.ok(task);
  await task.execute();
  await next();
  const result = await app.inject({
    url: "/api/v1/tasks/runs",
    cookies: a.cookies,
  });
  const run = c.TaskRunListSchema.parse(result.json().data).items[0];
  assert.equal(run?.status, "failed");
  assert.equal(run.summary, "游戏协议未配置");
});

test(
  "WS requires a session and allowed origin, permits ping only and closes on logout",
  { timeout: 8000 },
  async (t) => {
    const a = await fixture(t)();
    await assert.rejects(a.connect(undefined, undefined, true), /401/);
    await a.call("register", 200, account());
    await assert.rejects(
      a.connect("https://other.example.org", undefined, true),
      /403/,
    );
    await assert.rejects(a.connect(undefined, "/ws?extra=1", true), /403/);
    const ws = await a.connect();
    const pong = once(ws, "message");
    ws.send(
      JSON.stringify({
        type: "system.ping",
        ts: new Date().toISOString(),
        payload: {},
      }),
    );
    assert.equal(
      c.WsEventSchema.parse(JSON.parse(String((await pong)[0]))).type,
      "system.pong",
    );
    const closed = once(ws, "close");
    ws.send(
      JSON.stringify({
        type: "system.maintenance.changed",
        ts: new Date().toISOString(),
        payload: { enabled: true },
      }),
    );
    assert.equal((await closed)[0], 1008);
    const disconnected = once(await a.connect(), "close");
    await a.call("logout");
    assert.equal((await disconnected)[0], 1008);
  },
);
test(
  "task ownership, cron execution, concurrency, cancellation and user-scoped WS",
  { timeout: 10000 },
  async (t) => {
    let connected = false,
      hold = true;
    let release: () => void = () => {};
    const adapter = {
      ...createStubProtocolAdapter(),
      getStatus: () =>
        connected ? ("connected" as const) : ("disconnected" as const),
      async connect() {
        connected = true;
      },
      async disconnect() {
        connected = false;
        release();
      },
      async sendCommand() {
        if (hold)
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        return {
          ok: true,
          command: "role_getroleinfo",
          data: { role: { roleId: 123, headImg: "https://cdn.example.com/t.png" } },
        };
      },
    };
    const client = fixture(t, undefined, { adapter }),
      a = await client(),
      b = await client();
    await a.call("/tasks/configs", 401, undefined, "GET");
    await a.call("register", 200, account());
    await b.call("register", 200, {
      ...account(),
      username: "Second",
      email: "second@example.org",
    });
    const role = c.RoleSummarySchema.parse(
      await a.call("/roles", 200, { name: "T", server: "S1", rawToken: key() }),
    );
    const path = "/tasks/" + role.id;
    const config = "/tasks/configs/" + role.id;
    const defaults = c.TaskConfigListSchema.parse(
      await a.call("/tasks/configs", 200, undefined, "GET"),
    );
    assert.equal(defaults.items[0]?.enabled, false);
    const payload = {
      enabled: true,
      cronExpression: "*/5 * * * *",
      enabledModules: ["daily-tasks"],
    };
    const aEvents: c.WsEvent[] = [],
      bEvents: c.WsEvent[] = [];
    const ws = await a.connect(),
      other = await b.connect();
    ws.on("message", (data) =>
      aEvents.push(c.WsEventSchema.parse(JSON.parse(data.toString()))),
    );
    other.on("message", (data) =>
      bEvents.push(c.WsEventSchema.parse(JSON.parse(data.toString()))),
    );
    for (const cronExpression of [
      "* * * * * *",
      "62 * * * *",
      "*/0 * * * *",
      "x * * * *",
    ])
      await a.call(config, 400, { ...payload, cronExpression }, "PUT");
    await b.call(config, 404, payload, "PUT");
    await a.call(config, 200, payload, "PUT");
    assert.equal(
      c.TaskConfigListSchema.parse(
        await b.call("/tasks/configs", 200, undefined, "GET"),
      ).items.length,
      0,
    );
    assert.equal(
      c.TaskConfigListSchema.parse(
        await a.call("/tasks/configs", 200, undefined, "GET"),
      ).items.length,
      1,
    );
    await b.call(path + "/run", 404, {});
    const run = c.TaskRunSummarySchema.parse(
      await a.call(path + "/run", 200, {}),
    );
    assert.equal(run.status, "queued");
    await next();
    await a.call(path + "/run", 409, {});
    await b.call(path + "/stop", 404);
    const logs = "/tasks/runs/" + run.id + "/logs";
    await b.call(logs, 404, undefined, "GET");
    assert.equal(
      c.TaskRunListSchema.parse(
        await b.call("/tasks/runs?roleId=" + role.id, 200, undefined, "GET"),
      ).items.length,
      0,
    );
    assert.deepEqual(await a.call(path + "/stop"), { stopped: true });
    assert.deepEqual(await a.call(path + "/stop"), { stopped: false });
    assert.equal(
      c.TaskLogListSchema.parse(await a.call(logs, 200, undefined, "GET")).items
        .length,
      3,
    );
    hold = false;
    const schedule = [...cron.getTasks().values()].find(
      (task) => task.getPattern() === payload.cronExpression,
    );
    assert.ok(schedule);
    const completed = new Promise<string>((resolve) => {
      ws.on("message", (raw) => {
        const event = c.WsEventSchema.parse(JSON.parse(raw.toString()));
        if (
          event.type === "task.run.updated" &&
          event.payload.roleId === role.id &&
          event.payload.runId !== run.id &&
          event.payload.status === "succeeded"
        )
          resolve(event.payload.runId);
      });
    });
    await schedule.execute();
    const scheduledId = await completed;
    const updated = c.RoleSummarySchema.parse(
      await a.call("/roles/" + role.id, 200, undefined, "GET"),
    );
    assert.equal(updated.gameRoleId, "123");
    assert.equal(updated.avatarUrl, "https://cdn.example.com/t.png");
    assert.equal(updated.lastResources, null);
    const pong = once(other, "pong");
    other.ping();
    await pong;
    const history = c.TaskRunListSchema.parse(
      await a.call("/tasks/runs?roleId=" + role.id, 200, undefined, "GET"),
    ).items;
    assert.ok(
      history.some(
        (r) =>
          r.id === scheduledId &&
          r.trigger === "schedule" &&
          r.status === "succeeded",
      ),
    );
    assert.ok(
      history.some((r) => r.trigger === "manual" && r.status === "cancelled"),
    );
    assert.ok(
      aEvents.some(
        (e) =>
          e.type === "role.connection.changed" &&
          e.payload.state === "connected",
      ),
    );
    assert.ok(
      aEvents.some(
        (e) =>
          e.type === "task.run.updated" && e.payload.status === "succeeded",
      ),
    );
    const emitted = aEvents.flatMap((event) =>
      event.type === "task.log.appended" && event.payload.runId === run.id
        ? [event.payload]
        : [],
    );
    assert.deepEqual(
      emitted.map((l) => l.position),
      [0, 1, 2],
    );
    assert.ok(emitted.every((l) => l.roleId === role.id));
    assert.deepEqual(
      emitted.map((l) => l.id),
      c.TaskLogListSchema.parse(
        await a.call(logs, 200, undefined, "GET"),
      ).items.map((l) => l.id),
    );
    assert.equal(bEvents.length, 0);
    await a.call(config, 200, { ...payload, enabled: false }, "PUT");
    assert.equal(cron.getTasks().has(schedule.id), false);
    const closed = Promise.all([once(ws, "close"), once(other, "close")]);
    ws.close();
    other.close();
    await closed;
  },
);

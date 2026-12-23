import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { setImmediate as next } from "node:timers/promises";
import {
  createStubProtocolAdapter,
  type GameProtocolAdapter,
} from "@xyzw/shared";
import {
  RoleSummarySchema,
  TaskLogListSchema,
  TaskRunSummarySchema,
} from "@xyzw/contracts";
import { fixture, account, key } from "../../test/client.js";

test("role creation, WSS opening and first command failures stay distinct and redacted", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-12-14T12:00:00+08:00"),
  });
  const marker = key();
  let stage = "connect";
  let sent = 0;
  const adapter: GameProtocolAdapter = {
    ...createStubProtocolAdapter(),
    getStatus: () => "disconnected",
    async connect() {
      if (stage === "connect") throw new Error(marker);
    },
    async sendCommand(_id, { command }) {
      sent++;
      return { command, ok: false, errorMessage: stage };
    },
  };
  const { call } = await fixture(t, undefined, { adapter })();
  await call("register", 200, account());
  const { id } = RoleSummarySchema.parse(
    await call("/roles", 200, { name: "A", server: "1", rawToken: key() }),
  );
  const path = "/game/roles/" + id + "/resources/refresh";
  const check = async (reason: string, message: string) => {
    stage = reason;
    const result = await call(path, 502, {});
    assert.ok(!JSON.stringify(result).includes(marker));
    assert.deepEqual(result, { code: "PROTOCOL_ERROR", message });
  };
  await check("connect", "游戏 WSS 连接建立失败");
  assert.equal(sent, 0);
  const run = TaskRunSummarySchema.parse(
    await call("/tasks/" + id + "/run", 200, { modules: ["lineup-assistant"] }),
  );
  await next();
  const { items } = TaskLogListSchema.parse(
    await call("/tasks/runs/" + run.id + "/logs", 200, undefined, "GET"),
  );
  assert.ok(!JSON.stringify(items).includes(marker));
  assert.ok(items.some((entry) => entry.message === "游戏 WSS 连接建立失败"));
  await check("连接已断开", "等待游戏回包时连接断开");
  await check(
    "游戏角色凭证已过期",
    "游戏角色凭证已过期，请重新扫码导入该角色或更新角色凭证",
  );
  await check("指令超时", "指令超时");
  await check("游戏服务拒绝请求", "游戏服务拒绝请求");
  await check("游戏回包解析失败", "游戏回包解析失败");
  await check(marker, "游戏指令执行失败");
  assert.equal(sent, 6);
});

test(
  "an aborted HTTP action disconnects the in-flight batch and releases the role",
  { timeout: 5000 },
  async (t) => {
    const signals = new EventEmitter();
    const issued: number[] = [];
    const adapter: GameProtocolAdapter = {
      ...createStubProtocolAdapter(),
      getStatus: () => "disconnected",
      async disconnect() {
        signals.emit("disconnected");
      },
      async sendCommand(_id, { command, payload }) {
        if (command === "role_getroleinfo")
          return {
            command,
            ok: true,
            data: {
              role: {
                gold: 0,
                diamond: 0,
                items: { 2001: 40 - issued.reduce((a, b) => a + b, 0) },
              },
            },
          };
        if (command === "item_openbox") {
          issued.push(Number(payload?.number));
          if (issued.length === 1) {
            const closed = once(signals, "disconnected");
            signals.emit("sent");
            await closed;
          }
        }
        return { command, ok: true, data: {} };
      },
    };
    const client = await fixture(t, undefined, { adapter })();
    await client.call("register", 200, account());
    const { id } = RoleSummarySchema.parse(
      await client.call("/roles", 200, {
        server: "1",
        name: "A",
        rawToken: key(),
      }),
    );
    const path = "/game/roles/" + id + "/actions";
    const address = await client.app.listen({ host: "127.0.0.1", port: 0 });
    const controller = new AbortController();
    const sent = once(signals, "sent");
    const closed = once(signals, "disconnected");
    const payload = { actionId: "chest", itemId: 2001, count: 30 };
    const request = fetch(address + "/api/v1" + path, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:5173",
        cookie: Object.entries(client.cookies)
          .map(([name, value]) => name + "=" + value)
          .join("; "),
        "x-csrf-token": client.token,
      },
      body: JSON.stringify(payload),
    });
    await sent;
    controller.abort();
    await assert.rejects(request, { name: "AbortError" });
    await closed;
    await next();
    assert.deepEqual(issued, [10]);
    await client.call(path, 200, { ...payload, count: 1 });
    assert.deepEqual(issued, [10, 1]);
  },
);

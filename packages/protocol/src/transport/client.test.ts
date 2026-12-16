import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "./client.js";
import { bon } from "../bon/codec.js";
import { encodeFrame, decodeFrame } from "./frame.js";

class FakeSocket extends EventEmitter {
  frames: Buffer[] = [];
  ping() {
    this.emit("pong");
  }
  terminate() {
    this.emit("close");
  }
  send(data: Buffer) {
    this.frames.push(data);
  }
}
const options = {
  allowedHosts: ["game.example.org"],
  endpoint: "wss://game.example.org/ws",
};

test("booking acknowledgment is specific to the appointment command", async () => {
  const socket = new FakeSocket();
  const client = createClient(options, () => socket);
  const opening = client.connect("role", randomUUID());
  socket.emit("open");
  await opening;
  for (const command of ["pkroom_appoint", "pkroom_appointreward"]) {
    const pending = client.sendCommand("role", { command });
    socket.emit(
      "message",
      encodeFrame({ resp: socket.frames.length, code: 11900050 }),
      true,
    );
    assert.equal((await pending).ok, command === "pkroom_appoint");
  }
  await client.disconnect("role");
});

test("only explicit login conflicts terminate with a redacted cooldown signal", async () => {
  const sockets: FakeSocket[] = [];
  const client = createClient(options, () => {
    const socket = new FakeSocket();
    sockets.push(socket);
    queueMicrotask(() => socket.emit("open"));
    return socket;
  });
  const notified: string[] = [];
  const unsubscribe = client.onLoginConflict?.((id) => notified.push(id));
  const marker = randomUUID();
  for (const [message, expected] of [
    [{ cmd: "_sys/fatal", error: "other login " + marker }, 1],
    [{ code: -1, error: "kick" }, 2],
    [{ cmd: "_sys/fatal", error: "redirect" }, 3],
    [{ cmd: "_sys/fatal", error: "server maintenance" }, 3],
    [{ cmd: "_sys/error", error: "timeout" }, 3],
    [null, 3],
  ] as const) {
    await client.connect("r", randomUUID());
    const pending = client.sendCommand("r", { command: "role_getroleinfo" });
    const socket = sockets.at(-1)!;
    if (message) {
      const frame = encodeFrame(message);
      assert.ok(!JSON.stringify(decodeFrame(frame, 4096)).includes(marker));
      socket.emit("message", frame, true);
    } else socket.emit("close");
    const response = await pending;
    assert.equal(response.ok, false);
    assert.ok(!JSON.stringify(response).includes(marker));
    assert.equal(client.getStatus("r"), "disconnected");
    assert.deepEqual(notified, Array(expected).fill("r"));
  }
  unsubscribe?.();
});

test("live counters track pending commands and clear on disconnect", async () => {
  const socket = new FakeSocket();
  const client = createClient(options, () => socket);
  const connecting = client.connect("role", randomUUID());
  assert.equal(client.connectionStats?.().connecting, 1);
  socket.emit("open");
  await connecting;
  const command = client.sendCommand("role", { command: "role_getroleinfo" });
  assert.deepEqual(client.connectionStats?.(), {
    connecting: 0,
    connected: 1,
    pendingCommands: 1,
    perConnectionLimit: 32,
  });
  socket.emit("message", encodeFrame({ resp: 1, body: bon.encode({}) }), true);
  assert.equal((await command).ok, true);
  assert.equal(client.connectionStats?.().pendingCommands, 0);
  await client.disconnect("role");
  assert.equal(client.connectionStats?.().connected, 0);
});

test("overlapping commands require sequence numbers until reconnect", async () => {
  const sockets: FakeSocket[] = [];
  const client = createClient(options, () => {
    const socket = new FakeSocket();
    sockets.push(socket);
    queueMicrotask(() => socket.emit("open"));
    return socket;
  });
  const query = { command: "role_getroleinfo" };
  const reply = (socket: FakeSocket, level: number, resp?: number) =>
    socket.emit(
      "message",
      encodeFrame({
        cmd: "Role_GetRoleInfoResp",
        ...(resp ? { resp } : {}),
        body: bon.encode({ level }),
      }),
      true,
    );
  await client.connect("r", randomUUID());
  const [socket] = sockets;
  assert.ok(socket);
  const first = client.sendCommand("r", query);
  const second = client.sendCommand("r", query);
  reply(socket, 99);
  reply(socket, 2, 2);
  reply(socket, 98);
  reply(socket, 1, 1);
  assert.deepEqual((await first).data, { level: 1 });
  assert.deepEqual((await second).data, { level: 2 });
  await client.connect("r", randomUUID());
  const current = sockets[1]!;
  const after = client.sendCommand("r", query);
  reply(socket, 97, 1);
  reply(current, 3);
  assert.deepEqual((await after).data, { level: 3 });
  const timedOut = await client.sendCommand("r", { ...query, timeoutMs: 5 });
  assert.equal(timedOut.ok, false);
  const next = client.sendCommand("r", query);
  reply(current, 96);
  reply(current, 95, 2);
  reply(current, 4, 3);
  assert.deepEqual((await next).data, { level: 4 });
  await client.disconnect("r");
});

test("battlefield connections require a permitted service and matching field", async () => {
  const host = "xxz-xyzw.hortorgames.com",
    war = "xxz-xyzw-new.hortorgames.com";
  const config = { endpoint: "wss://" + host + "/agent", allowedHosts: [host] };
  const target = { sid: "test", battlefieldId: "field" };
  await assert.rejects(
    createClient(config, () => assert.fail()).connect(
      "role",
      randomUUID(),
      target,
    ),
  );
  const socket = new FakeSocket();
  const client = createClient(
    { ...config, allowedHosts: [host, war] },
    (url) => {
      assert.equal(new URL(url).hostname, war);
      queueMicrotask(() => socket.emit("open"));
      return socket;
    },
  );
  await client.connect("role", randomUUID(), target);
  const request = (battlefieldId: string) =>
    client.sendCommand("role", {
      command: "war_getbattlefieldinfo",
      payload: { battlefieldId },
    });
  assert.equal((await request("other")).ok, false);
  const result = request("field");
  socket.emit(
    "message",
    encodeFrame({
      cmd: "War_GetBattlefieldInfoResp",
      resp: 1,
      body: bon.encode({}),
    }),
    true,
  );
  assert.equal((await result).ok, true);
  await client.disconnect("role");
});

test("game agent handshake and unnumbered response", async () => {
  const host = "xxz-xyzw.hortorgames.com";
  const config = { allowedHosts: [host], endpoint: "wss://" + host + "/agent" };
  const credential = randomUUID() + " +&?#";
  const socket = new FakeSocket();
  const client = createClient(config, (url, headers) => {
    const u = new URL(url);
    assert.equal(u.origin + u.pathname, config.endpoint);
    assert.ok(u.searchParams.get("p") === credential);
    assert.equal(u.searchParams.get("lang"), "chinese");
    assert.equal(u.searchParams.get("e"), "x");
    assert.equal(Object.keys(headers).length, 0);
    queueMicrotask(() => socket.emit("open"));
    return socket;
  });
  await client.connect("role", credential);
  const result = client.sendCommand("role", { command: "role_getroleinfo" });
  socket.emit(
    "message",
    encodeFrame({
      cmd: "Role_GetRoleInfoResp",
      body: bon.encode({ level: 7 }),
    }),
    true,
  );
  assert.deepEqual((await result).data, { level: 7 });
  await client.disconnect("role");
  const broken = createClient(config, (url) => {
    throw new Error(url);
  });
  await assert.rejects(broken.connect("role", credential), {
    message: "Game connection failed",
  });
});

test("configuration only accepts allowlisted secure endpoints", () => {
  for (const endpoint of [
    "ws://game.example.org",
    "wss://elsewhere.example.org",
    "wss://game.example.org:8080",
    "wss://game.example.org/?x=1",
  ])
    assert.throws(() => createClient({ ...options, endpoint }));
  assert.equal(createClient().getStatus("r"), "unconfigured");
});
test("black market purchase accepts the store_buy response alias only before timeout", async () => {
  const socket = new FakeSocket();
  const client = createClient(options, () => {
    queueMicrotask(() => socket.emit("open"));
    return socket;
  });
  await client.connect("role", randomUUID());
  const request = { command: "store_purchase", payload: { goodsId: 1 } };
  const pending = client.sendCommand("role", request);
  const reply = encodeFrame({ cmd: "Store_BuyResp", body: bon.encode({}) });
  socket.emit("message", reply, true);
  assert.ok((await pending).ok);
  assert.equal(
    (await client.sendCommand("role", { ...request, timeoutMs: 5 })).ok,
    false,
  );
  socket.emit("message", reply, true);
  assert.equal(socket.frames.length, 2);
  await client.disconnect("role");
});
test("WSS dispatch, timeout, cleanup and explicit reconnect", async () => {
  let socket = new FakeSocket();
  const client = createClient(options, () => {
    socket = new FakeSocket();
    queueMicrotask(() => socket.emit("open"));
    return socket;
  });
  const request = { command: "role_getroleinfo" };
  await client.connect("r", randomUUID());
  assert.equal(client.getStatus("r"), "connected");
  const pending = client.sendCommand("r", request);
  const frame = socket.frames[0];
  assert.ok(frame);
  const packet = decodeFrame(frame, 4096);
  socket.emit(
    "message",
    encodeFrame({ resp: packet.seq, body: bon.encode({ level: 3 }) }),
    true,
  );
  assert.deepEqual((await pending).data, { level: 3 });
  assert.equal(
    (await client.sendCommand("r", { ...request, timeoutMs: 5 })).ok,
    false,
  );
  await assert.rejects(client.sendCommand("r", { command: "unknown" }));
  const waiting = client.sendCommand("r", request);
  socket.emit("close");
  assert.equal((await waiting).ok, false);
  await client.connect("r", randomUUID());
  assert.equal(client.getStatus("r"), "connected");
  await client.disconnect("r");
  assert.equal(client.getStatus("r"), "disconnected");
});

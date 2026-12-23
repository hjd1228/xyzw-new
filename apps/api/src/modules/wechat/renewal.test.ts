import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as next } from "node:timers/promises";
import { eq } from "drizzle-orm";
import * as c from "@xyzw/contracts";
import { bon, pack, unpack } from "@xyzw/protocol";
import { createStubProtocolAdapter } from "@xyzw/shared";
import { openDatabase } from "../../db/client.js";
import { auditLogs } from "../../db/schema/auth.js";
import { roles } from "../../db/schema/roles.js";
import { bins } from "../../db/schema/workbench.js";
import { bindings, scannedRoles } from "../../db/schema/game.js";
import { account, env, fixture, key } from "../../test/client.js";
import { sample } from "../game/resources.js";
import { accountBin } from "./direct.js";
import {
  accountDigest,
  recordScanIdentity,
  saveScannedBin,
} from "./roleFiles.js";

const serverId = 1001028;
const gameRoleId = "542";
const uid = 121;
const expired = "游戏角色凭证已过期";
async function setup(t: TestContext, overrides: NodeJS.ProcessEnv = {}) {
  const db = openDatabase(":memory:");
  const config = {
    ...env(),
    WECHAT_DIRECT_SCAN: "true",
    GAME_WS_ENDPOINT: "wss://xxz-xyzw.hortorgames.com/agent",
    GAME_WS_ALLOWED_HOSTS: "xxz-xyzw.hortorgames.com",
    ...overrides,
  };
  const marker = key();
  const state = {
    exchanges: 0,
    connections: 0,
    verified: false,
    calls: [] as string[],
    sentTo: [] as number[],
    original: true,
    code: 0,
    error: expired,
    beforeWrite: false,
    auth: { roleId: gameRoleId, serverId } as Record<string, unknown>,
    profile: { roleId: gameRoleId, serverId: 1028, roleIndex: 1 } as Record<
      string,
      unknown
    >,
    onExchange: async () => {},
    onProbe: async () => {},
    kick: (_id: string) => {},
  };
  const clients = fixture(t, undefined, {
    env: config,
    db,
    wechatTransport: async (req) => {
      assert.equal(req.url.pathname, "/login/authuser");
      assert.ok(req.body instanceof Uint8Array);
      const body = bon.decode(unpack(req.body, 4096)) as { serverId: number };
      state.sentTo.push(body.serverId);
      state.exchanges++;
      await state.onExchange();
      const data = bon.encode({ token: marker, ...state.auth });
      return {
        status: 200,
        headers: {},
        body: pack(bon.encode({ code: state.code, body: data }), true),
      };
    },
    adapter: {
      ...createStubProtocolAdapter(),
      getStatus: () => "disconnected",
      onLoginConflict(fn) {
        state.kick = fn;
        return () => {};
      },
      async connect(_, login) {
        state.connections++;
        state.original = !login.includes(marker);
      },
      async sendCommand(_, { command }) {
        state.calls.push(command);
        if (state.beforeWrite && command === "role_getroleinfo")
          return {
            command,
            ok: true,
            data: { role: { gold: 0, diamond: 0, items: { 2001: 30 } } },
          };
        if (state.original)
          return { command, ok: false, errorMessage: state.error };
        if (command === "role_getroleinfo") {
          await state.onProbe();
          state.verified = true;
          return {
            command,
            ok: true,
            data: {
              role: {
                diamond: 12,
                gold: 0,
                items: {},
                power: 45,
                dailyTask: {
                  dailyTime: Math.floor(Date.now() / 1000),
                  complete: { 1: 1 },
                },
                ...state.profile,
              },
            },
          };
        }
        if (command === "activity_get")
          return {
            command,
            ok: true,
            data: {
              myMonthInfo: { 2: { num: 3 } },
              myArenaInfo: { num: 5 },
            },
          };
        if (command === "presetteam_getinfo")
          return { command, ok: true, data: {} };
        throw new Error("Unexpected command");
      },
    },
  });
  const a = await clients();
  await a.call("register", 200, account());
  const { id } = c.RoleSummarySchema.parse(
    await a.call("/roles", 200, {
      name: "Renew",
      server: "1001服",
      rawToken: JSON.stringify({
        roleId: gameRoleId,
        serverId,
        token: key(),
        sessId: 11,
        connId: 12,
        isRestore: 0,
      }),
    }),
  );
  const current = () => db.select().from(roles).where(eq(roles.id, id)).get()!;
  db.update(roles).set({ gameRoleId }).where(eq(roles.id, id)).run();
  const role = current();
  const encryptionKey = config.TOKEN_ENCRYPTION_KEY;
  const digest = accountDigest(encryptionKey, role.userId, uid);
  recordScanIdentity(
    db,
    role,
    { id: gameRoleId, name: "Renew", server: role.server, serverId },
    digest,
  );
  function addFile() {
    saveScannedBin(
      db,
      encryptionKey,
      role,
      gameRoleId,
      accountBin({ uid }, serverId),
    );
  }
  addFile();
  const base = "/game/roles/" + id;
  const read = (status = 200) =>
    a.call(base + "/resources/refresh", status, {});
  const audit = () =>
    db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, "game.direct-login.renew"))
      .all();
  return {
    db,
    state,
    marker,
    clients,
    a,
    base,
    read,
    audit,
    current,
    role,
    addFile,
    id,
  };
}

test("a first expired read exchanges one verified BIN, reuses the probe and persists the scoped login", async (t) => {
  const { state, read, audit, current, role, a, base, marker } = await setup(t);
  const first = c.ResourcesSchema.parse(await read());
  assert.deepEqual(state.sentTo, [serverId]);
  assert.deepEqual(state.calls, ["role_getroleinfo", "role_getroleinfo"]);
  assert.equal(state.connections, 2);
  assert.ok(current().encrypted !== role.encrypted);
  assert.equal(current().power, 45);
  const second = c.ResourcesSchema.parse(await read());
  assert.equal(state.connections, 3);
  assert.equal(state.exchanges, 1);
  assert.deepEqual(
    audit().map((r) => r.status),
    [200],
  );
  const status = await a.call(
    "/tasks/roles/" + role.id + "/daily-status",
    200,
    undefined,
    "GET",
  );
  assert.ok(
    !JSON.stringify([audit(), first, second, status, current()]).includes(
      marker,
    ),
  );
  const h5 = c.H5LaunchSchema.parse(await a.call(base + "/h5/launch"));
  await read(409);
  await a.call(base + "/h5/close", 200, { leaseId: h5.leaseId });
});

test("only the first approved read can resume after identity proof, for interactive and scheduled work", async (t) => {
  const { state, a, base } = await setup(t);
  const result = c.ActionResponseSchema.parse(
    await a.call(base + "/actions", 200, { actionId: "monthly" }),
  );
  assert.deepEqual(result.progress, { fish: 3, arena: 5 });
  assert.deepEqual(state.calls, [
    "activity_get",
    "role_getroleinfo",
    "activity_get",
  ]);
  const other = await setup(t);
  const run = c.TaskRunSummarySchema.parse(
    await other.a.call("/tasks/" + other.id + "/run", 200, {
      modules: ["lineup-assistant"],
    }),
  );
  await next();
  const logs = c.TaskLogListSchema.parse(
    await other.a.call(
      "/tasks/runs/" + run.id + "/logs",
      200,
      undefined,
      "GET",
    ),
  );
  assert.deepEqual(other.state.calls, [
    "presetteam_getinfo",
    "role_getroleinfo",
    "presetteam_getinfo",
  ]);
  assert.equal(other.state.exchanges, 1);
  assert.ok(logs.items.some((r) => r.message === "任务已完成"));
});

test("renewal rejects concurrent work and H5 until verification finishes", async (t) => {
  const { state, read, a, base } = await setup(t);
  function signal() {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }
  const entered = signal(),
    go = signal();
  state.onExchange = async () => {
    entered.resolve();
    await go.promise;
  };
  const pending = read();
  await entered.promise;
  try {
    await read(409);
    await a.call(base + "/h5/launch", 409);
  } finally {
    go.resolve();
  }
  await pending;
  assert.equal(state.exchanges, 1);
});

test("an expired grant, wrong slot, foreign role or unverifiable probe never rotates or stores a snapshot", async (t) => {
  for (const mode of [
    "grant",
    "login",
    "server",
    "profile",
    "slot",
    "missing",
    "conflicting",
    "transport",
  ]) {
    const { state, current, read, role, marker, audit } = await setup(t);
    if (mode === "grant") state.code = 403;
    if (mode === "login") state.auth.roleId = "543";
    if (mode === "server") state.auth.serverId = 2001028;
    if (mode === "profile") state.profile.roleId = "543";
    if (mode === "slot") state.profile.roleIndex = 0;
    if (mode === "missing") state.profile = {};
    if (mode === "conflicting") state.profile.id = "543";
    if (mode === "transport")
      state.onExchange = async () => {
        throw new Error(marker);
      };
    const error = await read(502);
    assert.ok(JSON.stringify(error).includes("重新扫码"), mode);
    assert.equal(
      state.connections,
      ["profile", "slot", "missing", "conflicting"].includes(mode) ? 2 : 1,
    );
    await read(502);
    assert.equal(state.exchanges, 1);
    assert.ok(current().encrypted === role.encrypted);
    assert.equal(current().power, null);
    assert.deepEqual(
      audit().map((r) => r.status),
      [502],
    );
    assert.ok(!JSON.stringify([audit(), error]).includes(marker));
  }
});

test("manual, provider, ambiguous or unbound files and a disabled or non-official channel never exchange", async (t) => {
  for (const mode of [
    "manual",
    "provider",
    "multiple",
    "unlinked",
    "uid",
    "metadata",
    "disabled",
    "renewal_off",
    "channel",
  ]) {
    const { db, role, read, state, addFile } = await setup(
      t,
      mode === "disabled"
        ? { WECHAT_DIRECT_SCAN: "false" }
        : mode === "renewal_off"
          ? { GAME_DIRECT_RENEWAL: "false" }
          : mode === "channel"
            ? {
                GAME_WS_ENDPOINT: "wss://game.example.org/agent",
                GAME_WS_ALLOWED_HOSTS: "game.example.org",
              }
            : {},
    );
    if (mode === "manual") db.update(bins).set({ scanGameRoleId: null }).run();
    if (mode === "provider")
      db.insert(bindings).values({ roleId: role.id, encrypted: key() }).run();
    if (mode === "multiple") addFile();
    if (mode === "unlinked") db.update(bins).set({ roleId: null }).run();
    if (mode === "uid")
      db.update(scannedRoles).set({ accountDigest: null }).run();
    if (mode === "metadata") db.update(bins).set({ fileServerId: 1028 }).run();
    await read(502);
    assert.equal(state.exchanges, 0, mode);
  }
});

test("rotation rechecks the role and file after network waits and stops on a kick", async (t) => {
  for (const mode of ["change", "unlink", "kick", "newer"]) {
    const { state, db, id, read, a, current, role } = await setup(t);
    let expected = role.encrypted;
    state.onExchange = async () => {
      if (mode === "change") {
        await a.call("/roles/" + id, 200, { rawToken: key() }, "PATCH");
        expected = current().encrypted;
      }
      if (mode === "unlink") db.update(bins).set({ roleId: null }).run();
      if (mode === "newer") {
        expected = key();
        db.update(roles)
          .set({ encrypted: expected })
          .where(eq(roles.id, id))
          .run();
      }
    };
    if (mode === "kick") state.onProbe = async () => state.kick(id);
    await read(mode === "kick" || mode === "change" ? 409 : 502);
    assert.ok(current().encrypted === expected);
    assert.equal(state.connections, mode === "kick" ? 2 : 1);
    assert.equal(current().power, null);
    if (mode === "kick") await read(409);
  }
});

test("an expired write and generic disconnect are never repeated or treated as renewable reads", async (t) => {
  const { state, a, base, read } = await setup(t);
  state.beforeWrite = true;
  await a.call(base + "/actions", 502, {
    actionId: "chest",
    itemId: 2001,
    count: 12,
  });
  state.beforeWrite = false;
  for (const reason of ["指令超时", "连接已断开", "游戏服务拒绝请求"]) {
    state.error = reason;
    await read(502);
  }
  assert.equal(state.exchanges, 0);
  assert.equal(state.calls.filter((c) => c === "item_openbox").length, 1);
});

test("successful rotation invalidates even unsaved approval forms without changing the settings version", async (t) => {
  const { read, a, id } = await setup(t);
  const path = "/roles/" + id + "/settings/automation";
  const get = async () =>
    c.AutomationApprovalSchema.parse(await a.call(path, 200, undefined, "GET"));
  const first = await get();
  const form = {
    expectedUpdatedAt: first.updatedAt,
    expectedSettingsUpdatedAt: first.settingsUpdatedAt,
    expectedGameRoleId: first.gameRoleId,
    grants: [],
    options: { "daily.hangupExtend": { maxPerDay: 1 } },
  };
  await read();
  const updated = await get();
  assert.equal(updated.gameRoleId, first.gameRoleId);
  assert.equal(updated.settingsUpdatedAt, first.settingsUpdatedAt);
  assert.ok(updated.updatedAt > first.updatedAt);
  await a.call(path, 409, form, "PUT");
  assert.deepEqual((await get()).options, {});
  await a.call(
    path,
    200,
    { ...form, expectedUpdatedAt: updated.updatedAt },
    "PUT",
  );
});

test("the same approved identity retains its resource baseline and loses old grants on renewal", async (t) => {
  const { read, a, id, db } = await setup(t);
  const path = "/roles/" + id + "/settings/automation";
  const get = async () =>
    c.AutomationApprovalSchema.parse(await a.call(path, 200, undefined, "GET"));
  const first = await get();
  const saved = c.AutomationApprovalSchema.parse(
    await a.call(
      path,
      200,
      {
        expectedUpdatedAt: first.updatedAt,
        expectedSettingsUpdatedAt: first.settingsUpdatedAt,
        expectedGameRoleId: gameRoleId,
        grants: [],
        options: { "daily.hangupExtend": { maxPerDay: 2 } },
      },
      "PUT",
    ),
  );
  sample(db, id, { role: { gold: 0, diamond: 20, items: {} } });
  const resources = c.ResourcesSchema.parse(await read());
  assert.equal(resources.items.find((i) => i.key === "diamond")?.delta, -8);
  const changed = await get();
  assert.ok(changed.updatedAt > saved.updatedAt);
  assert.deepEqual(changed.options, {});
  assert.deepEqual(changed.grants, []);
});

test("pausing the role during a renewal prevents even the replacement socket from opening", async (t) => {
  const { read, a, id, state, current, role } = await setup(t);
  state.onExchange = async () => {
    await a.saveSettings(
      "/roles/" + id + "/settings",
      { pausedUntil: new Date(Date.now() + 120000).toISOString() },
    );
  };
  await read(409);
  assert.equal(state.connections, 1);
  assert.ok(current().encrypted === role.encrypted);
});

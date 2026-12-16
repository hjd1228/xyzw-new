import test from "node:test";
import assert from "node:assert/strict";
import {
  createStubProtocolAdapter,
  type GameProtocolAdapter,
} from "@xyzw/shared";
import {
  ResourceLogsSchema,
  ResourcesSchema,
  RoleSummarySchema,
  type ResourceKey,
} from "@xyzw/contracts";
import { account, fixture, key } from "../../test/client.js";
import { readAssets } from "./resources.js";

test("numeric item IDs separate shells, pearls, crystals and unverified currency", () => {
  const assets = readAssets({
    role: {
      diamond: 1,
      gold: 2,
      items: {
        1016: { quantity: "48" },
        1033: 0,
        1034: { num: 12 },
        1013: 7,
        1019: 21,
      },
    },
  });
  assert.equal(assets["nightmare-crystal"], 48);
  assert.equal(assets["spirit-shell"], 0);
  assert.equal(assets["fish-pearl"], 12);
  assert.equal(assets.pearl, 7);
  assert.equal(assets["salty-fish-coin"], null);
});

test("inventory accepts explicit IDs, named assets and rod fallback without confusing bag positions", () => {
  const role = {
    gold: "120",
    diamond: 21,
    fish: { rod: 12, vipRod: 34 },
    items: [
      { itemId: 1011, quantity: 0 },
      { id: 1001, num: "6" },
      { name: "咸鱼币", count: 5 },
      { name: "梦魇晶石", quantity: 23 },
      { name: "灵珠", num: 1 },
      { itemName: "灵贝", quantity: 9 },
    ],
  };
  const assets = readAssets({ role });
  assert.equal(Object.keys(assets).length, 23);
  assert.equal(assets["normal-fishing-rod"], 0);
  assert.equal(assets["gold-fishing-rod"], 34);
  assert.equal(assets["recruit-token"], 6);
  assert.equal(assets["salty-fish-coin"], 5);
  assert.equal(assets["nightmare-crystal"], 23);
  assert.equal(assets["fish-pearl"], 1);
  assert.equal(assets["spirit-shell"], 9);
  const sparse = readAssets({
    role: {
      ...role,
      items: Array.from({ length: 1002 }, () => ({ count: 5 })),
    },
  });
  assert.equal(sparse["recruit-token"], 0);
  assert.equal(sparse["fish-pearl"], null);
  assert.throws(() =>
    readAssets({
      role: {
        ...role,
        items: [
          { id: 1001, num: 1 },
          { id: 1001, num: 2 },
        ],
      },
    }),
  );
});

test("the original baseline and last confirmed inventory survive gaps and Shanghai midnight", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-12-14T23:59:57+08:00"),
  });
  let inventory: unknown = { 1001: { quantity: 11 } };
  const adapter: GameProtocolAdapter = {
    ...createStubProtocolAdapter(),
    getStatus: () => "disconnected",
    async sendCommand(_, request) {
      return {
        ok: true,
        command: request.command,
        data: {
          role: {
            diamond: 0,
            gold: 0,
            fishing: { normalRod: 12, goldRod: 8 },
            items: inventory,
          },
        },
      };
    },
  };
  const client = fixture(t, undefined, { adapter });
  const a = await client(),
    b = await client();
  await a.call("register", 200, account());
  await b.call("register", 200, {
    ...account(),
    username: "Other",
    email: "other@example.org",
  });
  const role = RoleSummarySchema.parse(
    await a.call("/roles", 200, { name: "A", server: "1", rawToken: key() }),
  );
  const base = "/game/roles/" + role.id;
  const read = async (k: ResourceKey = "recruit-token") =>
    ResourcesSchema.parse(
      await a.call(base + "/resources", 200, undefined, "GET"),
    ).items.find((i) => i.key === k)!;
  const logs = async () =>
    ResourceLogsSchema.parse(
      await a.call(base + "/resource-logs", 200, undefined, "GET"),
    ).items;
  await b.call(base + "/resource-logs", 404, undefined, "GET");
  assert.equal((await read()).delta, 0);
  assert.equal((await read("normal-fishing-rod")).value, 12);
  inventory = { 1001: {} };
  assert.deepEqual(await read(), {
    key: "recruit-token",
    delta: null,
    value: null,
  });
  assert.deepEqual(await logs(), []);
  inventory = { 1001: 8 };
  assert.equal((await read()).delta, -3);
  inventory = [
    { id: 1001, num: 42 },
    { id: 1001, num: 22 },
  ];
  await a.call(base + "/resources", 502, undefined, "GET");
  t.mock.timers.tick(3000);
  inventory = { 1001: {} };
  assert.equal((await read()).delta, null);
  inventory = { 1001: 18 };
  assert.equal((await read()).delta, 7);
  inventory = { 1001: 0 };
  assert.equal((await read()).delta, -11);
  assert.deepEqual(
    (await logs()).map((l) => [l.key, l.value, l.delta]),
    [
      ["recruit-token", 0, -18],
      ["recruit-token", 18, 10],
      ["recruit-token", 8, -3],
    ],
  );
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  ResourceKeySchema,
  RoleSummarySchema,
  type ResourcesSnapshot,
} from "@xyzw/contracts";
import {
  pickLatestResourceSnapshot,
  readCachedRoleResources,
  removeCachedRoleResources,
  resolveGameRoleId,
  resolveSafeAvatarUrl,
  writeCachedRoleResources,
} from "@/features/tokens/roleResourceCache";

function makeSnapshot(sampledAt: string, diamond: number): ResourcesSnapshot {
  return {
    sampledAt,
    items: ResourceKeySchema.options.map((key) => ({
      key,
      value: key === "diamond" ? diamond : 10,
      delta: key === "diamond" ? 5 : 0,
    })),
  };
}

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

test("roleResourceCache persists, reloads, and cleans up valid 23-item snapshots", () => {
  const storage = createMemoryStorage();
  const snap = makeSnapshot("2026-12-14T10:00:00.000Z", 12345);

  assert.equal(readCachedRoleResources("role-1", storage), null);
  writeCachedRoleResources("role-1", snap, storage);
  assert.deepEqual(readCachedRoleResources("role-1", storage), snap);

  removeCachedRoleResources("role-1", storage);
  assert.equal(readCachedRoleResources("role-1", storage), null);
});

test("pickLatestResourceSnapshot selects the newest snapshot by sampledAt", () => {
  const older = makeSnapshot("2026-12-14T08:00:00.000Z", 100);
  const newer = makeSnapshot("2026-12-14T11:30:00.000Z", 250);

  assert.equal(pickLatestResourceSnapshot(null, undefined), null);
  assert.deepEqual(pickLatestResourceSnapshot(older, newer), newer);
  assert.deepEqual(pickLatestResourceSnapshot(newer, older), newer);
});

test("resolveGameRoleId and resolveSafeAvatarUrl enforce safe game identity display", () => {
  assert.equal(resolveGameRoleId({ gameRoleId: "440462810" }), "440462810");
  assert.equal(resolveGameRoleId({ gameRoleId: "  " }), null);
  assert.equal(resolveGameRoleId({ gameRoleId: null }), null);
  assert.equal(resolveGameRoleId({}), null);

  assert.equal(
    resolveSafeAvatarUrl("https://cdn.example.com/avatar/101.png"),
    "https://cdn.example.com/avatar/101.png"
  );
  assert.equal(resolveSafeAvatarUrl("http://cdn.example.com/a.png"), null);
  assert.equal(resolveSafeAvatarUrl("javascript:alert(1)"), null);
  assert.equal(resolveSafeAvatarUrl("data:image/png;base64,abc"), null);
  assert.equal(resolveSafeAvatarUrl(null), null);
});

test("RoleSummarySchema remains backward-compatible and accepts gameRoleId, avatarUrl, lastResources", () => {
  const base = {
    id: "23c9f51c-e000-4000-8000-000000000001",
    name: "坤2",
    server: "18221服",
    tokenMasked: "********",
    connectionState: "disconnected" as const,
    autoTaskEnabled: true,
    lastActiveAt: null,
    createdAt: "2026-12-14T00:00:00.000Z",
  };
  assert.equal(RoleSummarySchema.safeParse(base).success, true);

  const enriched = RoleSummarySchema.parse({
    ...base,
    gameRoleId: "440462810",
    avatarUrl: "https://cdn.example.com/head.png",
    lastResources: makeSnapshot("2026-12-14T10:00:00.000Z", 9999),
  });
  assert.equal(enriched.gameRoleId, "440462810");
  assert.equal(enriched.avatarUrl, "https://cdn.example.com/head.png");
  assert.equal(enriched.lastResources?.items.length, 23);
});

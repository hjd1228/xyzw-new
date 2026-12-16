import test from "node:test";
import assert from "node:assert/strict";
import {
  areRoleOrdersEqual,
  buildFullRoleOrderPayload,
  formatRoleCardPower,
  matchesRoleSearch,
  resolveSelectionSummary,
  resolveServerRoleOrder,
  saveCustomRoleOrder,
  sortRoles,
  type RoleWithOptionalPower,
} from "./roleListUtils";

function makeRole(
  overrides: Partial<RoleWithOptionalPower> & { id: string; name: string }
): RoleWithOptionalPower {
  return {
    server: "S1001",
    tokenMasked: "********",
    connectionState: "disconnected",
    autoTaskEnabled: false,
    lastActiveAt: null,
    createdAt: "2026-12-14T00:00:00.000Z",
    gameRoleId: null,
    avatarUrl: null,
    lastResources: null,
    ...overrides,
  };
}

test("formatRoleCardPower distinguishes real zero, scaled units, and unknown", () => {
  assert.equal(formatRoleCardPower(0), "0");
  assert.equal(formatRoleCardPower(85600000), "8560万");
  assert.equal(formatRoleCardPower(128000000), "1.28亿");
  assert.equal(formatRoleCardPower(null), "未知");
  assert.equal(formatRoleCardPower(undefined), "未知");
});

test("sortRoles power_desc sorts descending, puts 0 before unknown, and stays stable on ties", () => {
  const rUnknown1 = makeRole({ id: "u1", name: "未知甲", power: null });
  const rZero = makeRole({ id: "z1", name: "零战力", power: 0 });
  const rTieA = makeRole({ id: "t1", name: "同战甲", power: 200 });
  const rHigh = makeRole({ id: "h1", name: "高战", power: 300 });
  const rTieB = makeRole({ id: "t2", name: "同战乙", power: 200 });
  const rUnknown2 = makeRole({ id: "u2", name: "未知乙", power: undefined });

  const sorted = sortRoles(
    [rUnknown1, rZero, rTieA, rHigh, rTieB, rUnknown2],
    "power_desc"
  );
  assert.deepEqual(
    sorted.map((r) => r.id),
    ["h1", "t1", "t2", "z1", "u1", "u2"]
  );
});

test("sortRoles supports server natural numeric order and custom order with new roles at end", () => {
  const s10 = makeRole({ id: "r1", name: "十服", server: "S10" });
  const s2 = makeRole({ id: "r2", name: "二服", server: "S2" });
  const s100 = makeRole({ id: "r3", name: "百服", server: "S100" });

  assert.deepEqual(
    sortRoles([s10, s2, s100], "server").map((r) => r.id),
    ["r2", "r1", "r3"]
  );

  assert.deepEqual(
    sortRoles([s10, s2, s100], "custom", ["r3", "r1"]).map((r) => r.id),
    ["r3", "r1", "r2"]
  );
});

test("matchesRoleSearch matches gameRoleId, internal UUID, name, server, and groupLabel (P1-02)", () => {
  const role = makeRole({
    id: "11111111-2222-4333-8444-555555555555",
    name: "主力咸鱼",
    server: "1001服",
    gameRoleId: "440462810",
  });

  assert.equal(matchesRoleSearch(role, "440462810", "盐场组"), true);
  assert.equal(matchesRoleSearch(role, "440462", "盐场组"), true);
  assert.equal(matchesRoleSearch(role, "11111111-2222", "盐场组"), true);
  assert.equal(matchesRoleSearch(role, "主力", "盐场组"), true);
  assert.equal(matchesRoleSearch(role, "1001", "盐场组"), true);
  assert.equal(matchesRoleSearch(role, "盐场", "盐场组"), true);
  assert.equal(matchesRoleSearch(role, "999999999", "盐场组"), false);
});

test("resolveSelectionSummary tracks hidden selected roles across filters (P0-02)", () => {
  const all = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const filtered = [{ id: "a" }];
  const summary = resolveSelectionSummary(["a", "c", "deleted-id"], all, filtered);

  assert.deepEqual(summary.validSelectedIds, ["a", "c"]);
  assert.deepEqual(summary.visibleSelectedIds, ["a"]);
  assert.deepEqual(summary.hiddenSelectedIds, ["c"]);
  assert.equal(summary.allVisibleSelected, true);
});

test("resolveServerRoleOrder and buildFullRoleOrderPayload support cloud custom ordering (BE-02)", () => {
  const r1 = makeRole({ id: "r1", name: "一", sortOrder: 2 });
  const r2 = makeRole({ id: "r2", name: "二", sortOrder: 0 });
  const r3 = makeRole({ id: "r3", name: "三", sortOrder: null });
  const r4 = makeRole({ id: "r4", name: "四", sortOrder: 1 });

  // Prefer explicit /roles/order when provided
  assert.deepEqual(resolveServerRoleOrder([r1, r2, r3, r4], ["r4", "r1", "r4"]), [
    "r4",
    "r1",
  ]);
  // Fallback to RoleSummary.sortOrder ascending
  assert.deepEqual(resolveServerRoleOrder([r1, r2, r3, r4]), ["r2", "r4", "r1"]);

  // Full payload filters deleted IDs, deduplicates, and appends newly arrived roles
  assert.deepEqual(
    buildFullRoleOrderPayload(["r4", "deleted", "r2", "r4"], [r1, r2, r3, r4]),
    ["r4", "r2", "r1", "r3"]
  );
});

test("areRoleOrdersEqual and saveCustomRoleOrder avoid redundant localStorage writes", () => {
  assert.equal(areRoleOrdersEqual(["r1", "r2"], ["r1", "r2"]), true);
  assert.equal(areRoleOrdersEqual(["r1", "r2"], ["r2", "r1"]), false);
  assert.equal(areRoleOrdersEqual(["r1"], ["r1", "r2"]), false);
  assert.equal(areRoleOrdersEqual([], []), true);

  const store = new Map<string, string>();
  let writeCount = 0;
  const fakeWindow = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        writeCount += 1;
        store.set(key, value);
      },
    },
  };
  const previousWindow = (globalThis as { window?: unknown }).window;
  Object.defineProperty(globalThis, "window", {
    value: fakeWindow,
    configurable: true,
    writable: true,
  });

  try {
    assert.equal(saveCustomRoleOrder("user-1", ["r1", "r2"]), true);
    assert.equal(writeCount, 1);

    // Identical order (including duplicate IDs collapsing to same array) skips write
    assert.equal(saveCustomRoleOrder("user-1", ["r1", "r2"]), false);
    assert.equal(saveCustomRoleOrder("user-1", ["r1", "r2", "r1"]), false);
    assert.equal(writeCount, 1);

    // Changed order writes once
    assert.equal(saveCustomRoleOrder("user-1", ["r2", "r1"]), true);
    assert.equal(writeCount, 2);
  } finally {
    if (previousWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      Object.defineProperty(globalThis, "window", {
        value: previousWindow,
        configurable: true,
        writable: true,
      });
    }
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  buildArenaAvoid,
  parseIntList,
  summarizeArenaAvoidInput,
} from "@/features/game/arenaAvoid";

test("parseIntList deduplicates valid positive integers and reports invalid tokens", () => {
  const res = parseIntList("101, 202 101，-5 abc 0 303");
  assert.deepEqual(res.values, [101, 202, 303]);
  assert.deepEqual(res.invalid, ["-5", "abc", "0"]);
});

test("buildArenaAvoid returns undefined when empty and validates combined rules", () => {
  assert.deepEqual(
    buildArenaAvoid({
      roleIdsText: "",
      heroIdsText: "",
      selectedLineupTypes: [],
      customLineupTypesText: "",
    }),
    {}
  );

  const built = buildArenaAvoid({
    roleIdsText: "10001, 10002, 10001",
    heroIdsText: "101 205",
    selectedLineupTypes: ["吕布", "周瑜"],
    customLineupTypesText: "周瑜, 吴国灼烧",
  });
  assert.equal(built.error, undefined);
  assert.deepEqual(built.avoid, {
    roleIds: [10001, 10002],
    heroIds: [101, 205],
    lineupTypes: ["吕布", "周瑜", "吴国灼烧"],
  });

  const summary = summarizeArenaAvoidInput({
    roleIdsText: "10001, 10002",
    heroIdsText: "101",
    selectedLineupTypes: ["吕布"],
    customLineupTypesText: "肉队",
  });
  assert.deepEqual(summary, { roles: 2, heroes: 1, lineups: 2, total: 5 });
});

test("buildArenaAvoid rejects out-of-range hero IDs and excessive counts", () => {
  const lowHero = buildArenaAvoid({
    roleIdsText: "",
    heroIdsText: "99",
    selectedLineupTypes: [],
    customLineupTypesText: "",
  });
  assert.match(lowHero.error ?? "", /101–599/);

  const highHero = buildArenaAvoid({
    roleIdsText: "",
    heroIdsText: "600",
    selectedLineupTypes: [],
    customLineupTypesText: "",
  });
  assert.match(highHero.error ?? "", /101–599/);

  const tooManyRoles = buildArenaAvoid({
    roleIdsText: Array.from({ length: 101 }, (_, i) => String(i + 1)).join(","),
    heroIdsText: "",
    selectedLineupTypes: [],
    customLineupTypesText: "",
  });
  assert.match(tooManyRoles.error ?? "", /100/);
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  aggregateBuildingsByClub,
  computeSaltMapBounds,
  parseSaltBuildingCoords,
} from "@/features/game/saltMapUtils";

test("parseSaltBuildingCoords handles positive, zero, and negative coordinates", () => {
  assert.deepEqual(parseSaltBuildingCoords("12_34"), { x: 12, y: 34 });
  assert.deepEqual(parseSaltBuildingCoords("-15_0"), { x: -15, y: 0 });
  assert.deepEqual(parseSaltBuildingCoords("-8_-20"), { x: -8, y: -20 });
});

test("computeSaltMapBounds returns padded non-zero bounds for empty, single, and multi-building maps", () => {
  const empty = computeSaltMapBounds([]);
  assert.equal(empty.width, 10);
  assert.equal(empty.height, 10);

  const single = computeSaltMapBounds([{ x: 5, y: -3 }]);
  assert.ok(single.width > 0);
  assert.ok(single.height > 0);
  assert.ok(single.minX < 5 && single.maxX > 5);
  assert.ok(single.minY < -3 && single.maxY > -3);

  const multi = computeSaltMapBounds([
    { x: -10, y: 0 },
    { x: 90, y: 50 },
  ]);
  assert.ok(multi.minX < -10 && multi.maxX > 90);
  assert.ok(multi.minY < 0 && multi.maxY > 50);
  assert.ok(multi.width > 100);
  assert.ok(multi.height > 50);
});

test("aggregateBuildingsByClub counts buildings and sums points while ignoring neutral ones", () => {
  const stats = aggregateBuildingsByClub([
    { id: "0_0", type: 1, clubId: "101", point: 50 },
    { id: "1_0", type: 2, clubId: "101", point: 100, hp: 500, maxHp: 1000 },
    { id: "2_0", type: 1, clubId: null, point: 30 },
    { id: "3_0", type: 1, clubId: "202", point: 20 },
  ]);

  assert.deepEqual(stats.get("101"), { count: 2, points: 150 });
  assert.deepEqual(stats.get("202"), { count: 1, points: 20 });
  assert.equal(stats.size, 2);
});

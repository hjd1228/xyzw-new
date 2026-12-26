import assert from "node:assert/strict";
import test from "node:test";
import { planChestsByPoints } from "./chestPoints.js";

test("planChestsByPoints prioritizes wooden chests after keeping 200 reserve", () => {
  const plan = planChestsByPoints(
    { wooden: 250, bronze: 100, gold: 100, platinum: 100 },
    350,
  );
  assert.equal(plan.feasible, true);
  assert.equal(plan.usedReserveWood, false);
  assert.equal(plan.totalPoints, 350);
  assert.equal(plan.waste, 0);
  assert.deepEqual(
    plan.steps.map((s) => [s.itemId, s.count]),
    [
      [2001, 50],
      [2002, 30],
    ],
  );
});

test("planChestsByPoints breaks through wooden reserve only when strictly required", () => {
  const plan = planChestsByPoints(
    { wooden: 200, bronze: 0, gold: 0, platinum: 0 },
    120,
  );
  assert.equal(plan.feasible, true);
  assert.equal(plan.usedReserveWood, true);
  assert.equal(plan.totalPoints, 120);
  assert.equal(plan.waste, 0);
  assert.deepEqual(
    plan.steps.map((s) => [s.itemId, s.count]),
    [[2001, 120]],
  );
});

test("planChestsByPoints uses small wood remainder to hit exact target with zero waste", () => {
  const plan = planChestsByPoints(
    { wooden: 205, bronze: 10, gold: 10, platinum: 10 },
    105,
  );
  assert.equal(plan.feasible, true);
  assert.equal(plan.totalPoints, 105);
  assert.equal(plan.waste, 0);
  assert.deepEqual(
    plan.steps.map((s) => [s.itemId, s.count]),
    [
      [2001, 5],
      [2002, 10],
    ],
  );
});

test("planChestsByPoints returns infeasible when inventory cannot reach target", () => {
  const plan = planChestsByPoints(
    { wooden: 50, bronze: 5, gold: 0, platinum: 0 },
    500,
  );
  assert.equal(plan.feasible, false);
  assert.equal(plan.reason, "insufficient_points");
  assert.equal(plan.totalAvailablePoints, 100);
  assert.deepEqual(plan.steps, []);
});

test("planChestsByPoints rejects invalid target values", () => {
  const plan = planChestsByPoints(
    { wooden: 500, bronze: 100, gold: 100, platinum: 100 },
    0,
  );
  assert.equal(plan.feasible, false);
  assert.equal(plan.reason, "invalid_target");
});

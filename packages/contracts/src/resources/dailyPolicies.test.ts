import test from "node:test";
import assert from "node:assert/strict";
import { AutomationOptionsSchema } from "../automation.js";

test("daily chest and ticket policies are explicit and absent by default", () => {
  assert.deepEqual(AutomationOptionsSchema.parse({}), {});
  assert.equal(AutomationOptionsSchema.safeParse({
    "daily.preferDiamondChest": true,
    "daily.arenaTicketFallback": 1,
  }).success, true);
});

test("daily compatibility cannot authorize false toggles or larger ticket budgets", () => {
  for (const options of [
    { "daily.preferDiamondChest": false },
    { "daily.arenaTicketFallback": 0 },
    { "daily.arenaTicketFallback": 2 },
    { "daily.arenaTicketFallback": "1" },
  ]) assert.equal(AutomationOptionsSchema.safeParse(options).success, false);
});

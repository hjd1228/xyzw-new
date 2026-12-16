import test from "node:test";
import assert from "node:assert/strict";
import { parseReceipt } from "./receipts.js";

test("C2 direct receipt quantities remain exact, aggregate within a command and strip unrelated fields", () => {
  const reward = [
    { type: 3, itemId: 1033, value: 9007199254740993n, private: "absent" },
    { type: 3, itemId: 1033, quantity: "17" },
    { type: 1, value: 1 },
  ];
  assert.deepEqual(
    parseReceipt({
      reward,
      cost: [{ type: 3, itemId: 2001, value: 10 }],
      success: true,
    }),
    {
      rewards: [
        { type: 3, itemId: 1033, quantity: "9007199254741010" },
        { type: 1, itemId: 0, quantity: "1" },
      ],
      costs: [{ type: 3, itemId: 2001, quantity: "10" }],
    },
  );
  assert.deepEqual(parseReceipt({ reward: [], cost: [] }), {
    rewards: [],
    costs: null,
  });
});
test("C2 malformed lines, price previews and inventory snapshots never become receipts", () => {
  const valid = { type: 3, itemId: 1034, value: 2 };
  for (const reward of [
    undefined,
    {},
    [valid, { type: 3, value: 2 }],
    Array(101).fill(valid),
    [{ ...valid, quantity: "1" }],
    [{ ...valid, value: Number.MAX_SAFE_INTEGER + 1 }],
    [{ ...valid, value: -1 }],
    [{ ...valid, value: "0" }],
    [{ ...valid, value: "1".repeat(41) }],
  ]) {
    assert.equal(parseReceipt({ reward }).rewards, null);
  }
  for (const raw of [
    { role: { items: { 1033: 19 }, reward: [valid] } },
    { rewards: [valid], cost: [valid] },
    { success: false, reward: [valid], cost: [valid] },
    { price: 1 },
    null,
  ])
    assert.deepEqual(parseReceipt(raw), { rewards: null, costs: null });
});

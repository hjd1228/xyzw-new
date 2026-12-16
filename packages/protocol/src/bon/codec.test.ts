import test from "node:test";
import assert from "node:assert/strict";
import { bon } from "./codec.js";
import { compressLz4, decompressLz4, MAX_OUTPUT } from "./lz4.js";

test("BON wire bytes, int64, repeated strings, nested binary and dates", () => {
  assert.deepEqual([...bon.encode(["a", "a"])], [9, 2, 5, 1, 97, 99, 0]);
  const data = {
    values: [
      null,
      true,
      -42,
      1.25,
      2 ** 40,
      2n ** 60n,
      "中文",
      "中文",
      new Date(0),
      new Uint8Array([1, 2]),
    ],
  };
  const bytes = bon.encode(data);
  assert.deepEqual(bon.decode(bytes), data);
  for (let n = 0; n < bytes.length; n++)
    assert.throws(() => bon.decode(bytes.subarray(0, n)));
});
test("BON rejects invalid references, lengths, depth, tags and trailing data", () => {
  for (const b of [
    [99, 0],
    [5, 1, 255],
    [9, 128, 128, 8],
    [8, 255, 255, 255, 255],
    [255],
    [1, 0],
    [0, 0],
    [...Array(66).fill([9, 1]).flat(), 0],
  ])
    assert.throws(() => bon.decode(Uint8Array.from(b)));
});
test("bounded LZ4 compressed and raw blocks", () => {
  for (const input of [
    new Uint8Array(0),
    new Uint8Array([1, 2, 3]),
    new Uint8Array(500000).fill(97),
  ]) {
    const frame = compressLz4(input);
    assert.deepEqual(decompressLz4(frame), input);
    assert.throws(() => decompressLz4(frame.subarray(0, -1)));
    assert.throws(() => decompressLz4(frame, MAX_OUTPUT + 1));
    if (input.length > 1)
      assert.throws(() => decompressLz4(frame, input.length - 1));
  }
});

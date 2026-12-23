import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { bon } from "./codec.js";
import { compressLz4, MAX_OUTPUT } from "./lz4.js";
import { pack, unpack, prepareH5Bin, H5_BIN_MAX_BYTES } from "./envelope.js";

test("H5 normalizes PX to LX and retains verified LX without mutating input", () => {
  // Fixed PX sample with mask 0x5a and BON { a: true }.
  const px = Buffer.from([112, 120, 17, 68, 82, 91, 95, 91, 59, 92, 91]);
  const lx = prepareH5Bin(px);
  assert.equal(lx.readUInt16BE(), 0x706c);
  assert.deepEqual(bon.decode(unpack(lx, 128)), { a: true });
  assert.deepEqual(prepareH5Bin(lx), lx);
  assert.equal(px.readUInt16BE(), 0x7078);

  const raw = bon.encode({ data: randomBytes(512) });
  const frame = compressLz4(raw);
  const converted = prepareH5Bin(pack(raw, false));
  assert.ok(converted.length > 100);
  assert.ok(converted.subarray(100).equals(frame.subarray(100)));
  const mask = converted.readUInt8(4) ^ frame[4]!;
  assert.ok(mask >= 2 && mask < 250);
  assert.equal(converted.readUInt8(99) ^ mask, frame[99]);
  assert.deepEqual(unpack(converted, raw.length), raw);
  assert.throws(() => unpack(converted, raw.length - 1));
});

test("H5 rejects unsupported, malformed and oversized inputs", () => {
  const valid = pack(bon.encode({ id: 1 }), true);
  for (const invalid of [
    Buffer.from([112, 120, 0, 0]),
    Buffer.alloc(8),
    pack(bon.encode({}), false),
    pack(bon.encode([]), true),
    pack(Uint8Array.of(8, 3), false),
    valid.subarray(0, -1),
    Buffer.concat([valid, Buffer.of(1)]),
    Buffer.alloc(H5_BIN_MAX_BYTES + 1),
    Buffer.concat([Buffer.of(112, 120, 0, 0), Buffer.alloc(MAX_OUTPUT + 1)]),
  ])
    assert.throws(() => prepareH5Bin(invalid));
});

test("H5 validates the decoded map before returning either format", () => {
  const raw = bon.encode({ platform: "hortor", serverId: 1_000_028 });
  for (const compressed of [false, true]) {
    const input = pack(raw, compressed);
    const original = Buffer.from(input);
    let checked = 0;
    const converted = prepareH5Bin(input, (decoded) => {
      checked++;
      assert.deepEqual(decoded, { platform: "hortor", serverId: 1_000_028 });
    });
    assert.equal(checked, 1);
    assert.deepEqual(unpack(converted, raw.length), raw);
    assert.throws(
      () =>
        prepareH5Bin(input, () => {
          throw new Error("identity mismatch");
        }),
      /identity mismatch/,
    );
    assert.deepEqual(input, original);
  }
});

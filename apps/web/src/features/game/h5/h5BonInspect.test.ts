import test from "node:test";
import assert from "node:assert/strict";
import { inspectH5CommandBytes } from "./h5BonInspect";

function encodeVarLen(n: number): number[] {
  const out: number[] = [];
  let v = n;
  do {
    let b = v & 127;
    v >>>= 7;
    if (v > 0) b |= 128;
    out.push(b);
  } while (v > 0);
  return out;
}

function encodeStr(s: string): number[] {
  const bytes = new TextEncoder().encode(s);
  return [5, ...encodeVarLen(bytes.length), ...bytes];
}

function encodeInt32(n: number): number[] {
  const buf = new ArrayBuffer(4);
  new DataView(buf).setInt32(0, n, true);
  return [1, ...new Uint8Array(buf)];
}

function encodeFloat64(n: number): number[] {
  const buf = new ArrayBuffer(8);
  new DataView(buf).setFloat64(0, n, true);
  return [4, ...new Uint8Array(buf)];
}

function encodeBytes(raw: Uint8Array): number[] {
  return [7, ...encodeVarLen(raw.length), ...raw];
}

function encodeMap(entries: Array<[string, number[]]>): Uint8Array {
  const parts: number[] = [8, ...encodeVarLen(entries.length)];
  for (const [k, v] of entries) {
    parts.push(...encodeStr(k), ...v);
  }
  return new Uint8Array(parts);
}

function packPx(bonPayload: Uint8Array, mask = 42): Uint8Array {
  const buf = new Uint8Array(4 + bonPayload.length);
  buf[0] = 0x70;
  buf[1] = 0x78;
  buf[2] = 0;
  buf[3] = 0;
  for (let i = 0; i < 8; i++) {
    const pos = i < 4 ? 3 : 2;
    const shift = 2 * (i % 4);
    buf[pos] = (buf[pos]! & ~(1 << shift)) | (((mask >> i) & 1) << shift);
  }
  for (let i = 0; i < bonPayload.length; i++) {
    buf[4 + i] = bonPayload[i]! ^ mask;
  }
  return buf;
}

test("inspectH5CommandBytes decodes PX BON packet, nested body, float types, and redacts sensitive fields", () => {
  const inner = encodeMap([
    ["score", encodeFloat64(1520.99998)],
    ["rank", encodeInt32(12)],
    ["signUpMap", encodeInt32(1)],
    ["reqSign", encodeStr("hmac-secret")],
    ["roleToken", encodeStr("super-secret-token")],
  ]);
  const outer = encodeMap([
    ["cmd", encodeStr("arena_getarearankresp")],
    ["resp", encodeInt32(7)],
    ["code", encodeInt32(0)],
    ["body", encodeBytes(inner)],
  ]);

  const inspected = inspectH5CommandBytes(packPx(outer));
  assert.equal(inspected.ok, true);
  if (!inspected.ok) return;
  assert.equal(inspected.compressed, false);
  assert.equal(inspected.cmd, "arena_getarearankresp");
  assert.equal(inspected.resp, 7);
  assert.equal(inspected.code, 0);
  assert.deepEqual(inspected.body, {
    score: 1520.99998,
    rank: 12,
    signUpMap: 1,
    reqSign: "[REDACTED]",
    roleToken: "[REDACTED]",
  });
  assert.deepEqual(inspected.structure, {
    score: "float(1520.99998)",
    rank: "int(12)",
    signUpMap: "int(1)",
    reqSign: "[REDACTED]",
    roleToken: "[REDACTED]",
  });
});

test("inspectH5CommandBytes handles non-game binary frames safely", () => {
  const res = inspectH5CommandBytes(new Uint8Array([1, 2, 3]));
  assert.equal(res.ok, false);
});

import { compress } from "lz4js";
import { hash } from "lz4js/xxh32.js";
export const MAX_OUTPUT = 8 * 1024 * 1024;
function check(ok: boolean): asserts ok {
  if (!ok) throw new RangeError("Invalid or oversized LZ4 frame");
}
export function compressLz4(bytes: Uint8Array) {
  check(bytes.length <= MAX_OUTPUT);
  return compress(bytes, bytes.length + Math.ceil(bytes.length / 255) + 64);
}
export function decompressLz4(bytes: Uint8Array, limit = MAX_OUTPUT) {
  check(
    Number.isSafeInteger(limit) &&
      limit > 0 &&
      limit <= MAX_OUTPUT &&
      bytes.length <= MAX_OUTPUT + 65536,
  );
  const src = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
  check(src.readUInt32LE() === 0x184d2204);
  const flags = src.readUInt8(4),
    bd = src.readUInt8(5);
  check((flags & 0xc3) === 0x40 && (bd & 0x8f) === 0 && bd >= 0x40);
  const blockSize = 1 << (8 + 2 * (bd >> 4));
  let pos = 6;
  const declared = flags & 8 ? Number(src.readBigUInt64LE(pos)) : undefined;
  if (declared !== undefined) {
    check(declared <= limit);
    pos += 8;
  }
  check(((hash(0, src, 4, pos - 4) >>> 8) & 255) === src[pos++]);
  let out = Buffer.alloc(Math.min(limit, 65536)),
    written = 0;
  function reserve(n: number, base: number) {
    const end = written + n;
    check(end <= limit && end - base <= blockSize);
    if (end > out.length) {
      const next = Buffer.alloc(Math.min(limit, Math.max(end, out.length * 2)));
      out.copy(next);
      out = next;
    }
  }
  for (;;) {
    const header = src.readUInt32LE(pos);
    pos += 4;
    if (!header) break;
    const length = header & 0x7fffffff;
    const start = pos,
      end = pos + length,
      base = written;
    check(length > 0 && length <= blockSize && end <= src.length);
    function size(n: number) {
      if (n !== 15) return n;
      let extra: number;
      do {
        check(pos < end);
        extra = src.readUInt8(pos++);
        n += extra;
      } while (extra === 255);
      return n;
    }
    if (header >>> 31) {
      reserve(length, base);
      src.copy(out, written, pos, end);
      written += length;
      pos = end;
    } else
      while (pos < end) {
        const token = src.readUInt8(pos++);
        const literal = size(token >> 4);
        check(pos + literal <= end);
        reserve(literal, base);
        src.copy(out, written, pos, pos + literal);
        written += literal;
        pos += literal;
        if (pos === end) break;
        check(pos + 2 <= end);
        const distance = src.readUInt16LE(pos);
        pos += 2;
        check(distance > 0 && distance <= written - (flags & 32 ? base : 0));
        const n = size(token & 15) + 4;
        reserve(n, base);
        // LZ4 permits overlapping matches. Copy forward as bytes become available.
        for (let i = 0; i < n; i++) {
          out[written] = out.readUInt8(written - distance);
          written++;
        }
      }
    if (flags & 16) {
      check(src.readUInt32LE(pos) === hash(0, src, start, length) >>> 0);
      pos += 4;
    }
  }
  if (flags & 4) {
    check(src.readUInt32LE(pos) === hash(0, out, 0, written) >>> 0);
    pos += 4;
  }
  check(pos === src.length && (declared === undefined || written === declared));
  return new Uint8Array(out.subarray(0, written));
}

import { randomBytes, randomInt } from "node:crypto";
import { bon } from "./codec.js";
import { compressLz4, decompressLz4, MAX_OUTPUT } from "./lz4.js";

const PX = 0x7078;
const PL = 0x706c;
export const H5_BIN_MAX_BYTES = MAX_OUTPUT + 65536;

// PX wraps the payload. PL replaces the magic of the LZ4 frame and
// masks only its first 100 bytes. Neither format provides confidentiality.
function maskPayload(buf: Buffer, mask: number, compressed: boolean) {
  const end = compressed ? Math.min(100, buf.length) : buf.length;
  for (let i = compressed ? 0 : 4; i < end; i++)
    buf[i] = buf.readUInt8(i) ^ mask;
}

export function pack(data: Uint8Array, compressed: boolean) {
  const buf = compressed
    ? Buffer.from(compressLz4(data))
    : Buffer.concat([randomBytes(4), data]);
  const mask = randomInt(2, 250);
  maskPayload(buf, mask, compressed);
  buf.writeUInt16BE(compressed ? PL : PX);
  for (let i = 0; i < 8; i++) {
    const pos = i < 4 ? 3 : 2,
      shift = 2 * (i % 4);
    buf[pos] =
      (buf.readUInt8(pos) & ~(1 << shift)) | (((mask >> i) & 1) << shift);
  }
  return buf;
}

export function unpack(input: Uint8Array, limit: number) {
  if (input.length < 5 || input.length > H5_BIN_MAX_BYTES)
    throw new RangeError("Invalid packet size");
  const header = Buffer.from(input.buffer, input.byteOffset, 2).readUInt16BE();
  if (header !== PL && header !== PX) throw new Error("Invalid game packet");
  const compressed = header === PL;
  if (!compressed && input.length - 4 > limit)
    throw new RangeError("Oversized game packet");
  const buf = Buffer.from(input);
  let mask = 0;
  for (let i = 0; i < 8; i++)
    mask |= ((buf.readUInt8(i < 4 ? 3 : 2) >> (2 * (i % 4))) & 1) << i;
  maskPayload(buf, mask, compressed);
  if (!compressed) return buf.subarray(4);
  buf.writeUInt32LE(0x184d2204);
  return decompressLz4(buf, limit);
}

export function prepareH5Bin(
  input: Uint8Array,
  validate?: (decoded: unknown) => void,
) {
  const bytes = unpack(input, MAX_OUTPUT);
  try {
    // Validate the bounded BON map without rewriting its field order or types.
    const value = bon.decode(bytes);
    if (bytes[0] !== 8 || !value || !Object.keys(value).length)
      throw new RangeError("Invalid BIN object");
    // Allow the API to check the pinned identity on this exact decoded map.
    // Reuse the validated bytes rather than expanding the same frame twice.
    validate?.(value);
    return input[1] === (PL & 255) ? Buffer.from(input) : pack(bytes, true);
  } finally {
    bytes.fill(0);
  }
}

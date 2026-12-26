const MAX_DECODE_BYTES = 4 * 1024 * 1024;
const MAX_BON_NODES = 150_000;
const MAX_BON_DEPTH = 48;
const MAX_BON_ITEMS = 65_536;
const PX_MAGIC = 0x7078;
const PL_MAGIC = 0x706c;
const LZ4_MAGIC = 0x184d2204;

const SENSITIVE_KEY_RE =
  /token|secret|password|cookie|session|auth|grant|sign(?!up|in)|openid|unionid|combuser|credential|accesskey|private|jwt|csrf/i;

const utf8Decoder = new TextDecoder("utf-8", { fatal: false });

export interface DecodedH5CommandFrame {
  ok: true;
  compressed: boolean;
  byteLength: number;
  cmd: string | null;
  seq: number | null;
  resp: number | null;
  code: number | null;
  error: string | null;
  body: unknown;
  structure: unknown;
}

export interface FailedH5CommandFrame {
  ok: false;
  byteLength: number;
  reason: string;
}

export type InspectedH5CommandFrame =
  | DecodedH5CommandFrame
  | FailedH5CommandFrame;

function decompressLz4Frame(src: Uint8Array, limit = MAX_DECODE_BYTES): Uint8Array {
  if (src.length < 11) throw new RangeError("LZ4 frame too short");
  const view = new DataView(src.buffer, src.byteOffset, src.byteLength);
  if (view.getUint32(0, true) !== LZ4_MAGIC) {
    throw new RangeError("Invalid LZ4 magic");
  }
  const flags = src[4]!;
  const bd = src[5]!;
  if ((flags & 0xc3) !== 0x40 || (bd & 0x8f) !== 0 || bd < 0x40) {
    throw new RangeError("Unsupported LZ4 flags");
  }
  const blockMaxSize = 1 << (8 + 2 * (bd >> 4));
  let pos = 6;
  let declaredSize: number | undefined;
  if (flags & 8) {
    if (pos + 8 > src.length) throw new RangeError("Truncated LZ4 size");
    const lo = view.getUint32(pos, true);
    const hi = view.getUint32(pos + 4, true);
    const size = hi * 0x1_0000_0000 + lo;
    if (!Number.isSafeInteger(size) || size > limit) {
      throw new RangeError("LZ4 declared size exceeds limit");
    }
    declaredSize = size;
    pos += 8;
  }
  pos += 1; // Header checksum byte

  let out = new Uint8Array(Math.min(declaredSize ?? 65_536, limit));
  let written = 0;

  const ensureCapacity = (extra: number) => {
    const needed = written + extra;
    if (needed > limit) throw new RangeError("LZ4 output exceeds limit");
    if (needed <= out.length) return;
    const next = new Uint8Array(Math.min(limit, Math.max(needed, out.length * 2)));
    next.set(out.subarray(0, written));
    out = next;
  };

  while (pos + 4 <= src.length) {
    const header = view.getUint32(pos, true);
    pos += 4;
    if (header === 0) break;
    const blockLen = header & 0x7fffffff;
    const blockEnd = pos + blockLen;
    if (blockLen <= 0 || blockLen > blockMaxSize || blockEnd > src.length) {
      throw new RangeError("Invalid LZ4 block length");
    }
    if (header >>> 31) {
      ensureCapacity(blockLen);
      out.set(src.subarray(pos, blockEnd), written);
      written += blockLen;
      pos = blockEnd;
    } else {
      const readExtLen = (initial: number): number => {
        let total = initial;
        if (total !== 15) return total;
        while (pos < blockEnd) {
          const byte = src[pos++]!;
          total += byte;
          if (byte !== 255) return total;
        }
        throw new RangeError("Truncated LZ4 length");
      };
      while (pos < blockEnd) {
        const token = src[pos++]!;
        const literalLen = readExtLen(token >> 4);
        if (pos + literalLen > blockEnd) throw new RangeError("Truncated LZ4 literal");
        ensureCapacity(literalLen);
        out.set(src.subarray(pos, pos + literalLen), written);
        written += literalLen;
        pos += literalLen;
        if (pos >= blockEnd) break;
        if (pos + 2 > blockEnd) throw new RangeError("Truncated LZ4 offset");
        const offset = src[pos]! | (src[pos + 1]! << 8);
        pos += 2;
        if (offset <= 0 || offset > written) throw new RangeError("Invalid LZ4 offset");
        const matchLen = readExtLen(token & 15) + 4;
        ensureCapacity(matchLen);
        for (let i = 0; i < matchLen; i++) {
          out[written] = out[written - offset]!;
          written += 1;
        }
      }
    }
    if (flags & 16) pos += 4; // Block checksum
  }

  return out.subarray(0, written);
}

function toLocalBytes(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return null;
}

function unpackEnvelope(input: Uint8Array): { bytes: Uint8Array; compressed: boolean } {
  const local = new Uint8Array(input);
  if (local.length < 5 || local.length > MAX_DECODE_BYTES + 65_536) {
    throw new RangeError("Invalid packet size");
  }
  const magic = (local[0]! << 8) | local[1]!;
  if (magic !== PX_MAGIC && magic !== PL_MAGIC) {
    throw new RangeError("Not a PX/PL game packet");
  }
  const compressed = magic === PL_MAGIC;
  const buf = local;
  let mask = 0;
  for (let i = 0; i < 8; i++) {
    const pos = i < 4 ? 3 : 2;
    const shift = 2 * (i % 4);
    mask |= ((buf[pos]! >> shift) & 1) << i;
  }
  const start = compressed ? 0 : 4;
  const end = compressed ? Math.min(100, buf.length) : buf.length;
  for (let i = start; i < end; i++) {
    buf[i] = buf[i]! ^ mask;
  }
  if (!compressed) return { bytes: buf.subarray(4), compressed: false };
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  view.setUint32(0, LZ4_MAGIC, true);
  return { bytes: decompressLz4Frame(buf), compressed: true };
}

function decodeBon(bytes: Uint8Array): unknown {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  let nodes = 0;
  const strings: string[] = [];

  const take = (n: number): number => {
    if (offset + n > bytes.length) throw new RangeError("Unexpected BON EOF");
    const start = offset;
    offset += n;
    return start;
  };

  const readVarLen = (max = MAX_DECODE_BYTES): number => {
    let result = 0;
    for (let shift = 0; shift <= 21; shift += 7) {
      const b = bytes[take(1)]!;
      result += (b & 127) * 2 ** shift;
      if (result > max) throw new RangeError("BON length exceeds limit");
      if (b < 128) return result;
    }
    throw new RangeError("Invalid BON varint");
  };

  const readValue = (depth: number): unknown => {
    if (depth > MAX_BON_DEPTH) throw new RangeError("BON depth exceeded");
    if (++nodes > MAX_BON_NODES) throw new RangeError("BON nodes exceeded");
    const tag = bytes[take(1)]!;
    switch (tag) {
      case 0:
        return null;
      case 1:
        return view.getInt32(take(4), true);
      case 2: {
        const bi = view.getBigInt64(take(8), true);
        const asNum = Number(bi);
        return Number.isSafeInteger(asNum) ? asNum : bi;
      }
      case 3:
        return view.getFloat32(take(4), true);
      case 4:
        return view.getFloat64(take(8), true);
      case 5: {
        const len = readVarLen();
        const start = take(len);
        const str = utf8Decoder.decode(bytes.subarray(start, start + len));
        strings.push(str);
        return str;
      }
      case 6:
        return bytes[take(1)]! === 1;
      case 7: {
        const len = readVarLen();
        const start = take(len);
        return new Uint8Array(bytes.subarray(start, start + len));
      }
      case 8: {
        const count = readVarLen(MAX_BON_ITEMS);
        const obj: Record<string, unknown> = {};
        for (let i = 0; i < count; i++) {
          const rawKey = readValue(depth + 1);
          const key = String(rawKey);
          const val = readValue(depth + 1);
          if (key !== "__proto__" && key !== "constructor" && key !== "prototype") {
            obj[key] = val;
          }
        }
        return obj;
      }
      case 9: {
        const count = readVarLen(MAX_BON_ITEMS);
        const arr: unknown[] = [];
        for (let i = 0; i < count; i++) {
          arr.push(readValue(depth + 1));
        }
        return arr;
      }
      case 10: {
        const ms = Number(view.getBigInt64(take(8), true));
        return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
      }
      case 99: {
        const idx = readVarLen(MAX_BON_NODES);
        const ref = strings[idx];
        if (ref === undefined) throw new RangeError("Invalid BON string ref");
        return ref;
      }
      default:
        throw new RangeError(`Unknown BON tag ${tag}`);
    }
  };

  return readValue(0);
}

export function sanitizeDebugValue(value: unknown, depth = 0): unknown {
  if (depth > 10) return "[MAX_DEPTH]";
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") {
    return value.length > 500 ? `${value.slice(0, 500)}…(${value.length} chars)` : value;
  }
  const rawBytes = toLocalBytes(value);
  if (rawBytes) {
    return `<Uint8Array(${rawBytes.byteLength} bytes)>`;
  }
  if (Array.isArray(value)) {
    const maxItems = 30;
    const head = value.slice(0, maxItems).map((item) => sanitizeDebugValue(item, depth + 1));
    if (value.length > maxItems) {
      head.push(`…(+${value.length - maxItems} more items)`);
    }
    return head;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>);
    const maxKeys = 60;
    for (const [key, val] of entries.slice(0, maxKeys)) {
      if (SENSITIVE_KEY_RE.test(key)) {
        out[key] = "[REDACTED]";
      } else {
        out[key] = sanitizeDebugValue(val, depth + 1);
      }
    }
    if (entries.length > maxKeys) {
      out.__truncatedKeys = `(+${entries.length - maxKeys} more keys)`;
    }
    return out;
  }
  return String(value);
}

export function buildTypeSkeleton(value: unknown, depth = 0): unknown {
  if (depth > 6) return "…";
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  if (typeof value === "boolean") return `bool(${value})`;
  if (typeof value === "bigint") return `bigint(${value.toString()})`;
  if (typeof value === "number") {
    return Number.isInteger(value) ? `int(${value})` : `float(${value})`;
  }
  if (typeof value === "string") {
    return value.length > 48 ? `string(len=${value.length})` : `string(${JSON.stringify(value)})`;
  }
  const rawBytes = toLocalBytes(value);
  if (rawBytes) {
    return `bytes(${rawBytes.byteLength})`;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return "array(0)";
    return {
      __type: `array(${value.length})`,
      sample: buildTypeSkeleton(value[0], depth + 1),
    };
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return "{}";
    const out: Record<string, unknown> = {};
    const maxKeys = 25;
    for (const [key, val] of entries.slice(0, maxKeys)) {
      out[key] = SENSITIVE_KEY_RE.test(key)
        ? "[REDACTED]"
        : buildTypeSkeleton(val, depth + 1);
    }
    if (entries.length > maxKeys) {
      out.__more = `+${entries.length - maxKeys} keys`;
    }
    return out;
  }
  return typeof value;
}

export function inspectH5CommandBytes(bytes: Uint8Array): InspectedH5CommandFrame {
  try {
    const { bytes: unpacked, compressed } = unpackEnvelope(bytes);
    const outer = decodeBon(unpacked);
    if (!outer || typeof outer !== "object" || Array.isArray(outer)) {
      return {
        ok: true,
        compressed,
        byteLength: bytes.byteLength,
        cmd: null,
        seq: null,
        resp: null,
        code: null,
        error: null,
        body: sanitizeDebugValue(outer),
        structure: buildTypeSkeleton(outer),
      };
    }
    const packet = outer as Record<string, unknown>;
    let decodedBody: unknown = packet.body;
    const bodyBytes = toLocalBytes(packet.body);
    if (bodyBytes && bodyBytes.byteLength > 0) {
      try {
        decodedBody = decodeBon(bodyBytes);
      } catch {
        decodedBody = `<raw body ${bodyBytes.byteLength} bytes>`;
      }
    } else if (bodyBytes && bodyBytes.byteLength === 0) {
      decodedBody = {};
    }
    const safeError =
      typeof packet.error === "string"
        ? packet.error.length > 200
          ? `${packet.error.slice(0, 200)}…`
          : packet.error
        : null;
    return {
      ok: true,
      compressed,
      byteLength: bytes.byteLength,
      cmd: typeof packet.cmd === "string" ? packet.cmd : null,
      seq: typeof packet.seq === "number" ? packet.seq : null,
      resp: typeof packet.resp === "number" ? packet.resp : null,
      code: typeof packet.code === "number" ? packet.code : null,
      error: safeError,
      body: sanitizeDebugValue(decodedBody),
      structure: buildTypeSkeleton(decodedBody),
    };
  } catch (err) {
    return {
      ok: false,
      byteLength: bytes.byteLength,
      reason: err instanceof Error ? err.message : "解码失败",
    };
  }
}

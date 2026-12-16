import { z } from "zod";
import { bon, DataReader } from "../bon/codec.js";
import { pack, unpack } from "../bon/envelope.js";

const packet = z.object({
  cmd: z.string().max(128).optional(),
  seq: z.int().nonnegative().optional(),
  resp: z.int().nonnegative().optional(),
  code: z.int().optional(),
  error: z.string().max(4096).nullish(),
  body: z.instanceof(Uint8Array).optional(),
});
const loginPacket = packet.extend({
  body: z.unknown().optional(),
});
const serverFields = new Set(["roles"]);
const serverEnvelope = new Set([...Object.keys(loginPacket.shape), "roles"]);

export function encodeFrame(value: unknown) {
  return pack(bon.encode(value), false);
}
export function decodeFrame(input: Uint8Array, limit: number) {
  return decodeMessage(unpack(input, limit));
}

// HTTP login endpoints can send a BON map directly. WS still requires PX/PL.
export function decodeLoginFrame(
  input: Uint8Array,
  limit: number,
  kind: "login" | "serverList" = "login",
) {
  const bytes = input[0] === 8 ? input : unpack(input, limit);
  if (input[0] === 8 && (!Number.isSafeInteger(limit) || input.length > limit))
    throw new RangeError("Oversized login packet");
  const raw =
    kind === "serverList"
      ? new DataReader(bytes).decodeServerList(serverEnvelope)
      : bon.decode(bytes);
  const parsed = loginPacket.parse(raw);
  const { error, body, ...message } = parsed;
  const fatal = message.cmd === "_sys/fatal" || (message.code ?? 0) < 0;
  if ((message.code ?? 0) !== 0 || fatal || message.cmd === "_sys/error") {
    const loginConflict =
      fatal && /\b(?:kick(?:ed)?|other login|redirect)\b/i.test(error ?? "");
    return { ...message, terminal: true, loginConflict, body: {} };
  }
  let decodedBody = body ?? raw;
  if (body instanceof Uint8Array) {
    decodedBody =
      kind === "serverList"
        ? new DataReader(body).decodeServerList(serverFields)
        : bon.decode(body);
  }
  return {
    ...message,
    terminal: false,
    loginConflict: false,
    body: decodedBody,
  };
}

function decodeMessage(bytes: Uint8Array) {
  const { error, ...message } = packet.parse(bon.decode(bytes));
  const fatal = message.cmd === "_sys/fatal" || (message.code ?? 0) < 0;
  if (fatal || message.cmd === "_sys/error") {
    const loginConflict =
      fatal && /\b(?:kick(?:ed)?|other login|redirect)\b/i.test(error ?? "");
    return { ...message, terminal: true, loginConflict, body: {} };
  }
  return {
    ...message,
    terminal: false,
    loginConflict: false,
    body: message.body?.length ? bon.decode(message.body) : {},
  };
}

import { createClient, type GameProtocolOptions } from "./transport/client.js";
export type { GameProtocolOptions };
export { battlefieldHost } from "./transport/client.js";
export { decodeFrame, decodeLoginFrame } from "./transport/frame.js";
export * from "./commands/reports.js";
export { parseBattlefield } from "./commands/battlefield.js";
export { parseCampPreview, parseCampRoster, parseCampTeam } from "./commands/camp.js";
export { bon, DataReader, DataWriter } from "./bon/codec.js";
export { compressLz4, decompressLz4 } from "./bon/lz4.js";
export {
  H5_BIN_MAX_BYTES,
  pack,
  prepareH5Bin,
  unpack,
} from "./bon/envelope.js";
export { commands, summarize, type CommandName } from "./commands/registry.js";
export function createGameProtocolAdapter(options: GameProtocolOptions = {}) {
  return createClient(options);
}
export { parsePushStage, parsePushSlots, parseLineupSlots } from "./commands/push.js";
export * from "./commands/rankings.js";
export { parseReceipt } from "./commands/receipts.js";

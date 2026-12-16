import WebSocket from "ws";
import type {
  GameProtocolAdapter,
  ProtocolCommandResponse,
  ProtocolPacketEvent,
} from "@xyzw/shared";
import { z } from "zod";
import { bon } from "../bon/codec.js";
import { MAX_OUTPUT } from "../bon/lz4.js";
import {
  commands,
  requestSchema,
  type CommandName,
} from "../commands/registry.js";
import { decodeFrame, encodeFrame } from "./frame.js";

export interface GameProtocolOptions {
  readonly endpoint?: string;
  readonly allowedHosts?: readonly string[];
  readonly connectTimeoutMs?: number;
  readonly commandTimeoutMs?: number;
  readonly maxDecompressedBytes?: number;
}
interface Socket {
  on(event: "message", fn: (raw: unknown, binary: boolean) => void): void;
  on(event: "open" | "error" | "close" | "pong", fn: () => void): void;
  send(data: Buffer): void;
  ping(): void;
  terminate(): void;
}
type Dial = (url: string, headers: Record<string, string>) => Socket;
const gameAgent = "wss://xxz-xyzw.hortorgames.com/agent";
export const battlefieldHost = "xxz-xyzw-new.hortorgames.com";
const battlefieldTarget = z.strictObject({
  sid: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  battlefieldId: z.string().min(1).max(128),
});
const perConnectionLimit = 32;
const responseCommands = new Map<string, CommandName>(
  (Object.keys(commands) as CommandName[]).map((cmd) => [cmd + "resp", cmd]),
);
responseCommands.set("arenagetarearankresp", "arena_getarearank");
responseCommands.set("rankgetserverrankresp", "rank_getserverrank");
responseCommands.set("legiongetarearankresp", "legion_getarearank");
responseCommands.set(
  "legionwargetgoldmonthwarrankresp",
  "legionwar_getgoldmonthwarrank",
);
responseCommands.set("legion_getinforresp", "legion_getinfo");
responseCommands.set(
  "evotowergetlegionjoinmembersresp",
  "evotower_getlegionjoinmembers",
);
responseCommands.set("fightstartpvpresp", "fight_startpvp");
responseCommands.set("legiongetinfobyidresp", "legion_getinfobyid");
responseCommands.set("store_buyresp", "store_purchase");
responseCommands.set("evotowerinforesp", "evotower_getinfo");
responseCommands.set("mergeboxinforesp", "mergebox_getinfo");
responseCommands.set("studyresp", "study_startgame");
const dial: Dial = (url, headers) =>
  new WebSocket(url, {
    headers,
    followRedirects: false,
    perMessageDeflate: false,
    maxPayload: MAX_OUTPUT + 65536,
  });
type Pending = {
  name: CommandName;
  finish: (data?: unknown, error?: string) => void;
};
type Channel = {
  battlefieldId?: string;
  socket: Socket;
  ready: boolean;
  ack: number;
  seq: number;
  pending: Map<number, Pending>;
  numberedOnly: Set<CommandName>;
  close: () => void;
};

export function createClient(
  options: GameProtocolOptions = {},
  open: Dial = dial,
): GameProtocolAdapter {
  const limit = z
    .int()
    .positive()
    .max(MAX_OUTPUT)
    .parse(options.maxDecompressedBytes ?? MAX_OUTPUT);
  const duration = z.int().positive().max(60000);
  const timeout = duration.parse(options.connectTimeoutMs ?? 10000);
  const commandTimeout = duration.parse(options.commandTimeoutMs ?? 10000);
  const url = options.endpoint ? new URL(options.endpoint) : null;
  if (
    url &&
    (url.protocol !== "wss:" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.port ||
      !options.allowedHosts?.includes(url.hostname) ||
      !z.hostname().safeParse(url.hostname).success)
  )
    throw new Error("Invalid game endpoint");
  const channels = new Map<string, Channel>();
  const listeners = new Set<(event: ProtocolPacketEvent) => void>();
  const conflicts = new Set<(id: string) => void>();
  return {
    adapterName: "bon-wss",
    isStub: false,
    connectionStats() {
      let connected = 0,
        pendingCommands = 0;
      for (const channel of channels.values()) {
        if (channel.ready) connected++;
        pendingCommands += channel.pending.size;
      }
      return {
        connecting: channels.size - connected,
        connected,
        pendingCommands,
        perConnectionLimit,
      };
    },
    getStatus(id) {
      if (!url) return "unconfigured";
      const channel = channels.get(id);
      return !channel
        ? "disconnected"
        : channel.ready
          ? "connected"
          : "connecting";
    },
    onPacket(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    onLoginConflict(fn) {
      conflicts.add(fn);
      return () => conflicts.delete(fn);
    },
    async disconnect(id) {
      channels.get(id)?.close();
    },
    async connect(id, token, battlefield) {
      const target = battlefield
        ? battlefieldTarget.parse(battlefield)
        : undefined;
      if (
        target &&
        (url?.href !== gameAgent ||
          !options.allowedHosts?.includes(battlefieldHost))
      )
        throw new Error("Battlefield unavailable");
      if (
        !url ||
        !id ||
        !/^[^\p{Cc}]{8,4096}$/u.test(token) ||
        !token.trim() ||
        (url.href !== gameAgent && !/^[!-~]+$/.test(token))
      )
        throw new Error("Invalid connection parameters");
      channels.get(id)?.close();
      let socket: Socket;
      try {
        if (url.href === gameAgent) {
          const endpoint = target
            ? "wss://" + battlefieldHost + "/agent"
            : gameAgent;
          const route = target ? "&sid2=" + encodeURIComponent(target.sid) : "";
          socket = open(
            endpoint +
              "?p=" +
              encodeURIComponent(token) +
              "&e=x" +
              route +
              "&lang=chinese",
            {},
          );
        } else socket = open(url.href, { Authorization: "Bearer " + token });
      } catch {
        throw new Error("Game connection failed");
      }
      return new Promise<void>((resolve, reject) => {
        let heartbeat: NodeJS.Timeout | undefined;
        let alive = true;
        const timer = setTimeout(close, timeout);
        const channel: Channel = {
          battlefieldId: target?.battlefieldId,
          socket,
          ready: false,
          ack: 0,
          seq: 0,
          pending: new Map(),
          numberedOnly: new Set(),
          close,
        };
        channels.set(id, channel);
        function close() {
          terminate("连接已断开");
        }
        function terminate(reason: string) {
          if (channels.get(id) !== channel) return;
          channels.delete(id);
          clearTimeout(timer);
          clearInterval(heartbeat);
          if (!channel.ready) reject(new Error("Game connection failed"));
          for (const waiter of channel.pending.values())
            waiter.finish(undefined, reason);
          socket.terminate();
        }
        socket.on("error", close);
        socket.on("close", close);
        socket.on("pong", () => {
          alive = true;
        });
        socket.on("open", () => {
          if (channels.get(id) !== channel) return;
          clearTimeout(timer);
          channel.ready = true;
          heartbeat = setInterval(() => {
            if (!alive) return close();
            alive = false;
            try {
              socket.ping();
            } catch {
              close();
            }
          }, 20000).unref();
          resolve();
        });
        socket.on("message", (raw, binary) => {
          if (channels.get(id) !== channel || !channel.ready) return;
          try {
            if (!binary || !Buffer.isBuffer(raw))
              return terminate("游戏回包解析失败");
            const msg = decodeFrame(raw, limit);
            if (msg.terminal) {
              close();
              if (msg.loginConflict) for (const notify of conflicts) notify(id);
              return;
            }
            if (msg.seq !== undefined) channel.ack = msg.seq;
            const named = responseCommands.get(msg.cmd?.toLowerCase() ?? "");
            const waiter = msg.resp
              ? channel.pending.get(msg.resp)
              : [...channel.pending.values()].find(
                  (item) =>
                    !channel.numberedOnly.has(item.name) && item.name === named,
                );
            if (!waiter) return;
            // Both box operations can receive item_openboxresp. Only a
            // matching sequence distinguishes a points claim from an open.
            const pointsReply =
              msg.resp &&
              named === "item_openbox" &&
              waiter.name === "item_batchclaimboxpointreward";
            if (named && named !== waiter.name && !pointsReply) return;
            if (
              msg.code &&
              !(waiter.name === "pkroom_appoint" && msg.code === 11900050)
            ) {
              waiter.finish(undefined, "游戏服务拒绝请求");
              return;
            }
            const data = commands[waiter.name].response.parse(msg.body);
            waiter.finish(data);
            for (const fn of listeners)
              fn({
                roleId: id,
                command: waiter.name,
                receivedAt: new Date().toISOString(),
                payload: data,
              });
          } catch {
            terminate("游戏回包解析失败");
          }
        });
      });
    },
    async sendCommand(id, request) {
      const parsed = requestSchema.parse(request);
      const { command } = parsed;
      const channel = channels.get(id);
      if (!channel?.ready || channel.pending.size >= perConnectionLimit)
        return { ok: false, command, errorMessage: "连接不可用或队列已满" };
      const war =
        command === "war_enterbattlefield" ||
        command === "war_getbattlefieldinfo";
      if (
        war !== !!channel.battlefieldId ||
        (war && parsed.payload?.battlefieldId !== channel.battlefieldId)
      )
        return { ok: false, command, errorMessage: "战场与当前连接不匹配" };
      // Once two requests overlap, even a later single waiter could get the other's reply.
      if ([...channel.pending.values()].some((p) => p.name === command))
        channel.numberedOnly.add(command);
      const seq = ++channel.seq;
      const body = bon.encode(
        commands[command].payload.parse(parsed.payload ?? {}),
      );
      const frame = encodeFrame({
        ...(channel.battlefieldId ? { hint: channel.battlefieldId } : {}),
        ack: channel.ack,
        cmd: command,
        seq,
        time: Date.now(),
        body,
      });
      return new Promise<ProtocolCommandResponse>((resolve) => {
        const timer = setTimeout(() => {
          channel.numberedOnly.add(command);
          finish(undefined, "指令超时");
          // A late response without a sequence number must not match the next command.
          if (url?.href === gameAgent) channel?.close();
        }, parsed.timeoutMs ?? commandTimeout);
        function finish(data?: unknown, errorMessage?: string) {
          clearTimeout(timer);
          channel?.pending.delete(seq);
          resolve(
            errorMessage
              ? { command, ok: false, errorMessage }
              : { command, ok: true, data },
          );
        }
        channel.pending.set(seq, { name: command, finish });
        try {
          channel.socket.send(frame);
        } catch {
          channel.close();
        }
      });
    },
  };
}

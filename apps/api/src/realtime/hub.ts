import type { FastifyInstance } from "fastify";
import type { WebSocket } from "ws";
import { and, eq, isNull, gt } from "drizzle-orm";
import { WsEventSchema, type WsEvent } from "@xyzw/contracts";
import { identity, iso } from "../plugins/auth.js";
import { ApiError } from "../plugins/errorHandler.js";
import { sessions, users } from "../db/schema/auth.js";
import type { Db } from "../db/client.js";

type Peer = {
  socket: WebSocket;
  userId: string;
  sessionId: string;
  alive: boolean;
};
export function createHub(app: FastifyInstance, db: Db) {
  const peers = new Set<Peer>();
  function valid(peer: Peer) {
    const now = iso();
    const ok =
      peer.socket.readyState === 1 &&
      peer.socket.bufferedAmount < 262144 &&
      db
        .select({ id: sessions.id })
        .from(sessions)
        .innerJoin(users, eq(sessions.userId, users.id))
        .where(
          and(
            eq(sessions.id, peer.sessionId),
            eq(sessions.userId, peer.userId),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, now),
            gt(sessions.accessUntil, now),
            eq(users.status, "active"),
          ),
        )
        .get();
    if (!ok) {
      peers.delete(peer);
      peer.socket.close(1008);
    }
    return !!ok;
  }
  function emit(
    userId: string,
    event: Exclude<WsEvent, { type: "system.maintenance.changed" }>,
  ) {
    const packet = JSON.stringify(WsEventSchema.parse(event));
    for (const peer of peers)
      if (peer.userId === userId && valid(peer)) peer.socket.send(packet);
  }
  function maintenance(enabled: boolean, message: string) {
    const packet = JSON.stringify(
      WsEventSchema.parse({
        type: "system.maintenance.changed",
        ts: iso(),
        payload: { enabled, message },
      }),
    );
    for (const peer of peers) if (valid(peer)) peer.socket.send(packet);
  }
  const heartbeat = setInterval(() => {
    for (const peer of peers) {
      if (!peer.alive) {
        peer.socket.terminate();
        continue;
      }
      if (valid(peer)) {
        peer.alive = false;
        peer.socket.ping();
      }
    }
  }, 25000).unref();
  app.addHook("onClose", async () => {
    clearInterval(heartbeat);
    peers.clear();
  });
  app.get(
    "/ws",
    {
      websocket: true,
      schema: { hide: true },
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
      preValidation: async (req) => {
        if (!req.headers.origin || req.url !== "/ws")
          throw new ApiError(403, "FORBIDDEN", "无效的实时连接");
      },
    },
    (socket, req) => {
      const { session } = identity(req);
      const peer = {
        socket,
        userId: session.userId,
        sessionId: session.id,
        alive: true,
      };
      peers.add(peer);
      socket.on("close", () => peers.delete(peer));
      socket.on("error", () => peers.delete(peer));
      socket.on("pong", () => {
        peer.alive = true;
      });
      socket.on("message", (raw, binary) => {
        try {
          if (binary || !valid(peer)) return socket.close(1008);
          const event = WsEventSchema.parse(JSON.parse(raw.toString()));
          if (event.type === "system.ping")
            socket.send(
              JSON.stringify(
                WsEventSchema.parse({
                  type: "system.pong",
                  ts: iso(),
                  payload: {},
                }),
              ),
            );
          else if (event.type !== "system.pong") socket.close(1008);
        } catch {
          socket.close(1008);
        }
      });
    },
  );
  return {
    emit,
    notify(id: string, title: string, ts: string) {
      const packet = JSON.stringify(
        WsEventSchema.parse({
          type: "notification.created",
          ts,
          payload: { id, title },
        }),
      );
      for (const peer of peers) if (valid(peer)) peer.socket.send(packet);
    },
    online: () => peers.size,
    maintenance,
    revalidate: () => {
      for (const peer of peers) valid(peer);
    },
  };
}
export type Hub = ReturnType<typeof createHub>;

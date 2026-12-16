import { WsEventSchema, type WsEvent } from "@xyzw/contracts";

export type WsConnectionStatus = "disconnected" | "connecting" | "connected";

type EventHandler = (event: WsEvent) => void;
type StatusHandler = (status: WsConnectionStatus) => void;
type ReconnectAuthHandler = () => Promise<boolean>;

const APP_PING_INTERVAL_MS = 30_000;

class RealtimeWsClient {
  private socket: WebSocket | null = null;
  private status: WsConnectionStatus = "disconnected";
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private reconnectAttempt = 0;
  private manualClose = false;
  private reconnectAuthHandler: ReconnectAuthHandler | null = null;
  private readonly eventListeners = new Set<EventHandler>();
  private readonly statusListeners = new Set<StatusHandler>();

  setReconnectAuthHandler(handler: ReconnectAuthHandler | null) {
    this.reconnectAuthHandler = handler;
  }

  getStatus(): WsConnectionStatus {
    return this.status;
  }

  connect() {
    if (typeof window === "undefined") return;
    if (
      this.socket &&
      (this.socket.readyState === WebSocket.OPEN ||
        this.socket.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.manualClose = false;
    this.setStatus("connecting");

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/ws`;

    try {
      const ws = new WebSocket(wsUrl);
      this.socket = ws;

      ws.onopen = () => {
        this.reconnectAttempt = 0;
        this.setStatus("connected");
        this.startPingLoop();
      };

      ws.onmessage = (messageEvent) => {
        if (typeof messageEvent.data !== "string") return;
        try {
          const raw: unknown = JSON.parse(messageEvent.data);
          const parsed = WsEventSchema.safeParse(raw);
          if (!parsed.success) return;
          for (const listener of this.eventListeners) {
            listener(parsed.data);
          }
        } catch {
          // Ignore malformed frames
        }
      };

      ws.onerror = () => {
        ws.close();
      };

      ws.onclose = (closeEvent) => {
        this.stopPingLoop();
        if (this.socket === ws) {
          this.socket = null;
        }
        this.setStatus("disconnected");
        if (!this.manualClose && this.eventListeners.size > 0) {
          this.scheduleReconnect(closeEvent.code === 1008);
        }
      };
    } catch {
      this.stopPingLoop();
      this.setStatus("disconnected");
      this.scheduleReconnect(false);
    }
  }

  disconnect() {
    this.manualClose = true;
    this.stopPingLoop();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const ws = this.socket;
    this.socket = null;
    ws?.close();
    this.setStatus("disconnected");
  }

  sendPing() {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    const frame: WsEvent = {
      type: "system.ping",
      ts: new Date().toISOString(),
      payload: {},
    };
    this.socket.send(JSON.stringify(frame));
  }

  subscribe(handler: EventHandler): () => void {
    this.eventListeners.add(handler);
    if (this.status === "disconnected") {
      this.connect();
    }
    return () => {
      this.eventListeners.delete(handler);
      if (this.eventListeners.size === 0) {
        this.disconnect();
      }
    };
  }

  subscribeStatus(handler: StatusHandler): () => void {
    this.statusListeners.add(handler);
    handler(this.status);
    return () => {
      this.statusListeners.delete(handler);
    };
  }

  private setStatus(next: WsConnectionStatus) {
    if (this.status === next) return;
    this.status = next;
    for (const listener of this.statusListeners) {
      listener(next);
    }
  }

  private startPingLoop() {
    this.stopPingLoop();
    this.pingTimer = window.setInterval(() => {
      this.sendPing();
    }, APP_PING_INTERVAL_MS);
  }

  private stopPingLoop() {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect(needsAuthRefresh: boolean) {
    if (this.reconnectTimer !== null) return;
    const delayMs = Math.min(30_000, 1500 * 2 ** this.reconnectAttempt);
    this.reconnectAttempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.manualClose || this.eventListeners.size === 0) return;

      if (needsAuthRefresh && this.reconnectAuthHandler) {
        void this.reconnectAuthHandler().then((ok) => {
          if (ok && !this.manualClose && this.eventListeners.size > 0) {
            this.connect();
          }
        });
        return;
      }

      this.connect();
    }, delayMs);
  }
}

export const realtimeWsClient = new RealtimeWsClient();

export type ProtocolConnectionState =
  | "unconfigured"
  | "disconnected"
  | "connecting"
  | "connected"
  | "error";

export interface BattlefieldTarget {
  readonly sid: string;
  readonly battlefieldId: string;
}
export type EnterBattlefield = (target: BattlefieldTarget) => Promise<void>;

export interface ProtocolCommandRequest {
  readonly command: string;
  readonly payload?: Record<string, unknown>;
  readonly timeoutMs?: number;
}

export interface ProtocolCommandResponse {
  readonly ok: boolean;
  readonly command: string;
  readonly data?: unknown;
  readonly errorMessage?: string;
}

export interface ProtocolPacketEvent {
  readonly roleId: string;
  readonly command: string;
  readonly receivedAt: string;
  readonly payload: unknown;
}

/**
 * Pluggable boundary for the upcoming game protocol implementation.
 * Web frontend and backend run against this interface until the protocol package is attached.
 */
export interface GameProtocolAdapter {
  readonly adapterName: string;
  readonly isStub: boolean;
  connect(
    roleId: string,
    decryptedToken: string,
    battlefield?: BattlefieldTarget,
  ): Promise<void>;
  disconnect(roleId: string): Promise<void>;
  getStatus(roleId: string): ProtocolConnectionState;
  connectionStats?(): {
    connecting: number;
    connected: number;
    pendingCommands: number;
    perConnectionLimit: number;
  };
  sendCommand(
    roleId: string,
    request: ProtocolCommandRequest,
  ): Promise<ProtocolCommandResponse>;
  onPacket(handler: (event: ProtocolPacketEvent) => void): () => void;
  /** Terminal duplicate-login notification. Never forward the upstream message. */
  onLoginConflict?(handler: (roleId: string) => void): () => void;
}

export function createStubProtocolAdapter(): GameProtocolAdapter {
  return {
    adapterName: "stub-pending-protocol",
    isStub: true,
    async connect() {
      return;
    },
    async disconnect() {
      return;
    },
    getStatus() {
      return "unconfigured";
    },
    async sendCommand(_roleId, request) {
      return {
        ok: false,
        command: request.command,
        errorMessage: "游戏协议模块尚未接入，请待协议确定后启用。",
      };
    },
    onPacket() {
      return () => undefined;
    },
  };
}

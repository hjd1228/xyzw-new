import { create } from "zustand";
import { H5FrameEventSchema, type H5SessionBootstrap } from "@xyzw/contracts";
import { ApiClientError } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth.store";
import {
  closeH5,
  fetchH5Context,
  issueH5Session,
  launchH5,
  renewH5,
} from "./api";
import { h5ClientPath } from "./h5Client";

export type H5SessionPhase =
  | "launching"
  | "connecting"
  | "loading"
  | "ready"
  | "stopped";

export interface H5WindowState {
  roleId: string;
  roleName: string;
  roleServer: string;
  binId?: string;
  phase: H5SessionPhase;
  active: boolean;
  message: string;
  frameSrc: string | null;
  launchSeq: number;
  stoppedByError?: boolean;
  scripts?: string[];
  presetEnabled?: string[];
}

export interface H5WorkbenchState {
  sessions: Record<string, H5WindowState>;
  focusedRoleId: string | null;
  panelOpen: boolean;
}

export interface H5LaunchMeta {
  name?: string;
  server?: string;
  enabled?: string[];
}

export interface H5FrameTarget {
  contentWindow: { postMessage(message: unknown, targetOrigin: string): void } | null;
}

export interface H5ControllerDeps {
  launchH5: typeof launchH5;
  fetchH5Context: typeof fetchH5Context;
  issueH5Session: typeof issueH5Session;
  renewH5: typeof renewH5;
  closeH5: typeof closeH5;
  clientPath: string;
  getOrigin: () => string;
  addWindowListener: (
    type: "message" | "pagehide",
    listener: EventListener,
    options: AddEventListenerOptions
  ) => void;
  subscribeAuthUserChange: (onUserChanged: () => void) => () => void;
  setTimeout: (fn: () => void, ms: number) => number;
  clearTimeout: (id: number | undefined) => void;
  now: () => number;
}

const FATAL_REASONS: Record<
  Extract<
    ReturnType<typeof H5FrameEventSchema.parse>,
    { type: "fatal" }
  >["code"],
  string
> = {
  "sdk-unavailable": "游戏平台服务不可用。",
  "startup-timeout": "游戏场景加载超时。",
  "bridge-install-failed": "游戏启动组件加载失败。",
  "login-unavailable": "未能取得当前角色的登录授权。",
  "load-failed": "游戏启动失败，请检查客户端资源。",
};

const BOOT_STAGE_MESSAGES: Record<string, string> = {
  waiting: "游戏画面已挂载，正在等待启动授权…",
  session: "正在拉取角色运行上下文…",
  bin: "已载入角色配置，正在初始化登录组件…",
  login: "正在初始化游戏登录组件…",
  boot: "正在启动游戏引擎…",
};

type OriginApi = {
  from(value: unknown): { isSameOrigin(other: unknown): boolean };
};

/**
 * Validates that a MessageEvent came from the exact same workbench origin,
 * rejecting opaque `"null"` origins and cross-origin senders.
 */
export function isSameWorkbenchOrigin(
  event: Pick<MessageEvent, "origin">,
  expectedOrigin: string
): boolean {
  try {
    const OriginCtor = (globalThis as { Origin?: OriginApi }).Origin;
    if (OriginCtor && typeof OriginCtor.from === "function") {
      const trusted = OriginCtor.from(expectedOrigin);
      try {
        return OriginCtor.from(event).isSameOrigin(trusted);
      } catch {
        return OriginCtor.from(event.origin).isSameOrigin(trusted);
      }
    }
    const candidate = new URL(event.origin);
    const trusted = new URL(expectedOrigin);
    return candidate.origin !== "null" && candidate.origin === trusted.origin;
  } catch {
    return false;
  }
}

interface ActivePlayer {
  launchSeq: number;
  close(): void;
}

export function createH5WorkbenchController(deps: H5ControllerDeps) {
  const useStore = create<H5WorkbenchState>(() => ({
    sessions: {},
    focusedRoleId: null,
    panelOpen: false,
  }));

  const players = new Map<string, ActivePlayer>();
  const frames = new Map<string, { launchSeq: number; frame: H5FrameTarget }>();
  let nextLaunchSeq = 1;

  function findNextActiveRoleId(
    sessions: Record<string, H5WindowState>,
    excludeRoleId?: string
  ): string | null {
    for (const session of Object.values(sessions)) {
      if (session.active && session.roleId !== excludeRoleId) {
        return session.roleId;
      }
    }
    return null;
  }

  function attachGameFrame(
    roleId: string,
    launchSeq: number,
    frame: H5FrameTarget | null
  ) {
    const existing = frames.get(roleId);
    if (!frame) {
      if (existing && existing.launchSeq === launchSeq) {
        frames.delete(roleId);
      }
      return;
    }
    frames.set(roleId, { launchSeq, frame });
  }

  function focusGameWindow(roleId: string) {
    const session = useStore.getState().sessions[roleId];
    if (!session) return;
    if (!session.active && !session.stoppedByError) return;
    useStore.setState({ focusedRoleId: roleId, panelOpen: true });
  }

  function minimizeGamePanel() {
    useStore.setState({ panelOpen: false });
  }

  function expandGamePanel(roleId?: string) {
    const state = useStore.getState();
    const candidate =
      (roleId && state.sessions[roleId] ? roleId : null) ??
      (state.focusedRoleId &&
      (state.sessions[state.focusedRoleId]?.active ||
        state.sessions[state.focusedRoleId]?.stoppedByError)
        ? state.focusedRoleId
        : null) ??
      findNextActiveRoleId(state.sessions);
    if (!candidate) return;
    useStore.setState({ focusedRoleId: candidate, panelOpen: true });
  }

  function dismissStoppedSession(roleId: string) {
    useStore.setState((state) => {
      const target = state.sessions[roleId];
      if (!target || target.active) return state;
      const nextSessions: Record<string, H5WindowState> = {
        ...state.sessions,
        [roleId]: { ...target, stoppedByError: false },
      };
      if (state.focusedRoleId !== roleId) {
        return { ...state, sessions: nextSessions };
      }
      const nextActive = findNextActiveRoleId(nextSessions, roleId);
      return {
        sessions: nextSessions,
        focusedRoleId: nextActive,
        panelOpen: nextActive ? state.panelOpen : false,
      };
    });
  }

  function closeGameWindow(roleId: string) {
    const player = players.get(roleId);
    if (player) {
      player.close();
      return;
    }
    dismissStoppedSession(roleId);
  }

  // The workbench owns the embedded iframe session for the lifetime of the login.
  // Closing a dialog, collapsing the panel, or navigating between workspace routes
  // keeps the game alive until explicitly ended, expired, or logged out.
  function openGameWindow(roleId: string, binId: string, meta?: H5LaunchMeta) {
    const current = players.get(roleId);
    if (current) {
      focusGameWindow(roleId);
      return;
    }

    const launchSeq = nextLaunchSeq++;
    const controller = new AbortController();
    const { signal } = controller;
    let leaseId: string | undefined;
    let bootstrap: H5SessionBootstrap | undefined;
    let renewal: number | undefined;
    let deadline: number | undefined;
    let expiresAt = 0;

    const initialRoleName = meta?.name?.trim() || "当前角色";
    const initialRoleServer = meta?.server?.trim() || "";

    function patchSession(partial: Partial<H5WindowState>) {
      if (signal.aborted) return;
      useStore.setState((state) => {
        const prev = state.sessions[roleId];
        if (!prev || prev.launchSeq !== launchSeq) return state;
        return {
          ...state,
          sessions: {
            ...state.sessions,
            [roleId]: { ...prev, ...partial },
          },
        };
      });
    }

    function release() {
      if (!leaseId) return;
      const targetLeaseId = leaseId;
      leaseId = undefined;
      void deps.closeH5(roleId, targetLeaseId).catch(() => undefined);
    }

    function stop(message: string, byError: boolean) {
      if (signal.aborted) return;
      controller.abort();
      unsubscribeAuth();
      deps.clearTimeout(renewal);
      deps.clearTimeout(deadline);
      if (players.get(roleId)?.launchSeq === launchSeq) {
        players.delete(roleId);
      }
      if (frames.get(roleId)?.launchSeq === launchSeq) {
        frames.delete(roleId);
      }
      bootstrap = undefined;
      release();

      useStore.setState((state) => {
        const prev = state.sessions[roleId];
        const stoppedSession: H5WindowState = {
          roleId,
          roleName: prev?.roleName ?? initialRoleName,
          roleServer: prev?.roleServer ?? initialRoleServer,
          binId: prev?.binId ?? binId,
          phase: "stopped",
          active: false,
          message,
          frameSrc: null,
          launchSeq,
          stoppedByError: byError,
        };
        const nextSessions: Record<string, H5WindowState> = {
          ...state.sessions,
          [roleId]: stoppedSession,
        };
        if (byError) {
          const shouldStayFocused =
            state.focusedRoleId === roleId ||
            (!state.focusedRoleId && !findNextActiveRoleId(nextSessions, roleId));
          return {
            sessions: nextSessions,
            focusedRoleId: shouldStayFocused ? roleId : state.focusedRoleId,
            panelOpen: shouldStayFocused ? true : state.panelOpen,
          };
        }
        const nextActive = findNextActiveRoleId(nextSessions, roleId);
        const wasFocused = state.focusedRoleId === roleId;
        return {
          sessions: nextSessions,
          focusedRoleId: wasFocused ? nextActive : state.focusedRoleId,
          panelOpen: wasFocused ? Boolean(nextActive) && state.panelOpen : state.panelOpen,
        };
      });
    }

    function schedule(until: string) {
      expiresAt = Date.parse(until);
      deps.clearTimeout(deadline);
      deps.clearTimeout(renewal);
      const remaining = Math.max(0, expiresAt - deps.now());
      deadline = deps.setTimeout(
        () => stop("角色占用已到期，请重新启动。", true),
        remaining
      );
      renewal = deps.setTimeout(() => void renew(), 20000);
    }

    async function renew() {
      if (signal.aborted || !leaseId) return;
      try {
        const lease = await deps.renewH5(roleId, leaseId);
        if (signal.aborted) return;
        if (
          lease.leaseId !== leaseId ||
          lease.role.id !== roleId ||
          lease.binId !== binId
        ) {
          stop("角色或启动文件发生变化，游戏已停止。", true);
          return;
        }
        schedule(lease.expiresAt);
      } catch (error) {
        if (signal.aborted) return;
        const transient =
          !(error instanceof ApiClientError) ||
          error.status >= 500 ||
          error.status === 429;
        if (transient && deps.now() + 3000 < expiresAt) {
          renewal = deps.setTimeout(() => void renew(), 3000);
          return;
        }
        stop("角色占用续期失败，请检查登录状态和角色状态。", true);
      }
    }

    function onMessage(rawEvent: Event) {
      const event = rawEvent as MessageEvent;
      if (signal.aborted) return;
      const attached = frames.get(roleId);
      const frameWin =
        attached?.launchSeq === launchSeq ? attached.frame.contentWindow : null;
      const origin = deps.getOrigin();
      if (!frameWin || event.source !== frameWin) return;
      if (!isSameWorkbenchOrigin(event, origin)) return;

      const data = event.data as Record<string, unknown> | null | undefined;
      if (data?.type === "xyfb-h5-session-request") {
        if (!bootstrap) return;
        frameWin.postMessage(bootstrap, origin);
        patchSession({
          phase: "loading",
          message: "已下发本次启动授权，正在加载游戏场景…",
        });
        return;
      }

      if (data?.type === "xyfb-h5-boot-stage" && typeof data.stage === "string") {
        if (
          data.stage === "bin" ||
          data.stage === "login" ||
          data.stage === "boot"
        ) {
          bootstrap = undefined;
        }
        const stageText = BOOT_STAGE_MESSAGES[data.stage];
        const currentPhase = useStore.getState().sessions[roleId]?.phase;
        if (stageText && currentPhase !== "ready") {
          patchSession({ phase: "loading", message: stageText });
        }
        return;
      }

      const parsed = H5FrameEventSchema.safeParse(event.data);
      if (!parsed.success) return;
      if (parsed.data.type === "ready") {
        bootstrap = undefined;
        patchSession({ phase: "ready", message: "游戏场景已加载。" });
        return;
      }
      stop(FATAL_REASONS[parsed.data.code], true);
    }

    function close() {
      stop("内嵌游戏已结束，角色占用已释放。", false);
    }

    const unsubscribeAuth = deps.subscribeAuthUserChange(close);
    deps.addWindowListener("message", onMessage, { signal });
    deps.addWindowListener("pagehide", close, { signal });

    players.set(roleId, { launchSeq, close });
    useStore.setState((state) => ({
      sessions: {
        ...state.sessions,
        [roleId]: {
          roleId,
          roleName: initialRoleName,
          roleServer: initialRoleServer,
          binId,
          phase: "launching",
          active: true,
          message: "正在核对角色并启动游戏…",
          frameSrc: null,
          launchSeq,
          stoppedByError: false,
          scripts: [],
          presetEnabled: meta?.enabled ?? [],
        },
      },
      focusedRoleId: roleId,
      panelOpen: true,
    }));

    async function start() {
      if (signal.aborted) return;
      // Let an in-flight reservation complete so it can be released even when
      // the user closes the embedded game before the launch response arrives.
      const lease = await deps.launchH5(roleId, {
        binId,
        ...(meta?.enabled !== undefined ? { enabled: meta.enabled } : {}),
      });
      leaseId = lease.leaseId;
      if (signal.aborted) return release();

      const context = await deps.fetchH5Context(roleId, leaseId, signal);
      if (signal.aborted) return;
      if (
        lease.role.id !== roleId ||
        context.role.id !== roleId ||
        lease.binId !== binId ||
        context.binId !== binId
      ) {
        stop("角色或启动文件与本次选择不一致，已取消启动。", true);
        return;
      }
      patchSession({
        roleName: context.role.name,
        roleServer: context.role.server,
        presetEnabled: context.preset.enabled,
      });
      schedule(context.expiresAt);

      const session = await deps.issueH5Session(roleId, leaseId, signal);
      if (signal.aborted) return;
      bootstrap = session;
      patchSession({
        phase: "connecting",
        message: "正在加载工作台内嵌游戏画面…",
        frameSrc: deps.clientPath,
        scripts: session.session.scripts,
      });
    }

    void start().catch((error: unknown) => {
      stop(
        error instanceof ApiClientError
          ? error.message
          : "游戏启动失败，请重新打开。",
        true
      );
    });
  }

  return {
    useStore,
    attachGameFrame,
    openGameWindow,
    closeGameWindow,
    focusGameWindow,
    minimizeGamePanel,
    expandGamePanel,
    dismissStoppedSession,
  };
}

const defaultController = createH5WorkbenchController({
  launchH5,
  fetchH5Context,
  issueH5Session,
  renewH5,
  closeH5,
  clientPath: h5ClientPath,
  getOrigin: () => window.location.origin,
  addWindowListener: (type, listener, options) => {
    window.addEventListener(type, listener, options);
  },
  subscribeAuthUserChange: (onUserChanged) =>
    useAuthStore.subscribe((next, previous) => {
      if (previous.user && previous.user.id !== next.user?.id) {
        onUserChanged();
      }
    }),
  setTimeout: (fn, ms) => window.setTimeout(fn, ms),
  clearTimeout: (id) => {
    if (id !== undefined) window.clearTimeout(id);
  },
  now: () => Date.now(),
});

export const useH5WorkbenchStore = defaultController.useStore;

export function useH5Window(roleId: string) {
  return useH5WorkbenchStore((state) => state.sessions[roleId]);
}

export const attachGameFrame = defaultController.attachGameFrame;
export const openGameWindow = defaultController.openGameWindow;
export const closeGameWindow = defaultController.closeGameWindow;
export const focusGameWindow = defaultController.focusGameWindow;
export const minimizeGamePanel = defaultController.minimizeGamePanel;
export const expandGamePanel = defaultController.expandGamePanel;
export const dismissStoppedSession = defaultController.dismissStoppedSession;

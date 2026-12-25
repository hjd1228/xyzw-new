export const H5_FPS_OPTIONS = [15, 30, 60, 120] as const;
export type H5FpsOption = (typeof H5_FPS_OPTIONS)[number];

const H5_FPS_STORAGE_KEY = "xyzw.h5.targetFps";
const FRAME_EPSILON_MS = 1.5;

export interface H5CocosGame {
  _prepared?: boolean;
  _paused?: boolean;
  _intervalId?: number;
  _frameTime?: number;
  config?: { frameRate?: number };
  setFrameRate: (fps: number) => void;
  getFrameRate?: () => number;
  _setAnimFrame?: () => void;
  _runMainLoop?: () => void;
}

export interface H5CocosDirector {
  _maxParticleDeltaTime?: number;
  mainLoop: (now?: number) => void;
}

export interface H5CocosAudioEngine {
  getMusicVolume: () => number;
  getEffectsVolume: () => number;
  setMusicVolume: (volume: number) => void;
  setEffectsVolume: (volume: number) => void;
}

export interface H5CocosNamespace {
  game?: H5CocosGame;
  director?: H5CocosDirector;
  audioEngine?: H5CocosAudioEngine;
}

export interface H5FrameWindow extends Window {
  cc?: H5CocosNamespace;
  requestAnimFrame?: (cb: FrameRequestCallback) => number;
  cancelAnimFrame?: (id: number) => void;
  __xyzwFpsCtrl?: H5FrameRateControllerState;
}

interface H5FrameRateControllerState {
  targetFps: H5FpsOption;
  locked: boolean;
  lastRenderMs: number;
  nativeRAF: (cb: FrameRequestCallback) => number;
  nativeCAF: (id: number) => void;
  origSetFrameRate: (fps: number) => void;
}

export function isH5FpsOption(value: unknown): value is H5FpsOption {
  return (
    typeof value === "number" &&
    (H5_FPS_OPTIONS as readonly number[]).includes(value)
  );
}

export function loadSavedH5Fps(
  storage?: Pick<Storage, "getItem"> | null,
): H5FpsOption | null {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== "undefined"
          ? window.localStorage
          : null;
    const raw = store?.getItem(H5_FPS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return isH5FpsOption(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveH5Fps(
  fps: H5FpsOption,
  storage?: Pick<Storage, "setItem"> | null,
): void {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== "undefined"
          ? window.localStorage
          : null;
    store?.setItem(H5_FPS_STORAGE_KEY, String(fps));
  } catch {
    // Ignore restricted/private storage errors.
  }
}

export function getSameOriginH5Window(
  frame?: HTMLIFrameElement | null,
): H5FrameWindow | undefined {
  try {
    const content = frame?.contentWindow as H5FrameWindow | null | undefined;
    if (
      content &&
      typeof window !== "undefined" &&
      content.location.origin === window.location.origin
    ) {
      return content;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function syncGameFrameMeta(
  game: H5CocosGame,
  director: H5CocosDirector | undefined,
  fps: H5FpsOption,
) {
  if (game.config) game.config.frameRate = fps;
  game._frameTime = 1000 / fps;
  if (director) director._maxParticleDeltaTime = (game._frameTime / 1000) * 2;
}

function installFrameRateController(
  win: H5FrameWindow,
  initialFps: H5FpsOption,
): H5FrameRateControllerState | null {
  if (win.__xyzwFpsCtrl) return win.__xyzwFpsCtrl;
  const game = win.cc?.game;
  const director = win.cc?.director;
  if (
    !game ||
    !director ||
    typeof director.mainLoop !== "function" ||
    typeof win.requestAnimationFrame !== "function" ||
    typeof win.cancelAnimationFrame !== "function"
  ) {
    return null;
  }

  const nativeRAF = win.requestAnimationFrame.bind(win);
  const nativeCAF = win.cancelAnimationFrame.bind(win);
  const state: H5FrameRateControllerState = {
    targetFps: initialFps,
    locked: true,
    lastRenderMs: 0,
    nativeRAF,
    nativeCAF,
    origSetFrameRate: game.setFrameRate.bind(game),
  };

  // Stop any previously scheduled loop (could be a setTimeout ID from Cocos's
  // built-in _stTimeWithRAF or a native rAF ID).
  const prevId = game._intervalId;
  if (prevId) {
    try {
      win.cancelAnimFrame?.(prevId);
    } catch {
      // Ignore mismatch between setTimeout and rAF handles.
    }
    try {
      win.clearTimeout(prevId);
    } catch {
      // Ignore.
    }
    try {
      nativeCAF(prevId);
    } catch {
      // Ignore.
    }
    game._intervalId = 0;
  }

  win.requestAnimFrame = nativeRAF;
  win.cancelAnimFrame = nativeCAF;

  game._setAnimFrame = () => {
    syncGameFrameMeta(game, director, state.targetFps);
    win.requestAnimFrame = nativeRAF;
    win.cancelAnimFrame = nativeCAF;
  };

  game._runMainLoop = () => {
    if (!game._prepared) return;
    if (game._intervalId) {
      nativeCAF(game._intervalId);
      game._intervalId = 0;
    }
    state.lastRenderMs = 0;
    game._paused = false;

    const tick = (now: number) => {
      if (game._paused) {
        game._intervalId = 0;
        return;
      }
      game._intervalId = nativeRAF(tick);
      const target = state.targetFps;
      if (target < 120) {
        const minInterval = 1000 / target;
        if (
          state.lastRenderMs > 0 &&
          now - state.lastRenderMs < minInterval - FRAME_EPSILON_MS
        ) {
          return;
        }
        state.lastRenderMs =
          state.lastRenderMs === 0
            ? now
            : Math.max(state.lastRenderMs + minInterval, now - minInterval);
      } else {
        state.lastRenderMs = now;
      }
      director.mainLoop(now);
    };

    game._intervalId = nativeRAF(tick);
  };

  // Prevent internal game tasks (e.g. HighFPSStartTask / AFK idle handler)
  // from silently resetting the user's chosen FPS cap back to 30/60.
  game.setFrameRate = (next: number) => {
    if (state.locked) {
      syncGameFrameMeta(game, director, state.targetFps);
      return;
    }
    state.origSetFrameRate(next);
  };

  game.getFrameRate = () => state.targetFps;

  win.__xyzwFpsCtrl = state;
  syncGameFrameMeta(game, director, state.targetFps);
  if (game._prepared && !game._paused) {
    game._runMainLoop();
  }
  return state;
}

export function applyH5FrameRateToWindow(
  win: H5FrameWindow | undefined,
  fps: H5FpsOption,
): boolean {
  if (!win?.cc?.game) return false;
  const game = win.cc.game;
  const controller = installFrameRateController(win, fps);
  if (controller) {
    controller.targetFps = fps;
    controller.locked = true;
    controller.lastRenderMs = 0;
    syncGameFrameMeta(game, win.cc.director, fps);
    if (game._prepared && !game._paused && !game._intervalId) {
      game._runMainLoop?.();
    }
    return true;
  }
  // Fallback when director/rAF is unavailable (e.g. non-standard runtime)
  game.setFrameRate(fps);
  return true;
}

export function readH5FrameRateFromWindow(
  win: H5FrameWindow | undefined,
): number | undefined {
  if (!win) return undefined;
  if (win.__xyzwFpsCtrl) return win.__xyzwFpsCtrl.targetFps;
  return win.cc?.game?.getFrameRate?.();
}

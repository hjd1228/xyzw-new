import { readFileSync, existsSync, realpathSync, statSync, lstatSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import hashes from "./h5Assets.json" with { type: "json" };

import type { Connect } from "vite";
import type { H5CanvasGesture } from "@xyzw/contracts";
import type {
  H5FeatureFailure,
  H5FeatureFailureReason,
  H5FeaturesStatusEvent,
  H5FrameEvent,
} from "@xyzw/contracts";

const root = fileURLToPath(new URL("./h5-client", import.meta.url));
const expected = new Map(Object.entries(hashes));
export const bundledH5ClientBuild = createHash("sha256")
  .update(JSON.stringify([...expected.keys()].sort().map((name) => [
    name,
    expected.get(name),
  ])))
  .digest("hex");
const internal = [
  "assets/internal/config.json",
  "assets/internal/index.js",
  "assets/internal/import/09/0967b326a.1f618.json",
  "assets/internal/native/02/0275e94c-56a7-410f-bd1a-fc7483f7d14a.cea68.png",
];
const sdk = "src/assets/launcher/common/libs/platform/hortor/HSDK.turnpass.min";
// The reference shell loads a platform mock before the engine and its login
// helper after it. The local client ships the matching files, so reuse them
// instead of injecting credentials or hand-written SDK shims.
const layouts = [
  {
    platform: "platform-mock.js",
    style: "assets/shell.css",
    settings: "cocos-settings.js",
    defines: "game-defines.js",
    main: "assets/main.js",
    engine: "assets/cocos2d-js-min.js",
    sdk: sdk + ".js",
    login: "sh1-bridge.js",
  },
  {
    platform: "patch.decrypted_readable.js",
    style: "style-mobile.1777a.css",
    settings: "src/settings.da7ef.js",
    defines: "game-defines.a175e.js",
    main: "main.2a00e.js",
    engine: "cocos2d-js-min.a5841.js",
    sdk: sdk + ".b480c.js",
    splash: "splash.85cfd.png",
    login: "sh1.js",
  },
];

function clientFiles(directory: string) {
  if (!path.isAbsolute(directory) || !existsSync(directory)) return;
  const base = realpathSync(directory);
  if (lstatSync(directory).isSymbolicLink()) return;
  const layout = layouts.find((item) => existsSync(path.join(base, item.main)));
  if (!layout) return;
  const files = new Map<string, string>();
  for (const name of [...internal, ...Object.values(layout)]) {
    const file = path.join(base, name);
    if (
      !statSync(file, { throwIfNoEntry: false })?.isFile() ||
      realpathSync(file) !== file
    )
      return;
    files.set(name, file);
  }
  return { layout, files };
}

function shell(layout: (typeof layouts)[number], clientBuild?: string) {
  let html = readFileSync(new URL("./h5Dev.html", import.meta.url), "utf8");
  for (const key of ["platform", "style", "settings", "defines", "main", "engine"] as const)
    html = html.replaceAll("{{" + key + "}}", layout[key]);
  const bridgeArgs = [layout.login, clientBuild ?? null].map((value) => JSON.stringify(value));
  return new Map([
    ["index.html", html],
    ["bridge.js", "(" + bridge.toString() + ")(" + bridgeArgs.join(",") + ");(" + installH5Gestures.toString() + ")()"],
    ["preview.js", "(" + preview.toString() + ")()"],
  ]);
}

function asset(directory: string, name: string, file: string) {
  const bytes = readFileSync(file);
  if (directory === root && createHash("sha256").update(bytes).digest("hex") !== expected.get(name))
    throw new Error("H5 客户端资源与清单不符 " + name);
  return bytes;
}

// Emit only the same client that the development server makes available.
export function bundledH5() {
  if (existsSync(new URL("../apps/web/public/game/", import.meta.url)))
    throw new Error("请移除重复的 apps/web/public/game/，统一使用 deploy/h5-client/");
  const client = clientFiles(root);
  if (!client || client.files.size !== expected.size)
    throw new Error("项目内 H5 客户端不完整，请核对 deploy/h5-client 和 deploy/h5Assets.json");
  const files = new Map<string, string | Buffer>(shell(client.layout, bundledH5ClientBuild));
  for (const [name, file] of client.files)
    files.set(name, asset(root, name, file));
  return files;
}

const mime = new Map([
  [".css", "text/css"],
  [".png", "image/png"],
  [".js", "text/javascript"],
  [".json", "application/json"],
]);

export function mountH5(directory: string): Connect.NextHandleFunction {
  return (req, res, next) => {
    if (
      !req.url?.startsWith("/game/") ||
      !path.isAbsolute(directory) ||
      !existsSync(directory) ||
      !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
        req.socket.remoteAddress ?? "",
      ) ||
      !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host ?? "")
    )
      return next();
    const name = req.url.slice(6).split("?")[0] ?? "";
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405).end();
      return;
    }
    try {
      const client = clientFiles(directory);
      if (!client) {
        res.writeHead(404).end();
        return;
      }
      const { layout, files } = client;
      const clientBuild = directory === root ? bundledH5ClientBuild : undefined;
      if (name === "index.html") {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader(
          "Content-Security-Policy",
          [
            // Only the same-origin workbench can embed the client.
            "frame-ancestors 'self'",
            "default-src 'none'",
            "script-src 'self' 'unsafe-eval' https://xxz-xyzw-res.hortorgames.com",
            "style-src 'self' 'unsafe-inline'",
            // The launcher reads its feature switches from comb-platform and
            // logs in through the game host; the game socket uses the same host.
            "connect-src 'self' https://xxz-xyzw.hortorgames.com wss://xxz-xyzw.hortorgames.com https://xxz-xyzw-res.hortorgames.com https://xxz-xyzw-alires.hortorgames.com https://comb-platform.hortorgames.com",
            "img-src 'self' data: blob: https://xxz-xyzw-res.hortorgames.com https://xxz-xyzw-alires.hortorgames.com",
            "font-src 'self' data: https://xxz-xyzw-res.hortorgames.com",
            "media-src 'self' blob: https://xxz-xyzw-res.hortorgames.com",
            "base-uri 'none'",
            "form-action 'none'",
          ].join("; "),
        );
        res.end(shell(layout, clientBuild).get(name));
        return;
      }
      const file = files.get(name);
      if (name === "bridge.js" || name === "preview.js" || file) {
        res.setHeader(
          "Content-Type",
          mime.get(path.extname(name)) ?? "application/octet-stream",
        );
        res.end(file ? asset(directory, name, file) : shell(layout, clientBuild).get(name));
        return;
      }
    } catch {
      res.writeHead(503).end();
      return;
    }
    res.writeHead(404).end();
  };
}
export const localH5 = mountH5(root);

// Runs before any game script. In a sandboxed frame the opaque origin offers
// no storage, so the client's platform calls would otherwise throw.
function bridge(login: string, clientBuild: string | null = null) {
  const featureDeadline = Date.now() + 25_000;
  // Keep each launch isolated from other roles and previous launches.
  const opaque = window.origin === "null";
  const host = opaque
    ? null
    : window.parent !== window
      ? window.parent
      : window.opener;
  for (const key of opaque || host ? ["localStorage", "sessionStorage"] : []) {
    const items = new Map<string, string>();
    const storage: Storage = {
      get length() {
        return items.size;
      },
      clear() {
        items.clear();
      },
      key(i) {
        return [...items.keys()][i] ?? null;
      },
      getItem(k) {
        return items.get(String(k)) ?? null;
      },
      setItem(k, v) {
        items.set(String(k), String(v));
      },
      removeItem(k) {
        items.delete(String(k));
      },
    };
    Object.defineProperty(window, key, { value: storage });
  }
  const client = window as Window & {
    __HORTOR_SDK__?: { tga: { track(): void } };
    __xyzwH5Ready?: Promise<boolean>;
    __xyzwH5Abort?: AbortController;
    __xyzwH5FeatureRuntime?: {
      signal: AbortSignal;
      scripts: string[];
      loaded: string[];
      failed: H5FeatureFailure[];
      onCleanup: (fn: () => void) => void;
    };
    HtmlIsLoaded?: boolean;
  };
  client.__HORTOR_SDK__ ??= { tga: { track: () => undefined } };

  // The client's platform shim only covers the calls it uses itself. Merge
  // the remaining WeChat APIs the Cocos runtime touches without replacing the
  // shim's own login flow, and keep the HSDK fallbacks scoped to the same idea.
  const storage = {
    getItem: (key: string) => {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    setItem: (key: string, value: string) => {
      try {
        localStorage.setItem(key, value);
      } catch {
        // Sandboxed storage can reject writes; the game keeps running.
      }
    },
  };
  const ok = <T>(options: unknown, value: T) => {
    const result = options as
      | { success?(value: T): void; complete?(): void }
      | undefined;
    result?.success?.(value);
    result?.complete?.();
    return value;
  };
  const systemInfo = () => ({
    brand: "dev",
    model: "PC",
    pixelRatio: window.devicePixelRatio || 1,
    screenWidth: window.screen?.width ?? window.innerWidth,
    screenHeight: window.screen?.height ?? window.innerHeight,
    windowWidth: window.innerWidth,
    windowHeight: window.innerHeight,
    platform: "windows",
    system: "Windows 10",
    version: "8.0.0",
    SDKVersion: "2.24.7",
    language: navigator.language || "zh_CN",
    theme: "light",
    benchmarkLevel: 3,
    memorySize: 4096,
  });
  const wxDefaults: Record<string, unknown> = {
    showModal: (options?: unknown) =>
      ok(options, { confirm: true, cancel: false }),
    showToast: (options?: unknown) => ok(options, {}),
    hideToast: (options?: unknown) => ok(options, {}),
    showLoading: (options?: unknown) => ok(options, {}),
    hideLoading: (options?: unknown) => ok(options, {}),
    showActionSheet: (options?: unknown) =>
      (options as { fail?(value: unknown): void } | undefined)?.fail?.({
        errMsg: "showActionSheet:fail cancel",
      }),
    getSystemInfoSync: systemInfo,
    getSystemInfo: (options?: unknown) =>
      Promise.resolve(systemInfo()).then((info) => ok(options, info)),
    getDeviceInfo: () => ({ benchmarkLevel: 3, memorySize: 4096 }),
    getStorageSync: (key: string) => storage.getItem("wx_" + key) ?? "",
    setStorageSync: (key: string, value: unknown) => {
      storage.setItem("wx_" + key, JSON.stringify(value));
      return { errMsg: "setStorageSync:ok" };
    },
    getStorageInfo: (options?: unknown) =>
      ok(options, { keys: [] as string[], currentSize: 0, limitSize: 10240 }),
    getLaunchOptionsSync: () => ({
      scene: 1000,
      query: {},
      path: "",
      shareTicket: "",
    }),
    getNetworkType: (options?: unknown) =>
      ok(options, { networkType: "wifi", signalStrength: 4 }),
    onShow: (callback?: (value: unknown) => void) =>
      setTimeout(
        () => callback?.({ scene: "0", query: {}, shareTicket: [] }),
        1000,
      ),
    onHide: () => undefined,
    setClipboardData: (options?: { data?: string }) => {
      if (options?.data)
        void navigator.clipboard
          ?.writeText(String(options.data))
          .catch(() => undefined);
      return ok(options, {});
    },
    getClipboardData: (options?: unknown) => ok(options, { data: "" }),
    getUpdateManager: () => ({
      applyUpdate: () => undefined,
      onCheckForUpdate: (callback?: (value: unknown) => void) =>
        setTimeout(() => callback?.({ hasUpdate: false }), 1000),
      onUpdateReady: () => undefined,
      onUpdateFailed: () => undefined,
    }),
    requestPayment: (options?: unknown) => ok(options, {}),
    requestMidasPayment: (options?: unknown) => ok(options, {}),
    requestMidasPaymentGameItem: (options?: unknown) => ok(options, {}),
    openCustomerServiceChat: (options?: unknown) => ok(options, {}),
    previewImage: () => undefined,
    vibrateShort: () => undefined,
    vibrateLong: () => undefined,
    triggerGC: () => undefined,
    request: (options?: {
      url?: string;
      method?: string;
      data?: unknown;
      success?(value: unknown): void;
      fail?(value: unknown): void;
      complete?(): void;
    }) => {
      const request = options ?? {};
      void fetch(String(request.url ?? ""), {
        method: request.method ?? "GET",
        body:
          request.data === undefined ? undefined : JSON.stringify(request.data),
        headers: { "Content-Type": "application/json" },
      })
        .then((response) => response.json())
        .then((data) => request.success?.({ data, statusCode: 200 }))
        .catch((error: unknown) =>
          request.fail?.({ errMsg: "request:fail " + String(error) }),
        )
        .finally(() => request.complete?.());
    },
  };
  const hsdDefaults: Record<string, unknown> = {
    weakLogin: async () => ({
      sign: "",
      timestamp: String(Date.now()),
      encryptCombUser: "",
    }),
    reportLoginState: () => undefined,
    onAddictionQuit: () => undefined,
    getGsSetting: () => ({}),
    checkSwitches: () => ({}),
    getDeviceInfo: async () => ({
      deviceUniqueId: "",
      gameId: "xyzwprod",
      gameTp: "minigame",
      uniqueId: "",
      sysInfo: {
        deviceSystem: "android",
        deviceModel: "",
        deviceBrand: "",
        deviceVersion: "",
        hortorSDKVersion: "",
        deviceName: "",
      },
    }),
    gameTrack: () => undefined,
  };
  for (const [name, defaults] of [
    ["wx", wxDefaults],
    ["HSDK", hsdDefaults],
  ] as const) {
    let current: Record<string, unknown> = { ...defaults };
    Object.defineProperty(window, name, {
      configurable: true,
      enumerable: true,
      get: () => current,
      set: (next: unknown) => {
        current = Object.assign(
          {},
          defaults,
          next && typeof next === "object" ? next : {},
        );
      },
    });
  }

  // The reference shell asks its host for a one-shot runtime session and
  // reads the role BIN from /api/h5/sessions/context. The local client has no
  // session gate, so provide the same handshake before the login helper runs.
  let finish: (ready: boolean) => void;
  client.__xyzwH5Ready = new Promise<boolean>((resolve) => {
    finish = resolve;
  });
  // The bridge loads before the required client scripts. A failed request
  // must end this launch even if preview.js itself could not be loaded.
  const lifetime = host ? new AbortController() : undefined;
  client.__xyzwH5Abort = lifetime;
  function fatal(code: "load-failed" | "login-unavailable") {
    if (!lifetime || lifetime.signal.aborted) return;
    lifetime.abort();
    const message: H5FrameEvent = {
      channel: "multi-game",
      version: 1,
      scope: "",
      type: "fatal",
      code,
    };
    const output = document.querySelector<HTMLElement>("#problem");
    if (output) {
      output.hidden = false;
      output.textContent =
        code === "load-failed"
          ? "游戏启动脚本加载失败。"
          : "游戏授权已失效，请重新启动。";
    }
    host?.postMessage(message, location.origin);
  }
  if (lifetime) {
    window.addEventListener(
      "error",
      (event) => {
        const tag = event.target;
        if (
          tag instanceof HTMLScriptElement &&
          tag.hasAttribute("data-h5-required")
        )
          fatal("load-failed");
      },
      { capture: true, signal: lifetime.signal },
    );
    window.addEventListener("pagehide", () => lifetime.abort(), { once: true });
    lifetime.signal.addEventListener(
      "abort",
      () => {
        localStorage.clear();
        sessionStorage.clear();
        finish(false);
      },
      { once: true },
    );
  }
  function report(stage: string) {
    try {
      host?.postMessage({ type: "xyfb-h5-boot-stage", stage }, location.origin);
    } catch {
      // Reporting is best-effort.
    }
  }
  function reportFeatures(
    phase: H5FeaturesStatusEvent["phase"],
    available: string[],
    loaded: string[],
    failed: H5FeatureFailure[],
  ) {
    try {
      const payload: H5FeaturesStatusEvent = {
        type: "xyfb-h5-features-status",
        phase,
        available: [...available],
        loaded: [...loaded],
        failed: failed.map((item) => ({ name: item.name, reason: item.reason })),
      };
      host?.postMessage(payload, location.origin);
    } catch {
      // Reporting is best-effort.
    }
  }
  function loadLogin() {
    return new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = login;
      script.charset = "utf-8";
      script.onload = () => resolve();
      script.onerror = () => reject(new Error("H5 client failed to load"));
      (document.head ?? document.documentElement).appendChild(script);
    });
  }
  function unavailable() {
    finish(false);
  }
  function seed(data: {
    accountBase64: string;
    filename: string;
    binId: string;
  }) {
    const binary = atob(data.accountBase64);
    // Avoid allocating a multi-million-element array of two-character strings.
    const pairs = Array.from({ length: 256 }, (_, b) =>
      b.toString(16).padStart(2, "0"),
    );
    const pieces: string[] = [];
    const chunk = new Array<string>(8192);
    for (let start = 0; start < binary.length; start += 8192) {
      const end = Math.min(start + 8192, binary.length);
      chunk.length = end - start;
      for (let i = start; i < end; i++)
        chunk[i - start] = pairs[binary.charCodeAt(i)]!;
      pieces.push(chunk.join(""));
    }
    const hex = pieces.join("");
    const id = data.binId;
    const size =
      binary.length < 1024
        ? binary.length + " B"
        : (binary.length / 1024).toFixed(1) + " KB";
    localStorage.setItem(
      "bin_file_list",
      JSON.stringify([
        { id, name: data.filename, byteLength: binary.length, size, order: 0 },
      ]),
    );
    localStorage.setItem("bin_data_" + id, hex);
    localStorage.setItem("current_bin_id", id);
    localStorage.removeItem("actual_login_bin_id");
  }
  async function run(session: Record<string, unknown>) {
    if (!lifetime) return unavailable();
    const { signal } = lifetime;
    // Let the parser finish loading mandatory resources before spending the
    // one-time BIN. This does not issue a second preload request.
    if (document.readyState === "loading")
      await new Promise<void>((resolve) =>
        document.addEventListener("DOMContentLoaded", () => resolve(), {
          once: true,
        }),
      );
    if (signal.aborted) return;
    const cookieName = String(session?.cookieName ?? "");
    if (!/^XYFB_H5_[A-Za-z0-9_-]{16,128}$/.test(cookieName))
      return unavailable();
    const headers = {
      "X-H5-Cookie": cookieName,
      "X-H5-Device": crypto.randomUUID(),
      ...(clientBuild ? { "X-H5-Client-Build": clientBuild } : {}),
    };
    report("session");
    let body: {
      success?: boolean;
      data?: {
        accountBase64?: unknown;
        filename?: unknown;
        scripts?: unknown;
        featurePlan?: unknown;
        expiresAt?: unknown;
      };
    } | null = null;
    try {
      const response = await fetch("/api/h5/sessions/context", {
        signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
        redirect: "error",
        headers,
        credentials: "same-origin",
        cache: "no-store",
      });
      body = await response.json().catch(() => null);
      if (signal.aborted || !response.ok) return unavailable();
    } catch {
      return unavailable();
    }
    const data = body?.success === true ? body.data : undefined;
    if (
      !data ||
      typeof data.expiresAt !== "number" ||
      !Number.isSafeInteger(data.expiresAt) ||
      typeof data.accountBase64 !== "string" ||
      !data.accountBase64 ||
      typeof data.filename !== "string" ||
      !/^[^/\\]+\.bin$/i.test(data.filename)
    )
      return unavailable();
    const binId = data.filename.replace(/\.bin$/i, "");
    try {
      seed({
        accountBase64: data.accountBase64,
        filename: data.filename,
        binId: binId || "h5-bin",
      });
    } catch {
      return unavailable();
    }
    report("bin");
    report("login");
    try {
      await loadLogin();
    } catch {
      return fatal("load-failed");
    }
    if (signal.aborted) return;
    // Only the role already selected in the workbench may be used here.
    document.getElementById("binTool")?.remove();
    const interval =
      1000 *
      Math.max(
        15,
        Math.min(600, Number(session?.heartbeatIntervalSeconds) || 20),
      );
    let expiresAt = data.expiresAt;
    let waitingForRefresh = false;
    let timer: number;
    function schedule(delay: number) {
      if (signal.aborted) return;
      const remaining = expiresAt - Date.now();
      if (remaining <= 0) return fatal("login-unavailable");
      timer = window.setTimeout(
        () => void heartbeat(),
        Math.min(delay, remaining),
      );
    }
    async function heartbeat() {
      if (signal.aborted) return;
      if (Date.now() >= expiresAt) return fatal("login-unavailable");
      try {
        const response = await fetch("/api/h5/sessions/heartbeat", {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: "{}",
          credentials: "same-origin",
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
        });
        if (response.ok) {
          const result = await response.json();
          const next = result?.data?.expiresAt;
          if (result?.success !== true || !Number.isSafeInteger(next))
            return fatal("login-unavailable");
          expiresAt = next;
          waitingForRefresh = false;
          return schedule(interval);
        }
        // The parent renews its access cookie independently. Give that one
        // rotation time to finish. Never retry the single-use context request.
        if (response.status === 401 && !waitingForRefresh) {
          waitingForRefresh = true;
          return schedule(3000);
        }
        if (response.status !== 429 && response.status < 500)
          return fatal("login-unavailable");
      } catch {
        // A transient network error can recover within the current deadline.
      }
      schedule(3000);
    }
    signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
    schedule(interval);
    if (signal.aborted) return;

    const featureNameRe = /^(d([1-9]|1[0-3])|f[1-5]|e[1-9])\.js$/;
    const rawScripts = Array.isArray(data.scripts) ? data.scripts : [];
    const availableScripts: string[] = [];
    const seenScripts = new Set<string>();
    for (const entry of rawScripts) {
      if (
        typeof entry === "string" &&
        featureNameRe.test(entry) &&
        !seenScripts.has(entry)
      ) {
        seenScripts.add(entry);
        availableScripts.push(entry);
        if (availableScripts.length >= 27) break;
      }
    }

    const loadedScripts: string[] = [];
    const failedScripts: H5FeatureFailure[] = [];
    const dependencies = new Map<string, string[]>();
    const blocked = new Map<string, H5FeatureFailureReason>();
    function readFeaturePlan(value: unknown) {
      const isRecord = (item: unknown): item is Record<string, unknown> =>
        item !== null && typeof item === "object" && !Array.isArray(item);
      if (!isRecord(value) || !isRecord(value.requires) ||
          !Array.isArray(value.blocked) || value.blocked.length > 27)
        return false;
      for (const [name, list] of Object.entries(value.requires)) {
        const index = availableScripts.indexOf(name);
        if (index < 0 || !Array.isArray(list) || list.length > 26 ||
            new Set(list).size !== list.length || list.some((item) => {
              const parent = typeof item === "string" ? availableScripts.indexOf(item) : -1;
              return parent < 0 || parent >= index;
            })) return false;
        dependencies.set(name, list);
      }
      for (const item of value.blocked) {
        if (!isRecord(item) || typeof item.name !== "string" ||
            !seenScripts.has(item.name) || blocked.has(item.name) ||
            (item.reason !== "incompatible-build" && item.reason !== "dependency-failed"))
          return false;
        blocked.set(item.name, item.reason);
      }
      return true;
    }
    if (data.featurePlan !== undefined && !readFeaturePlan(data.featurePlan)) {
      for (const name of availableScripts) blocked.set(name, "invalid-bundle");
    }
    if (availableScripts.length === 0) {
      reportFeatures("settled", [], [], []);
    } else {
      // Optional features share one deadline. Slow downloads and pending
      // initializers must not consume the whole 45s scene startup window.
      const remaining = Math.max(0, Math.min(10_000, featureDeadline - Date.now()));
      const deadline = Date.now() + remaining;
      const budget = new AbortController();
      const timer = window.setTimeout(() => budget.abort(), remaining);
      const loading = AbortSignal.any([signal, budget.signal]);
      const stopped = new Promise<void>((resolve) => {
        loading.addEventListener("abort", () => resolve(), { once: true });
      });
      const expired = () => {
        if (Date.now() >= deadline) budget.abort();
        return loading.aborted;
      };
      const running: AbortController[] = [];
      signal.addEventListener("abort", () => {
        clearTimeout(timer);
        while (running.length) running.pop()?.abort();
        delete client.__xyzwH5FeatureRuntime;
      }, { once: true });

      async function initialize(code: string) {
        const previous = client.__xyzwH5FeatureRuntime;
        const scope = new AbortController();
        const callbacks: Array<() => void> = [];
        function cleanup(fn: () => void) {
          try {
            void Promise.resolve(fn()).catch(() => {});
          } catch {
            // Continue releasing other resources if a cleanup throws.
          }
        }
        scope.signal.addEventListener("abort", () => {
          while (callbacks.length) cleanup(callbacks.pop()!);
        }, { once: true });
        const runtime = {
          signal: scope.signal,
          scripts: [...availableScripts],
          get loaded() { return [...loadedScripts]; },
          get failed() { return failedScripts.map((item) => ({ ...item })); },
          onCleanup(fn: () => void) {
            if (typeof fn !== "function") return;
            if (scope.signal.aborted) cleanup(fn);
            else callbacks.push(fn);
          },
        };
        client.__xyzwH5FeatureRuntime = runtime;
        running.push(scope);
        try {
          // Attach the rejection handler immediately. A late fulfillment
          // after cancellation must dispose its result, never revive a script.
          const result: unknown = (0, eval)(code);
          const initialized = Promise.resolve(result).then((value: unknown) => {
            if (typeof value === "function") runtime.onCleanup(value as () => void);
          });
          await Promise.race([initialized, stopped]);
          if (!expired()) return true;
        } catch {
          // A rejected initializer has the same semantics as a sync throw.
        }
        if (!signal.aborted) {
          running.pop();
          if (previous) client.__xyzwH5FeatureRuntime = previous;
          else delete client.__xyzwH5FeatureRuntime;
        }
        scope.abort();
        return false;
      }
      report("features");
      reportFeatures("loading", availableScripts, loadedScripts, failedScripts);

      let authTerminatedReason: H5FeatureFailureReason | null = null;
      for (const scriptName of availableScripts) {
        if (signal.aborted) break;
        const skipped = blocked.get(scriptName) ??
          (dependencies.get(scriptName)?.some((parent) => !loadedScripts.includes(parent))
            ? "dependency-failed"
            : undefined);
        if (skipped) {
          failedScripts.push({ name: scriptName, reason: skipped });
          continue;
        }
        if (expired()) {
          failedScripts.push({ name: scriptName, reason: "aborted" });
          continue;
        }

        if (authTerminatedReason) {
          failedScripts.push({ name: scriptName, reason: authTerminatedReason });
          continue;
        }

        try {
          const response = await fetch(
            "/api/h5/features/" + encodeURIComponent(scriptName) + "/bundle",
            {
              method: "GET",
              headers,
              credentials: "same-origin",
              cache: "no-store",
              redirect: "error",
              signal: loading,
            },
          );
          if (expired()) throw loading.reason;

          if (!response.ok) {
            const reason: H5FeatureFailureReason =
              response.status === 404
                ? "not-found"
                : response.status === 401
                  ? "unauthorized"
                  : response.status === 409
                    ? "conflict"
                    : "http-error";
            failedScripts.push({ name: scriptName, reason });
            if (reason === "unauthorized" || reason === "conflict") {
              authTerminatedReason = reason;
            }
            reportFeatures(
              "loading",
              availableScripts,
              loadedScripts,
              failedScripts,
            );
            continue;
          }

          const contentType = response.headers.get("content-type") ?? "";
          if (
            contentType &&
            !/javascript|ecmascript/i.test(contentType)
          ) {
            failedScripts.push({ name: scriptName, reason: "invalid-bundle" });
            reportFeatures(
              "loading",
              availableScripts,
              loadedScripts,
              failedScripts,
            );
            continue;
          }

          const code = await response.text();
          if (expired()) throw loading.reason;
          if (!code.trim() || code.length > 512 * 1024) {
            failedScripts.push({ name: scriptName, reason: "invalid-bundle" });
            reportFeatures(
              "loading",
              availableScripts,
              loadedScripts,
              failedScripts,
            );
            continue;
          }

          const initialized = await initialize(code);
          if (signal.aborted) break;
          if (initialized) loadedScripts.push(scriptName);
          else failedScripts.push({
            name: scriptName,
            reason: expired() ? "aborted" : "runtime-error",
          });
          reportFeatures(
            "loading",
            availableScripts,
            loadedScripts,
            failedScripts,
          );
        } catch {
          if (signal.aborted) break;
          failedScripts.push({
            name: scriptName,
            reason: expired() ? "aborted" : "network-error",
          });
          reportFeatures(
            "loading",
            availableScripts,
            loadedScripts,
            failedScripts,
          );
        }
      }

      clearTimeout(timer);
      if (!signal.aborted) {
        reportFeatures(
          "settled",
          availableScripts,
          loadedScripts,
          failedScripts,
        );
      }
    }

    if (signal.aborted) return;
    report("boot");
    finish(true);
  }
  if (!host) {
    unavailable();
  } else {
    let attempts = 0;
    const request = setInterval(() => {
      attempts += 1;
      if (attempts > 10) {
        clearInterval(request);
        window.removeEventListener("message", onMessage);
        unavailable();
        return;
      }
      try {
        host.postMessage({ type: "xyfb-h5-session-request" }, location.origin);
      } catch {
        clearInterval(request);
        window.removeEventListener("message", onMessage);
        unavailable();
      }
    }, 500);
    function onMessage(event: MessageEvent) {
      if (event.source !== host || event.origin !== location.origin) return;
      const data = event.data as
        | { type?: unknown; session?: Record<string, unknown> }
        | undefined;
      if (data?.type !== "xyfb-h5-session-bootstrap") return;
      clearInterval(request);
      window.removeEventListener("message", onMessage);
      void run(data.session ?? {}).catch(() => unavailable());
    }
    window.addEventListener("message", onMessage);
    lifetime?.signal.addEventListener(
      "abort",
      () => {
        clearInterval(request);
        window.removeEventListener("message", onMessage);
      },
      { once: true },
    );
    try {
      host.postMessage({ type: "xyfb-h5-session-request" }, location.origin);
    } catch {
      clearInterval(request);
      window.removeEventListener("message", onMessage);
      return unavailable();
    }
    report("waiting");
  }
}

// Runs in the game frame or popup; reports boot state to the workbench.
function preview() {
  const output = document.querySelector<HTMLElement>("#problem")!;
  const client = window as Window & {
    HtmlIsLoaded?: boolean;
    __HORTOR_SDK__?: { tga: { track(): void } };
    __xyzwH5Ready?: Promise<boolean>;
    __xyzwH5Abort?: AbortController;
    PLATFORM?: string;
    GAME_VERSION?: string;
    _CCSettings?: { bundleVers?: Record<string, string> };
    ensureBundleVers?(): Promise<void>;
    installRemoteAssetLoader?(): void;
    boot?(): Promise<void>;
    cc?: {
      director?: { getScene?: () => unknown };
      assetManager?: {
        downloader?: {
          bundleVers?: Record<string, string>;
          download?: (
            id: string,
            url: string,
            ext: string,
            options: Record<string, unknown>,
            onComplete?: (err: unknown, data?: unknown) => void,
          ) => unknown;
        };
      };
    };
  };
  type Failure = Extract<H5FrameEvent, { type: "fatal" }>["code"];
  if (client.__xyzwH5Abort?.signal.aborted) return;
  let settled = false;
  let bootStarted = false;
  function notify(code?: Failure) {
    const message: H5FrameEvent = {
      channel: "multi-game",
      version: 1,
      scope: "",
      ...(code ? { type: "fatal", code } : { type: "ready" }),
    };
    const host = window.parent !== window ? window.parent : window.opener;
    host?.postMessage(message, location.origin);
  }
  const watch = window.setInterval(() => {
    if (!settled && bootStarted && client.cc?.director?.getScene?.()) {
      settled = true;
      clearInterval(watch);
      clearTimeout(timeout);
      notify();
    }
  }, 300);
  const timeout = window.setTimeout(
    () =>
      problem("游戏场景加载超时，请检查平台服务和资源。", "startup-timeout"),
    45000,
  );
  client.__xyzwH5Abort?.signal.addEventListener(
    "abort",
    () => {
      settled = true;
      clearInterval(watch);
      clearTimeout(timeout);
    },
    { once: true },
  );
  function problem(message: string, code: Failure = "load-failed") {
    if (settled) return;
    settled = true;
    clearInterval(watch);
    clearTimeout(timeout);
    client.__xyzwH5Abort?.abort();
    output.textContent = message;
    output.hidden = false;
    notify(code);
  }
  window.addEventListener("error", (event) => {
    if (event.message?.includes("onAddictionQuit"))
      problem(
        "当前客户端缺少游戏平台 SDK 的 onAddictionQuit 接口，无法继续登录。",
        "sdk-unavailable",
      );
  });
  function installSharedAssetHook() {
    if (
      typeof client.ensureBundleVers !== "function" ||
      typeof client.installRemoteAssetLoader !== "function"
    )
      return;
    type SharedEntry = {
      path: string;
      format: "png" | "webp" | "jpeg";
      sha256: string;
      bytes: number;
      url: string;
    };
    type SharedIndex = {
      releaseId: string;
      bundles: Map<string, { version: string; files: Map<string, SharedEntry> }>;
    };
    let sharedIndex: SharedIndex | null = null;
    let hits = 0;
    let fallbacks = 0;
    let statusTimer: number | undefined;
    const postAssetStatus = () => {
      try {
        const host = window.parent !== window ? window.parent : window.opener;
        host?.postMessage(
          {
            type: "xyfb-h5-assets-status",
            releaseId: sharedIndex?.releaseId ?? null,
            hits,
            fallbacks,
          },
          location.origin,
        );
      } catch {
        // Status reporting is best-effort.
      }
    };
    const scheduleAssetStatus = () => {
      if (statusTimer !== undefined) return;
      statusTimer = window.setTimeout(() => {
        statusTimer = undefined;
        postAssetStatus();
      }, 400);
    };
    const origEnsure = client.ensureBundleVers.bind(client);
    const origInstall = client.installRemoteAssetLoader.bind(client);
    client.ensureBundleVers = async () => {
      await origEnsure();
      const platform =
        typeof client.PLATFORM === "string" && client.PLATFORM
          ? client.PLATFORM
          : "h5web";
      const build =
        typeof client.GAME_VERSION === "string" && client.GAME_VERSION
          ? client.GAME_VERSION
          : "1.89.8-wx";
      const manifestVersion = "0.1.0-androidh5";
      try {
        const query = new URLSearchParams({ platform, build, manifestVersion });
        const signals = [AbortSignal.timeout(4000)];
        if (client.__xyzwH5Abort) signals.push(client.__xyzwH5Abort.signal);
        const res = await fetch(
          "/api/v1/game-assets/index?" + query.toString(),
          {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
            redirect: "error",
            signal: AbortSignal.any(signals),
          },
        );
        if (!res.ok) return;
        const body = (await res.json()) as {
          ok?: boolean;
          data?: {
            schemaVersion?: number;
            releaseId?: string;
            platform?: string;
            build?: string;
            manifestVersion?: string;
            bundles?: Array<{
              name?: string;
              version?: string;
              files?: Array<{
                path?: string;
                format?: string;
                sha256?: string;
                bytes?: number;
              }>;
            }>;
          };
        } | null;
        const data = body?.ok === true ? body.data : undefined;
        if (
          !data ||
          data.schemaVersion !== 1 ||
          data.platform !== platform ||
          data.build !== build ||
          data.manifestVersion !== manifestVersion ||
          typeof data.releaseId !== "string" ||
          !Array.isArray(data.bundles)
        )
          return;
        const bundles = new Map<
          string,
          { version: string; files: Map<string, SharedEntry> }
        >();
        for (const b of data.bundles) {
          if (
            typeof b?.name !== "string" ||
            typeof b.version !== "string" ||
            !Array.isArray(b.files)
          )
            continue;
          const files = new Map<string, SharedEntry>();
          for (const f of b.files) {
            if (
              typeof f?.path !== "string" ||
              (f.format !== "png" && f.format !== "webp" && f.format !== "jpeg") ||
              typeof f.sha256 !== "string" ||
              !/^[0-9a-f]{64}$/.test(f.sha256) ||
              typeof f.bytes !== "number" ||
              !Number.isSafeInteger(f.bytes) ||
              f.bytes <= 0
            )
              continue;
            files.set(f.path, {
              path: f.path,
              format: f.format,
              sha256: f.sha256,
              bytes: f.bytes,
              url:
                "/game-assets/objects/" +
                f.sha256.slice(0, 2) +
                "/" +
                f.sha256 +
                "." +
                f.format,
            });
          }
          bundles.set(b.name, { version: b.version, files });
        }
        sharedIndex = { releaseId: data.releaseId, bundles };
        postAssetStatus();
      } catch {
        sharedIndex = null;
      }
    };
    client.installRemoteAssetLoader = () => {
      origInstall();
      const downloader = client.cc?.assetManager?.downloader;
      if (!sharedIndex || !downloader || typeof downloader.download !== "function")
        return;
      const activeIndex = sharedIndex;
      const origDownload = downloader.download.bind(downloader);
      const remotePrefix = "https://xxz-xyzw-res.hortorgames.com/remote/";
      const imageExts = new Set([".png", ".webp", ".jpg", ".jpeg"]);
      downloader.download = (id, url, ext, options, onComplete) => {
        const lowerExt = typeof ext === "string" ? ext.toLowerCase() : "";
        if (
          !imageExts.has(lowerExt) ||
          typeof url !== "string" ||
          url.includes("?") ||
          url.includes("#") ||
          url.includes("@") ||
          url.includes("..") ||
          url.includes("\\")
        )
          return origDownload(id, url, ext, options, onComplete);
        let tail = "";
        if (url.startsWith(remotePrefix)) tail = url.slice(remotePrefix.length);
        else if (url.startsWith("assets/")) tail = url.slice(7);
        else return origDownload(id, url, ext, options, onComplete);
        const slash = tail.indexOf("/");
        if (slash <= 0 || slash === tail.length - 1)
          return origDownload(id, url, ext, options, onComplete);
        const bundleName = tail.slice(0, slash);
        const relPath = tail.slice(slash + 1);
        if (bundleName === "internal")
          return origDownload(id, url, ext, options, onComplete);
        const bundleVers =
          downloader.bundleVers ?? client._CCSettings?.bundleVers;
        const bundleVer =
          bundleVers && Object.prototype.hasOwnProperty.call(bundleVers, bundleName)
            ? bundleVers[bundleName]
            : undefined;
        const bundle = activeIndex.bundles.get(bundleName);
        const entry =
          bundle && bundleVer === bundle.version
            ? bundle.files.get(relPath)
            : undefined;
        if (!entry || !globalThis.crypto?.subtle)
          return origDownload(id, url, ext, options, onComplete);
        let done = false;
        const fallbackOnce = () => {
          if (done) return;
          done = true;
          fallbacks += 1;
          scheduleAssetStatus();
          origDownload(id, url, ext, options, onComplete);
        };
        void (async () => {
          try {
            const res = await fetch(entry.url, {
              method: "GET",
              credentials: "same-origin",
              redirect: "error",
            });
            if (!res.ok) return fallbackOnce();
            const buf = await res.arrayBuffer();
            if (buf.byteLength !== entry.bytes) return fallbackOnce();
            const digest = new Uint8Array(
              await crypto.subtle.digest("SHA-256", buf),
            );
            let hex = "";
            for (let i = 0; i < digest.length; i += 1)
              hex += digest[i]!.toString(16).padStart(2, "0");
            if (hex !== entry.sha256) return fallbackOnce();
            const mimeType =
              entry.format === "jpeg"
                ? "image/jpeg"
                : entry.format === "webp"
                  ? "image/webp"
                  : "image/png";
            const blobUrl = URL.createObjectURL(
              new Blob([buf], { type: mimeType }),
            );
            const img = new Image();
            img.onload = () => {
              URL.revokeObjectURL(blobUrl);
              if (done) return;
              done = true;
              hits += 1;
              scheduleAssetStatus();
              onComplete?.(null, img);
            };
            img.onerror = () => {
              URL.revokeObjectURL(blobUrl);
              fallbackOnce();
            };
            img.src = blobUrl;
          } catch {
            fallbackOnce();
          }
        })();
      };
    };
  }
  async function start() {
    client.HtmlIsLoaded = true;
    if (!client.boot) return problem("未找到游戏启动程序。");
    installSharedAssetHook();
    try {
      bootStarted = true;
      await client.boot();
    } catch {
      problem("游戏客户端启动失败，请检查资源和平台 SDK。");
    }
  }
  if (!client.__xyzwH5Ready)
    return problem("游戏启动组件加载失败。", "bridge-install-failed");
  void client.__xyzwH5Ready.then((ready) => {
    if (settled || !output.hidden) return;
    if (!ready)
      return problem("未能取得当前角色的 H5 登录授权。", "login-unavailable");
    void start();
  });
}

// Serialized into the game frame before the client starts. Keep this function self-contained.
export function installH5Gestures() {
  if (!window.parent || window.parent === window || window.origin === "null" ||
    typeof document === "undefined" || typeof document.addEventListener !== "function") return;
  const host = window.parent;
  const canvas = () => document.getElementById("GameCanvas");
  let mode: "off" | "source" | "target" = "off";
  const pressed = new Map<number, H5CanvasGesture>();
  const source = new Map<number, H5CanvasGesture>();
  const phase = { pointerdown: "start", pointermove: "move", pointerup: "end", pointercancel: "cancel" } as const;
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  const send = (gesture: H5CanvasGesture) => host.postMessage({ type: "xyzw-h5-canvas-gesture", gesture }, location.origin);
  for (const name of ["pointerdown", "pointermove", "pointerup", "pointercancel"] as const) {
    document.addEventListener(name, (e: PointerEvent) => {
      if (mode !== "source" || !e.isTrusted || e.pointerId < 0 || e.pointerId > 2147483647) return;
      const target = canvas();
      if (!target || (name === "pointerdown" ? e.target !== target || e.button !== 0 || source.size >= 10 : !source.has(e.pointerId))) return;
      const rect = target.getBoundingClientRect();
      if (!(rect.width && rect.height)) return;
      const gesture: H5CanvasGesture = { phase: phase[name], pointerId: e.pointerId,
        device: e.pointerType === "touch" || e.pointerType === "pen" ? e.pointerType : "mouse",
        x: clamp((e.clientX - rect.left) / rect.width), y: clamp((e.clientY - rect.top) / rect.height) };
      if (name === "pointerup" || name === "pointercancel") source.delete(e.pointerId);
      else source.set(e.pointerId, gesture);
      send(gesture);
    }, { capture: true, passive: true });
  }
  function replay(g: H5CanvasGesture) {
    const target = canvas();
    if (!target || (g.phase === "start" ? pressed.has(g.pointerId) || pressed.size >= 10 : !pressed.has(g.pointerId))) return;
    const rect = target.getBoundingClientRect();
    const ended = g.phase === "end" || g.phase === "cancel";
    const xy = (point: H5CanvasGesture) => ({ clientX: rect.left + point.x * rect.width, clientY: rect.top + point.y * rect.height });
    const primary = !pressed.size || pressed.keys().next().value === g.pointerId;
    if (ended) pressed.delete(g.pointerId);
    else pressed.set(g.pointerId, g);
    const init = { ...xy(g), bubbles: true, cancelable: true, button: 0, buttons: ended ? 0 : 1, view: window };
    const name = { start: "pointerdown", move: "pointermove", end: "pointerup", cancel: "pointercancel" }[g.phase];
    if (typeof PointerEvent === "function") target.dispatchEvent(new PointerEvent(name, { ...init, pointerId: g.pointerId, pointerType: g.device, isPrimary: primary }));
    if (g.device === "touch" && typeof Touch === "function" && typeof TouchEvent === "function") {
      const touch = (p: H5CanvasGesture) => new Touch({ identifier: p.pointerId, target: target!, ...xy(p) });
      const touches = [...pressed.values()].filter(p => p.device === "touch").map(touch);
      const event = { start: "touchstart", move: "touchmove", end: "touchend", cancel: "touchcancel" }[g.phase];
      target.dispatchEvent(new TouchEvent(event, { ...init, touches, targetTouches: touches, changedTouches: [touch(g)] }));
    } else {
      const event = { start: "mousedown", move: "mousemove", end: "mouseup", cancel: "mouseup" }[g.phase];
      target.dispatchEvent(new MouseEvent(event, init));
    }
  }
  function cancel() {
    for (const g of source.values()) send({ ...g, phase: "cancel" });
    source.clear();
    for (const g of [...pressed.values()]) replay({ ...g, phase: "cancel" });
  }
  window.addEventListener("blur", cancel);
  window.addEventListener("pagehide", cancel);
  window.addEventListener("message", (event: MessageEvent<unknown>) => {
    if (event.origin !== location.origin || event.source !== host || !event.data || typeof event.data !== "object") return;
    const message = event.data as Record<string, unknown>;
    if (message.type === "xyzw-h5-sync-mode") {
      const next = message.mode;
      if (next !== "off" && next !== "source" && next !== "target") return;
      if (next !== mode) { cancel(); mode = next; }
      return;
    }
    if (mode !== "target" || message.type !== "xyzw-h5-replay-gesture" || !message.gesture || typeof message.gesture !== "object") return;
    const g = message.gesture as Partial<H5CanvasGesture>;
    if ((g.device !== "mouse" && g.device !== "touch" && g.device !== "pen") ||
      (g.phase !== "start" && g.phase !== "move" && g.phase !== "end" && g.phase !== "cancel") ||
      typeof g.pointerId !== "number" || !Number.isInteger(g.pointerId) || g.pointerId < 0 || g.pointerId > 2147483647 ||
      typeof g.x !== "number" || !Number.isFinite(g.x) || g.x < 0 || g.x > 1 ||
      typeof g.y !== "number" || !Number.isFinite(g.y) || g.y < 0 || g.y > 1) return;
    replay({ pointerId: g.pointerId, device: g.device, phase: g.phase, x: g.x, y: g.y });
  });
}

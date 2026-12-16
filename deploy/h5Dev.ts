import { readFileSync, existsSync, realpathSync, statSync, lstatSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import hashes from "./h5Assets.json" with { type: "json" };

import type { Connect } from "vite";
import type { H5FrameEvent } from "@xyzw/contracts";

const root = fileURLToPath(new URL("./h5-client", import.meta.url));
const expected = new Map(Object.entries(hashes));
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

function shell(layout: (typeof layouts)[number]) {
  let html = readFileSync(new URL("./h5Dev.html", import.meta.url), "utf8");
  for (const key of ["platform", "style", "settings", "defines", "main", "engine"] as const)
    html = html.replaceAll("{{" + key + "}}", layout[key]);
  return new Map([
    ["index.html", html],
    ["bridge.js", "(" + bridge.toString() + ")(" + JSON.stringify(layout.login) + ")"],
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
  const files = new Map<string, string | Buffer>(shell(client.layout));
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
        res.end(shell(layout).get(name));
        return;
      }
      const file = files.get(name);
      if (name === "bridge.js" || name === "preview.js" || file) {
        res.setHeader(
          "Content-Type",
          mime.get(path.extname(name)) ?? "application/octet-stream",
        );
        res.end(file ? asset(directory, name, file) : shell(layout).get(name));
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
function bridge(login: string) {
  // Keep each launch isolated from other roles and previous launches.
  const opaque = window.origin === "null";
  const host = opaque ? null : window.parent !== window ? window.parent : window.opener;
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
      setTimeout(() => callback?.({ scene: "0", query: {}, shareTicket: [] }), 1000),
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
  function report(stage: string) {
    try {
      host?.postMessage(
        { type: "xyfb-h5-boot-stage", stage },
        location.origin,
      );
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
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    const id = data.binId;
    const size = bytes.length < 1024
      ? bytes.length + " B"
      : (bytes.length / 1024).toFixed(1) + " KB";
    localStorage.setItem(
      "bin_file_list",
      JSON.stringify([
        { id, name: data.filename, byteLength: bytes.length, size, order: 0 },
      ]),
    );
    localStorage.setItem("bin_data_" + id, hex);
    localStorage.setItem("current_bin_id", id);
    localStorage.removeItem("actual_login_bin_id");
  }
  async function run(session: Record<string, unknown>) {
    const cookieName = String(session?.cookieName ?? "");
    if (!/^XYFB_H5_[A-Za-z0-9_-]{16,128}$/.test(cookieName)) return unavailable();
    const headers = {
      "X-H5-Cookie": cookieName,
      "X-H5-Device": crypto.randomUUID(),
    };
    report("session");
    let body: {
      success?: boolean;
      data?: { accountBase64?: unknown; filename?: unknown };
    } | null = null;
    try {
      const response = await fetch("/api/h5/sessions/context", {
        signal: AbortSignal.timeout(12000),
        headers,
        credentials: "same-origin",
        cache: "no-store",
      });
      body = await response.json().catch(() => null);
      if (!response.ok) return unavailable();
    } catch {
      return unavailable();
    }
    const data = body?.success === true ? body.data : undefined;
    if (
      !data ||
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
    if (document.readyState === "loading") {
      await new Promise<void>((resolve) =>
        document.addEventListener("DOMContentLoaded", () => resolve(), { once: true }),
      );
    }
    await loadLogin();
    // The legacy client bundles a manual account picker with its startup code.
    // Only the role already selected in the workbench may be used here.
    document.getElementById("binTool")?.remove();
    const interval = Math.max(
      15,
      Math.min(600, Number(session?.heartbeatIntervalSeconds) || 20),
    );
    const timer = setInterval(() => {
      void fetch("/api/h5/sessions/heartbeat", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: "{}",
        credentials: "same-origin",
        cache: "no-store",
      })
        .then((response) => {
          if (!response.ok) clearInterval(timer);
        })
        .catch(() => undefined);
    }, interval * 1000);
    addEventListener("pagehide", () => clearInterval(timer), { once: true });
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
        host.postMessage(
          { type: "xyfb-h5-session-request" },
          location.origin,
        );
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
    boot?(): Promise<void>;
    cc?: { director?: { getScene?: () => unknown } };
  };
  type Failure = Extract<H5FrameEvent, { type: "fatal" }>["code"];
  let settled = false;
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
    if (!settled && client.cc?.director?.getScene?.()) {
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
  function problem(message: string, code: Failure = "load-failed") {
    if (settled) return;
    settled = true;
    clearInterval(watch);
    clearTimeout(timeout);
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
  async function start() {
    client.HtmlIsLoaded = true;
    if (!client.boot) return problem("未找到游戏启动程序。");
    try {
      await client.boot();
    } catch {
      problem("游戏客户端启动失败，请检查资源和平台 SDK。");
    }
  }
  if (!client.__xyzwH5Ready)
    return problem("游戏启动组件加载失败。", "bridge-install-failed");
  void client.__xyzwH5Ready.then((ready) => {
    if (!output.hidden) return;
    if (!ready)
      return problem("未能取得当前角色的 H5 登录授权。", "login-unavailable");
    void start();
  });
}

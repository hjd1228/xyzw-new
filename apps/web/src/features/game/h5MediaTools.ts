export interface CanvasLike {
  id?: string;
  tagName?: string;
  width: number;
  height: number;
  toBlob?: (
    callback: (blob: Blob | null) => void,
    type?: string,
    quality?: number,
  ) => void;
  toDataURL?: (type?: string, quality?: number) => string;
  captureStream?: (frameRate?: number) => MediaStream;
}

export interface FrameDocumentLike {
  getElementById?: (id: string) => unknown;
  querySelectorAll?: (selector: string) => ArrayLike<unknown>;
}

export interface GameFrameLike {
  contentDocument?: FrameDocumentLike | null;
}

export interface H5MediaCapabilities {
  canScreenshot: boolean;
  canRecord: boolean;
  mimeType: string | null;
  reason?: string;
}

export interface GameCanvasRecorderHandle {
  readonly active: boolean;
  stopAndRelease: (reason?: string) => void;
}

export interface GameCanvasRecorderCallbacks {
  onTick?: (elapsedSeconds: number) => void;
  onStopped?: (result: {
    savedFilename: string | null;
    reason?: string;
  }) => void;
  onError?: (message: string) => void;
}

const PREFERRED_RECORDING_MIMES = [
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm",
] as const;

function isCanvasElement(node: unknown): node is CanvasLike {
  if (!node || typeof node !== "object") return false;
  const candidate = node as Partial<CanvasLike>;
  const tag =
    typeof candidate.tagName === "string" ? candidate.tagName.toUpperCase() : "";
  return (
    (tag === "" || tag === "CANVAS") &&
    typeof candidate.width === "number" &&
    typeof candidate.height === "number"
  );
}

/**
 * Finds the active game rendering `<canvas>` inside the embedded game iframe,
 * strictly excluding `#LoadingCanvas` and never touching the workbench DOM.
 */
export function findGameCanvasInFrame(
  iframe: GameFrameLike | null | undefined,
): CanvasLike | null {
  if (!iframe) return null;
  let doc: FrameDocumentLike | null | undefined;
  try {
    doc = iframe.contentDocument;
  } catch {
    return null;
  }
  if (!doc) return null;

  const primary = doc.getElementById?.("GameCanvas");
  if (isCanvasElement(primary) && primary.width > 0 && primary.height > 0) {
    return primary;
  }

  const list = doc.querySelectorAll?.("canvas");
  if (!list || list.length === 0) return null;

  let best: CanvasLike | null = null;
  let bestArea = 0;
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (!isCanvasElement(item)) continue;
    if (item.id === "LoadingCanvas") continue;
    const area = item.width * item.height;
    if (area > bestArea) {
      best = item;
      bestArea = area;
    }
  }
  return best;
}

export function sanitizeMediaFilename(
  roleName: string,
  ext: "png" | "webm",
  now: Date = new Date(),
): string {
  const safeRole =
    roleName
      .trim()
      .replace(/[\\/:*?"<>|\s]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 24) || "role";
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
    "-",
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds()),
  ].join("");
  return `xyzw-${safeRole}-${stamp}.${ext}`;
}

export function pickSupportedRecordingMimeType(
  mediaRecorderCtor: typeof MediaRecorder | undefined =
    typeof MediaRecorder !== "undefined" ? MediaRecorder : undefined,
): string | null {
  if (!mediaRecorderCtor) return null;
  if (typeof mediaRecorderCtor.isTypeSupported !== "function") {
    return "video/webm";
  }
  for (const mime of PREFERRED_RECORDING_MIMES) {
    try {
      if (mediaRecorderCtor.isTypeSupported(mime)) return mime;
    } catch {
      // Ignore unsupported probe errors.
    }
  }
  return null;
}

export function detectH5MediaCapabilities(
  iframe: GameFrameLike | null | undefined,
  mediaRecorderCtor: typeof MediaRecorder | undefined =
    typeof MediaRecorder !== "undefined" ? MediaRecorder : undefined,
): H5MediaCapabilities {
  const canvas = findGameCanvasInFrame(iframe);
  if (!canvas) {
    return {
      canScreenshot: false,
      canRecord: false,
      mimeType: null,
      reason: "游戏画面画布尚未就绪或不可访问。",
    };
  }
  const canScreenshot =
    typeof canvas.toBlob === "function" ||
    typeof canvas.toDataURL === "function";
  const mimeType = pickSupportedRecordingMimeType(mediaRecorderCtor);
  const canRecord =
    typeof canvas.captureStream === "function" &&
    Boolean(mediaRecorderCtor) &&
    Boolean(mimeType);
  return {
    canScreenshot,
    canRecord,
    mimeType,
    ...(canRecord
      ? {}
      : { reason: "当前浏览器不支持仅画布 WebM 录制，仍可本地截图。" }),
  };
}

export function triggerLocalBlobDownload(
  blob: Blob,
  filename: string,
  deps?: {
    createObjectURL?: (blob: Blob) => string;
    revokeObjectURL?: (url: string) => void;
    document?: Document;
    scheduleRevoke?: (fn: () => void) => void;
  },
): void {
  const createUrl = deps?.createObjectURL ?? URL.createObjectURL;
  const revokeUrl = deps?.revokeObjectURL ?? URL.revokeObjectURL;
  const doc = deps?.document ?? document;
  const url = createUrl(blob);
  const anchor = doc.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  doc.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  const cleanup = () => revokeUrl(url);
  if (deps?.scheduleRevoke) {
    deps.scheduleRevoke(cleanup);
  } else {
    window.setTimeout(cleanup, 1000);
  }
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, encoded] = dataUrl.split(",", 2);
  const mimeMatch = header?.match(/^data:([^;]+);base64$/);
  const mime = mimeMatch?.[1] ?? "image/png";
  const binary = atob(encoded ?? "");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export async function captureGameScreenshot(
  iframe: GameFrameLike | null | undefined,
  roleName: string,
  deps?: {
    now?: () => Date;
    download?: (blob: Blob, filename: string) => void;
  },
): Promise<{ filename: string }> {
  const canvas = findGameCanvasInFrame(iframe);
  if (!canvas) {
    throw new Error("未检测到可导出的游戏主画布，请等待场景进入后再试。");
  }

  let blob: Blob | null = null;
  try {
    if (typeof canvas.toBlob === "function") {
      blob = await new Promise<Blob | null>((resolve, reject) => {
        try {
          canvas.toBlob!((result) => resolve(result), "image/png");
        } catch (error) {
          reject(error);
        }
      });
    } else if (typeof canvas.toDataURL === "function") {
      blob = dataUrlToBlob(canvas.toDataURL("image/png"));
    }
  } catch (error) {
    const isSecurity =
      error instanceof DOMException && error.name === "SecurityError";
    throw new Error(
      isSecurity
        ? "当前游戏画布包含跨域纹理，浏览器出于安全限制禁止导出截图。"
        : "导出游戏画面截图失败，请稍后重试。",
    );
  }

  if (!blob) {
    throw new Error("当前游戏画布暂未输出可保存的图像帧。");
  }

  const filename = sanitizeMediaFilename(roleName, "png", deps?.now?.());
  const download = deps?.download ?? triggerLocalBlobDownload;
  download(blob, filename);
  return { filename };
}

export function createGameCanvasRecorder(
  iframe: GameFrameLike | null | undefined,
  roleName: string,
  callbacks: GameCanvasRecorderCallbacks,
  deps?: {
    MediaRecorderCtor?: typeof MediaRecorder;
    now?: () => Date;
    download?: (blob: Blob, filename: string) => void;
    setIntervalFn?: (fn: () => void, ms: number) => number;
    clearIntervalFn?: (id: number) => void;
  },
): GameCanvasRecorderHandle {
  const canvas = findGameCanvasInFrame(iframe);
  if (!canvas || typeof canvas.captureStream !== "function") {
    throw new Error("当前浏览器或游戏画布不支持本地画布录制。");
  }
  const RecorderCtor =
    deps?.MediaRecorderCtor ??
    (typeof MediaRecorder !== "undefined" ? MediaRecorder : undefined);
  const mimeType = pickSupportedRecordingMimeType(RecorderCtor);
  if (!RecorderCtor || !mimeType) {
    throw new Error("当前浏览器不支持 WebM 视频录制编码。");
  }

  let stream: MediaStream;
  try {
    stream = canvas.captureStream(30);
  } catch {
    throw new Error("无法捕获游戏画布流，请确认画面已就绪且未受跨域限制。");
  }

  const chunks: BlobPart[] = [];
  let recorder: MediaRecorder;
  try {
    recorder = new RecorderCtor(stream, { mimeType });
  } catch {
    for (const track of stream.getTracks()) track.stop();
    throw new Error("初始化本地录像器失败，当前环境可能不支持所选编码。");
  }

  const setInt = deps?.setIntervalFn ?? ((fn, ms) => window.setInterval(fn, ms));
  const clearInt = deps?.clearIntervalFn ?? ((id) => window.clearInterval(id));
  const download = deps?.download ?? triggerLocalBlobDownload;
  const startTime = Date.now();
  let timerId: number | null = null;
  let released = false;
  let stopReason: string | undefined;

  const releaseTracks = () => {
    if (timerId !== null) {
      clearInt(timerId);
      timerId = null;
    }
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // Track may already be stopped.
      }
    }
  };

  recorder.ondataavailable = (event: BlobEvent) => {
    if (event.data && event.data.size > 0) {
      chunks.push(event.data);
    }
  };

  recorder.onerror = () => {
    releaseTracks();
    released = true;
    callbacks.onError?.("录制过程中断，已自动释放画布捕获流。");
  };

  recorder.onstop = () => {
    releaseTracks();
    released = true;
    let savedFilename: string | null = null;
    if (chunks.length > 0) {
      const blob = new Blob(chunks, { type: mimeType });
      savedFilename = sanitizeMediaFilename(roleName, "webm", deps?.now?.());
      try {
        download(blob, savedFilename);
      } catch {
        savedFilename = null;
        callbacks.onError?.("录像已结束，但触发本地保存失败。");
      }
    }
    callbacks.onStopped?.({ savedFilename, reason: stopReason });
  };

  recorder.start(500);
  timerId = setInt(() => {
    callbacks.onTick?.(Math.max(0, Math.floor((Date.now() - startTime) / 1000)));
  }, 500);

  return {
    get active() {
      return !released;
    },
    stopAndRelease(reason?: string) {
      if (released) return;
      stopReason = reason;
      if (recorder.state !== "inactive") {
        try {
          recorder.stop();
          return;
        } catch {
          // Fall through to guaranteed track cleanup.
        }
      }
      releaseTracks();
      released = true;
      callbacks.onStopped?.({ savedFilename: null, reason: stopReason });
    },
  };
}

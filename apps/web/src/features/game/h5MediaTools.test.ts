import test from "node:test";
import assert from "node:assert/strict";
import {
  captureGameScreenshot,
  createGameCanvasRecorder,
  findGameCanvasInFrame,
  sanitizeMediaFilename,
  type CanvasLike,
  type GameFrameLike,
} from "./h5MediaTools";

test("findGameCanvasInFrame picks #GameCanvas and strictly ignores #LoadingCanvas", () => {
  const loadingCanvas: CanvasLike = {
    id: "LoadingCanvas",
    tagName: "CANVAS",
    width: 1280,
    height: 720,
  };
  const gameCanvas: CanvasLike = {
    id: "GameCanvas",
    tagName: "CANVAS",
    width: 430,
    height: 780,
  };

  const frameWithGame: GameFrameLike = {
    contentDocument: {
      getElementById: (id) => (id === "GameCanvas" ? gameCanvas : null),
      querySelectorAll: () => [loadingCanvas, gameCanvas],
    },
  };
  assert.equal(findGameCanvasInFrame(frameWithGame), gameCanvas);

  const frameLoadingOnly: GameFrameLike = {
    contentDocument: {
      getElementById: () => null,
      querySelectorAll: () => [loadingCanvas],
    },
  };
  assert.equal(findGameCanvasInFrame(frameLoadingOnly), null);

  // Cross-origin frame throwing SecurityError returns null cleanly
  const crossOriginFrame: GameFrameLike = {
    get contentDocument(): null {
      throw new DOMException("Blocked cross-origin frame", "SecurityError");
    },
  };
  assert.equal(findGameCanvasInFrame(crossOriginFrame), null);
});

test("sanitizeMediaFilename strips unsafe characters and preserves extension", () => {
  const fixedDate = new Date(2026, 11, 20, 9, 5, 3);
  const name = sanitizeMediaFilename("主号 / 一区:测试*", "png", fixedDate);
  assert.equal(name, "xyzw-主号-一区-测试-20261220-090503.png");
});

test("captureGameScreenshot exports PNG locally and reports friendly SecurityError", async () => {
  const downloads: Array<{ filename: string; size: number }> = [];
  const validCanvas: CanvasLike = {
    id: "GameCanvas",
    tagName: "CANVAS",
    width: 400,
    height: 700,
    toBlob: (cb) => cb(new Blob([new Uint8Array([1, 2, 3, 4])], { type: "image/png" })),
  };

  const res = await captureGameScreenshot(
    {
      contentDocument: {
        getElementById: () => validCanvas,
      },
    },
    "一区主号",
    {
      now: () => new Date(2026, 11, 20, 10, 0, 0),
      download: (blob, filename) => {
        downloads.push({ filename, size: blob.size });
      },
    }
  );
  assert.equal(res.filename, "xyzw-一区主号-20261220-100000.png");
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0]?.size, 4);

  const taintedCanvas: CanvasLike = {
    id: "GameCanvas",
    tagName: "CANVAS",
    width: 400,
    height: 700,
    toBlob: () => {
      throw new DOMException("Tainted canvas", "SecurityError");
    },
  };
  await assert.rejects(
    () =>
      captureGameScreenshot(
        { contentDocument: { getElementById: () => taintedCanvas } },
        "主号"
      ),
    /跨域纹理/
  );
});

test("createGameCanvasRecorder records canvas stream locally and releases every track on stopAndRelease", () => {
  let trackStopped = 0;
  const fakeTrack = {
    stop() {
      trackStopped += 1;
    },
  } as unknown as MediaStreamTrack;
  const fakeStream = {
    getTracks: () => [fakeTrack],
  } as unknown as MediaStream;

  class FakeMediaRecorder {
    static isTypeSupported = (mime: string) => mime === "video/webm;codecs=vp8";
    state: RecordingState = "inactive";
    ondataavailable: ((e: BlobEvent) => void) | null = null;
    onstop: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(_stream: MediaStream, _opts?: MediaRecorderOptions) {}
    start() {
      this.state = "recording";
      this.ondataavailable?.({
        data: new Blob([new Uint8Array([9, 8, 7])], { type: "video/webm" }),
      } as BlobEvent);
    }
    stop() {
      this.state = "inactive";
      this.onstop?.();
    }
  }

  const canvas: CanvasLike = {
    id: "GameCanvas",
    tagName: "CANVAS",
    width: 400,
    height: 700,
    captureStream: () => fakeStream,
  };

  let stoppedFilename: string | null = null;
  let stoppedReason: string | undefined;
  let downloadedBytes = 0;

  const handle = createGameCanvasRecorder(
    { contentDocument: { getElementById: () => canvas } },
    "一区主号",
    {
      onStopped: ({ savedFilename, reason }) => {
        stoppedFilename = savedFilename;
        stoppedReason = reason;
      },
    },
    {
      MediaRecorderCtor: FakeMediaRecorder as unknown as typeof MediaRecorder,
      now: () => new Date(2026, 11, 20, 12, 30, 0),
      download: (blob) => {
        downloadedBytes = blob.size;
      },
      setIntervalFn: () => 1,
      clearIntervalFn: () => {},
    }
  );

  assert.equal(handle.active, true);
  handle.stopAndRelease("角色切换");
  assert.equal(handle.active, false);
  assert.equal(trackStopped, 1);
  assert.equal(stoppedFilename, "xyzw-一区主号-20261220-123000.webm");
  assert.equal(stoppedReason, "角色切换");
  assert.equal(downloadedBytes, 3);

  // Idempotent second call does not double-stop tracks
  handle.stopAndRelease("重复调用");
  assert.equal(trackStopped, 1);
});

import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { GameAssetIndex } from "@xyzw/contracts";
import {
  DEFAULT_H5_ASSET_TARGET,
  createSharedImageAssetResolver,
  fetchValidatedGameAssetIndex,
  loadSharedImageWithSingleFallback,
  parsePublicRemoteImageRequest,
} from "./h5SharedAssets";

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_SHA256 = createHash("sha256").update(PNG_BYTES).digest("hex");

const SAMPLE_INDEX: GameAssetIndex = {
  schemaVersion: 1,
  releaseId: "rel-20261219",
  ...DEFAULT_H5_ASSET_TARGET,
  bundles: [
    {
      name: "game",
      version: "abc123",
      files: [
        {
          path: "native/01/hero.png",
          format: "png",
          sha256: PNG_SHA256,
          bytes: PNG_BYTES.byteLength,
        },
      ],
    },
  ],
};

test("parsePublicRemoteImageRequest accepts clean public images and rejects query, hash, scripts, credentials, and internal bundle", () => {
  const bundleVers = { game: "abc123", internal: "000" };

  assert.deepEqual(
    parsePublicRemoteImageRequest(
      "https://xxz-xyzw-res.hortorgames.com/remote/game/native/01/hero.png",
      bundleVers
    ),
    {
      bundleName: "game",
      bundleVersion: "abc123",
      relativePath: "native/01/hero.png",
    }
  );

  assert.deepEqual(
    parsePublicRemoteImageRequest("assets/game/native/01/hero.webp", bundleVers),
    {
      bundleName: "game",
      bundleVersion: "abc123",
      relativePath: "native/01/hero.webp",
    }
  );

  const credentialedImage = new URL(
    "https://xxz-xyzw-res.hortorgames.com/remote/game/native/01/hero.png"
  );
  credentialedImage.username = "fixture";
  credentialedImage.password = "sample";

  for (const rejected of [
    "https://xxz-xyzw-res.hortorgames.com/remote/game/native/01/hero.png?sig=abc",
    "https://xxz-xyzw-res.hortorgames.com/remote/game/native/01/hero.png#frag",
    credentialedImage.href,
    "https://xxz-xyzw-res.hortorgames.com/remote/game/index.js",
    "https://xxz-xyzw-res.hortorgames.com/remote/game/index.jsc",
    "https://xxz-xyzw-res.hortorgames.com/remote/game/config.json",
    "https://xxz-xyzw-res.hortorgames.com/remote/game/../secret.png",
    "assets/internal/native/02/test.png",
    "https://other.example.com/remote/game/native/01/hero.png",
    "https://xxz-xyzw-res.hortorgames.com/remote/unknownBundle/a.png",
  ]) {
    assert.equal(
      parsePublicRemoteImageRequest(rejected, bundleVers),
      null,
      `expected null for ${rejected}`
    );
  }
});

test("createSharedImageAssetResolver enforces exact target and bundle version match", () => {
  const resolver = createSharedImageAssetResolver(
    SAMPLE_INDEX,
    DEFAULT_H5_ASSET_TARGET,
    { game: "abc123" }
  );
  const hit = resolver(
    "https://xxz-xyzw-res.hortorgames.com/remote/game/native/01/hero.png"
  );
  assert.ok(hit);
  assert.equal(
    hit.url,
    `/game-assets/objects/${PNG_SHA256.slice(0, 2)}/${PNG_SHA256}.png`
  );

  // Version mismatch returns null cleanly
  const staleResolver = createSharedImageAssetResolver(
    SAMPLE_INDEX,
    DEFAULT_H5_ASSET_TARGET,
    { game: "different-ver" }
  );
  assert.equal(
    staleResolver(
      "https://xxz-xyzw-res.hortorgames.com/remote/game/native/01/hero.png"
    ),
    null
  );
});

test("fetchValidatedGameAssetIndex parses real { ok: true, data, meta } envelope and rejects legacy success/404/invalid payloads", async () => {
  const meta = {
    requestId: "req-game-assets-1",
    timestamp: "2026-12-20T10:00:00.000Z",
  };

  const okIndex = await fetchValidatedGameAssetIndex(DEFAULT_H5_ASSET_TARGET, {
    fetchFn: (async () =>
      new Response(JSON.stringify({ ok: true, data: SAMPLE_INDEX, meta }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as typeof fetch,
  });
  assert.equal(okIndex?.releaseId, "rel-20261219");

  // Legacy { success: true } envelope must not be mistaken for /api/v1/game-assets/index
  const wrongEnvelope = await fetchValidatedGameAssetIndex(DEFAULT_H5_ASSET_TARGET, {
    fetchFn: (async () =>
      new Response(JSON.stringify({ success: true, data: SAMPLE_INDEX }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as typeof fetch,
  });
  assert.equal(wrongEnvelope, null);

  const miss404 = await fetchValidatedGameAssetIndex(DEFAULT_H5_ASSET_TARGET, {
    fetchFn: (async () => new Response("", { status: 404 })) as typeof fetch,
  });
  assert.equal(miss404, null);

  const invalid = await fetchValidatedGameAssetIndex(DEFAULT_H5_ASSET_TARGET, {
    fetchFn: (async () =>
      new Response(
        JSON.stringify({ ok: true, data: { schemaVersion: 2 }, meta }),
        {
          status: 200,
        }
      )) as typeof fetch,
  });
  assert.equal(invalid, null);
});

test("loadSharedImageWithSingleFallback verifies bytes & sha256 and falls back at most once on corruption", async () => {
  const resolver = createSharedImageAssetResolver(
    SAMPLE_INDEX,
    DEFAULT_H5_ASSET_TARGET,
    { game: "abc123" }
  );
  const sharedEntry = resolver(
    "https://xxz-xyzw-res.hortorgames.com/remote/game/native/01/hero.png"
  )!;
  const digestHex = async (buf: ArrayBuffer) =>
    createHash("sha256").update(Buffer.from(buf)).digest("hex");

  // 1. Valid shared object hit
  let fallbackCalls = 0;
  const okResult = await loadSharedImageWithSingleFallback({
    originalUrl: "https://xxz-xyzw-res.hortorgames.com/remote/game/native/01/hero.png",
    sharedEntry,
    fetchFn: (async () => new Response(PNG_BYTES, { status: 200 })) as typeof fetch,
    digestHex,
    decodeImage: async (bytes) => `decoded:${bytes.byteLength}`,
    fallbackLoad: async () => {
      fallbackCalls += 1;
      return "fallback";
    },
  });
  assert.equal(okResult.source, "shared");
  assert.equal(okResult.value, `decoded:${PNG_BYTES.byteLength}`);
  assert.equal(fallbackCalls, 0);

  // 2. Digest mismatch triggers exactly one fallback to originalUrl
  const corrupted = new Uint8Array(PNG_BYTES);
  const lastIdx = corrupted.length - 1;
  corrupted[lastIdx] = (corrupted[lastIdx] ?? 0) ^ 0xff;
  let fallbackUrl = "";
  const corruptResult = await loadSharedImageWithSingleFallback({
    originalUrl: "https://xxz-xyzw-res.hortorgames.com/remote/game/native/01/hero.png",
    sharedEntry,
    fetchFn: (async () => new Response(corrupted, { status: 200 })) as typeof fetch,
    digestHex,
    decodeImage: async () => "should-not-decode",
    fallbackLoad: async (url) => {
      fallbackCalls += 1;
      fallbackUrl = url;
      return "origin-image";
    },
  });
  assert.equal(corruptResult.source, "fallback");
  assert.equal(corruptResult.fallbackReason, "digest_mismatch");
  assert.equal(corruptResult.value, "origin-image");
  assert.equal(fallbackCalls, 1);
  assert.equal(
    fallbackUrl,
    "https://xxz-xyzw-res.hortorgames.com/remote/game/native/01/hero.png"
  );

  // 3. Timeout triggers single fallback with reason "timeout"
  const timeoutResult = await loadSharedImageWithSingleFallback({
    originalUrl: "https://xxz-xyzw-res.hortorgames.com/remote/game/native/01/hero.png",
    sharedEntry,
    timeoutMs: 25,
    fetchFn: ((_url: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(init.signal?.reason ?? new DOMException("Timed out", "TimeoutError")),
          { once: true }
        );
      })) as typeof fetch,
    digestHex,
    decodeImage: async () => "should-not-decode",
    fallbackLoad: async (url) => {
      fallbackCalls += 1;
      fallbackUrl = url;
      return "timeout-origin-image";
    },
  });
  assert.equal(timeoutResult.source, "fallback");
  assert.equal(timeoutResult.fallbackReason, "timeout");
  assert.equal(timeoutResult.value, "timeout-origin-image");
  assert.equal(fallbackCalls, 2);

  // 4. Caller abort stops cleanly without triggering origin fallback
  const callerAbort = new AbortController();
  const abortPromise = loadSharedImageWithSingleFallback({
    originalUrl: "https://xxz-xyzw-res.hortorgames.com/remote/game/native/01/hero.png",
    sharedEntry,
    signal: callerAbort.signal,
    timeoutMs: 5000,
    fetchFn: ((_url: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(new DOMException("Aborted", "AbortError")),
          { once: true }
        );
      })) as typeof fetch,
    digestHex,
    decodeImage: async () => "should-not-decode",
    fallbackLoad: async () => {
      fallbackCalls += 1;
      return "should-not-fallback";
    },
  });
  callerAbort.abort();
  await assert.rejects(abortPromise);
  assert.equal(fallbackCalls, 2);
});

test("V11 two-tier KTX2 loader uses KTX2 when valid, falls back to same-release PNG on KTX2 failure, and falls back once to origin if both fail", async () => {
  const KTX2_BYTES = new Uint8Array([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb]);
  const KTX2_SHA = createHash("sha256").update(KTX2_BYTES).digest("hex");
  const ktxIndex: GameAssetIndex = {
    ...SAMPLE_INDEX,
    bundles: [
      {
        name: "game",
        version: "abc123",
        files: [
          {
            path: "native/01/hero.png",
            format: "png",
            sha256: PNG_SHA256,
            bytes: PNG_BYTES.byteLength,
            variants: [
              {
                format: "ktx2",
                encoding: "etc1s",
                sha256: KTX2_SHA,
                bytes: KTX2_BYTES.byteLength,
              },
            ],
          },
        ],
      },
    ],
  };
  const resolver = createSharedImageAssetResolver(
    ktxIndex,
    DEFAULT_H5_ASSET_TARGET,
    { game: "abc123" },
  );
  const entry = resolver(
    "https://xxz-xyzw-res.hortorgames.com/remote/game/native/01/hero.png",
  )!;
  const ktxUrl = `/game-assets/objects/${KTX2_SHA.slice(0, 2)}/${KTX2_SHA}.ktx2`;
  const digestHex = async (buf: ArrayBuffer) =>
    createHash("sha256").update(Buffer.from(buf)).digest("hex");

  // 1. Valid KTX2 hit
  let originCalls = 0;
  const ktxOk = await loadSharedImageWithSingleFallback({
    originalUrl: "https://xxz-xyzw-res.hortorgames.com/remote/game/native/01/hero.png",
    sharedEntry: entry,
    fetchFn: (async (url: unknown) =>
      url === ktxUrl
        ? new Response(KTX2_BYTES, { status: 200 })
        : new Response(PNG_BYTES, { status: 200 })) as typeof fetch,
    digestHex,
    decodeKtx2: async (bytes) => `ktx2:${bytes.byteLength}`,
    decodeImage: async (bytes) => `png:${bytes.byteLength}`,
    fallbackLoad: async () => {
      originCalls += 1;
      return "origin";
    },
  });
  assert.equal(ktxOk.source, "ktx2");
  assert.equal(ktxOk.value, `ktx2:${KTX2_BYTES.byteLength}`);
  assert.equal(originCalls, 0);

  // 2. KTX2 decode failure falls back to same-release verified PNG (not origin)
  const ktxFallbackToPng = await loadSharedImageWithSingleFallback({
    originalUrl: "https://xxz-xyzw-res.hortorgames.com/remote/game/native/01/hero.png",
    sharedEntry: entry,
    fetchFn: (async (url: unknown) =>
      url === ktxUrl
        ? new Response(KTX2_BYTES, { status: 200 })
        : new Response(PNG_BYTES, { status: 200 })) as typeof fetch,
    digestHex,
    decodeKtx2: async () => {
      throw new Error("worker failed");
    },
    decodeImage: async (bytes) => `png:${bytes.byteLength}`,
    fallbackLoad: async () => {
      originCalls += 1;
      return "origin";
    },
  });
  assert.equal(ktxFallbackToPng.source, "shared");
  assert.equal(ktxFallbackToPng.value, `png:${PNG_BYTES.byteLength}`);
  assert.equal(originCalls, 0);

  // 3. Both KTX2 and same-release PNG missing -> falls back once to origin
  const bothMissing = await loadSharedImageWithSingleFallback({
    originalUrl: "https://xxz-xyzw-res.hortorgames.com/remote/game/native/01/hero.png",
    sharedEntry: entry,
    fetchFn: (async () => new Response("", { status: 404 })) as typeof fetch,
    digestHex,
    decodeKtx2: async () => "ktx2",
    decodeImage: async () => "png",
    fallbackLoad: async () => {
      originCalls += 1;
      return "origin-once";
    },
  });
  assert.equal(bothMissing.source, "fallback");
  assert.equal(bothMissing.value, "origin-once");
  assert.equal(originCalls, 1);
});

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildIndex } from "./manifest.js";
import {
  buildSyncManifest,
  decodeCocosUuid,
  extractCocosImageCandidates,
} from "./cocosConfig.js";
import {
  buildKtx2Args,
  transcodeImageToKtx2,
  validateKtx2Header,
} from "./ktx2Transcode.js";
import { digest } from "./files.js";

function makeSyntheticKtx2(width: number, height: number, payloadBytes = 64) {
  const buf = Buffer.alloc(104 + payloadBytes);
  Buffer.from("ab4b5458203230bb0d0a1a0a", "hex").copy(buf, 0);
  buf.writeUInt32LE(width, 20);
  buf.writeUInt32LE(height, 24);
  buf.writeUInt32LE(1, 40);
  buf.writeBigUInt64LE(104n, 80);
  buf.writeBigUInt64LE(BigInt(payloadBytes), 88);
  buf.fill(0x5a, 104);
  return buf;
}

test("decodeCocosUuid decodes real Cocos Creator 22-char UUID and preserves standard UUIDs and 9-digit IDs", () => {
  // Real entry from deploy/h5-client/assets/internal/config.json -> native/02/0275e94c-56a7-410f-bd1a-fc7483f7d14a.cea68.png
  assert.equal(
    decodeCocosUuid("02delMVqdBD70a/HSD99FK"),
    "0275e94c-56a7-410f-bd1a-fc7483f7d14a",
  );
  assert.equal(
    decodeCocosUuid("85efd70c-e44f-4512-9e81-db9c73098a51"),
    "85efd70c-e44f-4512-9e81-db9c73098a51",
  );
  assert.equal(decodeCocosUuid("1a2b3c4d5"), "1a2b3c4d5");
});

test("extractCocosImageCandidates filters non-texture assets, preserves 9-digit IDs, and builds full/delta manifests", () => {
  const config = {
    uuids: [
      "02delMVqdBD70a/HSD99FK",
      "14TDKXr2NJ6LjvHPops74o",
      "1a2b3c4d5",
    ],
    types: ["cc.Texture2D", "cc.AudioClip"],
    paths: {
      "0": ["textures/hero", 0],
      "1": ["audio/bgm", 1],
      "2": ["icons/badge", 0],
    },
    nativeBase: "native",
    versions: {
      native: [0, "cea68", 1, "99aa1", 2, "f0362"],
    },
  };

  const candidates = extractCocosImageCandidates(config, {
    "1a2b3c4d5": "webp",
  });
  assert.equal(candidates.length, 2);
  assert.equal(candidates[0]?.uuid, "0275e94c-56a7-410f-bd1a-fc7483f7d14a");
  assert.deepEqual(candidates[0]?.candidatePaths, [
    "native/02/0275e94c-56a7-410f-bd1a-fc7483f7d14a.cea68.png",
    "native/02/0275e94c-56a7-410f-bd1a-fc7483f7d14a.cea68.webp",
    "native/02/0275e94c-56a7-410f-bd1a-fc7483f7d14a.cea68.jpg",
  ]);
  assert.equal(candidates[1]?.uuid, "1a2b3c4d5");
  assert.deepEqual(candidates[1]?.candidatePaths, [
    "native/1a/1a2b3c4d5.f0362.webp",
  ]);

  const shaA = digest("img-a");
  const shaB = digest("img-b");
  const full = buildSyncManifest({
    mode: "full",
    releaseId: "rel-1",
    platform: "h5web",
    build: "1.89.8-wx",
    manifestVersion: "0.1.0-androidh5",
    bundles: [
      {
        name: "ui_chat",
        version: "531d7",
        files: [
          {
            path: "native/02/0275e94c-56a7-410f-bd1a-fc7483f7d14a.cea68.png",
            format: "png",
            sha256: shaA,
            bytes: 1200,
          },
        ],
      },
      {
        name: "TEST_REMOTE_MODULE",
        version: "f396c",
        files: [],
      },
    ],
  });
  const baseIndex = buildIndex(full);
  const delta = buildSyncManifest({
    mode: "delta",
    releaseId: "rel-2",
    platform: "h5web",
    build: "1.89.8-wx",
    manifestVersion: "0.1.0-androidh5",
    base: baseIndex,
    bundles: [
      {
        name: "ui_chat",
        version: "642e8",
        files: [
          {
            path: "native/1a/1a2b3c4d5.f0362.webp",
            format: "webp",
            sha256: shaB,
            bytes: 900,
          },
        ],
      },
      {
        name: "TEST_REMOTE_MODULE",
        version: "f396c",
        files: [],
      },
    ],
  });
  assert.equal(delta.mode, "delta");
  assert.equal(delta.changes.length, 1);
  assert.equal(delta.changes[0]?.op, "replace");
  const rebuilt = buildIndex(delta, baseIndex);
  assert.equal(rebuilt.bundles.length, 2);
  assert.equal(rebuilt.bundles[1]?.files[0]?.sha256, shaB);
});

test("transcodeImageToKtx2 validates KTX2 header dimensions and enforces size-savings threshold", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "xyzw-ktx2-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const input = join(dir, "in.png");
  writeFileSync(input, Buffer.alloc(1024));

  assert.deepEqual(
    buildKtx2Args("toktx", input, join(dir, "out.ktx2"), "etc1s").slice(0, 5),
    ["--t2", "--encode", "etc1s", "--clevel", "2"],
  );

  // 1. Valid KTX2 smaller than 95% of original is accepted
  const okOut = join(dir, "ok.ktx2");
  const validBuf = makeSyntheticKtx2(128, 64, 128);
  assert.equal(validateKtx2Header(validBuf, 128, 64), true);
  assert.equal(validateKtx2Header(validBuf, 64, 64), false);

  const okRes = await transcodeImageToKtx2({
    tool: "toktx",
    inputPath: input,
    outputPath: okOut,
    expectedWidth: 128,
    expectedHeight: 64,
    originalBytes: 1024,
    runner: async () => {
      writeFileSync(okOut, validBuf);
    },
  });
  assert.equal(okRes.accepted, true);
  assert.equal(okRes.bytes, validBuf.length);
  assert.equal(okRes.sha256, digest(readFileSync(okOut)));

  // 2. Oversized KTX2 (>= 95% of original) is rejected and cleaned up
  const bigOut = join(dir, "big.ktx2");
  const bigRes = await transcodeImageToKtx2({
    tool: "toktx",
    inputPath: input,
    outputPath: bigOut,
    expectedWidth: 128,
    expectedHeight: 64,
    originalBytes: 200,
    runner: async () => {
      writeFileSync(bigOut, makeSyntheticKtx2(128, 64, 128));
    },
  });
  assert.equal(bigRes.accepted, false);
  assert.equal(bigRes.reason, "too_large");
  assert.equal(existsSync(bigOut), false);

  // 3. Dimension mismatch is rejected and cleaned up
  const badOut = join(dir, "bad.ktx2");
  const badRes = await transcodeImageToKtx2({
    tool: "toktx",
    inputPath: input,
    outputPath: badOut,
    expectedWidth: 128,
    expectedHeight: 64,
    originalBytes: 1024,
    runner: async () => {
      writeFileSync(badOut, makeSyntheticKtx2(256, 256, 32));
    },
  });
  assert.equal(badRes.accepted, false);
  assert.equal(badRes.reason, "invalid_header");
  assert.equal(existsSync(badOut), false);
});

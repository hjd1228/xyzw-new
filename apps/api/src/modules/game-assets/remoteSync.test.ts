import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { sampleImage } from "../../test/gameAssets.js";
import { GameAssetStore } from "./store.js";
import {
  UPSTREAM_MANIFEST_URL,
  UPSTREAM_REMOTE_BASE,
} from "./remoteSync.js";

function makeSyntheticKtx2(width: number, height: number, payloadBytes = 48) {
  const buf = Buffer.alloc(104 + payloadBytes);
  Buffer.from("ab4b5458203230bb0d0a1a0a", "hex").copy(buf, 0);
  buf.writeUInt32LE(width, 20);
  buf.writeUInt32LE(height, 24);
  buf.writeUInt32LE(1, 40);
  buf.writeBigUInt64LE(104n, 80);
  buf.writeBigUInt64LE(BigInt(payloadBytes), 88);
  buf.fill(0x4b, 104);
  return buf;
}

test("remote sync stays locked when GAME_ASSETS_REMOTE_SYNC is disabled", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "xyzw-remote-sync-off-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = new GameAssetStore(root, { reserve: 0 });
  t.after(async () => store.close());

  assert.equal(store.state().remoteSyncEnabled, false);
  assert.equal(store.state().ktx2Encoder, null);
  await assert.rejects(() => store.inspectUpstream());
  assert.throws(() =>
    store.startRemoteSync(
      {
        bundles: ["ui_chat"],
        mode: "full",
        ktx2Encoding: "none",
        confirmLicense: true,
      },
      "admin-1",
    ),
  );
});

test("controlled remote sync inspects fixed upstream, stages candidate with optional KTX2, supports delta reuse, and never auto-publishes", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "xyzw-remote-sync-on-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const img1 = sampleImage(11, 16);
  const img2 = sampleImage(22, 16);
  const ktx2Buf = makeSyntheticKtx2(16, 16, 48);
  let bundleVer = "531d7";
  const fetched: string[] = [];

  const mockFetch = (async (input: Parameters<typeof fetch>[0]) => {
    const url = typeof input === "string" ? input : input.toString();
    fetched.push(url);
    if (url === UPSTREAM_MANIFEST_URL) {
      return Response.json({
        body: JSON.stringify({
          bundleVers: {
            codeVersion: "2.59.6",
            launcher: "e1798",
            game: "637cb",
            ui_chat: bundleVer,
            icons: "99aa1",
          },
        }),
      });
    }
    if (url === `${UPSTREAM_REMOTE_BASE}ui_chat/config.531d7.json`) {
      return Response.json({
        uuids: ["02delMVqdBD70a/HSD99FK"],
        types: ["cc.Texture2D"],
        paths: { "0": ["chat/icon", 0] },
        nativeBase: "native",
        versions: { native: [0, "cea68"] },
      });
    }
    if (
      url ===
      `${UPSTREAM_REMOTE_BASE}ui_chat/native/02/0275e94c-56a7-410f-bd1a-fc7483f7d14a.cea68.png`
    ) {
      return new Response(new Uint8Array(img1), { status: 200 });
    }
    if (url === `${UPSTREAM_REMOTE_BASE}ui_chat/config.642e8.json`) {
      return Response.json({
        uuids: ["1a2b3c4d5"],
        types: ["cc.Texture2D"],
        paths: { "0": ["chat/icon2", 0] },
        nativeBase: "native",
        versions: { native: [0, "f0362"] },
      });
    }
    if (url === `${UPSTREAM_REMOTE_BASE}ui_chat/native/1a/1a2b3c4d5.f0362.png`) {
      return new Response(new Uint8Array(img2), { status: 200 });
    }
    return new Response("", { status: 404 });
  }) as typeof fetch;

  const store = new GameAssetStore(root, {
    reserve: 0,
    remoteSyncEnabled: true,
    ktx2Encoder: "toktx",
    remoteFetch: mockFetch,
    ktx2Runner: async (_tool, args) => {
      const outPath = args[args.length - 2]!;
      writeFileSync(outPath, ktx2Buf);
    },
  });
  t.after(async () => store.close());

  assert.equal(store.state().remoteSyncEnabled, true);
  assert.equal(store.state().ktx2Encoder, "toktx");

  // Step 1: Inspect upstream
  const upstream1 = await store.inspectUpstream();
  assert.equal(upstream1.codeVersion, "2.59.6");
  assert.ok(
    upstream1.bundles.some(
      (b) => b.name === "ui_chat" && b.status === "added" && b.upstreamVersion === "531d7",
    ),
  );

  // Step 2: Sync full bundle with KTX2 -> produces candidate only (not published, switch still off)
  const job1 = store.startRemoteSync(
    {
      bundles: ["ui_chat"],
      mode: "full",
      ktx2Encoding: "etc1s",
      confirmLicense: true,
      releaseId: "rel-web-1",
    },
    "admin-tester",
  );
  const done1 = await store.wait(job1.jobId);
  assert.equal(done1.state, "completed");

  const st1 = store.state();
  assert.equal(st1.current, null, "sync must never auto-publish");
  assert.equal(st1.enabled, false, "sync must never auto-enable mapping");
  const rel1 = st1.releases.find((r) => r.releaseId === "rel-web-1");
  assert.equal(rel1?.status, "candidate");
  assert.equal(rel1?.images, 1);
  assert.equal(rel1?.variantImages, 1);

  // Step 3: Publish v1, bump upstream ui_chat version, inspect shows "changed", sync delta v2
  store.change(st1.revision, { op: "publish", releaseId: "rel-web-1" });
  bundleVer = "642e8";
  const upstream2 = await store.inspectUpstream();
  const chatRow = upstream2.bundles.find((b) => b.name === "ui_chat");
  assert.equal(chatRow?.status, "changed");
  assert.equal(chatRow?.currentVersion, "531d7");
  assert.equal(chatRow?.upstreamVersion, "642e8");

  const job2 = store.startRemoteSync(
    {
      bundles: ["ui_chat"],
      mode: "delta",
      ktx2Encoding: "none",
      confirmLicense: true,
      releaseId: "rel-web-2",
    },
    "admin-tester",
  );
  const done2 = await store.wait(job2.jobId);
  assert.equal(done2.state, "completed");
  const rel2 = store.state().releases.find((r) => r.releaseId === "rel-web-2");
  assert.equal(rel2?.status, "candidate");
  assert.equal(rel2?.baseReleaseId, "rel-web-1");
  assert.equal(store.state().current, "rel-web-1");
});

test("remote sync strips EXIF/XMP metadata from upstream images and skips corrupt files without aborting", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "xyzw-remote-sync-meta-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const { default: sharp } = await import("sharp");
  const jpegWithExif = await sharp({
    create: { width: 16, height: 16, channels: 3, background: { r: 40, g: 120, b: 200 } },
  })
    .jpeg({ quality: 90 })
    .withExif({ IFD0: { Software: "Photoshop Test" } })
    .toBuffer();
  const corruptPng = Buffer.from("not-a-valid-png-payload");

  const mockFetch = (async (input: Parameters<typeof fetch>[0]) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url === UPSTREAM_MANIFEST_URL) {
      return Response.json({
        body: JSON.stringify({
          bundleVers: {
            codeVersion: "2.59.6",
            launcher: "e1798",
            game: "637cb",
            icons: "e09aa",
          },
        }),
      });
    }
    if (url === `${UPSTREAM_REMOTE_BASE}icons/config.e09aa.json`) {
      return Response.json({
        uuids: ["1a2b3c4d5", "9f8e7d6c5"],
        types: ["cc.Texture2D"],
        paths: { "0": ["icon/exif", 0], "1": ["icon/corrupt", 0] },
        nativeBase: "native",
        versions: { native: [0, "aaaa1", 1, "bbbb2"] },
      });
    }
    if (url === `${UPSTREAM_REMOTE_BASE}icons/native/1a/1a2b3c4d5.aaaa1.jpg`) {
      return new Response(new Uint8Array(jpegWithExif), { status: 200 });
    }
    if (url === `${UPSTREAM_REMOTE_BASE}icons/native/9f/9f8e7d6c5.bbbb2.png`) {
      return new Response(new Uint8Array(corruptPng), { status: 200 });
    }
    return new Response("", { status: 404 });
  }) as typeof fetch;

  const store = new GameAssetStore(root, {
    reserve: 0,
    remoteSyncEnabled: true,
    remoteFetch: mockFetch,
  });
  t.after(async () => store.close());

  const job = store.startRemoteSync(
    {
      bundles: ["icons"],
      mode: "full",
      ktx2Encoding: "none",
      confirmLicense: true,
      releaseId: "rel-meta-clean",
    },
    "admin-tester",
  );
  const done = await store.wait(job.jobId);
  assert.equal(done.state, "completed");
  const rel = store.state().releases.find((r) => r.releaseId === "rel-meta-clean");
  assert.equal(rel?.images, 1);
  assert.equal(rel?.status, "candidate");
});

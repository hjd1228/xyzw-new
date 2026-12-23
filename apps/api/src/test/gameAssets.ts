import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import type { GameAssetImage, GameAssetIndex } from "@xyzw/contracts";
import { digest } from "../modules/game-assets/files.js";
import { indexHash, type Manifest } from "../modules/game-assets/manifest.js";

function uint(value: number) {
  const buf = Buffer.alloc(4);
  buf.writeUInt32BE(value);
  return buf;
}
function chunk(name: string, data: Buffer) {
  const raw = Buffer.concat([Buffer.from(name), data]);
  return Buffer.concat([uint(data.length), raw, uint(crc32(raw))]);
}
// Generated pixels, no copied game assets, timestamps, metadata or credentials.
export function sampleImage(seed: number, size = 64) {
  const rows = Buffer.alloc((3 * size + 1) * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * (3 * size + 1) + 1 + x * 3;
      rows[i] = (x * 17 + y * 7 + seed * 41) % 256;
      rows[i + 1] = (x * y + seed * 53) % 256;
      rows[i + 2] = (x * 3 + y * 13 + seed * 29) % 256;
    }
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk(
      "IHDR",
      Buffer.concat([uint(size), uint(size), Buffer.from([8, 2, 0, 0, 0])]),
    ),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
export function descriptor(path: string, bytes: Buffer) {
  return { path, sha256: digest(bytes), bytes: bytes.length };
}
export function png(path: string, bytes: Buffer): GameAssetImage {
  return { ...descriptor(path, bytes), format: "png" };
}
export function put(root: string, name: string, bytes: Buffer | string) {
  const path = join(root, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
}
export const sampleTarget = {
  platform: "h5web",
  build: "sample-1",
  manifestVersion: "test-1",
};
export function sampleSources(root: string) {
  const shared = sampleImage(1);
  const first = sampleImage(2);
  const second = sampleImage(3);
  const index = (num: number): GameAssetIndex => ({
    ...sampleTarget,
    schemaVersion: 1,
    releaseId: "sample-" + num,
    bundles: [
      {
        name: "images",
        version: "v" + num,
        files: [
          png("images/common.png", shared),
          png("images/scene.png", num === 1 ? first : second),
        ],
      },
      { name: "empty", version: "empty-1", files: [] },
    ],
  });
  const a = index(1),
    b = index(2);
  const expiresAt = new Date(Date.now() + 30 * 86400000).toISOString();
  const approvals = [];
  for (const [sourceId, full] of [
    ["sample-a", a],
    ["sample-b", b],
    ["sample-delta", b],
  ] as const) {
    const prefix = "sources/" + sourceId + "/";
    const changed = full === b;
    const version = full.bundles[0]!.version;
    const page = sampleImage(changed ? 5 : 4, 16);
    const skel = Buffer.from(
      JSON.stringify({
        sample: "xyzw-spine-placeholder",
        group: "demo",
        version,
        atlas: "demo.atlas",
      }),
    );
    const atlas = Buffer.from("page.png\nsize: 16, 16\n");
    const offline = {
      spine: [
        {
          id: "demo",
          bundle: "images",
          version,
          skeleton: descriptor("demo/demo.json", skel),
          atlas: descriptor("demo/demo.atlas", atlas),
          pages: [png("demo/page.png", page)],
        },
      ],
      variants: [],
      chains: [],
    };
    put(root, prefix + "offline/demo/demo.json", skel);
    put(root, prefix + "offline/demo/demo.atlas", atlas);
    put(root, prefix + "offline/demo/page.png", page);
    if (sourceId !== "sample-delta")
      put(root, prefix + "files/images/images/common.png", shared);
    put(
      root,
      prefix + "files/images/images/scene.png",
      changed ? second : first,
    );
    const manifest: Manifest =
      sourceId === "sample-delta"
        ? {
            ...sampleTarget,
            schemaVersion: 1,
            releaseId: b.releaseId,
            mode: "delta",
            baseReleaseId: a.releaseId,
            changes: [
              { op: "replace", from: "v1", bundle: b.bundles[0]!, removed: [] },
            ],
            targetSha256: indexHash(b),
            offline,
          }
        : { ...full, mode: "full", offline };
    const encoded = JSON.stringify(manifest, null, 2);
    put(root, prefix + "manifest.json", encoded);
    approvals.push({
      sourceId,
      manifestSha256: digest(encoded),
      reviewer: "synthetic",
      scope: "public",
      expiresAt,
    });
  }
  put(root, "state/approvals.json", JSON.stringify(approvals, null, 2));
  return { a, b, first, second, shared, approvals };
}

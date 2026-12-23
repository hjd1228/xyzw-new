import { z } from "zod";
import {
  GameAssetIdSchema,
  GameAssetPathSchema,
  type GameAssetBundle,
  type GameAssetIndex,
} from "@xyzw/contracts";
import { check, digest } from "./files.js";
import { buildIndex, canonicalIndex, type Manifest } from "./manifest.js";

const BASE64_KEYS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
const BASE64_VALUES: number[] = Array(123).fill(64);
for (let i = 0; i < 64; i += 1) {
  BASE64_VALUES[BASE64_KEYS.charCodeAt(i)] = i;
}
const HEX_CHARS = "0123456789abcdef";

/**
 * Decodes Cocos Creator 2.4.x 22/23-char compressed UUIDs back to standard
 * 36-char hyphenated UUIDs while preserving already-standard UUIDs and
 * 9-digit hex IDs verbatim.
 */
export function decodeCocosUuid(raw: string): string {
  if (raw.length === 22) {
    const hex: string[] = [raw[0]!, raw[1]!];
    for (let i = 2; i < 22; i += 2) {
      const lhs = BASE64_VALUES[raw.charCodeAt(i)] ?? 64;
      const rhs = BASE64_VALUES[raw.charCodeAt(i + 1)] ?? 64;
      if (lhs >= 64 || rhs >= 64) return raw;
      hex.push(
        HEX_CHARS[lhs >> 2]!,
        HEX_CHARS[((lhs & 3) << 2) | (rhs >> 4)]!,
        HEX_CHARS[rhs & 0xf]!,
      );
    }
    const joined = hex.join("");
    return `${joined.slice(0, 8)}-${joined.slice(8, 12)}-${joined.slice(12, 16)}-${joined.slice(16, 20)}-${joined.slice(20)}`;
  }
  if (raw.length === 23) {
    const hex: string[] = [raw[0]!, raw[1]!, raw[2]!, raw[3]!, raw[4]!];
    for (let i = 5; i < 23; i += 2) {
      const lhs = BASE64_VALUES[raw.charCodeAt(i)] ?? 64;
      const rhs = BASE64_VALUES[raw.charCodeAt(i + 1)] ?? 64;
      if (lhs >= 64 || rhs >= 64) return raw;
      hex.push(
        HEX_CHARS[lhs >> 2]!,
        HEX_CHARS[((lhs & 3) << 2) | (rhs >> 4)]!,
        HEX_CHARS[rhs & 0xf]!,
      );
    }
    const joined = hex.join("");
    return `${joined.slice(0, 8)}-${joined.slice(8, 12)}-${joined.slice(12, 16)}-${joined.slice(16, 20)}-${joined.slice(20)}`;
  }
  return raw;
}

const CocosBundleConfigSchema = z.object({
  uuids: z.array(z.string().min(1)).max(50000).default([]),
  types: z.array(z.string()).max(256).default([]),
  paths: z
    .record(
      z.string(),
      z.tuple([z.string(), z.union([z.number(), z.string()])]).rest(z.unknown()),
    )
    .optional(),
  nativeBase: z.string().min(1).max(64).default("native"),
  versions: z
    .object({
      native: z.array(z.union([z.number(), z.string()])).default([]),
    })
    .optional(),
});

export interface CocosCandidateImage {
  uuid: string;
  versionHash: string;
  candidatePaths: string[];
}

const DEFAULT_EXTS = ["png", "webp", "jpg"] as const;
const SAFE_UUID_RE = /^[a-zA-Z0-9_-]{3,80}$/;
const SAFE_HASH_RE = /^[a-zA-Z0-9_-]{1,32}$/;

/**
 * Extracts static image candidate paths from a Cocos Creator 2.4.x bundle
 * `config.<ver>.json`. Preserves both standard UUIDs and 9-digit hex IDs,
 * excludes non-texture types when `paths` + `types` metadata is present, and
 * validates every generated path against `GameAssetPathSchema`.
 */
export function extractCocosImageCandidates(
  rawConfig: unknown,
  extHints?: Readonly<Record<string, string>>,
): CocosCandidateImage[] {
  const config = CocosBundleConfigSchema.parse(rawConfig);
  const nativePairs = config.versions?.native ?? [];
  check(nativePairs.length % 2 === 0, "invalid");

  const nonTextureIndexes = new Set<number>();
  if (config.paths && config.types.length > 0) {
    const textureTypeIds = new Set<number>();
    config.types.forEach((t, idx) => {
      if (t === "cc.Texture2D" || t === "cc.ImageAsset") textureTypeIds.add(idx);
    });
    if (textureTypeIds.size > 0) {
      for (const [key, entry] of Object.entries(config.paths)) {
        const idx = Number(key);
        const typeIdx = Number(entry[1]);
        if (Number.isInteger(idx) && !textureTypeIds.has(typeIdx)) {
          nonTextureIndexes.add(idx);
        }
      }
    }
  }

  const nativeBase = config.nativeBase.replace(/^\/+|\/+$/g, "");
  check(/^[a-zA-Z0-9_-]+$/.test(nativeBase), "invalid");

  const results: CocosCandidateImage[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < nativePairs.length; i += 2) {
    const rawKey = nativePairs[i];
    const rawHash = nativePairs[i + 1];
    if (typeof rawHash !== "string" || !SAFE_HASH_RE.test(rawHash)) continue;

    let rawUuid: string | undefined;
    if (typeof rawKey === "number") {
      if (nonTextureIndexes.has(rawKey)) continue;
      rawUuid = config.uuids[rawKey];
    } else if (typeof rawKey === "string") {
      rawUuid = rawKey;
    }
    if (!rawUuid) continue;

    const uuid = decodeCocosUuid(rawUuid);
    if (!SAFE_UUID_RE.test(uuid)) continue;
    const dedupeKey = `${uuid}@${rawHash}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const hint = extHints?.[uuid] ?? extHints?.[rawUuid];
    const exts =
      hint && /^(?:png|webp|jpe?g)$/i.test(hint)
        ? [hint.toLowerCase()]
        : [...DEFAULT_EXTS];

    const prefix = uuid.slice(0, 2);
    const candidatePaths: string[] = [];
    for (const ext of exts) {
      const candidate = `${nativeBase}/${prefix}/${uuid}.${rawHash}.${ext}`;
      if (GameAssetPathSchema.safeParse(candidate).success) {
        candidatePaths.push(candidate);
      }
    }
    if (candidatePaths.length > 0) {
      results.push({ uuid, versionHash: rawHash, candidatePaths });
    }
  }

  return results;
}

/**
 * Builds either a `full` or canonical `delta` manifest from synced bundles.
 * In `delta` mode, unchanged bundles are omitted from `changes`, exact
 * `removed` paths are computed against `base`, and `targetSha256` is verified
 * against `buildIndex`.
 */
export function buildSyncManifest(params: {
  mode: "full" | "delta";
  releaseId: string;
  platform: string;
  build: string;
  manifestVersion: string;
  bundles: GameAssetBundle[];
  base?: GameAssetIndex;
}): Manifest {
  const releaseId = GameAssetIdSchema.parse(params.releaseId);
  const sortedBundles = [...params.bundles]
    .map((b) => ({
      ...b,
      files: [...b.files].sort((a, c) =>
        a.path < c.path ? -1 : a.path > c.path ? 1 : 0,
      ),
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  if (params.mode === "full") {
    return {
      schemaVersion: 1,
      mode: "full",
      releaseId,
      platform: params.platform,
      build: params.build,
      manifestVersion: params.manifestVersion,
      bundles: sortedBundles,
    };
  }

  const base = params.base;
  check(base, "invalid");
  const baseByName = new Map(base.bundles.map((b) => [b.name, b]));
  const nextByName = new Map(sortedBundles.map((b) => [b.name, b]));
  const changes: Extract<Manifest, { mode: "delta" }>["changes"] = [];

  for (const next of sortedBundles) {
    const prev = baseByName.get(next.name);
    if (!prev) {
      changes.push({ op: "add", bundle: next });
      continue;
    }
    if (prev.version === next.version) continue;
    const nextPaths = new Set(next.files.map((f) => f.path));
    const removed = prev.files
      .map((f) => f.path)
      .filter((p) => !nextPaths.has(p))
      .sort();
    changes.push({
      op: "replace",
      from: prev.version,
      bundle: next,
      removed,
    });
  }
  for (const prev of base.bundles) {
    if (!nextByName.has(prev.name)) {
      changes.push({ op: "remove", name: prev.name, from: prev.version });
    }
  }
  check(changes.length > 0, "invalid");

  const expectedIndex = canonicalIndex({
    schemaVersion: 1,
    releaseId,
    platform: params.platform,
    build: params.build,
    manifestVersion: params.manifestVersion,
    bundles: sortedBundles,
  });
  const manifest: Manifest = {
    schemaVersion: 1,
    mode: "delta",
    releaseId,
    baseReleaseId: base.releaseId,
    platform: params.platform,
    build: params.build,
    manifestVersion: params.manifestVersion,
    changes,
    targetSha256: digest(JSON.stringify(expectedIndex)),
  };
  // Sanity-check that the generated delta reconstructs the exact target index.
  buildIndex(manifest, base);
  return manifest;
}

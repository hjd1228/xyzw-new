import {
  createGameAssetLookup,
  createSuccessSchema,
  GameAssetIndexSchema,
  GameAssetTargetSchema,
  type GameAssetImage,
  type GameAssetIndex,
  type GameAssetTarget,
} from "@xyzw/contracts";

const GameAssetIndexEnvelopeSchema = createSuccessSchema(GameAssetIndexSchema);

export const DEFAULT_H5_ASSET_TARGET: GameAssetTarget = {
  platform: "h5web",
  build: "1.89.8-wx",
  manifestVersion: "0.1.0-androidh5",
};

export interface ParsedPublicImageAsset {
  bundleName: string;
  bundleVersion: string;
  relativePath: string;
}

export type SharedAssetMatch = GameAssetImage & { url: string };

const PUBLIC_IMAGE_EXT_RE = /\.(?:png|webp|jpe?g)$/i;
const REMOTE_CDN_PREFIX = "https://xxz-xyzw-res.hortorgames.com/remote/";
const LOCAL_ASSETS_PREFIX = "assets/";
const SAFE_SEGMENT_RE = /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,79}$/;

/**
 * Parses a clean, unsigned public remote image URL (PNG/WebP/JPEG) into its
 * `{ bundleName, bundleVersion, relativePath }` tuple.
 *
 * Strictly rejects query strings (`?`), fragments (`#`), embedded credentials,
 * non-image files (e.g. `.js`/`.jsc`/`.json`/`.wasm`/`.svg`), `assets/internal`,
 * path traversal, and unknown bundle versions so signed or private requests stay
 * completely untouched on the original path.
 */
export function parsePublicRemoteImageRequest(
  rawUrl: unknown,
  bundleVers: Record<string, string | undefined> | null | undefined,
): ParsedPublicImageAsset | null {
  if (typeof rawUrl !== "string" || !rawUrl || !bundleVers) return null;
  if (
    rawUrl.includes("?") ||
    rawUrl.includes("#") ||
    rawUrl.includes("\\") ||
    rawUrl.includes("@") ||
    rawUrl.includes("..")
  ) {
    return null;
  }
  if (!PUBLIC_IMAGE_EXT_RE.test(rawUrl)) return null;

  let tail: string | null = null;
  if (rawUrl.startsWith(REMOTE_CDN_PREFIX)) {
    tail = rawUrl.slice(REMOTE_CDN_PREFIX.length);
  } else if (rawUrl.startsWith(LOCAL_ASSETS_PREFIX)) {
    tail = rawUrl.slice(LOCAL_ASSETS_PREFIX.length);
  } else {
    return null;
  }

  const slashIdx = tail.indexOf("/");
  if (slashIdx <= 0 || slashIdx === tail.length - 1) return null;

  const bundleName = tail.slice(0, slashIdx);
  const relativePath = tail.slice(slashIdx + 1);
  if (
    bundleName === "internal" ||
    !SAFE_SEGMENT_RE.test(bundleName) ||
    !relativePath ||
    relativePath.startsWith("/") ||
    relativePath.includes("//")
  ) {
    return null;
  }

  if (!Object.prototype.hasOwnProperty.call(bundleVers, bundleName)) {
    return null;
  }
  const bundleVersion = bundleVers[bundleName];
  if (typeof bundleVersion !== "string" || !SAFE_SEGMENT_RE.test(bundleVersion)) {
    return null;
  }

  return {
    bundleName,
    bundleVersion,
    relativePath,
  };
}

export async function fetchValidatedGameAssetIndex(
  target: GameAssetTarget = DEFAULT_H5_ASSET_TARGET,
  options?: {
    signal?: AbortSignal;
    fetchFn?: typeof fetch;
  },
): Promise<GameAssetIndex | null> {
  const parsedTarget = GameAssetTargetSchema.safeParse(target);
  if (!parsedTarget.success) return null;

  const fetchImpl = options?.fetchFn ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") return null;

  const query = new URLSearchParams({
    platform: parsedTarget.data.platform,
    build: parsedTarget.data.build,
    manifestVersion: parsedTarget.data.manifestVersion,
  });

  try {
    const response = await fetchImpl(`/api/v1/game-assets/index?${query.toString()}`, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      signal: options?.signal,
    });
    if (!response.ok) return null;
    const envelope: unknown = await response.json();
    const parsed = GameAssetIndexEnvelopeSchema.safeParse(envelope);
    return parsed.success ? parsed.data.data : null;
  } catch {
    return null;
  }
}

export function createSharedImageAssetResolver(
  index: GameAssetIndex,
  target: GameAssetTarget,
  bundleVers: Record<string, string | undefined>,
) {
  const lookup = createGameAssetLookup(index, target);
  return (rawUrl: unknown): SharedAssetMatch | null => {
    const parsed = parsePublicRemoteImageRequest(rawUrl, bundleVers);
    if (!parsed) return null;
    const hit = lookup(parsed.bundleName, parsed.bundleVersion, parsed.relativePath);
    return hit ?? null;
  };
}

export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i]!.toString(16).padStart(2, "0");
  }
  return hex;
}

export interface SharedImageLoadResult<T> {
  source: "shared" | "fallback";
  value: T;
  fallbackReason?: "fetch_failed" | "size_mismatch" | "digest_mismatch" | "decode_failed";
}

/**
 * Loads a matched shared image object with strict byte-length and SHA-256
 * verification. On any error or mismatch it falls back at most once to
 * `fallbackLoad(originalUrl)` and never loops or touches session/BIN state.
 */
export async function loadSharedImageWithSingleFallback<T>(params: {
  originalUrl: string;
  sharedEntry: SharedAssetMatch;
  fetchFn?: typeof fetch;
  digestHex?: (buffer: ArrayBuffer) => Promise<string>;
  decodeImage: (bytes: Uint8Array, format: GameAssetImage["format"]) => Promise<T>;
  fallbackLoad: (originalUrl: string) => Promise<T>;
  signal?: AbortSignal;
}): Promise<SharedImageLoadResult<T>> {
  const fetchImpl = params.fetchFn ?? globalThis.fetch;
  const hashImpl = params.digestHex ?? sha256Hex;

  const fallback = async (
    reason: NonNullable<SharedImageLoadResult<T>["fallbackReason"]>,
  ): Promise<SharedImageLoadResult<T>> => {
    const value = await params.fallbackLoad(params.originalUrl);
    return { source: "fallback", value, fallbackReason: reason };
  };

  let buffer: ArrayBuffer;
  try {
    const response = await fetchImpl(params.sharedEntry.url, {
      method: "GET",
      credentials: "same-origin",
      redirect: "error",
      signal: params.signal,
    });
    if (!response.ok) {
      return fallback("fetch_failed");
    }
    buffer = await response.arrayBuffer();
  } catch {
    return fallback("fetch_failed");
  }

  if (buffer.byteLength !== params.sharedEntry.bytes) {
    return fallback("size_mismatch");
  }

  try {
    const digest = await hashImpl(buffer);
    if (digest.toLowerCase() !== params.sharedEntry.sha256) {
      return fallback("digest_mismatch");
    }
  } catch {
    return fallback("digest_mismatch");
  }

  try {
    const decoded = await params.decodeImage(
      new Uint8Array(buffer),
      params.sharedEntry.format,
    );
    return { source: "shared", value: decoded };
  } catch {
    return fallback("decode_failed");
  }
}

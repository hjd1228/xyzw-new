import {
  createGameAssetLookup,
  createSuccessSchema,
  GameAssetIndexSchema,
  GameAssetTargetSchema,
  type GameAssetImage,
  type GameAssetIndex,
  type GameAssetTarget,
  type GameAssetVariant,
} from "@xyzw/contracts";
import {
  H5_SHARED_ASSET_DEFAULTS,
  parsePublicRemoteImageRequest,
  type ParsedPublicImageAsset,
} from "@xyzw/shared";

export {
  H5_SHARED_ASSET_DEFAULTS,
  parsePublicRemoteImageRequest,
  type ParsedPublicImageAsset,
};

const GameAssetIndexEnvelopeSchema = createSuccessSchema(GameAssetIndexSchema);

export const DEFAULT_H5_ASSET_TARGET: GameAssetTarget = {
  platform: H5_SHARED_ASSET_DEFAULTS.platform,
  build: H5_SHARED_ASSET_DEFAULTS.build,
  manifestVersion: H5_SHARED_ASSET_DEFAULTS.manifestVersion,
};

export type SharedAssetVariantMatch = GameAssetVariant & { url: string };
export type SharedAssetMatch = GameAssetImage & {
  url: string;
  variantUrls?: SharedAssetVariantMatch[];
};

export async function fetchValidatedGameAssetIndex(
  target: GameAssetTarget = DEFAULT_H5_ASSET_TARGET,
  options?: {
    signal?: AbortSignal;
    timeoutMs?: number;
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

  const signals: AbortSignal[] = [
    AbortSignal.timeout(
      options?.timeoutMs ?? H5_SHARED_ASSET_DEFAULTS.indexTimeoutMs,
    ),
  ];
  if (options?.signal) signals.push(options.signal);

  try {
    const response = await fetchImpl(
      `/api/v1/game-assets/index?${query.toString()}`,
      {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.any(signals),
      },
    );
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
    const hit = lookup(
      parsed.bundleName,
      parsed.bundleVersion,
      parsed.relativePath,
    );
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
  source: "ktx2" | "shared" | "fallback";
  value: T;
  fallbackReason?:
    | "timeout"
    | "fetch_failed"
    | "size_mismatch"
    | "digest_mismatch"
    | "decode_failed";
}

async function fetchVerifiedObject(params: {
  url: string;
  expectedBytes: number;
  expectedSha256: string;
  fetchImpl: typeof fetch;
  hashImpl: (buffer: ArrayBuffer) => Promise<string>;
  signal?: AbortSignal;
  timeoutMs: number;
}): Promise<
  | { ok: true; buffer: ArrayBuffer }
  | {
      ok: false;
      reason: "timeout" | "fetch_failed" | "size_mismatch" | "digest_mismatch";
    }
> {
  const timeoutSignal = AbortSignal.timeout(params.timeoutMs);
  const signals: AbortSignal[] = [timeoutSignal];
  if (params.signal) signals.push(params.signal);

  let buffer: ArrayBuffer;
  try {
    const response = await params.fetchImpl(params.url, {
      method: "GET",
      credentials: "same-origin",
      redirect: "error",
      signal: AbortSignal.any(signals),
    });
    if (!response.ok) return { ok: false, reason: "fetch_failed" };
    buffer = await response.arrayBuffer();
  } catch (error) {
    if (params.signal?.aborted) {
      throw params.signal.reason ?? error;
    }
    if (
      timeoutSignal.aborted ||
      (error instanceof Error && error.name === "TimeoutError")
    ) {
      return { ok: false, reason: "timeout" };
    }
    return { ok: false, reason: "fetch_failed" };
  }

  if (buffer.byteLength !== params.expectedBytes) {
    return { ok: false, reason: "size_mismatch" };
  }

  try {
    const digest = await params.hashImpl(buffer);
    if (digest.toLowerCase() !== params.expectedSha256) {
      return { ok: false, reason: "digest_mismatch" };
    }
  } catch {
    return { ok: false, reason: "digest_mismatch" };
  }

  return { ok: true, buffer };
}

/**
 * Two-tier shared image loader (V11 & V04):
 * - Tier 1 (optional): if `decodeKtx2` is supplied and the entry carries a
 *   verified `ktx2` variant, fetch, verify SHA-256, and decode it first.
 * - Tier 2: fall back to the same-release verified PNG/WebP/JPEG shared object.
 * - Tier 3: fall back at most once to `fallbackLoad(originalUrl)`.
 * Caller abort stops immediately without triggering any fallback.
 */
export async function loadSharedImageWithSingleFallback<T>(params: {
  originalUrl: string;
  sharedEntry: SharedAssetMatch;
  fetchFn?: typeof fetch;
  digestHex?: (buffer: ArrayBuffer) => Promise<string>;
  decodeKtx2?: (bytes: Uint8Array, variant: GameAssetVariant) => Promise<T>;
  decodeImage: (
    bytes: Uint8Array,
    format: GameAssetImage["format"],
  ) => Promise<T>;
  fallbackLoad: (originalUrl: string) => Promise<T>;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<SharedImageLoadResult<T>> {
  if (params.signal?.aborted) {
    throw params.signal.reason ?? new DOMException("Aborted", "AbortError");
  }
  const fetchImpl = params.fetchFn ?? globalThis.fetch;
  const hashImpl = params.digestHex ?? sha256Hex;
  const timeoutMs =
    params.timeoutMs ?? H5_SHARED_ASSET_DEFAULTS.objectTimeoutMs;

  const fallback = async (
    reason: NonNullable<SharedImageLoadResult<T>["fallbackReason"]>,
  ): Promise<SharedImageLoadResult<T>> => {
    if (params.signal?.aborted) {
      throw params.signal.reason ?? new DOMException("Aborted", "AbortError");
    }
    const value = await params.fallbackLoad(params.originalUrl);
    return { source: "fallback", value, fallbackReason: reason };
  };

  // Tier 1: KTX2 variant when supported by caller
  const ktx2Variant = params.sharedEntry.variantUrls?.find(
    (v) => v.format === "ktx2",
  );
  if (ktx2Variant && params.decodeKtx2) {
    const ktxRes = await fetchVerifiedObject({
      url: ktx2Variant.url,
      expectedBytes: ktx2Variant.bytes,
      expectedSha256: ktx2Variant.sha256,
      fetchImpl,
      hashImpl,
      signal: params.signal,
      timeoutMs,
    });
    if (ktxRes.ok) {
      try {
        const decoded = await params.decodeKtx2(
          new Uint8Array(ktxRes.buffer),
          ktx2Variant,
        );
        return { source: "ktx2", value: decoded };
      } catch {
        // Fall through to Tier 2 (verified same-release PNG/WebP/JPEG).
      }
    }
  }

  // Tier 2: Verified same-release PNG/WebP/JPEG shared object
  const origRes = await fetchVerifiedObject({
    url: params.sharedEntry.url,
    expectedBytes: params.sharedEntry.bytes,
    expectedSha256: params.sharedEntry.sha256,
    fetchImpl,
    hashImpl,
    signal: params.signal,
    timeoutMs,
  });
  if (!origRes.ok) {
    return fallback(origRes.reason);
  }

  try {
    const decoded = await params.decodeImage(
      new Uint8Array(origRes.buffer),
      params.sharedEntry.format,
    );
    return { source: "shared", value: decoded };
  } catch {
    return fallback("decode_failed");
  }
}

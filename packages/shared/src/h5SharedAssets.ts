export interface ParsedPublicImageAsset {
  bundleName: string;
  bundleVersion: string;
  relativePath: string;
}

export interface H5SharedAssetDefaults {
  readonly platform: string;
  readonly build: string;
  readonly manifestVersion: string;
  readonly indexTimeoutMs: number;
  readonly objectTimeoutMs: number;
}

export const H5_SHARED_ASSET_DEFAULTS: H5SharedAssetDefaults = {
  platform: "h5web",
  build: "1.89.8-wx",
  manifestVersion: "0.1.0-androidh5",
  indexTimeoutMs: 4000,
  objectTimeoutMs: 8000,
};

/**
 * Self-contained parser shared between `@xyzw/web` and the serialized iframe
 * `preview.js` hook in `deploy/h5Dev.ts`.
 *
 * IMPORTANT: Keep this function completely self-contained (no module-level
 * variable references) because `deploy/h5Dev.ts` serializes it via `.toString()`
 * into the H5 iframe bundle.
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
  if (!/\.(?:png|webp|jpe?g)$/i.test(rawUrl)) return null;

  const remotePrefix = "https://xxz-xyzw-res.hortorgames.com/remote/";
  const localPrefix = "assets/";
  let tail: string | null = null;
  if (rawUrl.startsWith(remotePrefix)) {
    tail = rawUrl.slice(remotePrefix.length);
  } else if (rawUrl.startsWith(localPrefix)) {
    tail = rawUrl.slice(localPrefix.length);
  } else {
    return null;
  }

  const slashIdx = tail.indexOf("/");
  if (slashIdx <= 0 || slashIdx === tail.length - 1) return null;

  const bundleName = tail.slice(0, slashIdx);
  const relativePath = tail.slice(slashIdx + 1);
  const safeSegment = /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,79}$/;
  if (
    bundleName === "internal" ||
    !safeSegment.test(bundleName) ||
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
  if (typeof bundleVersion !== "string" || !safeSegment.test(bundleVersion)) {
    return null;
  }

  return {
    bundleName,
    bundleVersion,
    relativePath,
  };
}

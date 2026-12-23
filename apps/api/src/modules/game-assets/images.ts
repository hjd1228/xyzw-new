import type { GameAssetImage } from "@xyzw/contracts";
import { check, digest, maxImage } from "./files.js";

export async function validateImage(file: GameAssetImage, bytes: Buffer) {
  check(
    bytes.length === file.bytes && digest(bytes) === file.sha256,
    "integrity",
  );
  // Restrict the decoder's input before invoking native format detection.
  switch (file.format) {
    case "png":
      check(
        bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) &&
          bytes
            .subarray(-12)
            .equals(Buffer.from("0000000049454e44ae426082", "hex")),
      );
      break;
    case "jpeg":
      check(
        bytes.length > 4 &&
          bytes[0] === 255 &&
          bytes[1] === 216 &&
          bytes[2] === 255 &&
          bytes.at(-2) === 255 &&
          bytes.at(-1) === 217,
      );
      break;
    case "webp":
      check(
        bytes.length > 12 &&
          bytes.toString("latin1", 0, 4) === "RIFF" &&
          bytes.toString("latin1", 8, 12) === "WEBP" &&
          bytes.readUInt32LE(4) + 8 === bytes.length,
      );
      break;
  }
  const { default: sharp } = await import("sharp");
  const decoder = sharp(bytes, {
    failOn: "warning",
    limitInputPixels: 16_777_216,
    sequentialRead: true,
  });
  const meta = await decoder.metadata();
  check(
    meta.format === file.format &&
      meta.width <= 8192 &&
      meta.height <= 8192 &&
      (meta.pages ?? 1) === 1 &&
      !meta.exif &&
      !meta.xmp &&
      !meta.iptc &&
      !meta.comments?.length,
  );
  // Metadata alone accepts a truncated or invalid compressed pixel stream.
  await decoder.timeout({ seconds: 8 }).raw().toBuffer();
  return { width: meta.width, height: meta.height };
}

export interface PreparedUpstreamImage {
  entry: GameAssetImage;
  bytes: Buffer;
  dims: { width: number; height: number };
}

/**
 * Validates an upstream static image; if it only fails strict ingestion checks
 * due to embedded EXIF/XMP/IPTC/comments or minor encoder metadata, strips
 * metadata via sharp and re-validates strictly. Returns null when the file is
 * genuinely unsupported or corrupt so callers can skip it safely.
 */
export async function prepareUpstreamImage(
  path: string,
  format: GameAssetImage["format"],
  rawBytes: Buffer,
): Promise<PreparedUpstreamImage | null> {
  if (rawBytes.length === 0 || rawBytes.length > maxImage) return null;
  const rawEntry: GameAssetImage = {
    path,
    format,
    sha256: digest(rawBytes),
    bytes: rawBytes.length,
  };
  try {
    const dims = await validateImage(rawEntry, rawBytes);
    return { entry: rawEntry, bytes: rawBytes, dims };
  } catch {
    // Fall through to metadata-stripping sanitization.
  }

  try {
    const { default: sharp } = await import("sharp");
    const pipeline = sharp(rawBytes, {
      failOn: "error",
      limitInputPixels: 16_777_216,
      sequentialRead: true,
    });
    const meta = await pipeline.metadata();
    if (
      meta.format !== format ||
      !meta.width ||
      !meta.height ||
      meta.width > 8192 ||
      meta.height > 8192 ||
      (meta.pages ?? 1) !== 1
    ) {
      return null;
    }
    const cleanBytes =
      format === "png"
        ? await pipeline.timeout({ seconds: 8 }).png({ compressionLevel: 6 }).toBuffer()
        : format === "webp"
          ? await pipeline.timeout({ seconds: 8 }).webp({ quality: 90 }).toBuffer()
          : await pipeline.timeout({ seconds: 8 }).jpeg({ quality: 92 }).toBuffer();
    if (cleanBytes.length === 0 || cleanBytes.length > maxImage) return null;
    const cleanEntry: GameAssetImage = {
      path,
      format,
      sha256: digest(cleanBytes),
      bytes: cleanBytes.length,
    };
    const dims = await validateImage(cleanEntry, cleanBytes);
    return { entry: cleanEntry, bytes: cleanBytes, dims };
  } catch {
    return null;
  }
}

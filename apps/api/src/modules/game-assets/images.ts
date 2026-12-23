import type { GameAssetImage } from "@xyzw/contracts";
import { check, digest } from "./files.js";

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

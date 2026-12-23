import { execFile } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { promisify } from "node:util";
import { check, digest, maxImage } from "./files.js";

const execFileAsync = promisify(execFile);

export type Ktx2Encoding = "etc1s" | "uastc";
export type Ktx2ToolName = "toktx" | "basisu";

export interface Ktx2EncoderProbe {
  available: boolean;
  tool: Ktx2ToolName | null;
  version: string | null;
}

export interface Ktx2TranscodeResult {
  accepted: boolean;
  reason?: "too_large" | "invalid_header" | "encoder_failed";
  sha256?: string;
  bytes?: number;
  encoding: Ktx2Encoding;
}

const KTX2_MAGIC = Buffer.from("ab4b5458203230bb0d0a1a0a", "hex");

/**
 * Validates the KTX2 binary header, dimensions, and level-0 index bounds
 * against the verified original image dimensions.
 */
export function validateKtx2Header(
  data: Buffer,
  expectedWidth: number,
  expectedHeight: number,
): boolean {
  if (data.length <= 104 || data.length > maxImage) return false;
  if (!data.subarray(0, 12).equals(KTX2_MAGIC)) return false;
  const width = data.readUInt32LE(20);
  const height = data.readUInt32LE(24);
  const levelCount = data.readUInt32LE(40);
  const level0Offset = data.readBigUInt64LE(80);
  const level0Length = data.readBigUInt64LE(88);
  return (
    width === expectedWidth &&
    height === expectedHeight &&
    levelCount > 0 &&
    level0Offset >= 104n &&
    level0Length > 0n &&
    level0Offset + level0Length <= BigInt(data.length)
  );
}

/**
 * Detects an installed cross-platform KTX2 CLI encoder (`toktx` preferred,
 * `basisu` fallback). Uses `execFile` without shell interpolation.
 */
export async function detectKtx2Encoder(): Promise<Ktx2EncoderProbe> {
  for (const tool of ["toktx", "basisu"] as const) {
    try {
      const { stdout, stderr } = await execFileAsync(tool, ["--version"], {
        timeout: 5000,
      });
      const version = (stdout || stderr).trim().split("\n")[0] ?? tool;
      return { available: true, tool, version };
    } catch {
      // Try next encoder
    }
  }
  return { available: false, tool: null, version: null };
}

export function buildKtx2Args(
  tool: Ktx2ToolName,
  inputPath: string,
  outputPath: string,
  encoding: Ktx2Encoding,
): string[] {
  if (tool === "toktx") {
    const base =
      encoding === "uastc"
        ? ["--t2", "--encode", "uastc", "--zcmp", "18"]
        : ["--t2", "--encode", "etc1s", "--clevel", "2", "--qlevel", "128"];
    return [...base, outputPath, inputPath];
  }
  // basisu fallback
  const base =
    encoding === "uastc"
      ? ["-ktx2", "-uastc", "-uastc_level", "2"]
      : ["-ktx2", "-q", "128"];
  return [...base, "-output_file", outputPath, inputPath];
}

export type Ktx2Runner = (
  tool: Ktx2ToolName,
  args: string[],
  timeoutMs: number,
) => Promise<void>;

const defaultRunner: Ktx2Runner = async (tool, args, timeoutMs) => {
  await execFileAsync(tool, args, { timeout: timeoutMs });
};

/**
 * Transcodes a verified source PNG/JPEG/WebP image into KTX2 and enforces:
 * 1) valid KTX2 header matching exact source dimensions,
 * 2) minimum size-savings threshold (`bytes < originalBytes * maxRatio`),
 * otherwise cleans up the output file so the image falls back to its original.
 */
export async function transcodeImageToKtx2(params: {
  tool: Ktx2ToolName;
  inputPath: string;
  outputPath: string;
  expectedWidth: number;
  expectedHeight: number;
  originalBytes: number;
  encoding?: Ktx2Encoding;
  maxSizeRatio?: number;
  timeoutMs?: number;
  runner?: Ktx2Runner;
}): Promise<Ktx2TranscodeResult> {
  const encoding = params.encoding ?? "etc1s";
  const maxRatio = params.maxSizeRatio ?? 0.95;
  const timeoutMs = params.timeoutMs ?? 30_000;
  const runner = params.runner ?? defaultRunner;
  check(params.originalBytes > 0 && params.expectedWidth > 0 && params.expectedHeight > 0);

  const args = buildKtx2Args(
    params.tool,
    params.inputPath,
    params.outputPath,
    encoding,
  );
  try {
    await runner(params.tool, args, timeoutMs);
  } catch {
    rmSync(params.outputPath, { force: true });
    return { accepted: false, reason: "encoder_failed", encoding };
  }

  let data: Buffer;
  try {
    data = readFileSync(params.outputPath);
  } catch {
    rmSync(params.outputPath, { force: true });
    return { accepted: false, reason: "encoder_failed", encoding };
  }

  if (!validateKtx2Header(data, params.expectedWidth, params.expectedHeight)) {
    rmSync(params.outputPath, { force: true });
    return { accepted: false, reason: "invalid_header", encoding };
  }

  if (data.length >= Math.floor(params.originalBytes * maxRatio)) {
    rmSync(params.outputPath, { force: true });
    return { accepted: false, reason: "too_large", encoding };
  }

  return {
    accepted: true,
    sha256: digest(data),
    bytes: data.length,
    encoding,
  };
}

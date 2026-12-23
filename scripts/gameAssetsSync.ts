import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  GameAssetIdSchema,
  GameAssetIndexSchema,
  type GameAssetBundle,
  type GameAssetImage,
  type GameAssetIndex,
} from "@xyzw/contracts";
import { H5_SHARED_ASSET_DEFAULTS } from "@xyzw/shared";
import {
  buildSyncManifest,
  extractCocosImageCandidates,
} from "../apps/api/src/modules/game-assets/cocosConfig.js";
import {
  check,
  digest,
  directory,
  maxBatch,
  maxImage,
  parseJson,
  storageRoot,
} from "../apps/api/src/modules/game-assets/files.js";
import { prepareUpstreamImage } from "../apps/api/src/modules/game-assets/images.js";
import {
  detectKtx2Encoder,
  transcodeImageToKtx2,
  type Ktx2Encoding,
} from "../apps/api/src/modules/game-assets/ktx2Transcode.js";

const MANIFEST_URL =
  "https://xxz-xyzw.hortorgames.com/login/manifest?platform=hortor&version=0.1.0-androidh5";
const REMOTE_BASE = "https://xxz-xyzw-res.hortorgames.com/remote/";
const REQUEST_TIMEOUT_MS = 10_000;

interface SyncOptions {
  root: string;
  sourceId: string;
  releaseId: string;
  bundles: string[];
  mode: "full" | "delta";
  baseReleaseId?: string;
  platform: string;
  build: string;
  manifestVersion: string;
  concurrency: number;
  maxBytes: number;
  resume: boolean;
  ktx2?: Ktx2Encoding;
}

function parseArgs(argv: string[]): SyncOptions {
  const map = new Map<string, string>();
  const flags = new Set<string>();
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]!;
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    if (key === "resume") {
      flags.add(key);
      continue;
    }
    const next = argv[i + 1];
    check(next && !next.startsWith("--"), "invalid");
    map.set(key, next);
    i += 1;
  }

  const root = map.get("root");
  const sourceId = map.get("source");
  const releaseId = map.get("release");
  const bundlesArg = map.get("bundles");
  check(root && sourceId && releaseId && bundlesArg, "invalid");

  const bundles = bundlesArg
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((name) => GameAssetIdSchema.parse(name));
  check(bundles.length > 0 && bundles.length <= 256, "invalid");

  const mode = (map.get("mode") ?? "full") as "full" | "delta";
  check(mode === "full" || mode === "delta", "invalid");
  const baseReleaseId = map.get("base");
  if (mode === "delta") check(baseReleaseId, "invalid");

  const concurrency = Math.max(
    1,
    Math.min(8, Number(map.get("concurrency") ?? "4") || 4),
  );
  const maxBytes = Math.min(
    maxBatch,
    Math.max(1024 * 1024, Number(map.get("max-bytes") ?? String(maxBatch))),
  );
  const ktx2Raw = map.get("ktx2");
  let ktx2: Ktx2Encoding | undefined;
  if (ktx2Raw) {
    check(ktx2Raw === "etc1s" || ktx2Raw === "uastc", "invalid");
    ktx2 = ktx2Raw;
  }

  return {
    root: resolve(root),
    sourceId: GameAssetIdSchema.parse(sourceId),
    releaseId: GameAssetIdSchema.parse(releaseId),
    bundles: [...new Set(bundles)].sort(),
    mode,
    baseReleaseId: baseReleaseId
      ? GameAssetIdSchema.parse(baseReleaseId)
      : undefined,
    platform: GameAssetIdSchema.parse(
      map.get("platform") ?? H5_SHARED_ASSET_DEFAULTS.platform,
    ),
    build: GameAssetIdSchema.parse(
      map.get("build") ?? H5_SHARED_ASSET_DEFAULTS.build,
    ),
    manifestVersion: GameAssetIdSchema.parse(
      map.get("manifest-version") ?? H5_SHARED_ASSET_DEFAULTS.manifestVersion,
    ),
    concurrency,
    maxBytes,
    resume: flags.has("resume"),
    ktx2,
  };
}

async function fetchRemoteBundleVers(): Promise<{
  codeVersion: string;
  bundleVers: Record<string, string>;
}> {
  const res = await fetch(MANIFEST_URL, {
    method: "POST",
    headers: {
      Accept: "application/json,text/plain,*/*",
      "Content-Type": "application/json;charset=UTF-8",
    },
    body: "",
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  check(res.ok, "storage");
  const raw = (await res.json()) as {
    body?: string | { bundleVers?: string | Record<string, unknown> };
  };
  const body =
    typeof raw.body === "string"
      ? (JSON.parse(raw.body) as { bundleVers?: unknown })
      : raw.body;
  const bv =
    typeof body?.bundleVers === "string"
      ? (JSON.parse(body.bundleVers) as Record<string, unknown>)
      : (body?.bundleVers as Record<string, unknown> | undefined);
  check(bv && typeof bv === "object" && !Array.isArray(bv), "invalid");
  check(
    typeof bv.launcher === "string" &&
      typeof bv.game === "string" &&
      typeof bv.codeVersion === "string",
    "invalid",
  );
  const bundleVers: Record<string, string> = {};
  for (const [k, v] of Object.entries(bv)) {
    if (typeof v === "string") bundleVers[k] = v;
  }
  return { codeVersion: bv.codeVersion, bundleVers };
}

async function fetchFixedRemoteBytes(
  relativeUrl: string,
  limitBytes: number,
): Promise<Buffer | null> {
  check(!relativeUrl.includes("..") && !relativeUrl.includes("?"), "invalid");
  const res = await fetch(REMOTE_BASE + relativeUrl, {
    method: "GET",
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (res.status === 404) return null;
  check(res.ok, "storage");
  const buf = Buffer.from(await res.arrayBuffer());
  check(buf.length > 0 && buf.length <= limitBytes, "capacity");
  return buf;
}

function detectFormat(path: string): GameAssetImage["format"] {
  if (path.endsWith(".png")) return "png";
  if (path.endsWith(".webp")) return "webp";
  return "jpeg";
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (true) {
        const idx = cursor;
        cursor += 1;
        if (idx >= items.length) return;
        results[idx] = await worker(items[idx]!);
      }
    }),
  );
  return results;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const root = storageRoot(opts.root, true);
  directory(root, "sources", true, 0o700);
  directory(root, "staging", true, 0o700);

  let encoder: Awaited<ReturnType<typeof detectKtx2Encoder>> | null = null;
  if (opts.ktx2) {
    encoder = await detectKtx2Encoder();
    if (!encoder.available || !encoder.tool) {
      throw new Error(
        "未检测到跨平台 KTX2 转码工具（toktx 或 basisu）。macOS 请执行 `brew install ktx-software`，Linux 请安装 Khronos KTX-Software 后重试。",
      );
    }
  }

  let baseIndex: GameAssetIndex | undefined;
  if (opts.mode === "delta" && opts.baseReleaseId) {
    const basePath = join(root, "releases", `${opts.baseReleaseId}.json`);
    check(existsSync(basePath), "invalid");
    baseIndex = GameAssetIndexSchema.parse(parseJson(readFileSync(basePath)));
  }

  const sourceDir = join(root, "sources", opts.sourceId);
  const progressPath = join(root, "staging", `sync-${opts.sourceId}.state.json`);
  if (!opts.resume && existsSync(sourceDir)) {
    throw new Error(
      `来源目录已存在：${sourceDir}。如需断点续传请附加 --resume，或更换新的 --source 编号。`,
    );
  }
  mkdirSync(join(sourceDir, "files"), { recursive: true, mode: 0o700 });
  if (opts.ktx2) {
    mkdirSync(join(sourceDir, "variants"), { recursive: true, mode: 0o700 });
  }

  const completedBundles = new Map<string, GameAssetBundle>();
  if (opts.resume && existsSync(progressPath)) {
    const saved = JSON.parse(readFileSync(progressPath, "utf8")) as {
      bundles?: GameAssetBundle[];
    };
    for (const b of saved.bundles ?? []) completedBundles.set(b.name, b);
  }

  const remote = await fetchRemoteBundleVers();
  const baseByName = new Map(baseIndex?.bundles.map((b) => [b.name, b]));
  let totalBytes = 0;
  let ktx2Accepted = 0;
  let ktx2Skipped = 0;

  const syncedBundles: GameAssetBundle[] = [];
  for (const bundleName of opts.bundles) {
    const bundleVersion = remote.bundleVers[bundleName];
    if (!bundleVersion) continue;

    const cached = completedBundles.get(bundleName);
    if (cached && cached.version === bundleVersion) {
      syncedBundles.push(cached);
      continue;
    }

    const prevBundle = baseByName.get(bundleName);
    if (prevBundle && prevBundle.version === bundleVersion) {
      syncedBundles.push(prevBundle);
      continue;
    }

    const configBytes = await fetchFixedRemoteBytes(
      `${bundleName}/config.${bundleVersion}.json`,
      8 * 1024 * 1024,
    );
    if (!configBytes) continue;
    const candidates = extractCocosImageCandidates(parseJson(configBytes));

    const downloaded = await mapWithConcurrency(
      candidates,
      opts.concurrency,
      async (cand): Promise<GameAssetImage | null> => {
        for (const relPath of cand.candidatePaths) {
          const outFile = join(sourceDir, "files", bundleName, relPath);
          let bytes: Buffer | null = null;
          if (opts.resume && existsSync(outFile)) {
            bytes = readFileSync(outFile);
          } else {
            bytes = await fetchFixedRemoteBytes(
              `${bundleName}/${relPath}`,
              maxImage,
            );
          }
          if (!bytes) continue;
          const format = detectFormat(relPath);
          const prepared = await prepareUpstreamImage(relPath, format, bytes);
          if (!prepared) break;
          const { entry, bytes: cleanBytes, dims } = prepared;
          totalBytes += cleanBytes.length;
          check(totalBytes <= opts.maxBytes, "capacity");
          mkdirSync(dirname(outFile), { recursive: true, mode: 0o700 });
          writeFileSync(outFile, cleanBytes, { mode: 0o600 });

          if (opts.ktx2 && encoder?.tool) {
            const ktxOut = join(
              sourceDir,
              "variants",
              bundleName,
              `${relPath}.ktx2`,
            );
            mkdirSync(dirname(ktxOut), { recursive: true, mode: 0o700 });
            const res = await transcodeImageToKtx2({
              tool: encoder.tool,
              inputPath: outFile,
              outputPath: ktxOut,
              expectedWidth: dims.width,
              expectedHeight: dims.height,
              originalBytes: cleanBytes.length,
              encoding: opts.ktx2,
            });
            if (res.accepted && res.sha256 && res.bytes) {
              ktx2Accepted += 1;
              entry.variants = [
                {
                  format: "ktx2",
                  encoding: res.encoding,
                  sha256: res.sha256,
                  bytes: res.bytes,
                },
              ];
            } else {
              ktx2Skipped += 1;
            }
          }
          return entry;
        }
        return null;
      },
    );

    const bundle: GameAssetBundle = {
      name: bundleName,
      version: bundleVersion,
      files: downloaded.filter((f): f is GameAssetImage => f !== null),
    };
    syncedBundles.push(bundle);
    completedBundles.set(bundleName, bundle);
    writeFileSync(
      progressPath,
      JSON.stringify({ bundles: [...completedBundles.values()] }),
      { mode: 0o600 },
    );
  }

  const manifest = buildSyncManifest({
    mode: opts.mode,
    releaseId: opts.releaseId,
    platform: opts.platform,
    build: opts.build,
    manifestVersion: opts.manifestVersion,
    bundles: syncedBundles,
    base: baseIndex,
  });
  const encodedManifest = JSON.stringify(manifest, null, 2);
  writeFileSync(join(sourceDir, "manifest.json"), encodedManifest, {
    mode: 0o600,
  });
  rmSync(progressPath, { force: true });

  const manifestSha256 = digest(encodedManifest);
  const expiresAt = new Date(Date.now() + 30 * 86400_000).toISOString();
  console.log(
    JSON.stringify(
      {
        codeVersion: remote.codeVersion,
        sourceId: opts.sourceId,
        releaseId: opts.releaseId,
        mode: opts.mode,
        bundles: syncedBundles.length,
        images: syncedBundles.reduce((n, b) => n + b.files.length, 0),
        bytes: totalBytes,
        ktx2: opts.ktx2
          ? { encoding: opts.ktx2, accepted: ktx2Accepted, skipped: ktx2Skipped }
          : null,
        manifestSha256,
        approvalTemplate: {
          sourceId: opts.sourceId,
          manifestSha256,
          scope: "public",
          reviewer: "reviewer-01",
          expiresAt,
        },
        note: "未自动写入 state/approvals.json；请人工确认素材许可后手工登记，再执行 import → publish → enable。",
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(
    "受控同步未完成：",
    error instanceof Error ? error.message : String(error),
  );
  process.exitCode = 1;
});

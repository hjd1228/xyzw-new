import { posix } from "node:path";
import { z } from "zod";
import {
  GameAssetDigestSchema,
  GameAssetIdSchema,
  GameAssetImageSchema,
  GameAssetPathSchema,
  type GameAssetIndex,
  type GameAssetImage,
} from "@xyzw/contracts";
import {
  check,
  digest,
  maxBatch,
  maxImage,
  parseJson,
  readFile,
} from "./files.js";
import { validateImage } from "./images.js";

const id = GameAssetIdSchema;
const sha = GameAssetDigestSchema;
const format = z.enum(["dds", "ktx2"]);
const local = z
  .string()
  .max(256)
  .regex(/^(?:[\w-]+\/){0,12}[\w-]+\.(?:json|atlas|dds|ktx2)$/);
const blob = z.strictObject({
  path: local,
  sha256: sha,
  bytes: z.int().positive().max(maxImage),
});
const patch = z.strictObject({ format, from: id, to: id });
const binding = z.strictObject({ bundle: id, version: id });
export const offlineSchema = z.strictObject({
  spine: z
    .array(
      binding.extend({
        id,
        skeleton: blob,
        atlas: blob,
        pages: z.array(GameAssetImageSchema).min(1).max(64),
      }),
    )
    .max(128),
  variants: z
    .array(
      binding.extend({
        format,
        file: blob,
        original: GameAssetPathSchema,
        originalSha256: sha,
        recipe: id,
      }),
    )
    .max(256),
  chains: z
    .array(
      z.strictObject({
        format,
        from: id,
        to: id,
        patches: z.array(patch).min(1).max(256),
      }),
    )
    .max(2),
});
type Offline = z.infer<typeof offlineSchema>;
type Chain = Offline["chains"][number];

// Filenames and short hashes are never a basis for choosing a patch.
// Each format must cover exactly one unambiguous path from base to target.
export function patchOrder(chain: Chain) {
  const next = new Map<string, string>();
  const prev = new Set<string>();
  for (const p of chain.patches) {
    check(
      p.format === chain.format &&
        !next.has(p.from) &&
        !prev.has(p.to) &&
        p.from !== p.to &&
        p.from !== "unknown" &&
        p.to !== "unknown",
    );
    next.set(p.from, p.to);
    prev.add(p.to);
  }
  const order = [chain.from];
  while (order.at(-1) !== chain.to) {
    const at = order.at(-1)!;
    const to = next.get(at);
    check(to);
    next.delete(at);
    order.push(to);
  }
  check(next.size === 0 && !prev.has(chain.from));
  return order;
}

const skeleton = z.strictObject({
  sample: z.literal("xyzw-spine-placeholder"),
  group: id,
  version: id,
  atlas: z.string().regex(/^[\w-]+\.atlas$/),
});
// Offline fixtures use a deliberately small, documented atlas subset.
// This is not a general Spine parser or a claim of engine compatibility.
export async function checkOffline(
  root: string,
  source: string,
  index: GameAssetIndex,
  offline: Offline,
  checkpoint: () => void = () => {},
  originalPath: (bundle: string, file: GameAssetImage) => string = (
    bundle,
    file,
  ) => "sources/" + source + "/files/" + bundle + "/" + file.path,
) {
  const bundles = new Map(index.bundles.map((b) => [b.name, b]));
  const groups = new Set<string>();
  const variants = new Set<string>();
  const checked = new Set<string>();
  let total = index.bundles.reduce(
    (sum, b) => sum + b.files.reduce((n, f) => n + f.bytes, 0),
    0,
  );
  function load(file: z.infer<typeof blob>) {
    checkpoint();
    check(!checked.has(file.path));
    checked.add(file.path);
    total += file.bytes;
    check(total <= maxBatch, "capacity");
    const bytes = readFile(
      root,
      "sources/" + source + "/offline/" + file.path,
      file.bytes,
    );
    check(
      bytes.length === file.bytes && digest(bytes) === file.sha256,
      "integrity",
    );
    return bytes;
  }
  const formats = new Set<string>();
  for (const chain of offline.chains) {
    check(!formats.has(chain.format));
    formats.add(chain.format);
    patchOrder(chain);
  }
  for (const group of offline.spine) {
    check(
      bundles.get(group.bundle)?.version === group.version &&
        !groups.has(group.id),
    );
    groups.add(group.id);
    check(
      group.skeleton.path.endsWith(".json") &&
        group.atlas.path.endsWith(".atlas") &&
        group.skeleton.bytes <= 65536 &&
        group.atlas.bytes <= 65536,
    );
    const skel = skeleton.parse(parseJson(load(group.skeleton)));
    check(
      skel.group === group.id &&
        skel.version === group.version &&
        posix.join(posix.dirname(group.skeleton.path), skel.atlas) ===
          group.atlas.path,
    );
    const atlas = new TextDecoder("utf-8", { fatal: true }).decode(
      load(group.atlas),
    );
    const records = atlas
      .trim()
      .replaceAll("\r\n", "\n")
      .split(/\n{2,}/);
    const pages = new Map(group.pages.map((p) => [p.path, p]));
    check(records.length === pages.size && pages.size === group.pages.length);
    for (const record of records) {
      const match = /^([^\n]+)\nsize:\s*(\d{1,5}),\s*(\d{1,5})$/.exec(record);
      check(match);
      const page = GameAssetPathSchema.parse(match[1]);
      const key = posix.join(posix.dirname(group.atlas.path), page);
      const image = pages.get(key);
      check(image);
      const dimensions = await validateImage(image, load(image));
      check(
        dimensions.width === Number(match[2]) &&
          dimensions.height === Number(match[3]),
      );
      pages.delete(key);
    }
    check(!pages.size);
  }
  for (const variant of offline.variants) {
    const bundle = bundles.get(variant.bundle);
    const key = [variant.bundle, variant.original, variant.format].join("/");
    check(bundle?.version === variant.version && !variants.has(key));
    variants.add(key);
    const original = bundle.files.find((f) => f.path === variant.original);
    check(
      original &&
        original.sha256 === variant.originalSha256 &&
        variant.file.path.endsWith("." + variant.format),
    );
    // Header checks are solely a local inventory aid. No variant becomes
    // a public object, including on devices that support the format.
    const data = load(variant.file);
    const { width, height } = await validateImage(
      original,
      readFile(root, originalPath(variant.bundle, original), original.bytes),
    );
    if (variant.format === "dds") {
      check(
        data.length > 128 &&
          data.toString("latin1", 0, 4) === "DDS " &&
          data.readUInt32LE(4) === 124 &&
          data.readUInt32LE(76) === 32 &&
          data.readUInt32LE(12) === height &&
          data.readUInt32LE(16) === width,
      );
    } else {
      check(
        data.length > 104 &&
          data
            .subarray(0, 12)
            .equals(Buffer.from("ab4b5458203230bb0d0a1a0a", "hex")) &&
          data.readUInt32LE(20) === width &&
          data.readUInt32LE(24) === height &&
          data.readUInt32LE(40) > 0 &&
          data.readBigUInt64LE(80) >= 104n &&
          data.readBigUInt64LE(88) > 0n &&
          data.readBigUInt64LE(80) + data.readBigUInt64LE(88) <=
            BigInt(data.length),
      );
    }
  }
  return { groups: groups.size, variants: variants.size, chains: formats.size };
}

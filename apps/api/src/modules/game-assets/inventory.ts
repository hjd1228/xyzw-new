import { readdirSync } from "node:fs";
import { z } from "zod";
import { GameAssetIdSchema } from "@xyzw/contracts";
import { check, directory, parseJson, readFile, storageRoot } from "./files.js";

const short = z.string().regex(/^[a-f0-9]{5}$/);
const textureId = z
  .string()
  .regex(/^(?:[a-f0-9]{9}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/i);
const header = z.strictObject({
  apiVersion: GameAssetIdSchema,
  codeVersion: GameAssetIdSchema,
  savedAt: z.iso.datetime(),
  bundleVers: z.record(GameAssetIdSchema, short),
});
const bundle = z.strictObject({
  cfgHash: short,
  complete: z.boolean(),
  textures: z.record(textureId, short),
  exts: z.record(textureId, z.string().regex(/^[a-z0-9]{1,8}$/)),
  failed: z.array(z.unknown()),
  gone: z.record(z.string(), z.unknown()),
  updatedAt: z.iso.datetime(),
});

export function inventorySnapshot(input: string) {
  const root = storageRoot(input);
  let bytes = 0;
  const read = (name: string) => {
    const data = readFile(root, name, 4 * 1024 * 1024);
    bytes += data.length;
    check(bytes <= 64 * 1024 * 1024, "capacity");
    return parseJson(data);
  };
  const versions = header.parse(read("versions.json"));
  const names = Object.keys(versions.bundleVers).sort();
  check(names.length > 0 && names.length <= 4096);
  const disk = readdirSync(directory(root, "bundles"))
    .filter((f) => f !== ".DS_Store")
    .sort();
  check(
    JSON.stringify(names.map((name) => name + ".json").sort()) ===
      JSON.stringify(disk),
  );
  const refs = new Map<string, string>();
  const review = new Set<string>();
  const ids = new Set<string>(),
    formats = new Set<string>();
  const hashes = new Map<string, Set<string>>();
  let empty = 0,
    nineDigit = 0,
    failed = 0,
    gone = 0,
    incomplete = 0;
  for (const name of names) {
    const item = bundle.parse(read("bundles/" + name + ".json"));
    check(versions.bundleVers[name] === item.cfgHash);
    const keys = Object.keys(item.textures);
    check(keys.length === Object.keys(item.exts).length);
    if (!keys.length) empty++;
    if (!item.complete) incomplete++;
    if (!item.complete || item.failed.length || Object.keys(item.gone).length)
      review.add(name);
    failed += item.failed.length;
    gone += Object.keys(item.gone).length;
    for (const id of keys) {
      const ext = item.exts[id],
        hash = item.textures[id]!;
      check(ext && refs.size < 200000);
      formats.add(ext);
      if (id.length === 9) nineDigit++;
      ids.add(id);
      refs.set(name + "/" + id, hash + "." + ext);
      const matches = hashes.get(hash) ?? new Set<string>();
      matches.add(id);
      hashes.set(hash, matches);
    }
  }
  const summary = {
    apiVersion: versions.apiVersion,
    codeVersion: versions.codeVersion,
    launcher: Object.hasOwn(versions.bundleVers, "launcher"),
    bundles: names.length,
    configurations: new Set(Object.values(versions.bundleVers)).size,
    references: refs.size,
    uniqueIds: ids.size,
    nineDigit,
    empty,
    failed,
    gone,
    incomplete,
    hashes: hashes.size,
    maxIdsPerHash: [...hashes.values()].reduce(
      (max, v) => Math.max(max, v.size),
      0,
    ),
    formats: [...formats].sort(),
    bytes,
    publishable: false as const,
  };
  return { summary, refs, bundles: versions.bundleVers, review };
}
export function inventoryDiff(
  previous: ReturnType<typeof inventorySnapshot>,
  current: ReturnType<typeof inventorySnapshot>,
) {
  let added = 0,
    changed = 0,
    absent = 0;
  for (const [key, value] of current.refs) {
    if (!previous.refs.has(key)) added++;
    else if (previous.refs.get(key) !== value) changed++;
  }
  for (const key of previous.refs.keys()) if (!current.refs.has(key)) absent++;
  const changedBundles = Object.entries(current.bundles).filter(
    ([name, version]) => previous.bundles[name] !== version,
  ).length;
  return {
    added,
    changed,
    absent,
    changedBundles,
    automaticDeletions: 0,
    publishable: false,
  };
}

type Snapshot = ReturnType<typeof inventorySnapshot>;
const versionMap = z.strictObject({
  codeVersion: GameAssetIdSchema,
  bundleVers: z.record(GameAssetIdSchema, short),
});
// A launcher manifest has no per-texture evidence. Compare only exact names
// and revisions, never infer that "main" and "launcher" are aliases.
export function inspectManifest(previous: Snapshot, raw: unknown) {
  const next = versionMap.parse(raw),
    names = Object.keys(next.bundleVers);
  check(names.length > 0 && names.length <= 4096);
  const changed = names
    .filter(
      (n) =>
        Object.hasOwn(previous.bundles, n) &&
        previous.bundles[n] !== next.bundleVers[n],
    )
    .sort();
  const added = names.filter((n) => !Object.hasOwn(previous.bundles, n)).sort();
  const absent = Object.keys(previous.bundles)
    .filter((n) => !Object.hasOwn(next.bundleVers, n))
    .sort();
  const changedNames = new Set([...changed, ...absent]);
  let affectedReferences = 0;
  for (const k of previous.refs.keys())
    if (changedNames.has(k.slice(0, k.indexOf("/")))) affectedReferences++;
  return {
    previous: previous.summary.codeVersion,
    current: next.codeVersion,
    exactNameAndHash: names.length - added.length - changed.length,
    added,
    absent,
    changed,
    affectedReferences,
    launcher: Object.hasOwn(next.bundleVers, "launcher"),
    automaticDeletions: 0,
    publishable: false,
  };
}
// Keep opaque failed/gone details private. An absent reference is only a
// review candidate. It never promotes, erases or resumes a stored object.
export function inventoryReview(previous: Snapshot, current: Snapshot) {
  const affected = new Set([...previous.review, ...current.review]);
  const remainingIds = new Set(
    [...current.refs.keys()].map((k) => k.slice(k.indexOf("/") + 1)),
  );
  let sharedElsewhere = 0,
    unreferenced = 0;
  const removedBundles = Object.keys(previous.bundles)
    .filter((n) => !Object.hasOwn(current.bundles, n))
    .sort();
  for (const [key, value] of previous.refs) {
    if (!current.refs.has(key)) {
      if (remainingIds.has(key.slice(key.indexOf("/") + 1))) sharedElsewhere++;
      else unreferenced++;
    }
    if (current.refs.get(key) !== value)
      affected.add(key.slice(0, key.indexOf("/")));
  }
  for (const name of Object.keys(current.bundles))
    if (current.bundles[name] !== previous.bundles[name]) affected.add(name);
  for (const key of current.refs.keys())
    if (!previous.refs.has(key)) affected.add(key.slice(0, key.indexOf("/")));
  for (const name of removedBundles) affected.add(name);
  return {
    removedBundles,
    sharedElsewhere,
    unreferenced,
    requireInspection: [...affected].sort(),
    previouslyBlocked: previous.review.size,
    blockedNow: current.review.size,
    automaticDeletions: 0,
    publishable: false,
  };
}

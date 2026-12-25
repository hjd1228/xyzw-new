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
  // The shape of failed/gone is not a public contract. Retain counts only,
  // never names or payloads from those opaque fields.
  const review = new Map<
    string,
    { incomplete: boolean; failed: number; gone: number }
  >();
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
    const removed = Object.keys(item.gone).length;
    if (!item.complete || item.failed.length || removed)
      review.set(name, {
        incomplete: !item.complete,
        failed: item.failed.length,
        gone: removed,
      });
    failed += item.failed.length;
    gone += removed;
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
    savedAt: versions.savedAt,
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
    collidingShortHashes: [...hashes.values()].filter((group) => group.size > 1)
      .length,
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
  const flagged = [
    ...new Set([...previous.review.keys(), ...current.review.keys()]),
  ].sort();
  const affected = new Set(flagged);
  const sameConfigChanges = new Set<string>();
  const remainingIds = new Set<string>(),
    remainingRevisions = new Set<string>();
  for (const [key, revision] of current.refs) {
    const id = key.slice(key.indexOf("/") + 1);
    remainingIds.add(id);
    remainingRevisions.add(id + "/" + revision);
  }
  let sharedElsewhere = 0,
    sameIdOtherRevision = 0,
    unreferenced = 0;
  function markReference(key: string) {
    const name = key.slice(0, key.indexOf("/"));
    affected.add(name);
    if (
      Object.hasOwn(previous.bundles, name) &&
      previous.bundles[name] === current.bundles[name]
    )
      sameConfigChanges.add(name);
  }
  const removedBundles = Object.keys(previous.bundles)
    .filter((n) => !Object.hasOwn(current.bundles, n))
    .sort();
  for (const [key, value] of previous.refs) {
    if (!current.refs.has(key)) {
      const id = key.slice(key.indexOf("/") + 1);
      if (remainingRevisions.has(id + "/" + value)) sharedElsewhere++;
      else if (remainingIds.has(id)) sameIdOtherRevision++;
      else unreferenced++;
    }
    if (current.refs.get(key) !== value) markReference(key);
  }
  for (const name of Object.keys(current.bundles))
    if (current.bundles[name] !== previous.bundles[name]) affected.add(name);
  for (const key of current.refs.keys())
    if (!previous.refs.has(key)) markReference(key);
  for (const name of removedBundles) affected.add(name);
  const diffMs =
    Date.parse(current.summary.savedAt) - Date.parse(previous.summary.savedAt);
  return {
    evidence: {
      captureOrder:
        diffMs > 0 ? "forward" : diffMs < 0 ? "reversed" : "same_time",
      sameApi: previous.summary.apiVersion === current.summary.apiVersion,
      sameCode: previous.summary.codeVersion === current.summary.codeVersion,
      hasFailed: previous.summary.failed + current.summary.failed > 0,
      hasGone: previous.summary.gone + current.summary.gone > 0,
      // Ordering is not proof that the two inputs are successive releases.
      adjacencyVerified: false as const,
    },
    flags: flagged.map((name) => ({
      name,
      previous: previous.review.get(name) ?? null,
      current: current.review.get(name) ?? null,
    })),
    sameConfigChanges: [...sameConfigChanges].sort(),
    removedBundles,
    sharedElsewhere,
    sameIdOtherRevision,
    unreferenced,
    requireInspection: [...affected].sort(),
    previouslyBlocked: previous.review.size,
    blockedNow: current.review.size,
    automaticDeletions: 0,
    publishable: false,
  };
}

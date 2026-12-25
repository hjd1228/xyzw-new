import { lstatSync, renameSync } from "node:fs";
import { join } from "node:path";
import { setImmediate as yieldTurn } from "node:timers/promises";
import type {
  GameAssetImage,
  GameAssetIndex,
  GameAssetJob,
  GameAssetVariant,
} from "@xyzw/contracts";
import type { AssetCatalog, Release } from "./catalog.js";
import {
  check,
  digest,
  directory,
  filePath,
  freeBytes,
  readFile,
  syncParent,
  writeNew,
} from "./files.js";
import { validateImage } from "./images.js";
import { validateKtx2Header } from "./ktx2Transcode.js";
import { approvedManifest, buildIndex } from "./manifest.js";

const objectName = (
  file: Pick<GameAssetImage | GameAssetVariant, "sha256" | "format">,
) => file.sha256 + "." + file.format;
const objectPath = (name: string) => "objects/" + name.slice(0, 2) + "/" + name;
const indexPath = (id: string) => "releases/" + id + ".json";

export async function runVerifyOrRepair(ctx: {
  root: string;
  catalog: AssetCatalog;
  reserve: number;
  job: GameAssetJob;
  stage: string;
  validRelease: (id: string) => Release;
  readIndex: (row: Release) => GameAssetIndex;
  intact: (name: string, bytes: number, force?: boolean) => boolean;
  onRepairedObject: (name: string) => void;
  onRestoredIndex: () => void;
}): Promise<GameAssetJob> {
  const { root, catalog, reserve, job, stage } = ctx;
  const row = ctx.validRelease(job.target);
  let index: GameAssetIndex;
  let restoreIndex = false;
  try {
    index = ctx.readIndex(row);
  } catch (error) {
    if (job.operation !== "repair") throw error;
    const { record, manifest } = approvedManifest(root, row.source);
    check(record.manifestSha256 === row.approval, "unapproved");
    const base =
      manifest.mode === "delta"
        ? ctx.readIndex(ctx.validRelease(manifest.baseReleaseId))
        : undefined;
    index = buildIndex(manifest, base);
    const encoded = JSON.stringify(index);
    check(digest(encoded) === row.indexHash, "integrity");
    check(freeBytes(root) >= reserve + Buffer.byteLength(encoded), "capacity");
    writeNew(join(stage, "index.json"), encoded, 0o400);
    restoreIndex = true;
  }

  const images = new Map<string, GameAssetImage>();
  const variants = new Map<
    string,
    { variant: GameAssetVariant; originals: Set<string> }
  >();
  const needsDimensions = new Set<string>();
  for (const bundle of index.bundles) {
    for (const image of bundle.files) {
      const name = objectName(image);
      const previous = images.get(name);
      check(!previous || previous.bytes === image.bytes, "integrity");
      images.set(name, image);
      for (const variant of image.variants ?? []) {
        const key = objectName(variant);
        const entry = variants.get(key) ?? {
          variant,
          originals: new Set<string>(),
        };
        check(
          entry.variant.bytes === variant.bytes &&
            entry.variant.encoding === variant.encoding,
          "integrity",
        );
        entry.originals.add(name);
        variants.set(key, entry);
        needsDimensions.add(name);
      }
    }
  }

  const refs = catalog.references(job.target);
  check(refs.length === images.size + variants.size, "integrity");
  job.total = refs.length;
  catalog.checkpoint(job, true);
  const repairs: string[] = [];
  const dimensions = new Map<string, { width: number; height: number }>();
  // SQL row order is not a dependency order. Verify or stage originals first,
  // then check every relationship using the dimensions of the accepted bytes.
  refs.sort(
    (a, b) => Number(variants.has(a.name)) - Number(variants.has(b.name)),
  );
  for (const ref of refs) {
    await yieldTurn();
    catalog.checkpoint(job);
    const image = images.get(ref.name);
    const texture = variants.get(ref.name);
    check((image?.bytes ?? texture?.variant.bytes) === ref.bytes, "integrity");
    const intact = ctx.intact(ref.name, ref.bytes, true);
    if (!intact) {
      check(job.operation === "repair", "integrity");
      check(freeBytes(root) >= reserve + ref.bytes, "capacity");
    }
    if (!intact || texture || needsDimensions.has(ref.name)) {
      const bytes = readFile(
        root,
        intact ? objectPath(ref.name) : ref.origin,
        ref.bytes,
      );
      if (image) {
        dimensions.set(ref.name, await validateImage(image, bytes));
      } else {
        check(
          texture &&
            bytes.length === texture.variant.bytes &&
            digest(bytes) === texture.variant.sha256,
          "integrity",
        );
        for (const name of texture.originals) {
          const dims = dimensions.get(name);
          check(
            dims && validateKtx2Header(bytes, dims.width, dims.height),
            "integrity",
          );
        }
      }
      if (!intact) {
        writeNew(join(stage, ref.name), bytes);
        repairs.push(ref.name);
      }
    }
    job.completed++;
  }

  return catalog.atomic(() => {
    catalog.checkpoint(job, true);
    ctx.validRelease(row.id);
    for (const name of repairs) {
      directory(root, "objects/" + name.slice(0, 2), true, 0o750);
      const destination = filePath(root, objectPath(name));
      const stat = lstatSync(destination, { throwIfNoEntry: false });
      check(!stat || (stat.isFile() && stat.nlink === 1));
      renameSync(join(stage, name), destination);
      syncParent(destination);
      ctx.onRepairedObject(name);
    }
    if (restoreIndex) {
      const path = filePath(root, indexPath(row.id));
      const stat = lstatSync(path, { throwIfNoEntry: false });
      check(!stat || (stat.isFile() && stat.nlink === 1));
      renameSync(join(stage, "index.json"), path);
      syncParent(path);
      ctx.onRestoredIndex();
    }
    return catalog.finish(job, null);
  });
}

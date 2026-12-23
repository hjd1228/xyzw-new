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

  const objects = new Map<
    string,
    | { kind: "image"; file: GameAssetImage }
    | { kind: "variant"; file: GameAssetImage; variant: GameAssetVariant }
  >();
  for (const b of index.bundles) {
    for (const f of b.files) {
      objects.set(objectName(f), { kind: "image", file: f });
      for (const variant of f.variants ?? []) {
        objects.set(objectName(variant), {
          kind: "variant",
          file: f,
          variant,
        });
      }
    }
  }

  const refs = catalog.references(job.target);
  check(refs.length === objects.size, "integrity");
  job.total = refs.length;
  catalog.checkpoint(job, true);
  const repairs: string[] = [];

  for (const ref of refs) {
    await yieldTurn();
    catalog.checkpoint(job);
    const spec = objects.get(ref.name);
    const expectedBytes =
      spec?.kind === "image"
        ? spec.file.bytes
        : spec?.kind === "variant"
          ? spec.variant.bytes
          : -1;
    check(spec && expectedBytes === ref.bytes, "integrity");
    if (!ctx.intact(ref.name, ref.bytes, true)) {
      check(job.operation === "repair", "integrity");
      check(freeBytes(root) >= reserve + ref.bytes, "capacity");
      const bytes = readFile(root, ref.origin, ref.bytes);
      if (spec.kind === "image") {
        await validateImage(spec.file, bytes);
      } else {
        const origName = objectName(spec.file);
        const origBytes = readFile(root, objectPath(origName), spec.file.bytes);
        const dims = await validateImage(spec.file, origBytes);
        check(
          bytes.length === spec.variant.bytes &&
            digest(bytes) === spec.variant.sha256 &&
            validateKtx2Header(bytes, dims.width, dims.height),
          "integrity",
        );
      }
      writeNew(join(stage, ref.name), bytes);
      repairs.push(ref.name);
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

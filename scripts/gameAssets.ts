import { mkdirSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { GameAssetIdSchema } from "@xyzw/contracts";
import {
  AssetFailure,
  check,
  maxManifest,
  readJson,
  storageRoot,
} from "../apps/api/src/modules/game-assets/files.js";
import {
  inventoryDiff,
  inventoryReview,
  inspectManifest,
  inventorySnapshot,
} from "../apps/api/src/modules/game-assets/inventory.js";
import {
  buildIndex,
  indexHash,
  manifestSchema,
} from "../apps/api/src/modules/game-assets/manifest.js";
import { GameAssetStore } from "../apps/api/src/modules/game-assets/store.js";
import { sampleSources } from "../apps/api/src/test/gameAssets.js";

async function main(args: string[]) {
  const [command, directory, input, revision] = args;
  check(directory && command && args.length <= 4);
  const root = resolve(directory);
  if (command === "manifest-diff") {
    check(input && !revision);
    const path = resolve(input);
    return inspectManifest(
      inventorySnapshot(root),
      readJson(storageRoot(dirname(path)), basename(path), 512 * 1024),
    );
  }
  if (command === "inventory") {
    check(!revision);
    const first = inventorySnapshot(root);
    if (!input) return first.summary;
    const second = inventorySnapshot(resolve(input));
    return {
      previous: first.summary,
      current: second.summary,
      diff: inventoryDiff(first, second),
      review: inventoryReview(first, second),
    };
  }
  if (command === "sample") {
    check(!input);
    mkdirSync(root, { mode: 0o710 }); // Never grant approval inside an existing store.
    const { a, b } = sampleSources(root);
    return [a, b].map((index) => ({
      releaseId: index.releaseId,
      sha256: indexHash(index),
      bundles: index.bundles,
    }));
  }
  if (command === "index-hash") {
    check(!input);
    const manifest = manifestSchema.parse(
      readJson(storageRoot(root), "manifest.json", maxManifest),
    );
    check(manifest.mode === "full");
    return { sha256: indexHash(buildIndex(manifest)) };
  }
  check(
    [
      "status",
      "import",
      "verify",
      "repair",
      "publish",
      "rollback",
      "enable",
      "disable",
      "enable-ktx2",
      "disable-ktx2",
      "revoke",
    ].includes(command),
  );
  const store = new GameAssetStore(storageRoot(root));
  try {
    if (command === "status") {
      check(!input);
      return store.state();
    }
    if (command === "import" || command === "verify" || command === "repair") {
      check(!revision);
      const job = store.start(command, GameAssetIdSchema.parse(input));
      const result = await store.wait(job.jobId);
      if (result.state !== "completed") process.exitCode = 1;
      return result;
    }
    const targeted = command === "publish" || command === "revoke";
    const rev = targeted ? revision : input;
    check(
      rev &&
        /^\d+$/.test(rev) &&
        Number.isSafeInteger(Number(rev)) &&
        (targeted || !revision),
    );
    if (targeted)
      return store.change(Number(rev), {
        op: command,
        releaseId: GameAssetIdSchema.parse(input),
      });
    if (command === "rollback")
      return store.change(Number(rev), { op: "rollback" });
    if (command === "enable-ktx2" || command === "disable-ktx2") {
      return store.change(Number(rev), {
        op: "mapping",
        variantsEnabled: command === "enable-ktx2",
      });
    }
    return store.change(Number(rev), {
      op: "mapping",
      enabled: command === "enable",
    });
  } finally {
    await store.close();
  }
}
try {
  console.log(JSON.stringify(await main(process.argv.slice(2)), null, 2));
} catch (error) {
  console.error(
    "操作未完成，原因 " +
      (error instanceof AssetFailure
        ? error.reason
        : "invalid-input-or-storage"),
  );
  process.exitCode = 1;
}

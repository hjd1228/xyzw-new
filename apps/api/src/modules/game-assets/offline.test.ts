import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  mkdtempSync,
  realpathSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  descriptor,
  png,
  put,
  sampleImage,
  sampleSources,
} from "../../test/gameAssets.js";
import { digest } from "./files.js";
import {
  inventoryDiff,
  inventorySnapshot,
  inventoryReview,
  inspectManifest,
} from "./inventory.js";
import { manifestSchema } from "./manifest.js";
import { checkOffline, offlineSchema, patchOrder } from "./offline.js";
import { GameAssetStore } from "./store.js";

function temp(t: TestContext) {
  const path = mkdtempSync(join(tmpdir(), "xyzw-assets-offline-"));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return realpathSync(path);
}
const id = (i: number) =>
  "00000000-0000-0000-0000-" + String(i).padStart(12, "0");
function state(root: string, changed = false) {
  const savedAt = new Date().toISOString();
  const names = ["IntroA", "IntroB", "IntroC", "icons", "empty"];
  const bundleVers = Object.fromEntries(names.map((name) => [name, "1f680"]));
  put(
    root,
    "versions.json",
    JSON.stringify({
      apiVersion: "0.1.0",
      codeVersion: changed ? "2.0" : "1.0",
      savedAt,
      bundleVers,
    }),
  );
  for (const name of names) {
    const keys =
      name === "icons"
        ? [
            ...Array.from({ length: 169 }, (_, i) => id(i)),
            "fff999abc",
            "000001abc",
            "0a100001f",
          ]
        : name === "empty" || (changed && name === "IntroA")
          ? []
          : [id(8888)];
    put(
      root,
      "bundles/" + name + ".json",
      JSON.stringify({
        cfgHash: "1f680",
        complete: !changed || name !== "icons",
        textures: Object.fromEntries(
          keys.map((key) => [key, name === "icons" ? "f0362" : "414a2"]),
        ),
        exts: Object.fromEntries(keys.map((key) => [key, "png"])),
        failed: changed && name === "icons" ? [{ opaque: true }] : [],
        gone: changed && name === "IntroA" ? { unverified: "opaque" } : {},
        updatedAt: savedAt,
      }),
    );
  }
}
test("inventory preserves collisions, 9-digit IDs, empty bundles and opaque failure/removal evidence without publishing", (t) => {
  const a = temp(t),
    b = temp(t);
  state(a);
  state(b, true);
  const first = inventorySnapshot(a),
    second = inventorySnapshot(b);
  assert.equal(first.summary.configurations, 1);
  assert.equal(first.summary.bundles, 5);
  assert.equal(first.summary.empty, 1);
  assert.equal(first.summary.references, 175);
  assert.equal(first.summary.maxIdsPerHash, 172);
  assert.equal(first.summary.nineDigit, 3);
  assert.equal(first.summary.launcher, false);
  assert.equal(first.summary.publishable, false);
  assert.equal(second.summary.failed, 1);
  assert.equal(second.summary.gone, 1);
  assert.equal(second.summary.incomplete, 1);
  assert.equal(second.refs.get("IntroB/" + id(8888)), "414a2.png");
  assert.equal(second.refs.get("IntroC/" + id(8888)), "414a2.png");
  assert.deepEqual(inventoryDiff(first, second), {
    added: 0,
    changed: 0,
    absent: 1,
    changedBundles: 0,
    automaticDeletions: 0,
    publishable: false,
  });
  put(a, "bundles/extra.json", "{}");
  assert.throws(() => inventorySnapshot(a));
  rmSync(join(a, "bundles/extra.json"));
  const original = readFileSync(join(a, "bundles/empty.json"), "utf8");
  put(a, "bundles/empty.json", original.replace("1f680", "00000"));
  assert.throws(() => inventorySnapshot(a));
  put(
    a,
    "bundles/empty.json",
    original.replace('{"cfgHash"', '{"cfgHash":"1f680","cfgHash"'),
  );
  assert.throws(() => inventorySnapshot(a));
});

test("same-format patch order is independent of input order and rejects gaps, ambiguous paths and cycles", () => {
  const labels = [
    "2.48.2",
    "2.51.5",
    "2.52.1",
    "2.53.2",
    "2.54.2",
    "2.55.2",
    "2.56.2",
    "2.58.1",
  ];
  const patches = labels
    .slice(1)
    .map((to, i) => ({ format: "ktx2" as const, from: labels[i]!, to }));
  const chain = {
    format: "ktx2" as const,
    from: labels[0]!,
    to: labels.at(-1)!,
    patches,
  };
  let permutations = 0;
  function visit(left: typeof patches, done: typeof patches) {
    if (!left.length) {
      assert.deepEqual(patchOrder({ ...chain, patches: done }), labels);
      permutations++;
      return;
    }
    for (const [i, p] of left.entries())
      visit(
        left.filter((_, j) => i !== j),
        [...done, p],
      );
  }
  visit(patches, []);
  assert.equal(permutations, 5040);
  assert.deepEqual(
    patchOrder({
      ...chain,
      format: "dds",
      patches: patches.map((p) => ({ ...p, format: "dds" })),
    }),
    labels,
  );
  for (const invalid of [
    patches.slice(1),
    [...patches, { format: "ktx2" as const, from: "2.58.1", to: "2.48.2" }],
    [...patches, { ...patches[0]!, to: "2.56.2" }],
    [...patches, { ...patches[0]!, from: "unknown" }],
    [...patches, { ...patches[0]!, from: "elsewhere", to: "other" }],
  ])
    assert.throws(() => patchOrder({ ...chain, patches: invalid }));
  assert.throws(() => patchOrder({ ...chain, format: "dds" }));
});
test("Spine dependency errors stop the whole candidate before any page or image is published", async (t) => {
  const root = temp(t),
    sample = sampleSources(root);
  const source = "sources/sample-a/";
  const manifest = manifestSchema.parse(
    JSON.parse(readFileSync(join(root, source, "manifest.json"), "utf8")),
  );
  const initial = manifest.offline!;
  const store = new GameAssetStore(root);
  t.after(() => store.close());
  const approve = () => {
    const encoded = JSON.stringify(manifest);
    put(root, source + "manifest.json", encoded);
    sample.approvals[0]!.manifestSha256 = digest(encoded);
    put(root, "state/approvals.json", JSON.stringify(sample.approvals));
  };
  for (const contents of [
    "missing.png\nsize: 16, 16",
    "page.png\nsize: 15, 16",
    "../page.png\nsize: 16, 16",
    "https://example.org/page.png\nsize: 16, 16",
    "page.png\nsize: 16, 16\n\nextra.png\nsize: 1, 1",
  ]) {
    const atlas = Buffer.from(contents);
    initial.spine[0]!.atlas = descriptor("demo/demo.atlas", atlas);
    put(root, source + "offline/demo/demo.atlas", atlas);
    approve();
    assert.equal(
      (await store.wait(store.start("import", "sample-a").jobId)).state,
      "failed",
    );
    assert.equal(store.state().objects, 0);
    assert.equal(store.state().current, null);
    assert.equal(store.state().releases.length, 0);
    assert.deepEqual(readdirSync(join(root, "staging")), []);
  }
  initial.spine[0]!.version = "v2";
  await assert.rejects(checkOffline(root, "sample-a", sample.a, initial));
  initial.spine[0]!.version = "v1";
  const atlas = Buffer.from("page.png\nsize: 16, 16");
  initial.spine[0]!.atlas = descriptor("demo/demo.atlas", atlas);
  put(root, source + "offline/demo/demo.atlas", atlas);
  initial.spine[0]!.pages = [png("demo/page.png", sampleImage(5, 16))];
  await assert.rejects(checkOffline(root, "sample-a", sample.a, initial));
});

test("verified original is required for each format, offline variants never appear in published indexes", async (t) => {
  const root = temp(t),
    { a, approvals } = sampleSources(root);
  const original = a.bundles[0]!.files[0]!;
  const bytes = Buffer.alloc(108);
  Buffer.from("ab4b5458203230bb0d0a1a0a", "hex").copy(bytes);
  bytes.writeUInt32LE(64, 20);
  bytes.writeUInt32LE(64, 24);
  bytes.writeUInt32LE(1, 40);
  bytes.writeBigUInt64LE(104n, 80);
  bytes.writeBigUInt64LE(4n, 88);
  put(root, "sources/sample-a/offline/common.ktx2", bytes);
  const variant = {
    bundle: "images",
    version: "v1",
    format: "ktx2",
    file: descriptor("common.ktx2", bytes),
    recipe: "synthetic",
    original: original.path,
    originalSha256: original.sha256,
  };
  const input = offlineSchema.parse({
    spine: [],
    chains: [],
    variants: [variant],
  });
  assert.deepEqual(await checkOffline(root, "sample-a", a, input), {
    groups: 0,
    variants: 1,
    chains: 0,
  });
  const manifest = manifestSchema.parse(
    JSON.parse(
      readFileSync(join(root, "sources/sample-a/manifest.json"), "utf8"),
    ),
  );
  manifest.offline = input;
  const encoded = JSON.stringify(manifest);
  put(root, "sources/sample-a/manifest.json", encoded);
  approvals[0]!.manifestSha256 = digest(encoded);
  put(root, "state/approvals.json", JSON.stringify(approvals));
  const store = new GameAssetStore(root);
  t.after(() => store.close());
  assert.equal(
    (await store.wait(store.start("import", "sample-a").jobId)).state,
    "completed",
  );
  store.change(1, { op: "publish", releaseId: "sample-1" });
  store.change(2, { op: "mapping", enabled: true });
  assert.doesNotMatch(
    JSON.stringify(store.select(a)),
    /ktx2|dds|recipe|offline/,
  );
  assert.equal(store.state().objects, 2);
  for (const update of [
    { format: "dds" },
    { original: "images/missing.png" },
    { version: "wrong" },
    { originalSha256: "0".repeat(64) },
  ])
    await assert.rejects(
      checkOffline(
        root,
        "sample-a",
        a,
        offlineSchema.parse({
          ...input,
          variants: [{ ...variant, ...update }],
        }),
      ),
    );
  const wrongSize = Buffer.from(bytes);
  wrongSize.writeUInt32LE(128, 20);
  put(root, "sources/sample-a/offline/common.ktx2", wrongSize);
  await assert.rejects(
    checkOffline(
      root,
      "sample-a",
      a,
      offlineSchema.parse({
        ...input,
        variants: [{ ...variant, file: descriptor("common.ktx2", wrongSize) }],
      }),
    ),
  );
  const dds = Buffer.alloc(132);
  dds.write("DDS ");
  dds.writeUInt32LE(124, 4);
  dds.writeUInt32LE(64, 12);
  dds.writeUInt32LE(64, 16);
  dds.writeUInt32LE(32, 76);
  put(root, "sources/sample-a/offline/common.dds", dds);
  const ddsOnly = offlineSchema.parse({
    ...input,
    variants: [
      { ...variant, format: "dds", file: descriptor("common.dds", dds) },
    ],
  });
  assert.equal((await checkOffline(root, "sample-a", a, ddsOnly)).variants, 1);
  bytes[0] = 0;
  put(root, "sources/sample-a/offline/common.ktx2", bytes);
  await assert.rejects(checkOffline(root, "sample-a", a, input));
  assert.equal(store.select(a)?.releaseId, "sample-1");
});

test("manifest review compares bundle names exactly and preserves failed and still-shared references", (t) => {
  const a = temp(t),
    b = temp(t);
  state(a);
  state(b, true);
  const before = inventorySnapshot(a),
    after = inventorySnapshot(b);
  const result = inspectManifest(before, {
    codeVersion: "v2.0",
    bundleVers: {
      launcher: "1f680",
      IntroB: "1f680",
      IntroC: "1f680",
      icons: "00000",
      empty: "1f680",
    },
  });
  assert.deepEqual(result.added, ["launcher"]);
  assert.deepEqual(result.absent, ["IntroA"]);
  assert.deepEqual(result.changed, ["icons"]);
  assert.equal(result.exactNameAndHash, 3);
  assert.equal(result.affectedReferences, 173);
  assert.equal(result.publishable, false);
  const report = inventoryReview(before, after);
  assert.deepEqual(report.requireInspection, ["IntroA", "icons"]);
  assert.equal(report.sharedElsewhere, 1);
  assert.equal(report.unreferenced, 0);
  assert.equal(report.blockedNow, 2);
  assert.equal(report.automaticDeletions, 0);
  assert.ok(!JSON.stringify(report).includes("opaque"));
  assert.throws(() =>
    inspectManifest(before, {
      codeVersion: "v3",
      bundleVers: { "../bad": "1f680" },
    }),
  );
  assert.throws(() =>
    inspectManifest(before, {
      codeVersion: "v3",
      bundleVers: { a: "1f680" },
      account: "hidden",
    }),
  );
  assert.throws(() =>
    inspectManifest(before, { codeVersion: "v3", bundleVers: {} }),
  );
});

test("inventory flags same-config changes and different revisions without exposing failed or gone payloads", (t) => {
  const a = temp(t),
    b = temp(t);
  state(a);
  state(b, true);
  function stamp(root: string, value: string) {
    const path = join(root, "versions.json");
    const raw = JSON.parse(readFileSync(path, "utf8")) as { savedAt: string };
    put(root, "versions.json", JSON.stringify({ ...raw, savedAt: value }));
  }
  stamp(a, "2026-12-01T00:00:00.000Z");
  stamp(b, "2026-12-02T00:00:00.000Z");
  for (const name of ["IntroB", "IntroC"]) {
    const path = "bundles/" + name + ".json";
    const raw = readFileSync(join(b, path), "utf8");
    put(b, path, raw.replace('"414a2"', '"71d89"'));
  }
  const previous = inventorySnapshot(a),
    current = inventorySnapshot(b);
  const report = inventoryReview(previous, current);
  assert.deepEqual(report.evidence, {
    captureOrder: "forward",
    sameApi: true,
    sameCode: false,
    hasFailed: true,
    hasGone: true,
    adjacencyVerified: false,
  });
  assert.deepEqual(report.flags, [
    {
      name: "IntroA",
      previous: null,
      current: { incomplete: false, failed: 0, gone: 1 },
    },
    {
      name: "icons",
      previous: null,
      current: { incomplete: true, failed: 1, gone: 0 },
    },
  ]);
  assert.deepEqual(report.sameConfigChanges, ["IntroA", "IntroB", "IntroC"]);
  assert.equal(previous.summary.collidingShortHashes, 1);
  assert.equal(report.sameIdOtherRevision, 1);
  assert.equal(report.sharedElsewhere, 0);
  assert.equal(report.unreferenced, 0);
  assert.equal(report.automaticDeletions, 0);
  assert.equal(report.publishable, false);
  assert.doesNotMatch(JSON.stringify(report), /unverified|opaque|414a2|71d89/);
  const reverse = inventoryReview(current, previous);
  assert.equal(reverse.evidence.captureOrder, "reversed");
  assert.ok(reverse.flags.every((f) => f.previous && !f.current));
  const repeated = inventoryReview(previous, previous);
  assert.equal(repeated.evidence.sameCode, true);
  assert.equal(repeated.evidence.captureOrder, "same_time");
  assert.equal(repeated.evidence.adjacencyVerified, false);
  assert.deepEqual(repeated.requireInspection, []);
});

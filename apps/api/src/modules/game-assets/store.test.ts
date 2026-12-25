import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import {
  createGameAssetLookup,
  gameAssetObjectPath,
  GameAssetIndexSchema,
  GameAssetPathSchema,
  type GameAssetImage,
  type GameAssetIndex,
} from "@xyzw/contracts";
import {
  descriptor,
  png,
  put,
  sampleImage,
  sampleSources,
  sampleTarget,
} from "../../test/gameAssets.js";
import { digest, parseJson } from "./files.js";
import { validateImage } from "./images.js";
import {
  buildIndex,
  canonicalIndex,
  diffBundles,
  indexHash,
  manifestSchema,
  type Manifest,
} from "./manifest.js";
import { GameAssetStore } from "./store.js";

function setup(
  t: TestContext,
  options: ConstructorParameters<typeof GameAssetStore>[1] = {},
) {
  const root = mkdtempSync(join(tmpdir(), "xyzw-assets-test-"));
  const sample = sampleSources(root);
  const store = new GameAssetStore(root, options);
  t.after(async () => {
    await store.close();
    rmSync(root, { recursive: true, force: true });
  });
  const sourcePath = (id: string) => join(root, "sources", id, "manifest.json");
  const get = (id = "sample-a") =>
    manifestSchema.parse(JSON.parse(readFileSync(sourcePath(id), "utf8")));
  function approve(manifest: Manifest, id = "sample-a") {
    const encoded = JSON.stringify(manifest);
    writeFileSync(sourcePath(id), encoded);
    sample.approvals.find((a) => a.sourceId === id)!.manifestSha256 =
      digest(encoded);
    put(root, "state/approvals.json", JSON.stringify(sample.approvals));
  }
  const run = (id = "sample-a") => store.wait(store.start("import", id).jobId);
  const publish = (releaseId: string) =>
    store.change(store.state().revision, { op: "publish", releaseId });
  const enable = (enabled = true) =>
    store.change(store.state().revision, { op: "mapping", enabled });
  const open = async () => {
    assert.equal((await run()).state, "completed");
    publish("sample-1");
    enable();
  };
  return { root, store, sample, get, approve, run, publish, enable, open };
}
const file = (index: GameAssetIndex, n = 0) =>
  index.bundles.find((b) => b.name === "images")!.files[n]!;
const name = (f: GameAssetImage) => f.sha256 + "." + f.format;
const allowed = (store: GameAssetStore, f: GameAssetImage) =>
  store.allowObject(f.sha256.slice(0, 2), name(f));
const diskPath = (root: string, f: GameAssetImage) =>
  join(root, "objects", f.sha256.slice(0, 2), name(f));

test("two importers cannot race or publish partial content, releases reuse verified bytes", async (t) => {
  const { root, store, run, publish, enable, sample } = setup(t);
  const peer = new GameAssetStore(root);
  t.after(() => peer.close());
  const running = run();
  assert.throws(() => peer.start("import", "sample-a"), /conflict/);
  assert.equal(peer.select(sampleTarget), undefined);
  assert.equal((await running).state, "completed");
  assert.equal(store.state().objects, 2);
  assert.equal(allowed(store, file(sample.a)), undefined);
  publish("sample-1");
  assert.equal(store.select(sampleTarget), undefined);
  enable();
  assert.deepEqual(peer.select(sampleTarget), canonicalIndex(sample.a));
  const previous = lstatSync(diskPath(root, file(sample.a))).ino;
  const revision = store.state().revision;
  assert.equal((await run("sample-delta")).state, "completed");
  assert.equal(store.state().objects, 3);
  assert.equal(
    store.state().bytes,
    sample.shared.length + sample.first.length + sample.second.length,
  );
  assert.equal(lstatSync(diskPath(root, file(sample.a))).ino, previous);
  assert.equal(allowed(store, file(sample.b, 1)), undefined);
  assert.throws(
    () => peer.change(revision, { op: "publish", releaseId: "sample-2" }),
    /conflict/,
  );
  assert.deepEqual(store.diff("sample-2").bundles, [
    { name: "images", from: "v1", to: "v2", added: 0, changed: 1, removed: 0 },
  ]);
  const old = createGameAssetLookup(store.select(sampleTarget)!, sampleTarget);
  const switched = publish("sample-2");
  assert.equal(switched.previous, "sample-1");
  assert.deepEqual(peer.select(sampleTarget), canonicalIndex(sample.b));
  const next = createGameAssetLookup(peer.select(sampleTarget)!, sampleTarget);
  assert.equal(
    old("images", "v1", "images/scene.png")?.url,
    gameAssetObjectPath(file(sample.a, 1)),
  );
  assert.equal(
    next("images", "v2", "images/scene.png")?.url,
    gameAssetObjectPath(file(sample.b, 1)),
  );
  assert.equal(next("images", "v1", "images/scene.png"), undefined);
  assert.equal(old("images", "v2", "images/scene.png"), undefined);
  assert.ok(allowed(store, file(sample.a, 1)));
  assert.ok(allowed(store, file(sample.b, 1)));
  assert.throws(
    () => peer.change(switched.revision - 1, { op: "rollback" }),
    /conflict/,
  );
  assert.equal(
    peer.change(switched.revision, { op: "rollback" }).current,
    "sample-1",
  );
  assert.deepEqual(store.select(sampleTarget), canonicalIndex(sample.a));
  enable(false);
  assert.equal(peer.select(sampleTarget), undefined);
  assert.equal(allowed(peer, file(sample.a)), undefined);
  assert.deepEqual(readdirSync(join(root, "staging")), []);
});

test("full and delta imports have the same canonical digest, require exact removals and base", async (t) => {
  const { get, store, run, open, sample } = setup(t);
  const full = get("sample-b"),
    delta = get("sample-delta");
  assert.equal((await run("sample-delta")).reason, "conflict");
  assert.equal(delta.mode, "delta");
  if (delta.mode !== "delta") return;
  const base = canonicalIndex(sample.a);
  const output = buildIndex(full);
  assert.deepEqual(buildIndex(delta, base), output);
  assert.equal(indexHash(output), delta.targetSha256);
  assert.throws(
    () => buildIndex({ ...delta, targetSha256: "a".repeat(64) }, base),
    /integrity/,
  );
  assert.throws(
    () => buildIndex({ ...delta, baseReleaseId: "unknown" }, base),
    /conflict/,
  );
  assert.throws(() =>
    buildIndex(
      { ...delta, changes: [...delta.changes, ...delta.changes] },
      base,
    ),
  );
  const removed = file(sample.a).path;
  const replacement = {
    name: "images",
    version: "v2",
    files: [file(sample.b, 1)],
  };
  const expected = canonicalIndex({
    ...sample.b,
    bundles: [replacement, sample.b.bundles[1]!],
  });
  const modified = { ...delta, targetSha256: indexHash(expected) };
  const replace = {
    op: "replace" as const,
    from: "v1",
    bundle: replacement,
    removed: [removed],
  };
  assert.deepEqual(
    buildIndex({ ...modified, changes: [replace] }, base),
    expected,
  );
  assert.throws(() =>
    buildIndex({ ...modified, changes: [{ ...replace, removed: [] }] }, base),
  );
  assert.throws(() =>
    buildIndex(
      { ...modified, changes: [{ op: "remove", name: "absent", from: "v1" }] },
      base,
    ),
  );
  await open();
  assert.equal((await run("sample-b")).state, "completed");
  assert.equal(store.state().objects, 3);
  assert.equal((await run("sample-delta")).reason, "conflict");
});

test("a cancelled job, interrupted lease, insufficient space or failed import cannot move the pointer", async (t) => {
  const { store, root, open, run, sample } = setup(t);
  await open();
  const original = store.state().revision;
  const job = store.start("import", "sample-delta");
  store.catalog.cancel(job.jobId);
  assert.equal((await store.wait(job.jobId)).state, "cancelled");
  assert.throws(() => store.catalog.cancel(job.jobId), /conflict/);
  const small = new GameAssetStore(root, { reserve: Number.MAX_SAFE_INTEGER });
  assert.equal(
    (await small.wait(small.start("import", "sample-delta").jobId)).reason,
    "capacity",
  );
  await small.close();
  const orphan = store.catalog.begin("import", "sample-delta");
  put(root, "staging/" + orphan.jobId + "/fragment", "unfinished");
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  t.mock.timers.tick(121000);
  store.catalog.recover();
  assert.equal(store.catalog.job(orphan.jobId)?.reason, "interrupted");
  assert.deepEqual(readdirSync(join(root, "staging")), []);
  const source = "sources/sample-delta/files/images/images/scene.png";
  put(root, source, sample.first);
  assert.equal((await run("sample-delta")).state, "failed");
  assert.deepEqual(store.select(sampleTarget), canonicalIndex(sample.a));
  assert.equal(store.state().revision, original);
  put(root, source, sample.second);
  assert.equal((await run("sample-delta")).state, "completed");
  assert.equal(store.state().current, "sample-1");
});

test("unapproved, expired, symlinked, tampered and malformed sources stay private", async (t) => {
  const { store, sample, root, get, run, approve } = setup(t);
  assert.throws(() => store.start("import", "unknown"), /unapproved/);
  assert.throws(() => store.start("import", "../a"));
  const manifest = get();
  put(root, "sources/sample-a/manifest.json", JSON.stringify(manifest) + " ");
  assert.equal((await run()).reason, "integrity");
  approve(manifest);
  const path = join(root, "sources/sample-a/files/images/images/common.png");
  rmSync(path);
  symlinkSync(
    join(root, "sources/sample-b/files/images/images/common.png"),
    path,
  );
  assert.equal((await run()).state, "failed");
  rmSync(path);
  put(root, "sources/sample-a/files/images/images/common.png", sample.shared);
  const dir = join(root, "sources/sample-a/files/images/images");
  rmSync(dir, { recursive: true });
  symlinkSync(join(root, "sources/sample-b/files/images/images"), dir);
  assert.equal((await run()).state, "failed");
  sample.approvals[0]!.expiresAt = new Date(Date.now() - 1000).toISOString();
  put(root, "state/approvals.json", JSON.stringify(sample.approvals));
  assert.throws(() => store.start("import", "sample-a"), /unapproved/);
  assert.equal(store.state().objects, 0);
  assert.deepEqual(readdirSync(join(root, "staging")), []);
  assert.deepEqual(readdirSync(join(root, "releases")), []);
});

test("catalog gates expiry, revocation, corrupted content, exact repair and immutable indexes", async (t) => {
  const { store, sample, root, open, run, publish } = setup(t);
  await open();
  const original = file(sample.a);
  const path = diskPath(root, original);
  assert.ok(allowed(store, original));
  const corrupt = Buffer.from(sample.shared);
  corrupt[50] = corrupt[50]! ^ 1;
  chmodSync(path, 0o600);
  writeFileSync(path, corrupt);
  assert.equal(allowed(store, original), undefined);
  const verify = (op: "verify" | "repair") =>
    store.wait(store.start(op, "sample-1").jobId);
  assert.equal((await verify("verify")).reason, "integrity");
  assert.equal((await verify("repair")).state, "completed");
  assert.ok(allowed(store, original));
  assert.equal(digest(readFileSync(path)), original.sha256);
  rmSync(path);
  assert.equal(allowed(store, original), undefined);
  assert.equal((await verify("repair")).state, "completed");
  assert.equal((await run("sample-delta")).state, "completed");
  publish("sample-2");
  store.change(store.state().revision, { op: "revoke", releaseId: "sample-2" });
  assert.equal(store.select(sampleTarget), undefined);
  assert.equal(allowed(store, file(sample.b, 1)), undefined);
  assert.ok(allowed(store, original));
  store.change(store.state().revision, { op: "rollback" });
  assert.equal(store.select(sampleTarget)?.releaseId, "sample-1");
  const idx = join(root, "releases/sample-1.json");
  chmodSync(idx, 0o600);
  writeFileSync(idx, "{}");
  assert.equal(store.select(sampleTarget), undefined);
  assert.equal((await verify("verify")).reason, "integrity");
  assert.equal((await verify("repair")).state, "completed");
  assert.equal(store.select(sampleTarget)?.releaseId, "sample-1");
  assert.equal(digest(readFileSync(idx)), indexHash(sample.a));
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse(sample.approvals[0]!.expiresAt) - 2500,
  });
  assert.equal(allowed(store, original)?.maxAge, 2);
  t.mock.timers.tick(3000);
  assert.equal(allowed(store, original), undefined);
  assert.throws(() =>
    store.change(store.state().revision, { op: "mapping", enabled: true }),
  );
});

test("cleanup uses a fresh preview and retains current, previous, active windows and shared objects", async (t) => {
  let active = false;
  const { root, sample, store, open, run, publish, get, approve } = setup(t, {
    activeWindows: () => active,
  });
  await open();
  await run("sample-delta");
  publish("sample-2");
  const third = get("sample-b");
  third.releaseId = "sample-3";
  approve(third, "sample-b");
  assert.equal((await run("sample-b")).state, "completed");
  publish("sample-3");
  put(root, "state/unrelated", "untouched");
  const plan = store.preview();
  assert.deepEqual(plan.releases, ["sample-1"]);
  assert.equal(plan.bytes, sample.first.length);
  assert.deepEqual(plan.objects, [name(file(sample.a, 1))]);
  active = true;
  assert.throws(() => store.cleanup(plan.planId), /conflict/);
  assert.deepEqual(store.preview().objects, []);
  active = false;
  store.cleanup(plan.planId);
  assert.throws(() => store.cleanup(plan.planId), /conflict/);
  assert.ok(!existsSync(diskPath(root, file(sample.a, 1))));
  assert.ok(allowed(store, file(sample.a)));
  assert.ok(allowed(store, file(sample.b, 1)));
  assert.equal(
    readFileSync(join(root, "state/unrelated"), "utf8"),
    "untouched",
  );
  assert.equal(store.state().previous, "sample-2");
  assert.equal((await run("sample-a")).reason, "conflict");
});

test("only real static PNG, WebP and JPEG pixels with trusted bounds and matching digests are accepted", async () => {
  for (const format of ["jpeg", "webp", "png"] as const) {
    const bytes = await sharp(sampleImage(7)).toFormat(format).toBuffer();
    const f = { ...descriptor("foo." + format, bytes), format };
    assert.deepEqual(await validateImage(f, bytes), { width: 64, height: 64 });
    await assert.rejects(
      validateImage({ ...f, sha256: "b".repeat(64) }, bytes),
    );
    for (const invalid of [
      bytes.subarray(0, 25),
      Buffer.concat([bytes, Buffer.from("alert(1)")]),
      Buffer.from("<svg/>"),
    ])
      await assert.rejects(
        validateImage(
          { ...descriptor("foo." + format, invalid), format },
          invalid,
        ),
      );
  }
  const invalid = sampleImage(9);
  invalid[70] = invalid[70]! ^ 2;
  await assert.rejects(validateImage(png("corrupt.png", invalid), invalid));
});

test("strict paths and JSON disallow identity, queries, scripts, duplicate keys, unresolved versions and cross-package reuse", async (t) => {
  const { sample, open, store } = setup(t);
  for (const path of [
    "/a.png",
    "../a.png",
    "a/../../b.png",
    "a\\b.png",
    "a%2Fb.png",
    "a.js",
    "a.js.png",
    "auth/role.png",
    "api/user.png",
    "a.png#foo",
    "a.png?a=b",
    "a.svg",
    "https://a/b.png",
  ])
    assert.equal(GameAssetPathSchema.safeParse(path).success, false, path);
  const ambiguous = Buffer.from('{"a":true,"\\u0061":false}');
  assert.throws(() => parseJson(ambiguous));
  assert.throws(() => parseJson(Buffer.from("[".repeat(25) + "]".repeat(25))));
  assert.equal(
    GameAssetIndexSchema.safeParse({ ...sample.a, sourceId: "secret" }).success,
    false,
  );
  assert.equal(
    GameAssetIndexSchema.safeParse({
      ...sample.a,
      bundles: [...sample.a.bundles, ...sample.a.bundles],
    }).success,
    false,
  );
  await open();
  for (const field of ["platform", "build", "manifestVersion"] as const) {
    const target = { ...sampleTarget, [field]: "mismatch" };
    assert.equal(store.select(target), undefined);
    assert.equal(
      createGameAssetLookup(sample.a, target)(
        "images",
        "v1",
        "images/common.png",
      ),
      undefined,
    );
  }
  const lookup = createGameAssetLookup(sample.a, sampleTarget);
  assert.equal(lookup("wrong", "v1", "images/common.png"), undefined);
  assert.equal(
    lookup("images", "v1", "images/common.png?signature=test"),
    undefined,
  );
  assert.equal(lookup("images", "v1", "images/missing.png"), undefined);
});

test("source removal stops new reads instantly and keeps separately approved copies available", async (t) => {
  const { store, sample, open, run, publish, root } = setup(t);
  await open();
  assert.equal(store.state().releases[0]?.offline.groups, 1);
  const first = file(sample.a, 1);
  const shared = file(sample.a);
  assert.ok(allowed(store, first));
  assert.equal((await run("sample-delta")).state, "completed");
  publish("sample-2");
  put(root, "state/approvals.json", JSON.stringify(sample.approvals.slice(1)));
  assert.equal(allowed(store, first), undefined);
  assert.ok(allowed(store, shared));
  assert.equal(store.select(sampleTarget)?.releaseId, "sample-2");
  assert.throws(
    () => store.change(store.state().revision, { op: "rollback" }),
    /unapproved/,
  );
  put(root, "state/approvals.json", "[]");
  assert.equal(allowed(store, shared), undefined);
  assert.equal(store.select(sampleTarget), undefined);
  put(root, "state/approvals.json", "{");
  assert.equal(allowed(store, shared), undefined);
  assert.equal(store.select(sampleTarget), undefined);
  assert.equal(store.state().enabled, true);
  store.change(store.state().revision, { op: "mapping", enabled: false });
  assert.equal(store.state().enabled, false);
});

test("approval can be withdrawn during generation and concurrent switches fail safely", async (t) => {
  const { store, root, open, run, get, approve, sample } = setup(t);
  await open();
  const batch = get("sample-b");
  if (batch.mode !== "full") assert.fail("full fixture");
  const files = batch.bundles[0]!.files;
  for (let i = 0; i < 50; i++) {
    const path = "images/copy-" + i + ".png";
    const bytes = sampleImage(i, 8);
    files.push(png(path, bytes));
    put(root, "sources/sample-b/files/images/" + path, bytes);
  }
  approve(batch, "sample-b");
  const task = run("sample-b");
  await new Promise((resolve) => setImmediate(resolve));
  put(
    root,
    "state/approvals.json",
    JSON.stringify(sample.approvals.filter((s) => s.sourceId !== "sample-b")),
  );
  assert.equal((await task).reason, "unapproved");
  assert.equal(store.state().objects, 2);
  assert.equal(store.state().current, "sample-1");
  assert.deepEqual(readdirSync(join(root, "staging")), []);
  approve(batch, "sample-b");
  const second = run("sample-b");
  await new Promise((resolve) => setImmediate(resolve));
  store.change(store.state().revision, { op: "mapping", enabled: false });
  assert.equal((await second).reason, "conflict");
  assert.equal(store.state().current, "sample-1");
  assert.equal(store.state().enabled, false);
  assert.deepEqual(readdirSync(join(root, "staging")), []);
});

test("private directories and metadata stay owner-only (0700/0600/0400) while objects stay group-readable (0750/0440)", async (t) => {
  const parent = mkdtempSync(join(tmpdir(), "xyzw-assets-perm-"));
  const root = join(parent, "store");
  t.after(() => rmSync(parent, { recursive: true, force: true }));

  const store = new GameAssetStore(root, { reserve: 0 });
  t.after(async () => store.close());
  sampleSources(root);

  const job = store.start("import", "sample-a");
  let finished = store.catalog.job(job.jobId)!;
  while (finished.state === "running" || finished.state === "cancelling") {
    await new Promise((resolve) => setTimeout(resolve, 10));
    finished = store.catalog.job(job.jobId)!;
  }
  assert.equal(finished.state, "completed");

  const modeOf = (rel = "") =>
    lstatSync(rel ? join(root, rel) : root).mode & 0o777;
  assert.equal(modeOf(), 0o710);
  assert.equal(modeOf("objects"), 0o750);
  for (const dir of ["releases", "staging", "state", "sources", "quarantine"]) {
    assert.equal(modeOf(dir), 0o700, `expected 0700 for ${dir}`);
  }
  assert.equal(modeOf("state/catalog.sqlite"), 0o600);
  assert.equal(modeOf("releases/sample-1.json"), 0o400);

  const objectsDir = join(root, "objects");
  const prefixes = readdirSync(objectsDir);
  assert.ok(prefixes.length > 0);
  for (const prefix of prefixes) {
    assert.equal(modeOf(`objects/${prefix}`), 0o750);
    for (const file of readdirSync(join(objectsDir, prefix))) {
      assert.equal(modeOf(`objects/${prefix}/${file}`), 0o440);
    }
  }
});

test("KTX2 variants require verified originals, honor independent variantsEnabled toggle, and support integrity repair", async (t) => {
  const { store, root, run, sample } = setup(t);
  const origBytes = sampleImage(77, 16);
  const ktx2 = Buffer.alloc(104 + 64);
  Buffer.from("ab4b5458203230bb0d0a1a0a", "hex").copy(ktx2, 0);
  ktx2.writeUInt32LE(16, 20);
  ktx2.writeUInt32LE(16, 24);
  ktx2.writeUInt32LE(1, 40);
  ktx2.writeBigUInt64LE(104n, 80);
  ktx2.writeBigUInt64LE(64n, 88);
  ktx2.fill(0x3c, 104);

  const ktx2Sha = digest(ktx2);
  put(root, "sources/ktx-src/files/ui/hero.png", origBytes);
  put(root, "sources/ktx-src/variants/ui/hero.png.ktx2", ktx2);

  const manifest = {
    schemaVersion: 1 as const,
    mode: "full" as const,
    releaseId: "rel-ktx-1",
    ...sampleTarget,
    bundles: [
      {
        name: "ui",
        version: "v1",
        files: [
          {
            ...png("hero.png", origBytes),
            variants: [
              {
                format: "ktx2" as const,
                encoding: "etc1s" as const,
                sha256: ktx2Sha,
                bytes: ktx2.length,
              },
            ],
          },
        ],
      },
    ],
  };
  const encoded = JSON.stringify(manifest);
  put(root, "sources/ktx-src/manifest.json", encoded);
  put(
    root,
    "state/approvals.json",
    JSON.stringify([
      ...sample.approvals,
      {
        sourceId: "ktx-src",
        manifestSha256: digest(encoded),
        scope: "public",
        reviewer: "reviewer-01",
        expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      },
    ]),
  );

  const imported = await run("ktx-src");
  assert.equal(imported.state, "completed");

  const relSummary = store
    .state()
    .releases.find((r) => r.releaseId === "rel-ktx-1");
  assert.equal(relSummary?.variantImages, 1);
  assert.equal(relSummary?.variantBytes, ktx2.length);

  // Publish & enable main switch only -> variants stay hidden and .ktx2 blocked
  const pub = store.change(store.state().revision, {
    op: "publish",
    releaseId: "rel-ktx-1",
  });
  const en = store.change(pub.revision, { op: "mapping", enabled: true });
  assert.equal(en.enabled, true);
  assert.equal(en.variantsEnabled, false);

  const idxOff = store.select(sampleTarget);
  assert.equal(idxOff?.bundles[0]?.files[0]?.variants, undefined);
  assert.equal(
    store.allowObject(ktx2Sha.slice(0, 2), `${ktx2Sha}.ktx2`),
    undefined,
  );
  const origSha = digest(origBytes);
  assert.ok(store.allowObject(origSha.slice(0, 2), `${origSha}.png`));

  // Enable KTX2 toggle -> index exposes variants and .ktx2 object is allowed
  const enKtx = store.change(en.revision, {
    op: "mapping",
    variantsEnabled: true,
  });
  assert.equal(enKtx.variantsEnabled, true);
  const idxOn = store.select(sampleTarget);
  assert.equal(idxOn?.bundles[0]?.files[0]?.variants?.[0]?.sha256, ktx2Sha);
  assert.ok(store.allowObject(ktx2Sha.slice(0, 2), `${ktx2Sha}.ktx2`));

  // Tampering .ktx2 blocks delivery and repair restores exact digest
  const ktxObjPath = join(root, "objects", ktx2Sha.slice(0, 2), `${ktx2Sha}.ktx2`);
  chmodSync(ktxObjPath, 0o600);
  writeFileSync(ktxObjPath, Buffer.alloc(ktx2.length, 0xff));
  assert.equal(
    store.allowObject(ktx2Sha.slice(0, 2), `${ktx2Sha}.ktx2`),
    undefined,
  );
  const repairJob = store.start("repair", "rel-ktx-1");
  const repaired = await store.wait(repairJob.jobId);
  assert.equal(repaired.state, "completed");
  assert.ok(store.allowObject(ktx2Sha.slice(0, 2), `${ktx2Sha}.ktx2`));

  // Disabling main switch also turns off variantsEnabled
  const off = store.change(store.state().revision, {
    op: "mapping",
    enabled: false,
  });
  assert.equal(off.enabled, false);
  assert.equal(off.variantsEnabled, false);
  assert.equal(
    store.allowObject(ktx2Sha.slice(0, 2), `${ktx2Sha}.ktx2`),
    undefined,
  );
});

function withTexture(t: TestContext) {
  const env = setup(t);
  const { root, get, approve } = env;
  const header = Buffer.alloc(168, 0);
  Buffer.from("ab4b5458203230bb0d0a1a0a", "hex").copy(header);
  header.writeUInt32LE(64, 20);
  header.writeUInt32LE(64, 24);
  header.writeUInt32LE(1, 40);
  header.writeBigUInt64LE(104n, 80);
  header.writeBigUInt64LE(64n, 88);
  header.fill(0x6d, 104);
  const variant = {
    format: "ktx2",
    encoding: "etc1s",
    sha256: digest(header),
    bytes: header.length,
  } as const;
  const manifest = get();
  assert.equal(manifest.mode, "full");
  const images = manifest.bundles.find((b) => b.name === "images")!;
  images.files[0]!.variants = [variant];
  const path = "variants/images/images/common.png.ktx2";
  put(root, "sources/sample-a/" + path, header);
  approve(manifest);
  const base = buildIndex(manifest);
  function delta(update: (index: GameAssetIndex) => void) {
    const next = structuredClone(base);
    next.releaseId = "sample-2";
    const bundle = next.bundles.find((b) => b.name === "images")!;
    bundle.version = "v2";
    update(next);
    approve(
      {
        ...sampleTarget,
        schemaVersion: 1,
        mode: "delta",
        baseReleaseId: base.releaseId,
        releaseId: next.releaseId,
        changes: [{ op: "replace", from: "v1", bundle, removed: [] }],
        targetSha256: indexHash(next),
      },
      "sample-delta",
    );
  }
  return { ...env, variant, base, header, delta, path };
}

test("variant-only add/change/removal appears in the version preview once per logical image", async (t) => {
  const { base, variant, sample } = withTexture(t);
  const next = structuredClone(base);
  const hero = file(next);
  assert.equal(diffBundles(sample.a, base)[0]?.changed, 1);
  assert.equal(diffBundles(base, sample.a)[0]?.changed, 1);
  assert.deepEqual(diffBundles(base, next), []);
  hero.variants = [{ ...variant, encoding: "uastc" }];
  assert.equal(diffBundles(base, next)[0]?.changed, 1);
  hero.variants = [{ ...variant, sha256: "a".repeat(64) }];
  assert.equal(diffBundles(base, next)[0]?.changed, 1);
  hero.sha256 = "b".repeat(64);
  assert.equal(diffBundles(base, next)[0]?.changed, 1);
  delete hero.variants;
  assert.equal(diffBundles(base, next)[0]?.changed, 1);
});

test("delta inheritance is scoped to the original and its exact variant, never another path in the base", async (t) => {
  const { open, delta, run, store, variant, root } = withTexture(t);
  await open();
  delta((next) => {
    file(next, 1).variants = [variant];
  });
  const borrowed = await run("sample-delta");
  assert.equal(borrowed.state, "failed");
  assert.equal(store.state().current, "sample-1");
  assert.deepEqual(readdirSync(join(root, "staging")), []);
  delta((next) => {
    file(next).variants = [{ ...variant, encoding: "uastc" }];
  });
  assert.equal((await run("sample-delta")).state, "failed");
  delta(() => {});
  assert.equal((await run("sample-delta")).state, "completed");
  assert.equal(store.state().objects, 3);
});

test("one repair restores a damaged original and KTX2 together, and a failed source validation commits neither", async (t) => {
  const { root, store, open, sample, base, variant, header, path } =
    withTexture(t);
  await open();
  const originalPath = diskPath(root, file(base));
  const variantPath = join(
    root,
    "objects",
    variant.sha256.slice(0, 2),
    variant.sha256 + ".ktx2",
  );
  for (const filePath of [originalPath, variantPath]) {
    chmodSync(filePath, 0o600);
    writeFileSync(filePath, "damaged");
  }
  const repair = () => store.wait(store.start("repair", base.releaseId).jobId);
  put(root, "sources/sample-a/" + path, "invalid");
  assert.equal((await repair()).state, "failed");
  assert.equal(readFileSync(originalPath, "utf8"), "damaged");
  assert.equal(readFileSync(variantPath, "utf8"), "damaged");
  put(root, "sources/sample-a/" + path, header);
  const done = await repair();
  assert.equal(done.state, "completed");
  assert.equal(done.total, 3);
  assert.equal(done.completed, done.total);
  assert.ok(readFileSync(originalPath).equals(sample.shared));
  assert.ok(readFileSync(variantPath).equals(header));
  assert.equal(
    (await store.wait(store.start("verify", base.releaseId).jobId)).state,
    "completed",
  );
  assert.equal(store.state().variantsEnabled, false);
  assert.deepEqual(readdirSync(join(root, "staging")), []);
});

test("shared KTX2 bytes keep a single encoding and length across image paths", (t) => {
  const { base, variant } = withTexture(t);
  const second = file(base, 1);
  second.variants = [variant];
  assert.ok(GameAssetIndexSchema.safeParse(base).success);
  second.variants = [{ ...variant, encoding: "uastc" }];
  assert.ok(!GameAssetIndexSchema.safeParse(base).success);
  second.variants = [{ ...variant, bytes: variant.bytes + 1 }];
  assert.ok(!GameAssetIndexSchema.safeParse(base).success);
});

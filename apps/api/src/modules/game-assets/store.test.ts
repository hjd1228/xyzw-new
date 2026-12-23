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

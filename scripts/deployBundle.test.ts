import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./deployBundle.ts", import.meta.url));
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "xyzw-bundle-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (path: string, text: string) => {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  execFileSync("git", ["init", "-q"], { cwd: root });
  put("package.json", "{}\n");
  execFileSync("git", ["add", "package.json"], { cwd: root });
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "fixture"], { cwd: root });
  for (const workspace of ["apps/api", "apps/web", "packages/shared", "packages/contracts", "packages/protocol"]) put(workspace + "/dist/index.js", "compiled\n");
  return { root, put };
}
test("deployment bundle includes tracked sources and dist, never untracked runtime files", (t) => {
  const { root, put } = fixture(t);
  put("apps/api/.env", "runtime-marker\n");
  put("data/private.txt", "runtime-marker\n");
  put("node_modules/private.txt", "runtime-marker\n");
  execFileSync(process.execPath, [script], { cwd: root });
  const listing = execFileSync("tar", ["-tzf", "deploy/build/deployment.tar.gz"], { cwd: root, encoding: "utf8" }).trim().split("\n").sort();
  assert.deepEqual(listing, ["package.json", "release.json", ...["apps/api", "apps/web", "packages/shared", "packages/contracts", "packages/protocol"].map((p) => p + "/dist/index.js")].sort());
});
test("deployment bundle rejects a private environment file inside a built output", (t) => {
  const { root, put } = fixture(t);
  put("apps/web/dist/.env", "runtime-marker\n");
  const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /private environment file/);
});

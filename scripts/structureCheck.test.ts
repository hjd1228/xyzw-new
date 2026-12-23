import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { runStructureCheck } from "./structureCheck.ts";

function makeWorkspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "xyzw-structure-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const put = (rel: string, content: string) => {
    const full = join(root, rel);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, content, "utf8");
  };
  put("apps/web/src/main.tsx", "export const ok = true;\n");
  put("apps/api/src/index.ts", "export const ok = true;\n");
  put("packages/contracts/src/index.ts", "export const ok = true;\n");
  put("packages/shared/src/index.ts", "export const ok = true;\n");
  put("packages/protocol/src/index.ts", "export const ok = true;\n");
  put("docs/architecture.md", "# Architecture\n");
  put("docs/engineering-constraints.md", "# Constraints\n");
  return { root, put };
}

test("clean workspace passes structure check", (t) => {
  const { root } = makeWorkspace(t);
  const res = runStructureCheck(root, { lineCeilings: {}, dirCeilings: {} });
  assert.equal(res.ok, true);
  assert.equal(res.violations.length, 0);
  assert.equal(res.checkedFiles, 5);
});

test("rejects forbidden cross-package imports and business .js files", (t) => {
  const { root, put } = makeWorkspace(t);
  put(
    "apps/web/src/badImport.ts",
    'import { something } from "@xyzw/protocol";\nexport const x = something;\n'
  );
  put("apps/web/src/legacy.js", "export const bad = 1;\n");

  const res = runStructureCheck(root, { lineCeilings: {}, dirCeilings: {} });
  assert.equal(res.ok, false);
  assert.ok(res.violations.some((v) => v.rule === "boundary-import"));
  assert.ok(res.violations.some((v) => v.rule === "js-business-file"));
});

test("enforces new file line limits and legacy ratchet ceilings", (t) => {
  const { root, put } = makeWorkspace(t);
  put("apps/web/src/BigComponent.tsx", "export const a = 1;\n".repeat(605));
  put("apps/web/src/LegacyFile.tsx", "export const b = 1;\n".repeat(705));

  const res = runStructureCheck(root, {
    lineCeilings: { "apps/web/src/LegacyFile.tsx": 700 },
    dirCeilings: {},
  });
  assert.equal(res.ok, false);
  assert.equal(
    res.violations.filter((v) => v.rule === "file-line-limit").length,
    2
  );
});

test("rejects overcrowded flat directories, unapproved docs, and root drafts", (t) => {
  const { root, put } = makeWorkspace(t);
  for (let i = 0; i < 21; i += 1) {
    put(`apps/web/src/features/demo/file${i}.ts`, `export const n = ${i};\n`);
  }
  put("docs/random-draft.md", "# draft\n");
  put("findings.md", "# old draft\n");

  const res = runStructureCheck(root, { lineCeilings: {}, dirCeilings: {} });
  assert.equal(res.ok, false);
  assert.ok(res.violations.some((v) => v.rule === "dir-density"));
  assert.ok(res.violations.some((v) => v.rule === "unapproved-doc"));
  assert.ok(res.violations.some((v) => v.rule === "forbidden-root-file"));
});

test("rejects hardcoded Tailwind hex colors in workspace features while allowing canvas/public exceptions", (t) => {
  const { root, put } = makeWorkspace(t);
  put(
    "apps/web/src/features/game/BadCard.tsx",
    'export const BadCard = () => <div className="text-[#297756]" />;\n'
  );
  put(
    "apps/web/src/features/public/Landing.tsx",
    'export const Landing = () => <div className="bg-[#05070b]" />;\n'
  );
  put(
    "apps/web/src/features/game/components/SaltMapSnapshot.tsx",
    'export const PALETTE = ["#006EE6"];\n'
  );

  const res = runStructureCheck(root, { lineCeilings: {}, dirCeilings: {} });
  assert.equal(res.ok, false);
  const hexViolations = res.violations.filter(
    (v) => v.rule === "hardcoded-hex-color"
  );
  assert.equal(hexViolations.length, 1);
  assert.equal(hexViolations[0]?.path, "apps/web/src/features/game/BadCard.tsx");
});

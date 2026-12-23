import test from "node:test";
import assert from "node:assert/strict";
import {
  BIN_MAX_BYTES,
  BIN_PREVIEW_FILE_BYTES,
  BIN_PREVIEW_FILES,
  buildBinBatchImportPayload,
  buildBinBatchPreviewFormData,
  createBinPreviewSessionGuard,
  describeBinPreviewFileStatus,
  parseBinBatchPreviewResponse,
  validateBinBatchPreviewFiles,
} from "./binBatchPreview";

function makeFakeBinFile(name: string, sizeBytes: number): File {
  const bytes = new Uint8Array(Math.min(sizeBytes, 16));
  const file = new File([bytes], name, { type: "application/octet-stream" });
  if (sizeBytes !== bytes.byteLength) {
    Object.defineProperty(file, "size", { value: sizeBytes });
  }
  return file;
}

const TOKEN_UUID = "55555555-5555-4555-8555-555555555555";

test("validateBinBatchPreviewFiles enforces 1..50 files, 1 MiB per file, 16 MiB total, and valid .bin names", () => {
  assert.equal(validateBinBatchPreviewFiles([]).ok, false);
  assert.equal(
    validateBinBatchPreviewFiles([makeFakeBinFile("empty.bin", 0)]).ok,
    false
  );
  assert.equal(
    validateBinBatchPreviewFiles([
      makeFakeBinFile("huge.bin", BIN_PREVIEW_FILE_BYTES + 1),
    ]).ok,
    false
  );
  assert.equal(
    validateBinBatchPreviewFiles([makeFakeBinFile("bad.txt", 128)]).ok,
    false
  );

  // > 50 files rejected
  const tooMany = Array.from({ length: BIN_PREVIEW_FILES + 1 }, (_, i) =>
    makeFakeBinFile(`r${i}.bin`, 1024)
  );
  assert.equal(validateBinBatchPreviewFiles(tooMany).ok, false);

  // > 16 MiB total rejected (17 files × 1 MiB)
  const overTotal = Array.from({ length: 17 }, (_, i) =>
    makeFakeBinFile(`big${i}.bin`, BIN_PREVIEW_FILE_BYTES)
  );
  assert.equal(validateBinBatchPreviewFiles(overTotal).ok, false);

  // Valid batch passes and appends repeated "file" fields in FormData
  const validFiles = [
    makeFakeBinFile("role-a.bin", 1024),
    makeFakeBinFile("role-b.bin", 2048),
  ];
  const checked = validateBinBatchPreviewFiles(validFiles);
  assert.equal(checked.ok, true);
  if (checked.ok) {
    assert.ok(checked.totalBytes <= BIN_MAX_BYTES);
    const fd = buildBinBatchPreviewFormData(checked.files);
    const entries = fd.getAll("file");
    assert.equal(entries.length, 2);
  }
});

test("parseBinBatchPreviewResponse covers ready, duplicate, invalid, account_mismatch, unmatched, ambiguous, and subset multi-select", () => {
  const filenames = [
    "alpha.bin",
    "beta.bin",
    "alpha-copy.bin",
    "broken.bin",
    "other-account.bin",
    "unmatched.bin",
    "conflict.bin",
  ];
  const rawPreview = {
    uploadToken: TOKEN_UUID,
    expiresAt: "2026-12-26T07:00:00.000Z",
    items: [
      { id: "role-101", name: "甲", server: "S1", slot: 0, power: 1000 },
      { id: "role-102", name: "乙", server: "S2", slot: 1, power: 2000 },
    ],
    files: [
      { index: 0, status: "ready", roleId: "role-101" },
      { index: 1, status: "ready", roleId: "role-102" },
      { index: 2, status: "duplicate", duplicateOf: 0 },
      { index: 3, status: "invalid" },
      { index: 4, status: "account_mismatch" },
      { index: 5, status: "unmatched" },
      { index: 6, status: "ambiguous" },
    ],
  };

  const parsed = parseBinBatchPreviewResponse(rawPreview, filenames.length);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  const dupMeta = describeBinPreviewFileStatus(parsed.data.files[2]!, filenames);
  assert.equal(dupMeta.label, "重复文件");
  assert.ok(dupMeta.description.includes("alpha.bin"));

  assert.equal(
    describeBinPreviewFileStatus(parsed.data.files[3]!, filenames).label,
    "文件无效"
  );
  assert.equal(
    describeBinPreviewFileStatus(parsed.data.files[4]!, filenames).label,
    "账号不符"
  );
  assert.equal(
    describeBinPreviewFileStatus(parsed.data.files[5]!, filenames).label,
    "未匹配角色"
  );
  assert.equal(
    describeBinPreviewFileStatus(parsed.data.files[6]!, filenames).label,
    "身份或内容冲突"
  );

  // Multi-select subset (only role-102, ignoring non-ready IDs or filenames)
  const subset = buildBinBatchImportPayload({
    preview: parsed.data,
    selectedIds: ["role-102", "alpha.bin"],
    template: "{server}-{name}",
    nowMs: Date.parse("2026-12-26T06:55:00.000Z"),
  });
  assert.equal(subset.ok, true);
  if (subset.ok) {
    assert.deepEqual(subset.payload, {
      uploadToken: TOKEN_UUID,
      ids: ["role-102"],
      template: "{server}-{name}",
    });
  }

  // Expired preview is blocked
  const expired = buildBinBatchImportPayload({
    preview: parsed.data,
    selectedIds: ["role-101"],
    template: "{server}-{name}",
    nowMs: Date.parse("2026-12-26T07:00:01.000Z"),
  });
  assert.equal(expired.ok, false);
});

test("batch preview with zero ready items (uploadToken=null) disables confirmation", () => {
  const parsed = parseBinBatchPreviewResponse(
    {
      uploadToken: null,
      expiresAt: "2026-12-26T07:00:00.000Z",
      items: [],
      files: [{ index: 0, status: "account_mismatch" }],
    },
    1
  );
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  const built = buildBinBatchImportPayload({
    preview: parsed.data,
    selectedIds: [],
    template: "{server}-{name}",
    nowMs: Date.parse("2026-12-26T06:55:00.000Z"),
  });
  assert.equal(built.ok, false);
});

test("P1 #2 regression: createBinPreviewSessionGuard invalidates late callbacks on close/reopen, parent close, account switch, and single/batch reordering", () => {
  const guard = createBinPreviewSessionGuard({ open: true, accountId: "user-1" });

  // 1. Close via Esc/button or parent prop during slow batch preview -> reopen -> late callback ignored
  const batchTicket = guard.begin("batch");
  assert.ok(batchTicket);
  assert.equal(guard.isCurrent(batchTicket), true);
  assert.equal(batchTicket.signal.aborted, false);

  guard.setOpen(false);
  assert.equal(batchTicket.signal.aborted, true);
  assert.equal(guard.isCurrent(batchTicket), false);

  // Reopen dialog before late response resolves -> old ticket must STILL be invalid
  guard.setOpen(true);
  assert.equal(guard.isCurrent(batchTicket), false);

  // 2. Single and batch share the same sequence: out-of-order responses cannot overwrite newer preview
  const slowBatch = guard.begin("batch");
  assert.ok(slowBatch);
  const fastSingle = guard.begin("single");
  assert.ok(fastSingle);
  assert.equal(slowBatch.signal.aborted, true);
  assert.equal(guard.isCurrent(slowBatch), false);
  assert.equal(guard.isCurrent(fastSingle), true);

  // Replacing single with a newer batch invalidates single
  const newerBatch = guard.begin("batch");
  assert.ok(newerBatch);
  assert.equal(fastSingle.signal.aborted, true);
  assert.equal(guard.isCurrent(fastSingle), false);
  assert.equal(guard.isCurrent(newerBatch), true);

  // 3. Account change immediately invalidates in-flight preview even while dialog stays open
  assert.equal(guard.setAccountId("user-2"), true);
  assert.equal(newerBatch.signal.aborted, true);
  assert.equal(guard.isCurrent(newerBatch), false);

  // 4. Begin while closed returns null
  guard.setOpen(false);
  assert.equal(guard.begin("batch"), null);
});

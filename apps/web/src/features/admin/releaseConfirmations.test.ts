import test from "node:test";
import assert from "node:assert/strict";
import type { NotificationConfirmationList } from "@/features/admin/api";
import {
  evaluateConfirmationResponse,
  mergeConfirmationItems,
  shouldIgnoreConfirmationError,
} from "./releaseConfirmations";

const RELEASE_A = "10000000-0000-4000-8000-000000000001";
const RELEASE_B = "10000000-0000-4000-8000-000000000002";
const USER_1 = "20000000-0000-4000-8000-000000000001";
const USER_2 = "20000000-0000-4000-8000-000000000002";
const TS_1 = "2026-12-20T08:00:00.000Z";
const TS_2 = "2026-12-20T09:00:00.000Z";

function makeResponse(
  id: string,
  updatedAt: string,
  items: NotificationConfirmationList["items"],
  nextCursor: string | null = null
): NotificationConfirmationList {
  return { id, updatedAt, items, nextCursor };
}

test("evaluateConfirmationResponse ignores delayed response from previous release after switching to another release", () => {
  const outcome = evaluateConfirmationResponse({
    activeTarget: { id: RELEASE_B, updatedAt: TS_1 },
    activeRequestSeq: 2,
    responseSeq: 1,
    requestedReleaseId: RELEASE_A,
    currentSnapshotUpdatedAt: TS_1,
    response: makeResponse(RELEASE_A, TS_1, [
      { userId: USER_1, readAt: TS_1, confirmedAt: TS_1 },
    ]),
  });
  assert.deepEqual(outcome, { kind: "ignore" });
});

test("evaluateConfirmationResponse ignores response after dialog is closed", () => {
  const outcome = evaluateConfirmationResponse({
    activeTarget: null,
    activeRequestSeq: 2,
    responseSeq: 2,
    requestedReleaseId: RELEASE_A,
    currentSnapshotUpdatedAt: null,
    response: makeResponse(RELEASE_A, TS_1, []),
  });
  assert.deepEqual(outcome, { kind: "ignore" });
});

test("evaluateConfirmationResponse ignores response when payload id mismatches active target", () => {
  const outcome = evaluateConfirmationResponse({
    activeTarget: { id: RELEASE_B, updatedAt: TS_1 },
    activeRequestSeq: 3,
    responseSeq: 3,
    requestedReleaseId: RELEASE_B,
    currentSnapshotUpdatedAt: null,
    response: makeResponse(RELEASE_A, TS_1, []),
  });
  assert.deepEqual(outcome, { kind: "ignore" });
});

test("evaluateConfirmationResponse triggers reload when next page returns a different updatedAt than first page", () => {
  const outcome = evaluateConfirmationResponse({
    activeTarget: { id: RELEASE_A, updatedAt: TS_1 },
    activeRequestSeq: 4,
    responseSeq: 4,
    requestedReleaseId: RELEASE_A,
    requestedCursor: USER_1,
    currentSnapshotUpdatedAt: TS_1,
    response: makeResponse(
      RELEASE_A,
      TS_2,
      [{ userId: USER_2, readAt: null, confirmedAt: null }],
      null
    ),
  });
  assert.deepEqual(outcome, {
    kind: "version_changed_reload",
    previousUpdatedAt: TS_1,
    nextUpdatedAt: TS_2,
  });
});

test("evaluateConfirmationResponse accepts first page and matching next page", () => {
  const first = evaluateConfirmationResponse({
    activeTarget: { id: RELEASE_A, updatedAt: TS_1 },
    activeRequestSeq: 1,
    responseSeq: 1,
    requestedReleaseId: RELEASE_A,
    currentSnapshotUpdatedAt: null,
    response: makeResponse(
      RELEASE_A,
      TS_1,
      [{ userId: USER_1, readAt: TS_1, confirmedAt: null }],
      USER_1
    ),
  });
  assert.equal(first.kind, "accept");
  if (first.kind === "accept") {
    assert.equal(first.append, false);
    assert.equal(first.updatedAt, TS_1);
    assert.equal(first.nextCursor, USER_1);
  }

  const second = evaluateConfirmationResponse({
    activeTarget: { id: RELEASE_A, updatedAt: TS_1 },
    activeRequestSeq: 2,
    responseSeq: 2,
    requestedReleaseId: RELEASE_A,
    requestedCursor: USER_1,
    currentSnapshotUpdatedAt: TS_1,
    response: makeResponse(
      RELEASE_A,
      TS_1,
      [{ userId: USER_2, readAt: TS_1, confirmedAt: TS_1 }],
      null
    ),
  });
  assert.equal(second.kind, "accept");
  if (second.kind === "accept") {
    assert.equal(second.append, true);
    assert.equal(second.nextCursor, null);
  }
});

test("shouldIgnoreConfirmationError ignores abort errors and stale request errors", () => {
  const abortErr = Object.assign(new Error("aborted"), { name: "AbortError" });
  assert.equal(
    shouldIgnoreConfirmationError({
      activeTarget: { id: RELEASE_A },
      activeRequestSeq: 1,
      responseSeq: 1,
      requestedReleaseId: RELEASE_A,
      error: abortErr,
    }),
    true
  );
  assert.equal(
    shouldIgnoreConfirmationError({
      activeTarget: { id: RELEASE_B },
      activeRequestSeq: 2,
      responseSeq: 1,
      requestedReleaseId: RELEASE_A,
      error: new Error("500"),
    }),
    true
  );
  assert.equal(
    shouldIgnoreConfirmationError({
      activeTarget: { id: RELEASE_B },
      activeRequestSeq: 2,
      responseSeq: 2,
      requestedReleaseId: RELEASE_B,
      error: new Error("500"),
    }),
    false
  );
});

test("mergeConfirmationItems deduplicates by userId when appending", () => {
  const merged = mergeConfirmationItems(
    [{ userId: USER_1, readAt: TS_1, confirmedAt: null }],
    [
      { userId: USER_1, readAt: TS_1, confirmedAt: null },
      { userId: USER_2, readAt: TS_2, confirmedAt: TS_2 },
    ],
    true
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0]?.userId, USER_1);
  assert.equal(merged[1]?.userId, USER_2);
});

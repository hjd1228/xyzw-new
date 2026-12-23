import test from "node:test";
import assert from "node:assert/strict";
import type { ChangelogEntry } from "@xyzw/contracts";
import type { AccountNotification } from "@/features/account/api";
import { resolveAnnouncementSnapshot } from "./announcementSnapshot";

const NOTICE_ID = "20000000-0000-4000-8000-000000000001";
const OLD_TS = "2026-12-20T08:00:00.000Z";
const NEW_TS = "2026-12-20T09:00:00.000Z";

const oldAnnouncement: ChangelogEntry = {
  id: NOTICE_ID,
  version: "v3.1.0",
  title: "缓存公告旧版",
  summary: "旧版正文内容",
  highlights: ["旧要点 1"],
  publishedAt: OLD_TS,
  updatedAt: OLD_TS,
  pinned: true,
  confirmationRequired: true,
};

const newAnnouncement: ChangelogEntry = {
  id: NOTICE_ID,
  version: "v3.1.0",
  title: "最新公告新版",
  summary: "新版正文内容（含重要变更）",
  highlights: ["新要点 1", "新要点 2"],
  publishedAt: OLD_TS,
  updatedAt: NEW_TS,
  pinned: true,
  confirmationRequired: true,
};

const newPersonal: AccountNotification = {
  ...newAnnouncement,
  readAt: null,
  confirmedAt: null,
};

test("resolveAnnouncementSnapshot disables confirmation when public announcement is stale and personal notification is newer", () => {
  const resolved = resolveAnnouncementSnapshot(oldAnnouncement, newPersonal, {
    authenticated: true,
  });
  assert.equal(resolved.versionMismatch, true);
  assert.equal(resolved.confirmationState, "version_mismatch");
  assert.equal(resolved.confirmExpectedUpdatedAt, null);
  assert.equal(resolved.confirmedAt, null);
  assert.equal(resolved.display.title, "缓存公告旧版");
  assert.equal(resolved.displayRevision, OLD_TS);
  assert.equal(resolved.personalRevision, NEW_TS);
  assert.equal(resolved.mismatchSignature, `${NOTICE_ID}|${OLD_TS}|${NEW_TS}`);
});

test("resolveAnnouncementSnapshot rejects content mismatch even if updatedAt timestamps are identical", () => {
  const sameTsDifferentBody: AccountNotification = {
    ...oldAnnouncement,
    summary: "正文已被篡改或不同步",
    readAt: null,
    confirmedAt: null,
  };
  const resolved = resolveAnnouncementSnapshot(
    oldAnnouncement,
    sameTsDifferentBody,
    { authenticated: true }
  );
  assert.equal(resolved.versionMismatch, true);
  assert.equal(resolved.confirmationState, "version_mismatch");
  assert.equal(resolved.confirmExpectedUpdatedAt, null);
});

test("resolveAnnouncementSnapshot never marks stale body as confirmed when personal confirmedAt belongs to newer revision", () => {
  const confirmedNewPersonal: AccountNotification = {
    ...newPersonal,
    confirmedAt: "2026-12-20T09:05:00.000Z",
  };
  const resolved = resolveAnnouncementSnapshot(
    oldAnnouncement,
    confirmedNewPersonal,
    { authenticated: true }
  );
  assert.equal(resolved.versionMismatch, true);
  assert.equal(resolved.confirmationState, "version_mismatch");
  assert.equal(resolved.confirmedAt, null);
  assert.equal(resolved.confirmExpectedUpdatedAt, null);
});

test("resolveAnnouncementSnapshot allows confirmation only when both snapshots match the exact displayed version", () => {
  const actionable = resolveAnnouncementSnapshot(newAnnouncement, newPersonal, {
    authenticated: true,
  });
  assert.equal(actionable.versionMismatch, false);
  assert.equal(actionable.confirmationState, "actionable");
  assert.equal(actionable.display.title, "最新公告新版");
  assert.equal(actionable.displayRevision, NEW_TS);
  assert.equal(actionable.confirmExpectedUpdatedAt, NEW_TS);

  const confirmed = resolveAnnouncementSnapshot(
    newAnnouncement,
    { ...newPersonal, confirmedAt: "2026-12-20T09:10:00.000Z" },
    { authenticated: true }
  );
  assert.equal(confirmed.versionMismatch, false);
  assert.equal(confirmed.confirmationState, "confirmed");
  assert.equal(confirmed.confirmedAt, "2026-12-20T09:10:00.000Z");
  assert.equal(confirmed.confirmExpectedUpdatedAt, null);
});

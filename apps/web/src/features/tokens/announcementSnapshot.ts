import type { ChangelogEntry } from "@xyzw/contracts";
import type { AccountNotification } from "@/features/account/api";

export type AnnouncementConfirmationState =
  | "none"
  | "pending_sync"
  | "version_mismatch"
  | "confirmed"
  | "actionable";

export interface ResolvedAnnouncementSnapshot {
  /** Single coherent snapshot rendered in the dialog. */
  display: ChangelogEntry;
  /** Revision timestamp strictly bound to the rendered snapshot. */
  displayRevision: string;
  /** Revision timestamp from the user's personal notification record, when present. */
  personalRevision: string | null;
  /** True when the public announcement and personal notification disagree on version or content. */
  versionMismatch: boolean;
  /** Stable signature for deduplicating automatic refresh attempts on a specific mismatch pair. */
  mismatchSignature: string | null;
  /** Confirmation state strictly bound to `display`. */
  confirmationState: AnnouncementConfirmationState;
  /** Confirmation timestamp only when it belongs to the exact displayed snapshot. */
  confirmedAt: string | null;
  /** `expectedUpdatedAt` to submit when actionable; guaranteed equal to `displayRevision`. */
  confirmExpectedUpdatedAt: string | null;
}

export function getAnnouncementRevision(
  entry: Pick<ChangelogEntry, "updatedAt" | "publishedAt">
): string {
  return entry.updatedAt ?? entry.publishedAt;
}

export function isSameAnnouncementSnapshot(
  announcement: ChangelogEntry,
  personal: AccountNotification
): boolean {
  if (announcement.id !== personal.id) return false;
  if (
    getAnnouncementRevision(announcement) !== getAnnouncementRevision(personal)
  ) {
    return false;
  }
  if (
    announcement.version !== personal.version ||
    announcement.title !== personal.title ||
    announcement.summary !== personal.summary ||
    Boolean(announcement.confirmationRequired) !==
      Boolean(personal.confirmationRequired)
  ) {
    return false;
  }
  if (announcement.highlights.length !== personal.highlights.length) {
    return false;
  }
  for (let i = 0; i < announcement.highlights.length; i += 1) {
    if (announcement.highlights[i] !== personal.highlights[i]) {
      return false;
    }
  }
  return true;
}

export function resolveAnnouncementSnapshot(
  announcement: ChangelogEntry,
  personal: AccountNotification | undefined,
  options: {
    authenticated: boolean;
    notificationsLoading?: boolean;
    notificationsError?: boolean;
  }
): ResolvedAnnouncementSnapshot {
  const displayRevision = getAnnouncementRevision(announcement);
  const personalRevision = personal ? getAnnouncementRevision(personal) : null;

  if (personal) {
    if (!isSameAnnouncementSnapshot(announcement, personal)) {
      return {
        display: announcement,
        displayRevision,
        personalRevision,
        versionMismatch: true,
        mismatchSignature: `${announcement.id}|${displayRevision}|${personalRevision}`,
        confirmationState: "version_mismatch",
        confirmedAt: null,
        confirmExpectedUpdatedAt: null,
      };
    }

    if (!announcement.confirmationRequired) {
      return {
        display: announcement,
        displayRevision,
        personalRevision,
        versionMismatch: false,
        mismatchSignature: null,
        confirmationState: "none",
        confirmedAt: null,
        confirmExpectedUpdatedAt: null,
      };
    }

    if (personal.confirmedAt) {
      return {
        display: announcement,
        displayRevision,
        personalRevision,
        versionMismatch: false,
        mismatchSignature: null,
        confirmationState: "confirmed",
        confirmedAt: personal.confirmedAt,
        confirmExpectedUpdatedAt: null,
      };
    }

    return {
      display: announcement,
      displayRevision,
      personalRevision,
      versionMismatch: false,
      mismatchSignature: null,
      confirmationState: "actionable",
      confirmedAt: null,
      confirmExpectedUpdatedAt: displayRevision,
    };
  }

  if (
    options.authenticated &&
    announcement.confirmationRequired &&
    (options.notificationsLoading || options.notificationsError)
  ) {
    return {
      display: announcement,
      displayRevision,
      personalRevision: null,
      versionMismatch: false,
      mismatchSignature: null,
      confirmationState: "pending_sync",
      confirmedAt: null,
      confirmExpectedUpdatedAt: null,
    };
  }

  return {
    display: announcement,
    displayRevision,
    personalRevision: null,
    versionMismatch: false,
    mismatchSignature: null,
    confirmationState: "none",
    confirmedAt: null,
    confirmExpectedUpdatedAt: null,
  };
}

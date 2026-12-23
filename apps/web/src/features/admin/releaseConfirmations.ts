import type {
  ManagedRelease,
  NotificationConfirmationList,
} from "@/features/admin/api";

export type ConfirmationItem = NotificationConfirmationList["items"][number];

export interface EvaluateConfirmationResponseInput {
  activeTarget: Pick<ManagedRelease, "id" | "updatedAt"> | null;
  activeRequestSeq: number;
  responseSeq: number;
  requestedReleaseId: string;
  requestedCursor?: string;
  currentSnapshotUpdatedAt: string | null;
  response: NotificationConfirmationList;
}

export type ConfirmationResponseOutcome =
  | { kind: "ignore" }
  | {
      kind: "version_changed_reload";
      previousUpdatedAt: string;
      nextUpdatedAt: string;
    }
  | {
      kind: "accept";
      updatedAt: string;
      append: boolean;
      items: ConfirmationItem[];
      nextCursor: string | null;
    };

export function isAbortLikeError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  return "name" in error && (error as { name?: unknown }).name === "AbortError";
}

export function evaluateConfirmationResponse(
  input: EvaluateConfirmationResponseInput
): ConfirmationResponseOutcome {
  const {
    activeTarget,
    activeRequestSeq,
    responseSeq,
    requestedReleaseId,
    requestedCursor,
    currentSnapshotUpdatedAt,
    response,
  } = input;

  if (!activeTarget) {
    return { kind: "ignore" };
  }
  if (activeRequestSeq !== responseSeq) {
    return { kind: "ignore" };
  }
  if (activeTarget.id !== requestedReleaseId) {
    return { kind: "ignore" };
  }
  if (response.id !== activeTarget.id) {
    return { kind: "ignore" };
  }

  const isNextPage = Boolean(requestedCursor);
  if (
    isNextPage &&
    currentSnapshotUpdatedAt !== null &&
    response.updatedAt !== currentSnapshotUpdatedAt
  ) {
    return {
      kind: "version_changed_reload",
      previousUpdatedAt: currentSnapshotUpdatedAt,
      nextUpdatedAt: response.updatedAt,
    };
  }

  return {
    kind: "accept",
    updatedAt: response.updatedAt,
    append: isNextPage,
    items: response.items,
    nextCursor: response.nextCursor,
  };
}

export function shouldIgnoreConfirmationError(input: {
  activeTarget: Pick<ManagedRelease, "id"> | null;
  activeRequestSeq: number;
  responseSeq: number;
  requestedReleaseId: string;
  error: unknown;
}): boolean {
  if (isAbortLikeError(input.error)) {
    return true;
  }
  if (!input.activeTarget) {
    return true;
  }
  if (input.activeRequestSeq !== input.responseSeq) {
    return true;
  }
  return input.activeTarget.id !== input.requestedReleaseId;
}

export function mergeConfirmationItems(
  prev: readonly ConfirmationItem[],
  incoming: readonly ConfirmationItem[],
  append: boolean
): ConfirmationItem[] {
  if (!append) {
    return [...incoming];
  }
  const seen = new Set(prev.map((row) => row.userId));
  const merged = [...prev];
  for (const row of incoming) {
    if (!seen.has(row.userId)) {
      seen.add(row.userId);
      merged.push(row);
    }
  }
  return merged;
}

import type {
  GameAssetCleanup,
  GameAssetJob,
  GameAssetState,
} from "@xyzw/contracts";

export interface GameAssetNotice {
  tone: "info" | "ok" | "warn" | "danger";
  message: string;
}

export function formatGameAssetBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
}

export const RELEASE_STATUS_META: Readonly<
  Record<
    GameAssetState["releases"][number]["status"],
    { label: string; tone: "ok" | "accent" | "danger" }
  >
> = {
  published: { label: "已发布", tone: "ok" },
  candidate: { label: "候选版", tone: "accent" },
  revoked: { label: "已撤回", tone: "danger" },
};

export const JOB_STATE_META: Readonly<
  Record<
    GameAssetJob["state"],
    { label: string; tone: "accent" | "warn" | "neutral" | "danger" | "ok" }
  >
> = {
  running: { label: "进行中", tone: "accent" },
  cancelling: { label: "取消中", tone: "warn" },
  cancelled: { label: "已取消", tone: "neutral" },
  failed: { label: "失败", tone: "danger" },
  completed: { label: "已完成", tone: "ok" },
};

export const JOB_OP_LABELS: Readonly<Record<GameAssetJob["operation"], string>> =
  {
    import: "导入候选",
    verify: "完整性复验",
    repair: "按摘要修复",
    sync: "远程受控同步",
  };

export function isGameAssetJobActive(job: Pick<GameAssetJob, "state">): boolean {
  return job.state === "running" || job.state === "cancelling";
}

export function canPublishGameAssetRelease(
  currentReleaseId: string | null,
  release: Pick<GameAssetState["releases"][number], "releaseId" | "status">,
): boolean {
  return currentReleaseId !== release.releaseId && release.status !== "revoked";
}

export function canExecuteCleanupPlan(
  plan: GameAssetCleanup | null,
  busy: boolean,
): boolean {
  if (!plan || busy) return false;
  return plan.releases.length > 0 || plan.objects.length > 0;
}

export interface GameAssetErrorResolution {
  notice: GameAssetNotice;
  shouldRefetch: boolean;
  shouldClearCleanupPreview: boolean;
}

export function resolveGameAssetError(
  error: unknown,
  label: string,
): GameAssetErrorResolution {
  const status =
    error &&
    typeof error === "object" &&
    "status" in error &&
    typeof (error as { status?: unknown }).status === "number"
      ? (error as { status: number }).status
      : undefined;
  const detail =
    error instanceof Error && error.message ? error.message : undefined;

  if (status === 409) {
    return {
      notice: {
        tone: "warn",
        message: `${label}冲突（409）：${detail ?? "状态已更新"}，已刷新最新状态。`,
      },
      shouldRefetch: true,
      shouldClearCleanupPreview: true,
    };
  }
  return {
    notice: {
      tone: "danger",
      message: detail ?? `${label}失败`,
    },
    shouldRefetch: false,
    shouldClearCleanupPreview: false,
  };
}

export function buildJobFinishedNotice(job: GameAssetJob): GameAssetNotice {
  return {
    tone: job.state === "completed" ? "ok" : "warn",
    message: `${JOB_OP_LABELS[job.operation]}「${job.target}」${JOB_STATE_META[job.state].label}${job.reason ? `（${job.reason}）` : ""}。`,
  };
}

export function buildCleanupFinishedNotice(
  done: GameAssetCleanup,
): GameAssetNotice {
  return {
    tone: "ok",
    message: `已清理 ${done.releases.length} 个版本与 ${done.objects.length} 个对象，释放 ${formatGameAssetBytes(done.bytes)}。`,
  };
}

import type { RoleSummary, TaskRunSummary } from "@xyzw/contracts";

export interface QuickActionProps {
  role: RoleSummary;
  onClose: () => void;
}

export function parseQuickStrictInt(
  raw: string,
  min: number,
  max: number
): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n < min || n > max) return null;
  return n;
}

export const ROLE_RUN_STATUS_META: Record<
  TaskRunSummary["status"],
  { label: string; tone: "neutral" | "accent" | "ok" | "danger" | "warn" }
> = {
  queued: { label: "排队中", tone: "neutral" },
  running: { label: "执行中", tone: "accent" },
  succeeded: { label: "成功", tone: "ok" },
  failed: { label: "失败", tone: "danger" },
  cancelled: { label: "已取消", tone: "warn" },
};

import type { CodeBatchType, FeedbackTicket } from "@xyzw/contracts";

export type AdminTab =
  | "users"
  | "codes"
  | "tickets"
  | "logs"
  | "ops"
  | "assets"
  | "schedules"
  | "system";

export const VALID_ADMIN_TABS: readonly AdminTab[] = [
  "users",
  "codes",
  "tickets",
  "logs",
  "ops",
  "assets",
  "schedules",
  "system",
];

export function parseAdminTab(raw: string | null): AdminTab {
  return VALID_ADMIN_TABS.includes(raw as AdminTab)
    ? (raw as AdminTab)
    : "users";
}

export type CodeFilter = "all" | CodeBatchType;

export const TICKET_STATUS_META: Record<
  FeedbackTicket["status"],
  { label: string; tone: "warn" | "accent" | "ok" }
> = {
  open: { label: "待处理", tone: "warn" },
  in_progress: { label: "处理中", tone: "accent" },
  resolved: { label: "已解决", tone: "ok" },
};

export const LOG_LEVEL_TONE: Record<
  "info" | "warn" | "error",
  "neutral" | "warn" | "danger"
> = {
  info: "neutral",
  warn: "warn",
  error: "danger",
};

export function toDateTimeLocalValue(isoValue: string | null): string {
  if (!isoValue) return "";
  const date = new Date(isoValue);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatUptime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

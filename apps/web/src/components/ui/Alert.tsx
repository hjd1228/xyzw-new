import type { HTMLAttributes } from "react";
import { AlertCircle, CheckCircle2, Info, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/cn";

type AlertTone = "info" | "ok" | "warn" | "danger";

const TONE_STYLES: Record<AlertTone, string> = {
  info: "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]",
  ok: "bg-[var(--status-ok-soft)] text-[var(--status-ok)]",
  warn: "bg-[var(--status-warn-soft)] text-[var(--status-warn)]",
  danger: "bg-[var(--status-danger-soft)] text-[var(--status-danger)]",
};

const TONE_ICONS: Record<AlertTone, typeof Info> = {
  info: Info,
  ok: CheckCircle2,
  warn: ShieldAlert,
  danger: AlertCircle,
};

export interface AlertProps extends HTMLAttributes<HTMLDivElement> {
  tone?: AlertTone;
  title?: string;
}

export function Alert({
  tone = "info",
  title,
  children,
  className,
  ...props
}: AlertProps) {
  const Icon = TONE_ICONS[tone];
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2.5 rounded-[12px] px-3.5 py-3 text-[13px] leading-[18px]",
        TONE_STYLES[tone],
        className
      )}
      {...props}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1 space-y-0.5">
        {title && <div className="font-semibold">{title}</div>}
        <div>{children}</div>
      </div>
    </div>
  );
}

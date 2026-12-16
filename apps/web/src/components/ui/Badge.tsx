import type { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/cn";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-medium whitespace-nowrap",
  {
    variants: {
      tone: {
        neutral:
          "bg-[var(--status-neutral-soft)] text-[var(--status-neutral)]",
        accent:
          "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]",
        ok: "bg-[var(--status-ok-soft)] text-[var(--status-ok)]",
        warn: "bg-[var(--status-warn-soft)] text-[var(--status-warn)]",
        danger: "bg-[var(--status-danger-soft)] text-[var(--status-danger)]",
      },
    },
    defaultVariants: {
      tone: "neutral",
    },
  }
);

export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, tone, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ tone }), className)} {...props} />
  );
}

import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/**
 * Apple Inset Grouped Content Container (Content Layer — opaque, never Liquid Glass).
 */
export function Panel({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-[16px] bg-[var(--surface-panel)] ring-1 ring-[var(--border-subtle)] shadow-[0_1px_2px_rgba(0,0,0,0.03)]",
        className
      )}
      {...props}
    />
  );
}

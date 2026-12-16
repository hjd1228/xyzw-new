import type { InputHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export type InputProps = InputHTMLAttributes<HTMLInputElement>;

export function Input({ className, ...props }: InputProps) {
  return (
    <input
      className={cn(
        "h-11 w-full rounded-[10px] border border-transparent bg-[var(--surface-fill)] px-3.5 text-[16px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-[background-color,border-color,box-shadow] duration-150 focus:border-[var(--accent-primary)] focus:bg-[var(--surface-panel)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/20 disabled:cursor-not-allowed disabled:opacity-45 sm:h-9 sm:text-[14px]",
        className
      )}
      {...props}
    />
  );
}

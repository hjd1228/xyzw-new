import type { ReactNode } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  maxWidthClassName?: string;
}

/**
 * Apple HIG Sheet:
 * - Mobile (compact): bottom-anchored sheet with native grabber pill, elevated dark surface, safe-area inset.
 * - Desktop (regular): centered floating macOS sheet with 20px continuous corners and ambient shadow.
 */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  maxWidthClassName = "sm:max-w-[520px]",
}: DialogProps) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] transition-opacity duration-150" />
        <RadixDialog.Content
          className={cn(
            "fixed z-50 flex flex-col bg-[var(--surface-elevated)] text-[var(--ink-primary)] ring-1 ring-[var(--border-subtle)] shadow-[0_24px_64px_rgba(0,0,0,0.22)] focus:outline-none",
            "inset-x-0 bottom-0 max-h-[88dvh] w-full rounded-t-[24px] pb-safe",
            "sm:inset-auto sm:left-1/2 sm:top-1/2 sm:max-h-[90dvh] sm:w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[20px] sm:pb-0",
            maxWidthClassName
          )}
        >
          <div className="mx-auto mt-2.5 h-[5px] w-9 rounded-full bg-[var(--border-strong)] sm:hidden" />
          <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] px-5 py-4">
            <div className="space-y-1">
              <RadixDialog.Title className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--ink-primary)]">
                {title}
              </RadixDialog.Title>
              {description && (
                <RadixDialog.Description className="text-[13px] leading-[18px] text-[var(--ink-secondary)]">
                  {description}
                </RadixDialog.Description>
              )}
            </div>
            <RadixDialog.Close
              aria-label="关闭弹窗"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface-fill)] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-fill-hover)] hover:text-[var(--ink-primary)] active:scale-95 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </RadixDialog.Close>
          </div>
          <div className="overflow-y-auto overscroll-contain px-5 py-5">
            {children}
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

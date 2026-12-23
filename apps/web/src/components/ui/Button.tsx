import type { ButtonHTMLAttributes } from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/cn";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] font-medium transition-[background-color,border-color,color,transform,opacity] duration-150 ease-out active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 cursor-pointer",
  {
    variants: {
      variant: {
        primary:
          "bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] shadow-xs hover:bg-[var(--accent-primary-hover)] active:opacity-90",
        outline:
          "border border-[var(--accent-primary)]/45 bg-[var(--surface-panel)] text-[var(--accent-primary)] hover:bg-[var(--accent-primary-soft)] active:opacity-90",
        secondary:
          "border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--ink-primary)] hover:bg-[var(--surface-fill)] active:bg-[var(--surface-fill-hover)]",
        ghost:
          "text-[var(--ink-secondary)] hover:bg-[var(--surface-fill)] hover:text-[var(--ink-primary)] active:bg-[var(--surface-fill)]",
        danger:
          "bg-[var(--status-danger-soft)] text-[var(--status-danger)] hover:bg-[var(--status-danger)] hover:text-white active:opacity-90",
        dangerSolid:
          "bg-[var(--status-danger)] text-white shadow-xs hover:opacity-90 active:opacity-85",
      },
      size: {
        sm: "h-9 px-3.5 text-[13px] sm:h-8",
        md: "h-11 px-4 text-[14px] sm:h-9 sm:text-[13px]",
        lg: "h-11 px-5 text-[15px] sm:h-10 sm:text-[14px]",
        icon: "h-10 w-10 p-0 sm:h-8 sm:w-8",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  }
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

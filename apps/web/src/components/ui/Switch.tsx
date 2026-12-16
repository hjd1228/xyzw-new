import { cn } from "@/lib/cn";

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
  id?: string;
}

/**
 * Apple iOS / macOS System Green Toggle Switch.
 */
export function Switch({
  checked,
  onCheckedChange,
  disabled = false,
  label,
  id,
}: SwitchProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "relative inline-flex h-[31px] w-[51px] shrink-0 items-center rounded-full transition-colors duration-200 ease-out cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 sm:h-[24px] sm:w-[40px]",
        checked
          ? "bg-[var(--status-ok-fill)]"
          : "bg-[var(--surface-fill-hover)]"
      )}
    >
      <span
        className={cn(
          "pointer-events-none block h-[27px] w-[27px] rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.2)] transition-transform duration-200 ease-out sm:h-[20px] sm:w-[20px]",
          checked
            ? "translate-x-[22px] sm:translate-x-[18px]"
            : "translate-x-[2px]"
        )}
      />
    </button>
  );
}

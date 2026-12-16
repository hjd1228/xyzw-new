import { cn } from "@/lib/cn";

export interface BrandMarkProps {
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES = {
  sm: "h-7 w-7 rounded-[22.5%]",
  md: "h-9 w-9 rounded-[22.5%]",
  lg: "h-12 w-12 rounded-[22.5%]",
};

export function BrandMark({ size = "sm", className }: BrandMarkProps) {
  return (
    <img
      src="/brand-icon.jpg"
      alt="XYZW 图标"
      draggable={false}
      className={cn(
        "shrink-0 select-none object-cover ring-1 ring-black/10 dark:ring-white/15 shadow-xs",
        SIZE_CLASSES[size],
        className
      )}
    />
  );
}

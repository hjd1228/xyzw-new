import type { HTMLAttributes, PointerEvent } from "react";
import { cn } from "@/lib/cn";

export interface SpotlightCardProps extends HTMLAttributes<HTMLDivElement> {
  featured?: boolean;
}

export function SpotlightCard({
  className,
  featured = false,
  onPointerMove,
  children,
  ...props
}: SpotlightCardProps) {
  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse") {
      const rect = event.currentTarget.getBoundingClientRect();
      event.currentTarget.style.setProperty(
        "--spot-x",
        `${event.clientX - rect.left}px`
      );
      event.currentTarget.style.setProperty(
        "--spot-y",
        `${event.clientY - rect.top}px`
      );
    }
    onPointerMove?.(event);
  };

  return (
    <div
      onPointerMove={handlePointerMove}
      className={cn(
        "xyzw-spotlight-card",
        featured && "ring-1 ring-sky-400/20",
        className
      )}
      {...props}
    >
      <div className="relative z-10 h-full">{children}</div>
    </div>
  );
}

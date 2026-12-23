import { useState } from "react";
import { cn } from "@/lib/cn";
import { resolveSafeAvatarUrl } from "@/features/tokens/roleResourceCache";
import {
  getArenaAvatarFallbackText,
  getArenaLineupTone,
  type ArenaLineupTone,
} from "@/features/game/arena/arenaLogic";

const LINEUP_TONE_CLASS: Record<ArenaLineupTone, string> = {
  info: "bg-[var(--status-info-soft)] text-[var(--status-info)] border-[var(--border-subtle)]",
  ok: "bg-[var(--status-ok-soft)] text-[var(--status-ok)] border-[var(--border-subtle)]",
  danger:
    "bg-[var(--status-danger-soft)] text-[var(--status-danger)] border-[var(--border-subtle)]",
  warn: "bg-[var(--status-warn-soft)] text-[var(--status-warn)] border-[var(--border-subtle)]",
  accent:
    "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--border-strong)]",
  neutral:
    "bg-[var(--status-neutral-soft)] text-[var(--status-neutral)] border-[var(--border-subtle)]",
};

export function ArenaLineupPill({
  lineupType,
  className,
}: {
  lineupType: string | null | undefined;
  className?: string;
}) {
  const label = String(lineupType ?? "").trim() || "未知";
  const tone = getArenaLineupTone(label);
  return (
    <span
      className={cn(
        "inline-flex items-center justify-center rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-none whitespace-nowrap",
        LINEUP_TONE_CLASS[tone],
        className
      )}
    >
      {label}
    </span>
  );
}

export function ArenaDirectionPill({
  direction,
}: {
  direction: "attack" | "defense" | "unknown";
}) {
  const meta =
    direction === "attack"
      ? {
          label: "攻",
          cls: "bg-[var(--status-warn-soft)] text-[var(--status-warn)] border-[var(--border-subtle)]",
        }
      : direction === "defense"
        ? {
            label: "守",
            cls: "bg-[var(--status-info-soft)] text-[var(--status-info)] border-[var(--border-subtle)]",
          }
        : {
            label: "?",
            cls: "bg-[var(--status-neutral-soft)] text-[var(--status-neutral)] border-[var(--border-subtle)]",
          };
  return (
    <span
      className={cn(
        "inline-flex h-6 w-7 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold leading-none",
        meta.cls
      )}
    >
      {meta.label}
    </span>
  );
}

export function ArenaAvatar({
  avatarUrl,
  name,
  size = "sm",
}: {
  avatarUrl?: string | null;
  name?: string | null;
  size?: "sm" | "md";
}) {
  const safeUrl = resolveSafeAvatarUrl(avatarUrl);
  const [failed, setFailed] = useState(false);
  const sizeClass = size === "md" ? "h-8 w-8 text-[12px]" : "h-7 w-7 text-[11px]";

  if (!safeUrl || failed) {
    return (
      <div
        className={cn(
          "flex shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-tinted)] font-bold text-[var(--ink-secondary)]",
          sizeClass
        )}
      >
        {getArenaAvatarFallbackText(name)}
      </div>
    );
  }

  return (
    <img
      src={safeUrl}
      alt={name ?? "玩家头像"}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn(
        "shrink-0 rounded-full border border-[var(--border-subtle)] object-cover",
        sizeClass
      )}
    />
  );
}

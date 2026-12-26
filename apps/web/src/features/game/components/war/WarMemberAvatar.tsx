import { useState } from "react";
import { resolveSafeAvatarUrl } from "@/features/tokens/roleResourceCache";

export function WarMemberAvatar({
  avatarUrl,
  name,
  size = "md",
  tone = "neutral",
}: {
  avatarUrl?: string | null;
  name: string;
  size?: "sm" | "md";
  tone?: "accent" | "warn" | "neutral";
}) {
  const [failed, setFailed] = useState(false);
  const safeUrl = resolveSafeAvatarUrl(avatarUrl);
  const sizeClass = size === "sm" ? "h-5 w-5 text-[9px]" : "h-7 w-7 text-[11px]";
  const toneClass =
    tone === "accent"
      ? "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
      : tone === "warn"
        ? "bg-[var(--status-warn-soft)] text-[var(--status-warn)]"
        : "bg-[var(--surface-fill)] text-[var(--ink-secondary)]";

  if (safeUrl && !failed) {
    return (
      <img
        src={safeUrl}
        alt={name}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className={`${sizeClass} shrink-0 rounded-full border border-[var(--border-subtle)] object-cover`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} ${toneClass} flex shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] font-semibold`}
    >
      {name.slice(0, 1)}
    </div>
  );
}

import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import {
  formatRefreshSummaryText,
  formatResourceNumber,
  formatSignedResourceDelta,
  type FormattedResourceNumber,
  type ResourceRefreshDiff,
} from "@/features/tokens/resourceRefreshDiff";

interface ExactResourceNumberProps {
  formatted: FormattedResourceNumber;
  label: string;
  prefix?: string;
  className?: string;
}

/**
 * Renders a resource number or signed delta.
 * When abbreviated (万/亿), acts as an accessible tap/click button to toggle the exact integer value.
 */
export function ExactResourceNumber({
  formatted,
  label,
  prefix = "",
  className = "",
}: ExactResourceNumberProps) {
  const [showExact, setShowExact] = useState(false);

  if (!formatted.isAbbreviated) {
    return (
      <span className={`font-mono tabular-nums ${className}`}>
        {prefix}
        {formatted.compact}
      </span>
    );
  }

  return (
    <button
      type="button"
      aria-pressed={showExact}
      aria-label={`${label}${prefix}，当前显示${showExact ? `精确值 ${formatted.exact}` : `缩写 ${formatted.compact}，点按查看精确值 ${formatted.exact}`}`}
      title={
        showExact
          ? `${label}精确值：${formatted.exact}（点按切换缩写）`
          : `${label}精确值：${formatted.exact}（点按查看精确值）`
      }
      onClick={(event) => {
        event.stopPropagation();
        setShowExact((prev) => !prev);
      }}
      className={`inline font-mono tabular-nums underline decoration-dotted underline-offset-2 transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] cursor-pointer ${className}`}
    >
      {prefix}
      {showExact ? formatted.exact : formatted.compact}
    </button>
  );
}

interface ResourceRefreshSummaryBarProps {
  diff: ResourceRefreshDiff | null;
  errorMessage: string | null;
  /** Whether the full 23-item change list starts expanded. */
  defaultExpanded?: boolean;
  /** Whether to show an expand/collapse button for the per-resource change list. */
  expandable?: boolean;
  /** Optional wrapper spacing class. */
  className?: string;
}

export function ResourceRefreshSummaryBar({
  diff,
  errorMessage,
  defaultExpanded = false,
  expandable = true,
  className = "",
}: ResourceRefreshSummaryBarProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  if (errorMessage) {
    return (
      <div role="status" aria-live="polite" className={className}>
        <Alert tone="danger">{errorMessage}</Alert>
      </div>
    );
  }

  if (!diff) return null;

  const summaryText = formatRefreshSummaryText(diff);
  const hasChanges = diff.kind === "changed" && diff.changes.length > 0;
  const showDetailList = hasChanges && (expandable ? expanded : true);
  const previewItems = hasChanges && !showDetailList ? diff.changes.slice(0, 3) : [];
  const remainingPreviewCount = hasChanges
    ? Math.max(0, diff.changes.length - previewItems.length)
    : 0;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3.5 py-2.5 text-[12px] ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="font-medium text-[var(--ink-primary)]">
            {summaryText}
          </div>

          {previewItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px]">
              {previewItems.map((item) => {
                const signed = formatSignedResourceDelta(item.diff);
                if (!signed) return null;
                return (
                  <span
                    key={item.key}
                    className="inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <span className="text-[var(--ink-secondary)]">
                      {item.label}
                    </span>
                    <ExactResourceNumber
                      formatted={signed}
                      label={`${item.label}本次增减`}
                      className={`font-semibold ${
                        item.diff < 0
                          ? "text-[var(--status-danger)]"
                          : "text-[var(--status-ok)]"
                      }`}
                    />
                  </span>
                );
              })}
              {remainingPreviewCount > 0 && (
                <span className="text-[11px] text-[var(--ink-muted)]">
                  等共 {diff.changes.length} 项
                </span>
              )}
            </div>
          )}
        </div>

        {hasChanges && expandable && (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-full bg-[var(--surface-fill)] px-2.5 text-[12px] font-medium text-[var(--accent-primary)] transition-colors hover:bg-[var(--surface-fill-hover)] active:scale-95 cursor-pointer"
          >
            <span>
              {expanded ? "收起变动" : `查看全部 ${diff.changes.length} 项`}
            </span>
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        )}
      </div>

      {showDetailList && (
        <div className="mt-2.5 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] pt-1">
          {diff.changes.map((item) => {
            const currentFmt = formatResourceNumber(item.currentValue);
            const signedDiff = formatSignedResourceDelta(item.diff);
            return (
              <div
                key={item.key}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1.5"
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  {item.icon && (
                    <img
                      src={item.icon}
                      alt={item.label}
                      className="h-4 w-4 shrink-0 object-contain"
                      loading="lazy"
                    />
                  )}
                  <span className="font-medium text-[var(--ink-primary)]">
                    {item.label}
                  </span>
                  <ExactResourceNumber
                    formatted={currentFmt}
                    label={`${item.label}当前库存`}
                    className="text-[var(--ink-secondary)]"
                  />
                </div>

                {signedDiff && (
                  <ExactResourceNumber
                    formatted={signedDiff}
                    label={`${item.label}本次刷新变动`}
                    className={`text-[12px] font-semibold ${
                      item.diff < 0
                        ? "text-[var(--status-danger)]"
                        : "text-[var(--status-ok)]"
                    }`}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

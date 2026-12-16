import type {
  ResourceKey,
  ResourceSources,
  ResourcesSnapshot,
} from "@xyzw/contracts";
import {
  CORE_ASSET_METRICS,
  GAMEPLAY_PROP_METRICS,
  GROWTH_MATERIAL_METRICS,
} from "@/features/tokens/constants/resourceIcons";

export interface ResourceDisplayMeta {
  key: ResourceKey;
  label: string;
  icon: string;
}

export const ALL_RESOURCE_METAS: readonly ResourceDisplayMeta[] = [
  ...CORE_ASSET_METRICS,
  ...GROWTH_MATERIAL_METRICS,
  ...GAMEPLAY_PROP_METRICS,
].map((item) => ({
  key: item.key as ResourceKey,
  label: item.label,
  icon: item.icon,
}));

export const RESOURCE_META_MAP = new Map<ResourceKey, ResourceDisplayMeta>(
  ALL_RESOURCE_METAS.map((item) => [item.key, item])
);

export interface FormattedResourceNumber {
  compact: string;
  exact: string;
  isAbbreviated: boolean;
}

export interface ResourceRefreshChange {
  key: ResourceKey;
  label: string;
  icon: string;
  previousValue: number;
  currentValue: number;
  /** Raw integer delta for this refresh: currentValue - previousValue (always non-zero). */
  diff: number;
  /** Server-reported cumulative delta from baseline (never mutated). */
  cumulativeDelta: number | null;
}

export type ResourceRefreshDiffKind =
  | "first-sync"
  | "changed"
  | "unchanged"
  | "uncomparable";

export interface ResourceRefreshDiff {
  kind: ResourceRefreshDiffKind;
  previousSampledAt: string | null;
  currentSampledAt: string;
  changes: ResourceRefreshChange[];
  byKey: ReadonlyMap<ResourceKey, ResourceRefreshChange>;
  comparableCount: number;
  uncomparableCount: number;
}

export type VerifiedResourceSourceKey = keyof ResourceSources;

export interface ResourceSourceBadgeMeta {
  key: VerifiedResourceSourceKey;
  source: string;
  label: string;
  detail: string;
  tone: "ok" | "neutral" | "warn" | "danger";
}

const SOURCE_LABELS: Record<
  VerifiedResourceSourceKey,
  Record<string, { label: string; detail: string; tone: "ok" | "neutral" | "warn" | "danger" }>
> = {
  "salty-fish-coin": {
    coin: {
      label: "role.coin 核实",
      detail: "咸鱼币已从 role.coin 核实（与盐锭 1019 分开）",
      tone: "ok",
    },
    field: {
      label: "字段补充",
      detail: "咸鱼币来自明确同名字段补充",
      tone: "neutral",
    },
    name: {
      label: "名称补充",
      detail: "咸鱼币来自道具名补充",
      tone: "neutral",
    },
    unknown: {
      label: "缺失未知",
      detail: "回包缺少咸鱼币来源，保留未知且不沿用旧值",
      tone: "warn",
    },
    conflict: {
      label: "冲突未知",
      detail: "咸鱼币多个来源数值冲突，保留未知且不沿用旧值",
      tone: "danger",
    },
  },
  "spirit-shell": {
    item: {
      label: "背包 1033 核实",
      detail: "灵贝已从背包道具 1033 核实（与珍珠 1013、盐锭 1019 分开）",
      tone: "ok",
    },
    field: {
      label: "字段补充",
      detail: "灵贝来自明确同名字段补充",
      tone: "neutral",
    },
    name: {
      label: "名称补充",
      detail: "灵贝来自道具名补充",
      tone: "neutral",
    },
    unknown: {
      label: "缺失未知",
      detail: "回包缺少灵贝（1033）来源，保留未知且不沿用旧值",
      tone: "warn",
    },
    conflict: {
      label: "冲突未知",
      detail: "灵贝（1033）来源冲突，保留未知且不沿用旧值",
      tone: "danger",
    },
  },
  "fish-pearl": {
    item: {
      label: "背包 1034 核实",
      detail: "灵珠已从背包道具 1034 核实（与珍珠 1013、盐锭 1019 分开）",
      tone: "ok",
    },
    field: {
      label: "字段补充",
      detail: "灵珠来自明确同名字段补充",
      tone: "neutral",
    },
    name: {
      label: "名称补充",
      detail: "灵珠来自道具名补充",
      tone: "neutral",
    },
    unknown: {
      label: "缺失未知",
      detail: "回包缺少灵珠（1034）来源，保留未知且不沿用旧值",
      tone: "warn",
    },
    conflict: {
      label: "冲突未知",
      detail: "灵珠（1034）来源冲突，保留未知且不沿用旧值",
      tone: "danger",
    },
  },
};

export function isVerifiedResourceSourceKey(
  key: ResourceKey
): key is VerifiedResourceSourceKey {
  return (
    key === "salty-fish-coin" ||
    key === "spirit-shell" ||
    key === "fish-pearl"
  );
}

export function getResourceSourceMeta(
  key: ResourceKey,
  sources?: ResourceSources
): ResourceSourceBadgeMeta | null {
  if (!sources || !isVerifiedResourceSourceKey(key)) return null;
  const source = sources[key];
  const meta = SOURCE_LABELS[key][source];
  if (!meta) return null;
  return {
    key,
    source,
    ...meta,
  };
}

/**
 * Display label when a synced resource snapshot has `value === null`.
 * Never falls back to 0 or previous valid value.
 */
export function formatResourceUnknownLabel(
  key: ResourceKey,
  sources?: ResourceSources
): string {
  const meta = getResourceSourceMeta(key, sources);
  if (meta?.source === "conflict") return "冲突未知";
  if (meta?.source === "unknown") return "缺失未知";
  return "未知";
}

export function formatResourceSampleId(sampleId?: string | null): string | null {
  if (!sampleId) return null;
  return sampleId.slice(0, 8);
}

export const RESOURCE_VERIFICATION_NOTE =
  "核实口径：咸鱼币取自 role.coin，灵贝取自背包 1033，灵珠取自背包 1034（与珍珠 1013、盐锭 1019 严格分开）；缺失或冲突均保留未知，绝不沿用上次有效余额。";

export const MINUS_SIGN = "\u2212";

/** Format a non-negative or signed integer with compact 万/亿 abbreviation and exact string. */
export function formatResourceNumber(val: number): FormattedResourceNumber {
  const abs = Math.abs(val);
  const exact = val.toLocaleString("en-US");
  if (abs >= 1e8) {
    return {
      compact: `${(val / 1e8).toFixed(2)}亿`,
      exact,
      isAbbreviated: true,
    };
  }
  if (abs >= 1e5) {
    return {
      compact: `${(val / 1e4).toFixed(2)}万`,
      exact,
      isAbbreviated: true,
    };
  }
  return {
    compact: exact,
    exact,
    isAbbreviated: false,
  };
}

/** Format a non-zero delta with explicit '+' or typographic '−' sign and exact value. */
export function formatSignedResourceDelta(
  delta: number
): FormattedResourceNumber | null {
  if (delta === 0) return null;
  const sign = delta > 0 ? "+" : MINUS_SIGN;
  const formattedAbs = formatResourceNumber(Math.abs(delta));
  return {
    compact: `${sign}${formattedAbs.compact}`,
    exact: `${sign}${formattedAbs.exact}`,
    isAbbreviated: formattedAbs.isAbbreviated,
  };
}

/**
 * Compute per-resource refresh deltas between a pre-click snapshot and a newly fetched snapshot.
 * - Uses raw integer subtraction (`next.value - previous.value`).
 * - Treats `0` as a valid inventory count; skips any resource where either side is `null` or missing.
 * - Never mutates `delta` (cumulative baseline delta) on either snapshot.
 */
export function computeResourceRefreshDiff(
  previous: ResourcesSnapshot | null,
  next: ResourcesSnapshot
): ResourceRefreshDiff {
  if (!previous) {
    let uncomparableCount = 0;
    for (const item of next.items) {
      if (item.value === null) uncomparableCount += 1;
    }
    return {
      kind: "first-sync",
      previousSampledAt: null,
      currentSampledAt: next.sampledAt,
      changes: [],
      byKey: new Map(),
      comparableCount: 0,
      uncomparableCount,
    };
  }

  const prevMap = new Map<ResourceKey, number | null>();
  for (const item of previous.items) {
    prevMap.set(item.key, item.value);
  }

  const nextMap = new Map<
    ResourceKey,
    { value: number | null; delta: number | null }
  >();
  for (const item of next.items) {
    nextMap.set(item.key, { value: item.value, delta: item.delta });
  }

  const orderedKeys: ResourceKey[] = [];
  const seen = new Set<ResourceKey>();
  for (const meta of ALL_RESOURCE_METAS) {
    orderedKeys.push(meta.key);
    seen.add(meta.key);
  }
  for (const item of next.items) {
    if (!seen.has(item.key)) {
      orderedKeys.push(item.key);
      seen.add(item.key);
    }
  }

  const changes: ResourceRefreshChange[] = [];
  const byKey = new Map<ResourceKey, ResourceRefreshChange>();
  let comparableCount = 0;
  let uncomparableCount = 0;

  for (const key of orderedKeys) {
    const prevValue = prevMap.has(key) ? (prevMap.get(key) ?? null) : null;
    const nextEntry = nextMap.get(key);
    const nextValue = nextEntry ? nextEntry.value : null;

    if (prevValue === null || nextValue === null) {
      uncomparableCount += 1;
      continue;
    }

    comparableCount += 1;
    const diff = nextValue - prevValue;
    if (diff !== 0) {
      const meta = RESOURCE_META_MAP.get(key);
      const change: ResourceRefreshChange = {
        key,
        label: meta?.label ?? key,
        icon: meta?.icon ?? "",
        previousValue: prevValue,
        currentValue: nextValue,
        diff,
        cumulativeDelta: nextEntry?.delta ?? null,
      };
      changes.push(change);
      byKey.set(key, change);
    }
  }

  const kind: ResourceRefreshDiffKind =
    comparableCount === 0
      ? "uncomparable"
      : changes.length === 0
        ? "unchanged"
        : "changed";

  return {
    kind,
    previousSampledAt: previous.sampledAt,
    currentSampledAt: next.sampledAt,
    changes,
    byKey,
    comparableCount,
    uncomparableCount,
  };
}

/** Format a concise Chinese status line for the refresh summary bar. */
export function formatRefreshSummaryText(diff: ResourceRefreshDiff): string {
  const unknownSuffix =
    diff.uncomparableCount > 0
      ? `（另有 ${diff.uncomparableCount} 项无法比较）`
      : "";

  switch (diff.kind) {
    case "first-sync":
      return diff.uncomparableCount > 0
        ? `首次同步，已记录库存（另有 ${diff.uncomparableCount} 项数值未知）`
        : "首次同步，已记录库存";
    case "uncomparable":
      return "暂无可比较数据";
    case "unchanged":
      return `可比较的资源无变化${unknownSuffix}`;
    case "changed": {
      let increased = 0;
      let decreased = 0;
      for (const item of diff.changes) {
        if (item.diff > 0) increased += 1;
        else decreased += 1;
      }
      const parts: string[] = [];
      if (increased > 0) parts.push(`${increased} 项增加`);
      if (decreased > 0) parts.push(`${decreased} 项减少`);
      return `本次刷新：${parts.join("，")}${unknownSuffix}`;
    }
  }
}

export interface RefreshCoordinatorState {
  status: "idle" | "success" | "error";
  roleId: string;
  diff: ResourceRefreshDiff | null;
  errorMessage: string | null;
}

export interface ResourceRefreshExecutor {
  getActiveRoleId: () => string;
  isInFlight: () => boolean;
  setInFlight: (value: boolean) => void;
  nextSequence: () => number;
  isCurrentSequence: (seq: number) => boolean;
  getPreviousSnapshot: () => ResourcesSnapshot | null;
  fetchResources: () => Promise<{ data?: ResourcesSnapshot; error?: unknown }>;
  onResult: (state: RefreshCoordinatorState) => void;
  onSuccessAfterDiff?: () => Promise<void> | void;
  formatError?: (error: unknown) => string;
}

/**
 * Pure, testable refresh coordinator shared across all resource entry points:
 * - Prevents duplicate concurrent requests while in-flight.
 * - Captures the visible snapshot strictly BEFORE invoking `fetchResources()`.
 * - Calls `fetchResources()` exactly once per click.
 * - Ignores late responses after role switch or newer request.
 * - Clears any stale diff on error while preserving the caller's existing snapshot.
 * - Runs optional post-success log refresh strictly AFTER resources succeed.
 */
export async function executeResourceRefresh(
  exec: ResourceRefreshExecutor
): Promise<boolean> {
  if (exec.isInFlight()) return false;

  const targetRoleId = exec.getActiveRoleId();
  const seq = exec.nextSequence();
  const previousSnapshot = exec.getPreviousSnapshot();

  exec.setInFlight(true);
  try {
    const result = await exec.fetchResources();
    if (
      exec.getActiveRoleId() !== targetRoleId ||
      !exec.isCurrentSequence(seq)
    ) {
      return false;
    }

    if (result.error || !result.data) {
      exec.onResult({
        status: "error",
        roleId: targetRoleId,
        diff: null,
        errorMessage: exec.formatError
          ? exec.formatError(result.error)
          : "同步角色资源失败，请确认游戏服连接或角色凭证有效。",
      });
      return false;
    }

    const diff = computeResourceRefreshDiff(previousSnapshot, result.data);
    exec.onResult({
      status: "success",
      roleId: targetRoleId,
      diff,
      errorMessage: null,
    });

    if (exec.onSuccessAfterDiff) {
      await exec.onSuccessAfterDiff();
    }
    return true;
  } catch (error) {
    if (
      exec.getActiveRoleId() !== targetRoleId ||
      !exec.isCurrentSequence(seq)
    ) {
      return false;
    }
    exec.onResult({
      status: "error",
      roleId: targetRoleId,
      diff: null,
      errorMessage: exec.formatError
        ? exec.formatError(error)
        : "同步角色资源失败，请确认游戏服连接或角色凭证有效。",
    });
    return false;
  } finally {
    if (exec.isCurrentSequence(seq)) {
      exec.setInFlight(false);
    }
  }
}

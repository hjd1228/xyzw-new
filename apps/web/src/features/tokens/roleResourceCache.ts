import {
  ResourcesSchema,
  type ResourcesSnapshot,
  type RoleSummary,
} from "@xyzw/contracts";

const STORAGE_KEY = "xyzw.role.resources.v1";
const MAX_CACHED_ROLES = 50;

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function getDefaultStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readAllCached(
  storage: StorageLike | null = getDefaultStorage()
): Record<string, ResourcesSnapshot> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const result: Record<string, ResourcesSnapshot> = {};
    for (const [roleId, entry] of Object.entries(parsed)) {
      const checked = ResourcesSchema.safeParse(entry);
      if (checked.success) {
        result[roleId] = checked.data;
      }
    }
    return result;
  } catch {
    return {};
  }
}

function writeAllCached(
  map: Record<string, ResourcesSnapshot>,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    const entries = Object.entries(map)
      .sort(
        ([, a], [, b]) => Date.parse(b.sampledAt) - Date.parse(a.sampledAt)
      )
      .slice(0, MAX_CACHED_ROLES);
    storage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore quota or privacy mode errors
  }
}

export function readCachedRoleResources(
  roleId: string,
  storage?: StorageLike | null
): ResourcesSnapshot | null {
  if (!roleId) return null;
  const all = readAllCached(storage);
  return all[roleId] ?? null;
}

export function writeCachedRoleResources(
  roleId: string,
  snapshot: ResourcesSnapshot,
  storage?: StorageLike | null
): void {
  if (!roleId) return;
  const checked = ResourcesSchema.safeParse(snapshot);
  if (!checked.success) return;
  const all = readAllCached(storage);
  all[roleId] = checked.data;
  writeAllCached(all, storage);
}

export function removeCachedRoleResources(
  roleId: string,
  storage?: StorageLike | null
): void {
  if (!roleId) return;
  const all = readAllCached(storage);
  if (!(roleId in all)) return;
  delete all[roleId];
  writeAllCached(all, storage);
}

/**
 * Pick the freshest valid resource snapshot across live query, backend role summary,
 * and client localStorage fallback.
 */
export function pickLatestResourceSnapshot(
  ...candidates: Array<ResourcesSnapshot | null | undefined>
): ResourcesSnapshot | null {
  let best: ResourcesSnapshot | null = null;
  let bestTs = Number.NEGATIVE_INFINITY;
  for (const item of candidates) {
    if (!item) continue;
    const ts = Date.parse(item.sampledAt);
    const score = Number.isFinite(ts) ? ts : 0;
    if (!best || score > bestTs) {
      best = item;
      bestTs = score;
    }
  }
  return best;
}

/** Extract trimmed in-game role ID; never exposes internal workspace UUID. */
export function resolveGameRoleId(
  role: Pick<RoleSummary, "gameRoleId">
): string | null {
  const value = role.gameRoleId?.trim();
  return value ? value : null;
}

/** Allow only valid HTTPS avatar URLs for safe rendering. */
export function resolveSafeAvatarUrl(
  avatarUrl: string | null | undefined
): string | null {
  const trimmed = avatarUrl?.trim();
  if (!trimmed || trimmed.length > 1024) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

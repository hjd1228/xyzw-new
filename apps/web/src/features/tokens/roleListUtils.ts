import type { RoleSummary } from "@xyzw/contracts";
import { resolveGameRoleId } from "@/features/tokens/roleResourceCache";
import { formatWxRolePower, hasWxRolePower } from "@/features/tokens/wxRoleDisplay";

export type RoleWithOptionalPower = RoleSummary & {
  power?: number | null;
};

export type RoleSortMode = "power_desc" | "name" | "server" | "custom";

export type RoleStatusFilter = "all" | "running" | "stopped" | "paused_login";

export const ROLE_SORT_LABELS: Record<RoleSortMode, string> = {
  power_desc: "战力降序",
  name: "按名称",
  server: "按区服",
  custom: "自定义排序",
};

/**
 * Formats power for the role overview card:
 * - Real 0 -> "0"
 * - Positive finite number -> 万/亿 formatted string
 * - Missing / null / invalid -> "未知"
 */
export function formatRoleCardPower(power: number | null | undefined): string {
  if (!hasWxRolePower(power)) return "未知";
  return formatWxRolePower(power);
}

/**
 * Stable role sorting:
 * - power_desc: positive descending -> 0 -> unknown (null/undefined), ties preserve original index.
 * - name: zh-CN localeCompare, ties preserve original index.
 * - server: natural numeric localeCompare (S2 before S10), ties preserve original index.
 * - custom: ordered by customOrderIds, unknown/new roles appended at end in original order.
 */
export function sortRoles<T extends RoleWithOptionalPower>(
  roles: readonly T[],
  mode: RoleSortMode,
  customOrderIds: readonly string[] = []
): T[] {
  const indexed = roles.map((role, index) => ({ role, index }));

  if (mode === "power_desc") {
    indexed.sort((a, b) => {
      const aHas = hasWxRolePower(a.role.power);
      const bHas = hasWxRolePower(b.role.power);
      if (aHas && bHas) {
        const diff = (b.role.power as number) - (a.role.power as number);
        if (diff !== 0) return diff;
        return a.index - b.index;
      }
      if (aHas && !bHas) return -1;
      if (!aHas && bHas) return 1;
      return a.index - b.index;
    });
    return indexed.map((entry) => entry.role);
  }

  if (mode === "name") {
    indexed.sort((a, b) => {
      const cmp = a.role.name.localeCompare(b.role.name, "zh-CN", {
        numeric: true,
      });
      return cmp !== 0 ? cmp : a.index - b.index;
    });
    return indexed.map((entry) => entry.role);
  }

  if (mode === "server") {
    indexed.sort((a, b) => {
      const cmp = a.role.server.localeCompare(b.role.server, "zh-CN", {
        numeric: true,
      });
      return cmp !== 0 ? cmp : a.index - b.index;
    });
    return indexed.map((entry) => entry.role);
  }

  // custom sort
  const orderMap = new Map<string, number>();
  customOrderIds.forEach((id, pos) => {
    if (!orderMap.has(id)) orderMap.set(id, pos);
  });
  indexed.sort((a, b) => {
    const aPos = orderMap.get(a.role.id);
    const bPos = orderMap.get(b.role.id);
    if (aPos !== undefined && bPos !== undefined) {
      return aPos - bPos;
    }
    if (aPos !== undefined) return -1;
    if (bPos !== undefined) return 1;
    return a.index - b.index;
  });
  return indexed.map((entry) => entry.role);
}

/**
 * Matches keyword against:
 * - gameRoleId (in-game numeric ID shown & copied from RoleOverviewCard)
 * - internal role UUID (role.id)
 * - role nickname / custom name (role.name)
 * - server (role.server)
 * - group label
 */
export function matchesRoleSearch(
  role: RoleWithOptionalPower,
  rawKeyword: string,
  groupLabel?: string
): boolean {
  const q = rawKeyword.trim().toLowerCase();
  if (!q) return true;

  const gameId = resolveGameRoleId(role);
  if (gameId && gameId.toLowerCase().includes(q)) return true;
  if (role.id.toLowerCase().includes(q)) return true;
  if (role.name.toLowerCase().includes(q)) return true;
  if (role.server.toLowerCase().includes(q)) return true;
  if (groupLabel && groupLabel.toLowerCase().includes(q)) return true;
  return false;
}

export interface SelectionSummary {
  validSelectedIds: string[];
  visibleSelectedIds: string[];
  hiddenSelectedIds: string[];
  allVisibleSelected: boolean;
}

export function resolveSelectionSummary(
  selectedIds: readonly string[],
  allRoles: ReadonlyArray<{ id: string }>,
  filteredRoles: ReadonlyArray<{ id: string }>
): SelectionSummary {
  const allSet = new Set(allRoles.map((r) => r.id));
  const visibleSet = new Set(filteredRoles.map((r) => r.id));
  const validSelectedIds = Array.from(
    new Set(selectedIds.filter((id) => allSet.has(id)))
  );
  const visibleSelectedIds = validSelectedIds.filter((id) => visibleSet.has(id));
  const hiddenSelectedIds = validSelectedIds.filter((id) => !visibleSet.has(id));
  const allVisibleSelected =
    filteredRoles.length > 0 && visibleSelectedIds.length === filteredRoles.length;

  return {
    validSelectedIds,
    visibleSelectedIds,
    hiddenSelectedIds,
    allVisibleSelected,
  };
}

export function resolveServerRoleOrder(
  roles: ReadonlyArray<Pick<RoleSummary, "id" | "sortOrder">>,
  serverOrderIds?: readonly string[]
): string[] {
  if (serverOrderIds && serverOrderIds.length > 0) {
    return Array.from(new Set(serverOrderIds));
  }
  const ordered = roles
    .map((role, index) => ({
      id: role.id,
      sortOrder: role.sortOrder ?? null,
      index,
    }))
    .filter((entry) => entry.sortOrder !== null);
  if (ordered.length === 0) return [];
  ordered.sort((a, b) => {
    const diff = (a.sortOrder as number) - (b.sortOrder as number);
    return diff !== 0 ? diff : a.index - b.index;
  });
  return ordered.map((entry) => entry.id);
}

/**
 * Ensures the PUT /api/v1/roles/order payload contains every current non-deleted role UUID
 * exactly once (appending any newly arrived roles at the end).
 */
export function buildFullRoleOrderPayload(
  draftOrderedIds: readonly string[],
  allRoles: ReadonlyArray<Pick<RoleSummary, "id">>
): string[] {
  const validSet = new Set(allRoles.map((r) => r.id));
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of draftOrderedIds) {
    if (validSet.has(id) && !seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  for (const role of allRoles) {
    if (!seen.has(role.id)) {
      seen.add(role.id);
      result.push(role.id);
    }
  }
  return result;
}

export function areRoleOrdersEqual(
  a: readonly string[],
  b: readonly string[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

const CUSTOM_ORDER_STORAGE_PREFIX = "xyzw_custom_role_order_v1:";

export function loadCustomRoleOrder(userId: string | undefined): string[] {
  if (!userId || typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(
      `${CUSTOM_ORDER_STORAGE_PREFIX}${userId}`
    );
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

export function saveCustomRoleOrder(
  userId: string | undefined,
  ids: readonly string[]
): boolean {
  if (!userId || typeof window === "undefined") return false;
  try {
    const key = `${CUSTOM_ORDER_STORAGE_PREFIX}${userId}`;
    const nextRaw = JSON.stringify(Array.from(new Set(ids)));
    if (window.localStorage.getItem(key) === nextRaw) {
      return false;
    }
    window.localStorage.setItem(key, nextRaw);
    return true;
  } catch {
    // Ignore storage quota / privacy mode errors
    return false;
  }
}

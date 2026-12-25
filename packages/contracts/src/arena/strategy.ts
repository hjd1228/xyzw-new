import { z } from "zod";
import {
  ARENA_DEFAULT_SKIP_LINEUPS,
  ArenaBatchActionSchema,
  ArenaPreferencesPayloadSchema,
  ArenaPreferencesSchema,
  ArenaSmartBattleOptionsSchema,
  type ArenaBatchAction,
  type ArenaPreferencesPayload,
  type ArenaPreferences,
  type ArenaRecordItem,
} from "./arenaWorkspace.js";

export function defaultArenaPreferences(): ArenaPreferencesPayload {
  return {
    formationId: 1,
    fightCount: 3,
    preferredWinRate: null,
    skipLineups: [...ARENA_DEFAULT_SKIP_LINEUPS],
    avoidRoleIds: [],
    avoidHeroIds: [],
    manualLineups: [],
  };
}

const settings = z.union([
  ArenaPreferencesPayloadSchema,
  ArenaPreferencesSchema,
]);
const overrides = ArenaSmartBattleOptionsSchema.pick({
  refreshOnAllSkipped: true,
  restoreTeamAfter: true,
}).extend({ count: ArenaBatchActionSchema.shape.count.optional() });

// Build the exact snapshot to show for confirmation. Never read storage, issue
// commands, create a request ID or silently upgrade an existing request.
export function buildArenaBatchAction(
  preferences: ArenaPreferencesPayload | ArenaPreferences,
  choices: z.input<typeof overrides> = {},
): ArenaBatchAction {
  const p = settings.parse(preferences);
  const chosen = overrides.parse(choices);
  const avoid = {
    ...(p.avoidRoleIds.length && { roleIds: p.avoidRoleIds }),
    ...(p.avoidHeroIds.length && { heroIds: p.avoidHeroIds }),
    ...(p.skipLineups.length && { lineupTypes: p.skipLineups }),
  };
  return ArenaBatchActionSchema.parse({
    actionId: "arena",
    count: chosen.count ?? p.fightCount,
    ...(p.formationId === null
      ? {}
      : {
          teamId: p.formationId,
          restoreTeamAfter: chosen.restoreTeamAfter ?? true,
        }),
    preferredWinRate: p.preferredWinRate,
    refreshOnAllSkipped: chosen.refreshOnAllSkipped ?? false,
    manualLineups: p.manualLineups.map(({ key, lineupType }) => ({
      key,
      lineupType,
    })),
    ...(Object.keys(avoid).length && { avoid }),
  });
}

type Candidate = { roleId: string; name: string | null };
type Stats = { wins: number; total: number };
function historyLookup(
  history: readonly ArenaRecordItem[],
  pool: readonly Candidate[],
) {
  const byId = new Map<string, Stats>(),
    byName = new Map<string, Stats>();
  const identities = new Map<string, Set<string>>();
  function count(store: Map<string, Stats>, key: string, win: boolean) {
    const stats = store.get(key) ?? { wins: 0, total: 0 };
    stats.total++;
    if (win) stats.wins++;
    store.set(key, stats);
  }
  function identify(name: string, id: string) {
    const ids = identities.get(name) ?? new Set<string>();
    ids.add(id);
    identities.set(name, ids);
  }
  for (const player of pool)
    if (player.name) identify(player.name, player.roleId);
  for (const item of history) {
    const id = item.opponentRoleId,
      name = item.opponentName;
    if (name && id) identify(name, id);
    const win = item.isWin ?? (item.scoreDelta ? item.scoreDelta > 0 : null);
    if (win == null) continue;
    if (id) count(byId, id, win);
    if (name) count(byName, name, win);
  }
  return (player: Candidate) => {
    const exact = byId.get(player.roleId);
    if (exact || !player.name) return exact;
    const ids = identities.get(player.name);
    // A reused nickname must not lend another player a win rate.
    if (ids && (ids.size > 1 || !ids.has(player.roleId))) return undefined;
    return byName.get(player.name);
  };
}

// The preview and executor share one order. Ties keep the server's order.
export function sortArenaTargetsByWinRatePreference<T extends Candidate>(
  players: readonly T[],
  threshold: number | null | undefined,
  records: readonly ArenaRecordItem[],
): T[] {
  const stats = historyLookup(records, players);
  return players
    .map((player) => {
      const record = stats(player);
      const total = record?.total ?? 0;
      const rate = record ? (100 * record.wins) / record.total : 0;
      const group = !record ? 1 : threshold != null && rate < threshold ? 2 : 0;
      return { player, rate, total, group };
    })
    .sort(
      (a, b) =>
        a.group - b.group ||
        (a.group === 0 ? b.rate - a.rate || b.total - a.total : 0),
    )
    .map(({ player }) => player);
}

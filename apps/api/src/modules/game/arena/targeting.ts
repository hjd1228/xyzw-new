import { z } from "zod";
import {
  ArenaSmartBattleOptionsSchema,
  sortArenaTargetsByWinRatePreference,
  type ArenaAvoid,
  type ArenaRecordItem,
  type ArenaSmartBattleOptions,
  type ResourceAction,
} from "@xyzw/contracts";
import {
  parseArenaCandidates,
  parseArenaTeam,
  parseOpponent,
} from "@xyzw/protocol";
import type { Send } from "../actions.js";

export interface ArenaSelection {
  options: ArenaSmartBattleOptions;
  history: readonly ArenaRecordItem[];
  selfId: string | null;
  verifyRefresh: () => Promise<void>;
}

export function hasArenaOptions(action: ResourceAction) {
  return (
    action.actionId === "arena" &&
    Object.keys(ArenaSmartBattleOptionsSchema.shape).some((key) =>
      Object.hasOwn(action, key),
    )
  );
}

const numericId = z.int().positive();
const normalize = (value: string) => value.trim().toLowerCase();

export async function chooseArenaTarget(
  send: Send,
  guard: (() => void) | undefined,
  avoid?: ArenaAvoid,
  selection?: ArenaSelection,
) {
  const manual = new Map(
    selection?.options.manualLineups?.map((entry) => [
      entry.key,
      entry.lineupType,
    ]),
  );
  const skipped = new Set(avoid?.lineupTypes?.map(normalize));
  for (const refresh of [false, true]) {
    guard?.();
    const pool = parseArenaCandidates(
      await send("arena_getareatarget", { refresh }),
    );
    guard?.();
    // Refresh can have its own cost. Never count a change during refresh
    // as payment for a fight that has not been issued yet.
    if (refresh && selection) await selection.verifyRefresh();
    if (!pool.length) break;
    const players = selection
      ? sortArenaTargetsByWinRatePreference(
          pool,
          selection.options.preferredWinRate,
          selection.history,
        )
      : pool;
    for (const player of players) {
      const { roleId, name } = player;
      if (roleId === selection?.selfId) continue;
      const targetId = numericId.parse(Number(roleId));
      if (avoid?.roleIds?.includes(targetId)) continue;
      let lineup =
        manual.get(roleId) ??
        (name ? manual.get("name:" + name) : undefined) ??
        player.lineupType;
      if (lineup && skipped.has(normalize(lineup))) continue;
      // Never infer that a player is safe from an incomplete lineup. The old
      // action still skips an unclassified target without making extra reads.
      if (!lineup && skipped.size && !selection) continue;
      if (avoid?.heroIds || (!lineup && skipped.size)) {
        guard?.();
        const raw = await send("role_gettargetteam", { targetId });
        guard?.();
        if (avoid?.heroIds) {
          const { heroes } = parseOpponent(raw, targetId);
          if (
            !heroes.length ||
            heroes.some((h) => avoid.heroIds!.includes(h.heroId))
          )
            continue;
        }
        if (!lineup && skipped.size)
          lineup = parseArenaTeam(raw, roleId).lineupType;
      }
      if (skipped.size && (!lineup || skipped.has(normalize(lineup)))) continue;
      return targetId;
    }
    if (!selection?.options.refreshOnAllSkipped) break;
  }
  if (!avoid && !selection) throw new Error("Missing arena opponent");
  return undefined;
}

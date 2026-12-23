import type { ArenaAvoid } from "@xyzw/contracts";
import {
  checkArenaArea,
  parseArenaTargets,
  parseBattleId,
  parseBattleVersion,
  parseOpponent,
} from "@xyzw/protocol";
import type { Send } from "./actions.js";

export async function readBattleVersion(send: Send) {
  return parseBattleVersion(await send("fight_startlevel"));
}

// Keep the version and receipt history local to a single run, after any team
// switch. Prepare a target before reserving a ticket or logging a write.
export function arenaSession(send: Send, guard?: () => void) {
  let version: number | undefined;
  const battles = new Set<string>();
  return async (avoid?: ArenaAvoid) => {
    guard?.();
    if (version === undefined) {
      const value = await readBattleVersion(send);
      guard?.();
      checkArenaArea(await send("arena_startarea"));
      version = value;
    }
    guard?.();
    const candidates = parseArenaTargets(
      await send("arena_getareatarget", { refresh: false }),
    );
    for (const { targetId, lineupType } of candidates) {
      if (avoid?.roleIds?.includes(targetId)) continue;
      if (
        avoid?.lineupTypes &&
        (!lineupType || avoid.lineupTypes.includes(lineupType))
      )
        continue;
      if (avoid?.heroIds) {
        guard?.();
        const { heroes } = parseOpponent(
          await send("role_gettargetteam", { targetId }),
          targetId,
        );
        if (
          !heroes.length ||
          heroes.some((h) => avoid.heroIds!.includes(h.heroId))
        )
          continue;
      }
      const battleVersion = version;
      let sent = false;
      return async () => {
        guard?.();
        if (sent) throw new Error("Battle already attempted");
        sent = true;
        const result = await send("fight_startareaarena", {
          targetId,
          battleVersion,
        });
        const id = parseBattleId(result, targetId);
        if (battles.has(id)) throw new Error("Repeated arena battle");
        battles.add(id);
        return result;
      };
    }
    if (!avoid) throw new Error("Missing arena opponent");
    return undefined;
  };
}

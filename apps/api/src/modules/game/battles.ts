import { setTimeout as delay } from "node:timers/promises";
import type { ArenaAvoid } from "@xyzw/contracts";
import {
  checkArenaArea,
  parseArenaTargets,
  parseBattleId,
  parseBattleVersion,
  parseOpponent,
} from "@xyzw/protocol";
import type { Send } from "./actions.js";

export const RESOURCE_CONSUME_PACE_MS = 2500;
export const ARENA_HELPER_PACE_MS = 1112;
export const MONTHLY_FISH_PACE_MS = 700;
export const MONTHLY_ARENA_PACE_MS = 1000;
export const ARENA_MIN_LEVEL = 401;

export type PaceWait = (ms: number, signal?: AbortSignal) => Promise<void>;
export const defaultPaceWait: PaceWait = async (ms, signal) => {
  if (ms <= 0) return;
  await delay(ms, undefined, { signal });
};

export function arenaLevelAllowed(roleData: unknown): boolean {
  if (!roleData || typeof roleData !== "object") return true;
  const root = roleData as Record<string, unknown>;
  const role =
    root.role && typeof root.role === "object"
      ? (root.role as Record<string, unknown>)
      : root;
  const raw = role.levelId ?? role.currLevel ?? role.level;
  if (raw === undefined || raw === null) return true;
  const level = Number(raw);
  return !Number.isFinite(level) || level >= ARENA_MIN_LEVEL;
}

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

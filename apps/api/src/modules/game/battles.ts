import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import type { ArenaAvoid } from "@xyzw/contracts";
import {
  checkArenaArea,
  parseBattleId,
  parseBattleVersion,
} from "@xyzw/protocol";
import { chooseArenaTarget, type ArenaSelection } from "./arena/targeting.js";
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

const stage = z.object({
  levelId: z.unknown().optional(),
  currLevel: z.unknown().optional(),
  level: z.unknown().optional(),
});
const levelId = z
  .union([
    z.int(),
    z
      .string()
      .regex(/^\d{1,16}$/)
      .transform(Number),
  ])
  .pipe(z.int().nonnegative());
export function arenaLevelAllowed(
  roleData: unknown,
  requireEvidence = false,
): boolean {
  const body = stage
    .extend({ role: stage.optional() })
    .safeParse(roleData).data;
  const role = body?.role ?? body;
  const raw = role?.levelId ?? role?.currLevel ?? role?.level;
  if (raw == null) return !requireEvidence;
  const level = levelId.safeParse(raw);
  return level.success && level.data >= ARENA_MIN_LEVEL;
}

export async function readBattleVersion(send: Send) {
  return parseBattleVersion(await send("fight_startlevel"));
}

// Keep the version and receipt history local to a single run, after any team
// switch. Prepare a target before reserving a ticket or logging a write.
export function arenaSession(
  send: Send,
  guard?: () => void,
  onLog?: (message: string) => void,
) {
  let version: number | undefined;
  const battles = new Set<string>();
  return async (avoid?: ArenaAvoid, selection?: ArenaSelection) => {
    guard?.();
    if (version === undefined) {
      const value = await readBattleVersion(send);
      guard?.();
      checkArenaArea(await send("arena_startarea"));
      version = value;
    }
    const targetId = await chooseArenaTarget(
      send,
      guard,
      avoid,
      selection,
      onLog,
    );
    if (targetId === undefined) return undefined;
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
  };
}

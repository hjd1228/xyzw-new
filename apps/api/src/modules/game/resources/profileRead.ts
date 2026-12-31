import { GameFailure } from "../../../scheduler/gameFailure.js";
import type { Send } from "../actions.js";
import { defaultPaceWait, type PaceWait } from "../battles.js";

const PROFILE_INTERVAL_MS = 3500;
const PROFILE_BACKOFF_MS = [5000, 10000] as const;
const throttled = "游戏服务拒绝请求（操作太快，请稍后再试）";

export function isGameThrottle(error: unknown) {
  return error instanceof GameFailure && error.rejected && error.message === throttled;
}

export function pacedProfileReader(
  log: (message: string, level: "warn") => void,
  signal?: AbortSignal,
  wait: PaceWait = defaultPaceWait,
) {
  let lastProfile: number | undefined;
  return async (
    send: Send,
    guard: () => void,
    payload?: Record<string, unknown>,
    recoverFirst?: (error: unknown) => Promise<boolean>,
  ) => {
    for (let attempt = 0; ; attempt++) {
      const pause = attempt ? PROFILE_BACKOFF_MS[attempt - 1]! :
        lastProfile === undefined ? 0 : Math.max(0, PROFILE_INTERVAL_MS - (Date.now() - lastProfile));
      if (pause > 0) await wait(pause, signal);
      signal?.throwIfAborted();
      guard();
      lastProfile = Date.now();
      try {
        return await send("role_getroleinfo", payload);
      } catch (error) {
        if (attempt === 0 && recoverFirst && await recoverFirst(error)) {
          signal?.throwIfAborted();
          guard();
          lastProfile = Date.now();
          // The special recovery gets exactly one fresh read. In particular
          // a second error cannot add the regular throttle backoff retries.
          return send("role_getroleinfo", payload);
        }
        const delay = PROFILE_BACKOFF_MS[attempt];
        if (delay === undefined || !isGameThrottle(error)) throw error;
        log("角色查询被限流，等待 " + delay / 1000 + " 秒后仅重试本次查询（" + (attempt + 1) + "/2）", "warn");
      }
    }
  };
}

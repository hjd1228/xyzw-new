import type { GameModuleKey } from "@xyzw/shared";
import { gameDate, type Send } from "../../modules/game/actions.js";
import { defaultPaceWait, type PaceWait } from "../../modules/game/battles.js";
import { pacedProfileReader } from "../../modules/game/resources/profileRead.js";
import { ApiError } from "../../plugins/errorHandler.js";
import { GameFailure } from "../gameFailure.js";
import { taskReads, type ReadFailurePhase } from "./report.js";
import { recoverInitialProfile, type InitialProfileSession } from "./initialProfile.js";

// One per job, shared by its modules. Never reuse a pre-write profile as a
// readback. The session still checks the role lock and pause state on each send.
export function taskCommands(
  log: (message: string, level?: "warn") => void,
  signal: AbortSignal,
  wait: PaceWait = defaultPaceWait,
  startup?: InitialProfileSession,
) {
  let stage = "建立游戏连接";
  let readsOnly = true;
  let issuedCommands = 0;
  const readProfile = pacedProfileReader(log, signal, wait);
  const failures = new WeakMap<Error, { operation: string; readPhase?: ReadFailurePhase }>();

  async function profile(send: Send, payload: Record<string, unknown> | undefined, initial: boolean) {
    const day = gameDate();
    const guard = () => {
      if (day !== gameDate()) throw new Error("Task day changed");
    };
    let recovering = false;
    const session = initial ? startup : undefined;
    const result = await readProfile(send, guard, payload, session ? async error => {
      recovering = await recoverInitialProfile(error, session, guard, wait, signal, log);
      return recovering;
    } : undefined);
    if (recovering && session) {
      signal.throwIfAborted();
      guard();
      session.check();
      log("首查补查成功，继续本轮任务");
    }
    return result;
  }

  function forModule(module: GameModuleKey, send: Send): Send {
    stage = module;
    return async (command, payload) => {
      const operation = module + " / " + command;
      stage = operation;
      const read = taskReads.has(command);
      // Fail conservatively: a write can reach the server without a reply.
      if (!read) readsOnly = false;
      const readPhase = readsOnly ? "before-write" : "after-write";
      const initial = ++issuedCommands === 1 && readsOnly;
      try {
        const data =
          command === "role_getroleinfo"
            ? await profile(send, payload, initial)
            : await send(command, payload);
        log("已收到回包 " + command);
        return data;
      } catch (error) {
        if (command === "role_getroleinfo" && error instanceof GameFailure && error.rejected) {
          const code = ["200350", "400340"].find(value => error.message === "游戏服务拒绝请求（错误码 " + value + "）");
          if (code) log("角色资料查询被拒（" + code + "）· 请求序号 " + issuedCommands + " · " +
            (readPhase === "before-write" ? "尚未下发写操作" : "此前可能已有写操作，本轮不重放"), "warn");
        }
        // A failed write may be followed by a successful verification read
        // or formation restore before the original exception is rethrown.
        if (error instanceof Error) failures.set(error, {
          operation,
          readPhase: read && (error instanceof GameFailure ||
            (error instanceof ApiError && error.code === "PROTOCOL_ERROR")) ? readPhase : undefined,
        });
        throw error;
      }
    };
  }
  return {
    forModule,
    failedAt: (error: unknown) =>
      (error instanceof Error && failures.get(error)?.operation) || stage,
    readFailurePhase: (error: unknown) =>
      error instanceof Error ? failures.get(error)?.readPhase : undefined,
    get readsOnly() {
      return readsOnly;
    },
  };
}

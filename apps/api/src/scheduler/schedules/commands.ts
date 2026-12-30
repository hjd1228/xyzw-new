import type { GameModuleKey } from "@xyzw/shared";
import { gameDate, type Send } from "../../modules/game/actions.js";
import { defaultPaceWait, type PaceWait } from "../../modules/game/battles.js";
import { pacedProfileReader } from "../../modules/game/resources/profileRead.js";
import { taskReads } from "./report.js";

// One per job, shared by its modules. Never reuse a pre-write profile as a
// readback. The session still checks the role lock and pause state on each send.
export function taskCommands(
  log: (message: string, level?: "warn") => void,
  signal: AbortSignal,
  wait: PaceWait = defaultPaceWait,
) {
  let stage = "建立游戏连接";
  let readsOnly = true;
  const readProfile = pacedProfileReader(log, signal, wait);
  const failures = new WeakMap<Error, string>();

  function profile(send: Send, payload?: Record<string, unknown>) {
    const day = gameDate();
    return readProfile(send, () => {
      if (day !== gameDate()) throw new Error("Task day changed");
    }, payload);
  }

  function forModule(module: GameModuleKey, send: Send): Send {
    stage = module;
    return async (command, payload) => {
      const operation = module + " / " + command;
      stage = operation;
      if (!taskReads.has(command)) readsOnly = false;
      try {
        const data =
          command === "role_getroleinfo"
            ? await profile(send, payload)
            : await send(command, payload);
        log("已收到回包 " + command);
        return data;
      } catch (error) {
        // A failed write may be followed by a successful verification read
        // or formation restore before the original exception is rethrown.
        if (error instanceof Error) failures.set(error, operation);
        throw error;
      }
    };
  }
  return {
    forModule,
    failedAt: (error: unknown) =>
      (error instanceof Error && failures.get(error)) || stage,
    get readsOnly() {
      return readsOnly;
    },
  };
}

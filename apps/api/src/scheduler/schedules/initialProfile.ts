import { eq } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import type { Role } from "../../db/schema/roles.js";
import { configs } from "../../db/schema/workbench.js";
import type { PaceWait } from "../../modules/game/battles.js";
import { paused, readSettings } from "../../modules/roles/settings.js";
import { conflict } from "../../plugins/errorHandler.js";
import { GameFailure } from "../gameFailure.js";

export type InitialProfileSession = {
  connected: () => boolean;
  check: () => void;
  reconnect: (check: () => void) => Promise<void>;
};

export function initialProfileSession(opts: {
  db: Db; original: () => Role; role: () => Role; available: () => boolean;
  connected: () => boolean; disconnect: () => Promise<void>; connect: (role: Role) => Promise<void>;
}): InitialProfileSession {
  const enabled = (id: string) => opts.db.select({ enabled: configs.enabled }).from(configs)
    .where(eq(configs.roleId, id)).get()?.enabled;
  function checkRole() {
    if (!opts.available()) throw conflict();
    const current = opts.role(), original = opts.original();
    if (!current.autoTaskEnabled || !enabled(current.id) || paused(readSettings(opts.db, current)) ||
        current.server !== original.server || current.encrypted !== original.encrypted ||
        (original.gameRoleId !== null && current.gameRoleId !== original.gameRoleId))
      throw conflict();
    return current;
  }
  return {
    connected: opts.connected,
    check: checkRole,
    async reconnect(check) {
      try {
        await opts.disconnect();
      } catch {
        throw new GameFailure("首查恢复时连接清理失败");
      }
      check();
      await opts.connect(checkRole());
    },
  };
}

export async function recoverInitialProfile(
  error: unknown,
  session: InitialProfileSession,
  guard: () => void,
  wait: PaceWait,
  signal: AbortSignal,
  log: (message: string, level?: "warn") => void,
) {
  if (!(error instanceof GameFailure)) return false;
  const rejectedQuery = error.rejected && error.message === "游戏服务拒绝请求（错误码 200350）";
  const transport = !error.rejected && (error.message === "指令超时" || error.message === "等待游戏回包时连接断开" ||
    (error.message === "连接不可用或队列已满" && !session.connected()));
  if ((!rejectedQuery && !transport) || (rejectedQuery && !session.connected())) return false;
  const check = () => {
    signal.throwIfAborted();
    guard();
    session.check();
  };
  check();
  const seconds = 10 + Math.floor(Math.random() * 11);
  log((transport ? "首查传输中断" : "首查被拒（200350）") + "，等待 " + seconds +
    (transport ? " 秒后最多重连一次并仅补查角色资料" : " 秒后仅在原连接补查一次角色资料"), "warn");
  await wait(seconds * 1000, signal);
  check();
  if (transport) await session.reconnect(check);
  else if (!session.connected()) return false;
  check();
  return true;
}

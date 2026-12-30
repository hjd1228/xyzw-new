import { randomUUID } from "node:crypto";
import { and, eq, desc, ne, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../../db/client.js";
import type { Role } from "../../db/schema/roles.js";
import { jarResetOperations } from "../../db/schema/jar.js";
import { iso } from "../../plugins/auth.js";
import { readProfileRoleId } from "../../modules/wechat/direct.js";
import { gameDate, type Send } from "../../modules/game/actions.js";
import { defaultPaceWait, type PaceWait } from "../../modules/game/battles.js";
import { GameFailure } from "../gameFailure.js";
import { jarRole, saveJarSnapshot, pendingJarPhases, JAR_RESET_COOLDOWN_MS } from "./jarResetStore.js";

const timer = z.object({ role: z.object({ bottleHelpers: z.object({
  helperStopTime: z.int().nonnegative().max(253402300799),
}) }) });
const receipt = z.object({ success: z.literal(true).optional() });
export async function readJarTimer(db: Db, role: Role, send: Send, check: () => void = () => {}) {
  check();
  const data = await send("role_getroleinfo");
  check();
  const identity = readProfileRoleId(data);
  const current = jarRole(db, role.id);
  if (!identity || (current.gameRoleId && identity !== current.gameRoleId) || current.server !== role.server)
    throw new Error("Jar identity changed");
  const stopTime = timer.parse(data).role.bottleHelpers.helperStopTime;
  saveJarSnapshot(db, role, identity, stopTime);
  return { stopTime, identity };
}

export async function resetJar(opts: {
  db: Db; role: Role; send: Send; enabled: () => boolean;
  operationId?: string; runId?: string; wait?: PaceWait;
  log?: (message: string, level?: "warn") => void;
}) {
  const { db, role, send, enabled } = opts;
  const operationId = opts.operationId ?? randomUUID(), log = opts.log ?? (() => {});
  const day = gameDate();
  const check = () => { if (!enabled() || gameDate() !== day) throw new Error("Jar plan changed"); };
  const match = and(eq(jarResetOperations.roleId, role.id), eq(jarResetOperations.operationId, operationId));
  const own = db.select().from(jarResetOperations).where(match).get();
  if (own && own.phase !== "queued") {
    if (own.phase !== "completed" && own.phase !== "resolved") throw new Error("发条本批次结果未确认，未重复重置");
    log("本批次发条操作已处理，未重复重置"); return { skipReason: "本批次发条操作已处理" };
  }
  const before = await readJarTimer(db, role, send, check);
  let minimumStopTime = before.stopTime;
  let recoveredOperationId: string | undefined;
  const same = and(eq(jarResetOperations.roleId, role.id), eq(jarResetOperations.server, role.server),
    eq(jarResetOperations.gameRoleId, before.identity));
  const other = db.select().from(jarResetOperations).where(and(same,
    ne(jarResetOperations.operationId, operationId), inArray(jarResetOperations.phase, [...pendingJarPhases])))
    .orderBy(desc(jarResetOperations.updatedAt)).get();
  if (other) {
    if (before.stopTime > Math.floor(Date.now() / 1000)) {
      db.update(jarResetOperations).set({ phase: "resolved", afterStopTime: before.stopTime,
        message: "已核验计时正在运行，旧操作不重放", updatedAt: iso() })
        .where(and(eq(jarResetOperations.roleId, role.id), eq(jarResetOperations.operationId, other.operationId))).run();
      log("已核验计时正在运行，旧操作不重放", "warn");
      if (own) db.update(jarResetOperations).set({ phase: "resolved", gameRoleId: before.identity,
        message: "旧操作已核验，本次未重复重置", updatedAt: iso() }).where(match).run();
      return { skipReason: "旧操作已核验，本次未重复重置" };
    }
    // A verified stopped timer with no possible unconfirmed start is
    // recoverable. Uncertain starts stay blocked even if it now shows zero.
    if (other.phase !== "stop_confirmed") throw new Error("发条旧操作未确认，未重复停止或启动，请核对游戏状态");
    minimumStopTime = Math.max(minimumStopTime, other.beforeStopTime ?? 0);
    recoveredOperationId = other.operationId;
  }
  const lastSuccess = db.select().from(jarResetOperations).where(and(same,
    eq(jarResetOperations.phase, "completed"))).orderBy(desc(jarResetOperations.updatedAt)).get();
  if (lastSuccess && Date.parse(lastSuccess.updatedAt) + JAR_RESET_COOLDOWN_MS > Date.now()) {
    log("发条重置成功后5分钟冷却，本次未重复重置");
    if (own) db.update(jarResetOperations).set({ phase: "resolved", gameRoleId: before.identity,
      message: "5分钟冷却，未重复重置", updatedAt: iso() }).where(match).run();
    return { skipReason: "发条重置成功后5分钟冷却，本次未重复重置" };
  }
  const legacy = db.$client.prepare("SELECT day FROM daily_actions WHERE role_id=? AND key='living.refillJarClock'").get(role.id) as { day: string } | undefined;
  if (legacy?.day === day) {
    const message = "旧版当日发条尝试标记仍保留，本次仅核验计时";
    if (own) db.update(jarResetOperations).set({ phase: "resolved", gameRoleId: before.identity, message, updatedAt: iso() }).where(match).run();
    log(message, "warn");
    return { skipReason: message };
  }
  let phase: typeof jarResetOperations.$inferInsert["phase"] = recoveredOperationId ? "stop_confirmed" : "reserved";
  const values = { roleId: role.id, operationId, runId: opts.runId ?? null,
    server: role.server, gameRoleId: before.identity, phase,
    beforeStopTime: minimumStopTime, afterStopTime: null,
    message: recoveredOperationId ? "发条恢复启动已占位，来源 " + recoveredOperationId : "发条重置已占位", updatedAt: iso() };
  db.transaction(() => {
    // Keep the confirmed-stop evidence until its successor is durable.
    if (recoveredOperationId)
      db.update(jarResetOperations).set({ phase: "resolved", message: "已交由新操作 " + operationId + " 仅恢复启动", updatedAt: iso() })
        .where(and(same, eq(jarResetOperations.operationId, recoveredOperationId))).run();
    if (own) db.update(jarResetOperations).set(values).where(match).run();
    else db.insert(jarResetOperations).values(values).run();
  });
  const set = (phase: typeof jarResetOperations.$inferInsert["phase"], message: string, afterStopTime?: number) => {
    db.update(jarResetOperations).set({ phase, message, updatedAt: iso(), ...(afterStopTime !== undefined ? { afterStopTime } : {}) }).where(match).run();
    log(message);
  };
  const read = async () => {
    const next = await readJarTimer(db, role, send, check);
    if (next.identity !== before.identity) throw new Error("Jar identity changed");
    return next.stopTime;
  };
  let startRejected = false;
  try {
    log("发条重置前剩余 " + Math.max(0, before.stopTime - Math.floor(Date.now() / 1000)) + " 秒");
    if (before.stopTime > Math.floor(Date.now() / 1000)) {
      check(); phase = "stop_sent"; set(phase, "已下发停止发条，等待确认");
      receipt.parse(await send("bottlehelper_stop", { bottleType: -1 }));
      if (await read() > Math.floor(Date.now() / 1000)) throw new Error("Jar stop unconfirmed");
      phase = "stop_confirmed"; set(phase, "发条停止已回读确认");
      await (opts.wait ?? defaultPaceWait)(500);
    }
    check(); phase = "start_sent"; set(phase, "已下发启动发条，等待确认");
    try {
      receipt.parse(await send("bottlehelper_start", { bottleType: -1 }));
    } catch (error) {
      // Only a rejection of the write itself proves the start did not apply.
      startRejected = error instanceof GameFailure && error.rejected;
      if (startRejected) phase = "stop_confirmed";
      throw error;
    }
    const after = await read();
    if (after <= Math.floor(Date.now() / 1000) || after < minimumStopTime) throw new Error("Jar timer unconfirmed");
    set("completed", "发条主动重置已回读确认，剩余 " + Math.max(0, after - Math.floor(Date.now() / 1000)) + " 秒", after);
    return { jar: { helperStopTime: after, remaining: Math.max(0, after - Math.floor(Date.now() / 1000)) } };
  } catch (error) {
    const message = startRejected ? "游戏拒绝启动发条；下次核验计时后可仅恢复启动"
      : phase === "stop_sent" ? "发条停止结果未确认，未重发，需核对游戏状态"
      : phase === "stop_confirmed" ? "发条已停止，尚未确认启动，需恢复"
      : phase === "start_sent" ? "发条启动结果未确认，未重发，需核对游戏状态" : "发条重置条件变化，未执行";
    const safePhase = phase === "reserved" ? "failed" : phase;
    db.update(jarResetOperations).set({ phase: safePhase, message, updatedAt: iso() }).where(match).run();
    log(message, "warn");
    if (error instanceof GameFailure) throw error;
    throw new Error(message);
  }
}

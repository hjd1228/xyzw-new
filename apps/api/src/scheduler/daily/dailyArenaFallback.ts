import { z } from "zod";
import { gameDate, type Send } from "../../modules/game/actions.js";
import { arenaLevelAllowed, arenaSession, freeArenaRemaining } from "../../modules/game/battles.js";
import { formation } from "../../modules/game/formation.js";
import { monthlyPeriod } from "../../modules/game/monthly.js";
import { readAssets } from "../../modules/game/resources.js";
import { readDailyPolicyBalances } from "./dailyPriorityChests.js";
import { readProfileRoleId } from "../../modules/wechat/direct.js";
import { progressToday } from "../../modules/task-control/dailyStatus.js";
import type { Settings } from "../shops.js";

const stamp = z.object({ role: z.object({ dailyTask: z.object({ dailyTime: z.int().positive() }) }) });
export async function runDailyArenaWithTicket(
  send: Send, settings: Settings, day: string, initial: unknown,
  enabled: () => boolean, reserve: () => boolean,
  log: (message: string, level?: "warn") => void,
): Promise<"done" | "attempted" | { skipReason: string }> {
  const slot = settings()["daily.arenaFormation"];
  const expected = readProfileRoleId(initial);
  if (!expected) throw new Error("竞技场角色身份未核实");
  const initialStamp = stamp.parse(initial).role.dailyTask.dailyTime;
  const guard = () => {
    if (gameDate() !== day || !monthlyPeriod().arenaOpen || !enabled() ||
        !settings()["daily.arena"] || settings()["daily.arenaFormation"] !== slot)
      throw new Error("Arena plan changed");
  };
  const read = async () => {
    const data = await send("role_getroleinfo");
    guard();
    if (readProfileRoleId(data) !== expected) throw new Error("竞技场角色身份变化");
    if (stamp.parse(data).role.dailyTask.dailyTime !== initialStamp) throw new Error("Arena day changed");
    const progress = progressToday(data);
    if (!progress) throw new Error("Missing arena daily progress");
    const tickets = readDailyPolicyBalances(data, ["arena-ticket"])[0]!.value;
    const diamond = readAssets(data).diamond;
    if (diamond === null || diamond === undefined) throw new Error("Missing arena diamond balance");
    return { tickets, diamond,
      free: freeArenaRemaining(data), done: progress[13] === -1 || (progress[13] ?? 0) >= 1,
      levelOk: arenaLevelAllowed(data, true) };
  };
  guard();
  const before = await read();
  if (before.done) { log("每日竞技场目标已完成，不额外挑战"); return { skipReason: "每日竞技场目标已完成，不额外挑战" }; }
  if (!before.levelOk || ((before.free ?? 0) <= 0 && before.tickets < 1)) {
    log("竞技场关卡未核实，或免费额度未知/已用完且没有门票，已跳过", "warn");
    return { skipReason: "竞技场关卡未核实，或免费额度未知/已用完且没有门票" };
  }
  try {
    return await formation(send, slot, async () => {
      const fight = await arenaSession(send, guard)();
      if (!fight) { log("竞技场暂无可挑战对手，已跳过"); return { skipReason: "竞技场暂无可挑战对手" }; }
      const fresh = await read();
      if (fresh.done) { log("准备期间日常目标已完成，不重复挑战"); return { skipReason: "准备期间日常目标已完成，不重复挑战" }; }
      if (!fresh.levelOk || fresh.tickets !== before.tickets || fresh.diamond !== before.diamond ||
          (before.free !== null && fresh.free !== null && before.free !== fresh.free) ||
          ((fresh.free ?? 0) <= 0 && fresh.tickets < 1)) {
        log("准备期间竞技场额度、门票或资料变化，已跳过", "warn");
        return { skipReason: "准备期间竞技场额度、门票或资料变化" };
      }
      if (!reserve()) return "attempted" as const;
      log((fresh.free ?? 0) > 0 ? "竞技场优先免费挑战1场" : "竞技场使用已授权的最多1张现有门票");
      await fight();
      const after = await read();
      const spent = fresh.tickets - after.tickets;
      if (after.diamond !== fresh.diamond || spent < 0 || spent > 1 ||
          ((fresh.free ?? 0) > 0 && spent !== 0))
        throw new Error("竞技场门票或钻石消耗未按授权上限确认");
      if (!after.done) throw new Error("Arena daily progress not confirmed");
      log("每日竞技场已回读确认1场，消耗门票 " + spent + " 张，目标已完成");
      return "done" as const;
    }, guard);
  } catch (error) {
    if (error instanceof Error && ["Missing arena opponent", "Missing arena area evidence"].includes(error.message)) {
      log("竞技场无可用目标或分区未就绪，已跳过", "warn"); return { skipReason: "竞技场无可用目标或分区未就绪" };
    }
    throw error;
  }
}

import { z } from "zod";
import type { Db } from "../../db/client.js";
import { gameDate, type Send } from "../../modules/game/actions.js";
import { defaultPaceWait, type PaceWait } from "../../modules/game/battles.js";
import { shanghaiDay } from "../../modules/game/reports.js";
import type { Settings } from "../shops.js";
import { rewardCheckpoint } from "./rewardCheckpoint.js";
import type { TaskObservation } from "../../modules/task-control/taskObservations.js";

const GOAL = 5;
const MIN_GAP_MS = 5000;
const durations = { "3h5m": 11100, "4h5m": 14700, "6h5m": 21900, "8h5m": 29100, "12h": 43200 };
export function hangupRewardSeconds(duration: keyof typeof durations) { return durations[duration]; }
const uint = z.int().nonnegative().max(253402300799);
const profile = z.object({ role: z.object({
  dailyTask: z.object({ dailyTime: uint.positive(), complete: z.record(z.string(), z.int().min(-1)) }).optional(),
  hangUp: z.object({ lastTime: uint }).optional(),
}) });
export class HangupCheckPending extends Error {}

export async function claimHangupRewards(opts: {
  db: Db; id: string; send: Send; settings: Settings; wait?: PaceWait;
  fill: boolean; initial?: unknown; expectedStamp?: number;
  observe?: (result: TaskObservation) => void;
  log: (message: string, level?: "warn") => void;
}) {
  const { db, id, send, settings, fill, initial, wait = defaultPaceWait, log } = opts;
  const day = gameDate(), date = day.replaceAll("/", "-");
  const check = () => { if (gameDate() !== day) throw new Error("Reward claim day changed"); };
  const ledger = rewardCheckpoint(db, id, "hangup", day, fill);
  const inspect = (raw: unknown) => {
    check();
    const role = profile.parse(raw).role;
    const lastTime = role.hangUp?.lastTime;
    const task = role.dailyTask;
    const stamp = task && shanghaiDay(task.dailyTime * 1000) === date && task.dailyTime * 1000 <= Date.now()
      ? task.dailyTime : undefined;
    const n = stamp === undefined ? undefined : task!.complete[5] ?? 0;
    const count = n === -1 ? GOAL : n;
    return { timer: lastTime && lastTime * 1000 <= Date.now() ? lastTime * 1000 : 0, count, stamp };
  };
  const read = async () => inspect(await send("role_getroleinfo"));
  const enabled = () => settings()[fill ? "daily.claimHangup5" : "daily.claimHangup"];
  let state = initial === undefined ? await read() : inspect(initial);
  const expectedStamp = opts.expectedStamp ?? state.stamp;
  const skip = (skipReason: string, notApplicable = false) => {
    if (!fill && notApplicable) opts.observe?.({ status: "not_applicable", detail: skipReason });
    return { skipReason };
  };
  const pending = () => new Error("Hangup claim pending verification");

  for (let sent = 0; sent < (fill ? GOAL : 1); sent++) {
    if (!enabled()) return skip("挂机领取设置已关闭");
    if (fill && state.stamp !== expectedStamp) throw new Error("Hangup claim state unavailable");
    if (fill && state.count !== undefined && state.count >= GOAL) {
      log("挂机奖励次数已达 5/5，无需补领");
      return sent ? undefined : skip("挂机奖励次数已达 5/5");
    }
    if (!state.timer || (fill && state.count === undefined)) {
      if (fill) throw new Error("Hangup claim state unavailable");
      return skip("未取得有效的挂机计时");
    }
    let elapsed = Date.now() - state.timer;
    if (fill) {
      const pause = MIN_GAP_MS - elapsed;
      if (pause > 0) {
        await wait(pause);
        const fresh = await read();
        if (fresh.count !== undefined && state.count !== undefined && fresh.count < state.count)
          throw new Error("Hangup claim state unavailable");
        state = fresh;
        elapsed = Date.now() - state.timer;
        if (!state.timer || state.stamp !== expectedStamp || state.count === undefined || elapsed < MIN_GAP_MS)
          throw new Error("Hangup claim state unavailable");
        if (state.count >= GOAL) return sent ? undefined : skip("挂机奖励次数已达 5/5");
      }
    } else {
      const seconds = hangupRewardSeconds(settings()["daily.hangupDuration"]);
      if (elapsed < seconds * 1000)
        return skip("挂机时长未达到设定的领取门槛", true);
      // The initial daily profile can be old by the time this task is reached.
      if (initial !== undefined) {
        state = await read();
        if (!state.timer) return skip("未取得有效的挂机计时");
        if (Date.now() - state.timer < hangupRewardSeconds(settings()["daily.hangupDuration"]) * 1000)
          return skip("挂机时长未达到设定的领取门槛", true);
      }
    }
    if (!enabled()) return skip("挂机领取设置已关闭");
    if (!fill) opts.observe?.({ status: "pending_verification", detail: "已达到领取时长，等待游戏回读" });
    if (!ledger.reconcile(state) || !ledger.begin(state))
      throw new HangupCheckPending("已有挂机领取记录待核对，本步未下发领取指令");
    let after: Awaited<ReturnType<typeof read>>;
    try {
      const receipt = await send("system_claimhangupreward");
      if (z.object({ success: z.literal(false) }).safeParse(receipt).success) throw pending();
      after = await read();
      if (after.timer <= state.timer || (fill && (after.stamp !== state.stamp || after.count !== state.count! + 1)))
        throw pending();
      ledger.confirm(state, after.timer);
    } catch (error) {
      log("挂机领取结果待核对，下次先回读官方进度，不重发本步", "warn");
      throw error;
    }
    if (!fill) {
      log("已回读确认挂机奖励领取，挂机计时已更新");
      opts.observe?.({ status: "completed", detail: "已回读确认挂机计时更新" });
      return;
    }
    log("已回读确认挂机奖励进度 " + after.count + "/5");
    if (after.count === GOAL) return;
    state = after;
  }
}

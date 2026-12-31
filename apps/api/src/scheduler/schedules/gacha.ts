import { z } from "zod";
import type { Db } from "../../db/client.js";
import type { Role } from "../../db/schema/roles.js";
import type { Send } from "../../modules/game/actions.js";
import { shanghaiDay } from "../../modules/game/reports.js";
import { runFreeGacha } from "../progress.js";
import { runAutomation } from "../automation/runner.js";
import { reserveOnce } from "../automation/reservation.js";
import type { Definitions } from "../automation/definitions.js";
import type { Settings } from "../shops.js";
import { observeTasks } from "../../modules/task-control/taskObservations.js";

const cycle = z.object({ role: z.object({ dailyTask: z.object({
  dailyTime: z.int().positive().max(253402300799),
}) }) });
const uncertain = "本轮扭蛋资格未确认，未抽取";
export async function runScheduledGacha(opts: {
  db: Db; role: Role; send: Send; settings: Settings; definitions: Definitions;
  keys: ReadonlySet<string>; log: (message: string, level?: "warn") => void;
}) {
  const { db, role, send, settings, definitions, keys, log } = opts;
  const observe = observeTasks(db, role);
  const now = Date.now(), date = shanghaiDay(now);
  let partial: string | undefined;
  if (keys.has("event.gachaWorkshop") && settings()["event.gachaWorkshop"]) {
    const initial = await send("role_getroleinfo");
    const stamp = cycle.safeParse(initial).data?.role.dailyTask.dailyTime;
    if (stamp && stamp * 1000 <= Date.now() && shanghaiDay(stamp * 1000) === date && shanghaiDay() === date) {
      await runFreeGacha(send, settings, stamp, new Date(now + 28800000).getUTCDay(),
        () => reserveOnce(db, role.id, "event.gachaWorkshop", date.replaceAll("-", "/")), (message, level) => {
          log(message, level);
          if (level === "warn") partial = uncertain;
        }, definitions, initial, result => observe("event.gachaWorkshop", result));
    } else {
      log("免费扭蛋资格未确认：未取得同一周期的当日资料，未抽取", "warn");
      partial = uncertain;
    }
  }
  if (keys.has("event.gachaClaimTotal") && settings()["event.gachaClaimTotal"] && shanghaiDay() === date) {
    const failure = await runAutomation(db, role, "daily-tasks", send, definitions, (message, level) => {
      if (level === "warn" && message.startsWith("event.gachaClaimTotal "))
        partial ??= "扭蛋累抽档位待核对，未重复领取";
      log(message, level);
    }, new Set(["event.gachaClaimTotal"]));
    partial = failure ?? partial;
  }
  return partial;
}

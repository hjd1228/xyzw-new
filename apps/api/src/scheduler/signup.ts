import { z } from "zod";
import type { Send } from "../modules/game/actions.js";
import { shanghaiDay } from "../modules/game/reports.js";
import type { Settings } from "./shops.js";
import type { TaskObservation } from "../modules/task-control/taskObservations.js";

const memberId = z
  .union([
    z.int().positive(),
    z.string().regex(/^[1-9]\d{0,31}$/),
    z.bigint().positive(),
  ])
  .transform(String);
const legion = z.object({
  id: memberId,
  members: z.record(z.string(), z.object({ job: z.int().optional() })),
  signUp: z.record(z.string(), z.unknown()).optional(),
  statistics: z.record(z.string(), z.unknown()).optional(),
});
const field = z.object({
  info: z
    .object({
      phase: z.string().min(1).max(64),
      signupStartTime: z.int().positive(),
      signupEndTime: z.int().positive(),
    })
    .nullish(),
});
type SignupKey = "club.saltWarSignup" | "club.peachSignup";
export async function signup(
  send: Send,
  key: SignupKey,
  settings: Settings,
  reserve: () => boolean,
  observe?: (result: TaskObservation) => void,
) {
  const peach = key === "club.peachSignup";
  const day = shanghaiDay();
  const windowOpen = () => {
    const time = new Date(Date.now() + 28800000);
    const minute = time.getUTCMinutes();
    return (
      shanghaiDay() === day &&
      time.getUTCDay() === (peach ? 0 : 6) &&
      time.getUTCHours() === 17 &&
      minute >= 20 &&
      minute < 55 &&
      settings()[key]
    );
  };
  if (!windowOpen()) return;
  const { role } = z
    .object({ role: z.object({ roleId: memberId, legionId: memberId }) })
    .parse(await send("role_getroleinfo"));
  const read = async () =>
    peach
      ? z.object({ legion }).parse(await send("legion_getpayloadlegioninfo"))
          .legion
      : z.object({ info: legion }).parse(await send("legion_getinfo")).info;
  const group = await read();
  const job = group.members[role.roleId]?.job;
  if (group.id !== role.legionId || (job !== 1 && job !== 2)) return;
  let phase = day.slice(2).replaceAll("-", "");
  if (!peach) {
    const { info } = field.parse(await send("legion_getbattlefield"));
    const seconds = Date.now() / 1000;
    if (
      !info ||
      seconds < info.signupStartTime ||
      seconds >= info.signupEndTime
    )
      return;
    phase = info.phase;
    if (!group.signUp) return;
    if (Object.hasOwn(group.signUp, phase)) {
      observe?.({ status: "completed", detail: "游戏服确认本期已报名" });
      return;
    }
  } else {
    const signed = group.statistics?.["payload:war:sign:up"];
    if (!group.statistics) return;
    if (signed !== undefined && z.int().nonnegative().parse(signed) === Number(phase))
      observe?.({ status: "completed", detail: "游戏服确认本期已报名" });
    if (signed !== undefined && z.int().nonnegative().parse(signed) >= Number(phase)) return;
  }
  if (!windowOpen() || !reserve()) return;
  observe?.({ status: "pending_verification", detail: "已进入报名操作，等待游戏回读" });
  await send(peach ? "legion_payloadsignup" : "legion_signup");
  const after = await read();
  const confirmed = peach
    ? after.statistics?.["payload:war:sign:up"] === Number(phase)
    : Object.hasOwn(after.signUp ?? {}, phase);
  if (!confirmed || after.id !== group.id)
    throw new Error("Club signup unconfirmed");
  observe?.({ status: "completed", detail: "已回读确认本期报名" });
}

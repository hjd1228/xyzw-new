import { z } from "zod";
import type {
  ArenaAvoid,
  RoleAction,
  MonthlyStopSchema,
} from "@xyzw/contracts";
import type { Send } from "./actions.js";
import { formation } from "./formation.js";
import { shanghaiDay } from "./reports.js";

type Fill = Extract<RoleAction, { actionId: "monthly.fill" }>;
type Reason = z.infer<typeof MonthlyStopSchema>;
const count = z.int().nonnegative();
const progressSchema = z.object({
  myMonthInfo: z.object({ "2": z.object({ num: count }) }),
  myArenaInfo: z.object({ num: count }),
});
const record = z.record(z.string(), z.unknown());
export function monthlyPeriod(now = Date.now()) {
  const time = new Date(now + 28800000);
  const hour = time.getUTCHours();
  return {
    date: shanghaiDay(now),
    day: time.getUTCDate(),
    days: new Date(
      Date.UTC(time.getUTCFullYear(), time.getUTCMonth() + 1, 0),
    ).getUTCDate(),
    arenaOpen: hour >= 6 && hour < 22,
  };
}
export async function readProgress(send: Send) {
  const data = record.parse(await send("activity_get"));
  const body = data.body === undefined ? data : record.parse(data.body);
  const { myMonthInfo, myArenaInfo } = progressSchema.parse(
    body.activity ?? body,
  );
  return { fish: myMonthInfo["2"].num, arena: myArenaInfo.num };
}
export async function monthlyStatus(send: Send) {
  const progress = await readProgress(send);
  return { period: monthlyPeriod(), progress };
}

async function targetsForArena(send: Send) {
  const response = await send("arena_getareatarget");
  const targets = Array.isArray(response)
    ? { list: response }
    : record.parse(response);
  const candidates = targets.rankList ??
    targets.roleList ??
    targets.targets ??
    targets.targetList ??
    targets.list ?? [targets];
  return Array.isArray(candidates)
    ? candidates
    : Object.values(record.parse(candidates));
}
export async function opponent(send: Send) {
  const first = record.parse((await targetsForArena(send))[0]);
  return count.positive().parse(first.roleId ?? first.id ?? first.targetId);
}
const teamSlot = z.object({
  heroId: count.positive().optional(),
  id: count.positive().optional(),
});
const team = z.record(z.string().regex(/^[0-4]$/), teamSlot);
export async function filteredArena(send: Send, avoid: ArenaAvoid) {
  const candidates = z
    .array(record)
    .max(500)
    .parse(await targetsForArena(send));
  for (const row of candidates) {
    const targetId = count
      .positive()
      .parse(row.roleId ?? row.id ?? row.targetId);
    if (avoid.roleIds?.includes(targetId)) continue;
    if (avoid.lineupTypes) {
      const type = z
        .string()
        .trim()
        .min(1)
        .max(48)
        .safeParse(row.lineupType ?? row.lineup ?? row.teamType);
      if (!type.success || avoid.lineupTypes.includes(type.data)) continue;
    }
    if (avoid.heroIds) {
      const data = z
        .object({
          roleBattleTeam: z.object({ battleTeam: team }).optional(),
          teamInfo: z.object({ team }).optional(),
        })
        .parse(await send("role_gettargetteam", { targetId }));
      const heroes = Object.values(
        data.roleBattleTeam?.battleTeam ?? data.teamInfo?.team ?? {},
      );
      const excluded = avoid.heroIds;
      if (
        !heroes.length ||
        heroes.some((hero) => {
          const id = hero.heroId ?? hero.id;
          return !id || excluded.includes(id);
        })
      )
        continue;
    }
    await send("fight_startareaarena", { targetId });
    return true;
  }
  return false;
}
export async function arena(send: Send) {
  const targetId = await opponent(send);
  return send("fight_startareaarena", { targetId });
}

type ScheduledFishing = { enabled: () => boolean; reserve: () => boolean };
export async function fillMonthly(
  send: Send,
  input: Fill,
  scheduled?: ScheduledFishing,
) {
  const period = monthlyPeriod();
  const month = period.date.slice(0, 7);
  const crossedMonth = () => shanghaiDay().slice(0, 7) !== month;
  const completed = { fish: 0, arena: 0 };
  let progress = await readProgress(send);
  const finish = (stoppedReason?: Reason) => ({
    period: crossedMonth() ? period : monthlyPeriod(),
    progress,
    completed,
    stoppedReason,
  });
  if (crossedMonth()) return finish("period_changed");
  const fishGoal = scheduled
    ? Math.ceil((320 * period.day) / period.days)
    : 320;
  let reserved = false;
  async function fill(key: "fish" | "arena"): Promise<Reason | undefined> {
    const goal = key === "fish" ? fishGoal : 240;
    while (progress[key] < goal && completed[key] < input[key]) {
      if (crossedMonth()) return "period_changed";
      if (scheduled) {
        if (period.date !== shanghaiDay()) return "period_changed";
        if (!scheduled.enabled()) return;
        if (!reserved) {
          if (!scheduled.reserve()) return;
          reserved = true;
        }
      }
      const n = Math.min(
        key === "fish" ? 10 : 1,
        goal - progress[key],
        input[key] - completed[key],
      );
      if (key === "fish") {
        await send("artifact_lottery", {
          type: 1,
          newFree: true,
          lotteryNumber: n,
        });
      } else {
        if (!monthlyPeriod().arenaOpen) return "arena_closed";
        const targetId = await opponent(send);
        if (crossedMonth()) return "period_changed";
        if (!monthlyPeriod().arenaOpen) return "arena_closed";
        await send("fight_startareaarena", { targetId });
      }
      if (crossedMonth()) return "period_changed";
      const after = await readProgress(send);
      if (crossedMonth()) return "period_changed";
      const gain = after[key] - progress[key];
      const regressed =
        after.arena < progress.arena || after.fish < progress.fish;
      progress = after;
      completed[key] += Math.max(0, Math.min(n, gain));
      if (gain !== n || regressed) return "progress_mismatch";
    }
  }
  const reason = await fill("fish");
  if (reason || !input.arena || progress.arena >= 240) return finish(reason);
  if (!monthlyPeriod().arenaOpen) return finish("arena_closed");
  const stop = input.teamId
    ? await formation(send, input.teamId, () => fill("arena"))
    : await fill("arena");
  return finish(stop);
}

import cron, { type ScheduledTask } from "node-cron";
import { and, eq } from "drizzle-orm";
import type { RoleSettingValues } from "@xyzw/contracts";
import type { Db } from "../../db/client.js";
import { dailyActions, dailySnapshots } from "../../db/schema/game.js";
import { shanghaiDay } from "../../modules/game/reports.js";
import { monthlyPeriod } from "../../modules/game/monthly.js";
import { dailyProgressConditions } from "../../modules/task-control/dailyStatus.js";

export const DAILY_CATCHUP_CRON = "20,50 * * * *";
const dayMs = 24 * 3600000;
type DailyKey = (typeof dailyProgressConditions)[number][1];
const keys = dailyProgressConditions.map(([, key]) => key);

// All date fields are invariant within one Shanghai day. Find the most recent
// eligible clock time, then use the original task's exact weekday/date rules.
function lastToday(task: ScheduledTask, at: number, midnight: number) {
  const { hour, minute } = cron.parse(task.getPattern());
  let latest = -1;
  for (const h of hour) for (const m of minute) {
    const candidate = midnight + (h * 60 + m) * 60000;
    if (candidate <= at && candidate > latest) latest = candidate;
  }
  return latest >= midnight && task.match(new Date(latest)) ? latest : undefined;
}

export function dailyDueToday(
  at: number, plans: Iterable<{ task: ScheduledTask; switches: Set<string>; roles: Set<string> }>,
  managed: ReadonlySet<string>,
) {
  const midnight = Date.parse(shanghaiDay(at) + "T00:00:00+08:00");
  const global = new Map<string, number>(), byRole = new Map<string, number>();
  const localKeys = keys.filter(key => !managed.has(key));
  for (const { task, switches, roles } of plans) {
    const daily = keys.filter(key => switches.has(key));
    const roleDue = localKeys.length && roles.size;
    if (!daily.length && !roleDue) continue;
    const when = lastToday(task, at, midnight);
    if (when === undefined) continue;
    for (const key of daily) global.set(key, Math.max(when, global.get(key) ?? 0));
    if (roleDue) for (const id of roles) byRole.set(id, when);
  }
  return (id: string, dailyEnabled: boolean): ReadonlyMap<string, number> => {
    const local = dailyEnabled ? byRole.get(id) : undefined;
    if (local === undefined) return global;
    const due = new Map(global);
    for (const key of localKeys) due.set(key, local);
    return due;
  };
}

export function dailyCatchupKeys(db: Db, id: string, values: RoleSettingValues,
  due: ReadonlyMap<string, number>, now = Date.now(),
) {
  if (!due.size) return [];
  const day = shanghaiDay(now), reservationDay = day.replaceAll("-", "/");
  const midnight = Date.parse(day + "T00:00:00+08:00");
  const snapshot = db.select({ progress: dailySnapshots.progress }).from(dailySnapshots)
    .where(and(eq(dailySnapshots.roleId, id), eq(dailySnapshots.day, day))).get();
  const reserved = new Set(db.select({ key: dailyActions.key }).from(dailyActions)
    .where(and(eq(dailyActions.roleId, id), eq(dailyActions.day, reservationDay))).all().map(r => r.key));
  const local = new Date(now + 8 * 3600000);
  return dailyProgressConditions.flatMap(([condition, key, target]): DailyKey[] => {
    const when = due.get(key);
    if (!values[key] || when === undefined || when < midnight || when >= midnight + dayMs || when > now)
      return [];
    // Logging in needs no independent command. If the server has already
    // provided today's profile, another login-only session isn't a repair.
    if (key === "daily.loginOnce" && snapshot) return [];
    const value = snapshot?.progress[condition] ?? 0;
    const goal = key === "daily.recruitEnable" ? Math.min(target, Number(values["daily.recruitTimes"])) : target;
    if (value === -1 || value >= goal) return [];
    if (key === "daily.claimHangup5" && !values["daily.claimHangup"]) return [];
    if (key === "daily.collectAnyJar" && values["daily.jarSaveMode"]) return [];
    if (key === "daily.arena" && !monthlyPeriod(now).arenaOpen) return [];
    if (key === "daily.arena" && reserved.has("daily.arena.formation." + values["daily.arenaFormation"])) return [];
    if (key === "daily.blackMarket" && values["daily.blackMarketFridayNoon"] && local.getUTCDay() === 5 && local.getUTCHours() < 12) return [];
    // A whole-task reservation can't prove a repeat is safe. The chest and
    // hangup ledgers perform their own readback before authorizing a new step.
    if (reserved.has(key) && key !== "daily.openBoxes3" && key !== "daily.claimHangup5") return [];
    return [key];
  });
}

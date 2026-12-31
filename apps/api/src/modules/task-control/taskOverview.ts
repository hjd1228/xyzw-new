import cron from "node-cron";
import { eq } from "drizzle-orm";
import { TaskOverviewGroupKeySchema, TaskOverviewSchema, type TaskOverviewGroupKey, type TaskOverviewItem } from "@xyzw/contracts";
import type { Db } from "../../db/client.js";
import type { Role } from "../../db/schema/roles.js";
import { configs, systemTaskSchedules } from "../../db/schema/workbench.js";
import { iso } from "../../plugins/auth.js";
import { shanghaiDay } from "../game/reports.js";
import { readSettings } from "../roles/settings.js";
import { readAutomation } from "../roles/automationApproval.js";
import { taskOverviewCatalog, type TaskOverviewDefinition } from "./taskOverviewCatalog.js";
import { taskOverviewEvidence, type TaskOverviewEvidence } from "./taskOverviewEvidence.js";
import { readTaskObservations } from "./taskObservations.js";

const dayMs = 86400000;
const minuteMs = 60000;
const midnight = (day: string) => Date.parse(day + "T00:00:00+08:00");
const timeLabel = (ms: number) => iso(ms + 8 * 3600000).slice(11, 16);
const maxExpandedSlots = 24;

function ranges(date: string): Record<TaskOverviewGroupKey, [number, number]> {
  const day = midnight(date);
  const week = day - ((new Date(date).getUTCDay() + 6) % 7) * dayMs;
  const month = midnight(date.slice(0, 7) + "-01");
  const nextMonth = new Date(month + 8 * 3600000);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  return { daily: [day, day + dayMs], weekly: [week, week + 7 * dayMs],
    monthly: [month, nextMonth.getTime() - 8 * 3600000], event: [day, day + dayMs] };
}

function cronTimes(expression: string, from: number, until: number, singlePerDay: boolean) {
  // Our saved scheduler accepts five numeric fields. Use node-cron's own
  // parsed lists and its AND rule for day-of-month and weekday.
  if (expression.trim().split(/\s+/).length !== 5 || !cron.validate(expression)) return [];
  const { hour, minute, dayOfMonth, month, dayOfWeek } = cron.parse(expression);
  const times = [...new Set(hour.flatMap(h => minute.map(m => (h * 60 + m) * minuteMs)))].sort((a, b) => a - b);
  const slots: number[] = [];
  for (let day = from; day < until; day += dayMs) {
    const local = new Date(day + 8 * 3600000);
    if (!month.includes(local.getUTCMonth() + 1) || !dayOfMonth.includes(local.getUTCDate()) ||
      !(dayOfWeek.includes(local.getUTCDay()) || (local.getUTCDay() === 0 && dayOfWeek.includes(7)))) continue;
    for (const t of singlePerDay ? times.slice(0, 1) : times) slots.push(day + t);
  }
  return slots;
}

function fromEvidence(item: TaskOverviewItem, evidence?: TaskOverviewEvidence) {
  if (!evidence) return item;
  return { ...item, status: evidence.status, observedAt: evidence.observedAt,
    progress: evidence.progress ?? null, detail: evidence.detail ?? item.detail };
}

export function readTaskOverview(db: Db, role: Role, date: string, cronEnabled: boolean, now = Date.now()) {
  const today = shanghaiDay(now), historical = date !== today;
  const dateStart = midnight(date), asOf = Math.min(now, dateStart + dayMs - 1);
  const span = ranges(date);
  const start = Math.min(...Object.values(span).map(x => x[0]));
  const saved = readTaskObservations(db, role, start, asOf);
  const legacy = taskOverviewEvidence(db, role, { from: shanghaiDay(start), to: date, date, now });
  const values = historical ? null : readSettings(db, role).values;
  const rolePlan = historical ? null : db.select().from(configs).where(eq(configs.roleId, role.id)).get();
  const options = historical ? null : readAutomation(db, role).approval.options;
  const overrides = new Map((historical ? [] : db.select().from(systemTaskSchedules).all()).map(r => [r.taskKey, r]));
  const occurrences = new Map<string, number[]>();
  function observationsIn(key: string, from: number, until: number) {
    return (saved.get(key) ?? []).filter(o => Date.parse(o.observedAt) >= from && Date.parse(o.observedAt) < until);
  }
  function latestInBatch(key: string, from: number, until: number) {
    const batches = new Map<string, ReturnType<typeof observationsIn>[number]>();
    for (const entry of observationsIn(key, from, until)) {
      batches.delete(entry.batch);
      batches.set(entry.batch, entry);
    }
    return [...batches.values()];
  }
  const patternTimes = (expression: string, from: number, until: number, once: boolean) => {
    const key = JSON.stringify([expression, from, until, once]);
    const prior = occurrences.get(key);
    if (prior) return prior;
    const result = cronTimes(expression, from, until, once);
    occurrences.set(key, result);
    return result;
  };
  function evidence(def: TaskOverviewDefinition, from: number, until: number) {
    if (from > asOf) return;
    const observations = def.group === "monthly" ? observationsIn(def.key, from, until) : latestInBatch(def.key, from, until);
    // A confirmed independent action remains complete if a later check
    // finds no reward left. Accumulating monthly targets use the latest count.
    return (def.group === "monthly" ? observations.findLast(r => r.progress !== undefined) :
      observations.findLast(r => r.status === "completed")) ?? observations.at(-1) ?? legacy(def.key, from, until);
  }

  const groups = TaskOverviewGroupKeySchema.options.map(group => {
    const [from, until] = span[group];
    const items: TaskOverviewItem[] = [];
    for (const def of taskOverviewCatalog) {
      if (def.group !== group) continue;
      const base: TaskOverviewItem = { key: def.key, label: def.label, periodLabel: "本周期",
        dueAt: null, observedAt: null, status: "no_evidence", counted: false, progress: null, detail: def.note ?? null };
      if (historical) {
        // Never apply today's switches or cron back to a historical day. Keep
        // only positive observations; repeated jobs retain individual rows.
        if (def.cadence === "each") {
          const start = group === "weekly" ? from : dateStart;
          const seen = latestInBatch(def.key, start, asOf + 1);
          const latest = new Map<string, (typeof seen)[number]>();
          for (const entry of seen) {
            const slot = def.perDay ? shanghaiDay(Date.parse(entry.observedAt)) : entry.batch;
            if (latest.get(slot)?.status !== "completed" || entry.status === "completed") latest.set(slot, entry);
          }
          const past = def.key === "living.refillJarClock" ? legacy.jarHistory() : [...latest.values()];
          past.slice(-maxExpandedSlots).forEach((o, index) => items.push(fromEvidence({ ...base,
            key: def.key + ":history:" + index, periodLabel: shanghaiDay(Date.parse(o.observedAt)) + " " + timeLabel(Date.parse(o.observedAt)) }, o)));
        } else {
          const snapshot = evidence(def, from, until);
          if (snapshot) items.push(fromEvidence(base, snapshot));
        }
        continue;
      }
      const override = overrides.get(def.timingKey ?? def.key) ??
        (def.key === "living.normalFishMonthly" ? overrides.get("living.normalFish") : undefined);
      const allowed = (!def.settingsKey || values?.[def.settingsKey] === true) &&
        (!def.parent || values?.[def.parent] === true) && (!def.option || Boolean(options?.[def.option]));
      // Options-only extras run on the role plan, not a per-switch override.
      const effectiveOverride = def.option ? undefined : override;
      const enabled = cronEnabled && role.autoTaskEnabled && rolePlan?.enabled && allowed &&
        (effectiveOverride ? effectiveOverride.enabled : rolePlan.enabledModules.includes(def.module ?? "daily-tasks"));
      if (!enabled) {
        const snapshot = evidence(def, from, until);
        items.push(snapshot ? fromEvidence(base, snapshot) : { ...base, status: "disabled", detail: "本角色或本项自动计划未开启" });
        continue;
      }
      if (def.applicable && values && !def.applicable(values)) {
        items.push({ ...base, status: "not_applicable", detail: def.note ?? "当前角色设置不适用" });
        continue;
      }
      const times = patternTimes(effectiveOverride?.cronExpression ?? rolePlan.cronExpression, from, until,
        Boolean(def.perDay || (def.cadence !== "each" && !def.window && !def.settingsWindow)));
      const allowedTimes = times.filter(at => def.window?.(at) !== false && (!values || def.settingsWindow?.(at, values) !== false));
      if (!allowedTimes.length) {
        const snapshot = evidence(def, from, until);
        items.push(snapshot ? fromEvidence(base, snapshot) : { ...base, status: "not_applicable", detail: def.note ?? "本周期没有符合开放窗口的计划" });
        continue;
      }
      if (def.cadence === "each" && allowedTimes.length > maxExpandedSlots) {
        // Do not misreport a minute-level polling cron as hundreds of missions.
        const snapshot = evidence(def, from, until);
        items.push(fromEvidence({ ...base, detail: "计划过密，仅展示最近记录，不计入轮次统计" }, snapshot));
        continue;
      }
      const slots = def.cadence === "each" ? allowedTimes : [allowedTimes[0]!];
      slots.forEach((at, index) => {
        const each = def.cadence === "each";
        const windowEnd = each ? Math.min(slots[index + 1] ?? until, midnight(shanghaiDay(at)) + dayMs,
          def.key === "living.refillJarClock" ? at + 15 * minuteMs : Infinity) : until;
        const snapshot = evidence(def, each ? (def.perDay ? midnight(shanghaiDay(at)) : at) : from, windowEnd);
        const periodLabel = each || group === "daily" || group === "event"
          ? (group === "weekly" ? shanghaiDay(at).slice(5) + " " : "") + timeLabel(at) : group === "weekly" ? "本周" : "本月";
        const row = fromEvidence({ ...base, key: each ? def.key + ":" + at : def.key,
          dueAt: iso(at), periodLabel, status: at > now ? "not_due" : "no_evidence" }, snapshot);
        row.counted = row.status !== "not_applicable" && (at <= now || snapshot?.status === "completed") &&
          (!def.requiresEvidenceForEligibility || snapshot !== undefined);
        if (!snapshot && at <= now && def.requiresEvidenceForEligibility)
          row.detail = def.note ?? "等待游戏服核验活动或角色资格，暂不计入";
        items.push(row);
      });
    }
    const counted = historical ? items : items.filter(row => row.counted);
    return { key: group, from: shanghaiDay(from), to: shanghaiDay(until - 1),
      total: historical ? null : counted.length, completed: counted.filter(row => row.status === "completed").length, items };
  });
  return TaskOverviewSchema.parse({ roleId: role.id, date, groups });
}

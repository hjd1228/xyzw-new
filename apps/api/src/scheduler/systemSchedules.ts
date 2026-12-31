import cron, { type ScheduledTask } from "node-cron";
import { and, eq, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { JAR_SCHEDULE_KEY } from "./jar/jobs.js";
import type { GameModuleKey } from "@xyzw/shared";
import {
  SYSTEM_SCHEDULE_DEFAULTS,
  type SystemScheduleItem,
  type SystemSchedules,
  type SystemSwitchSchedule,
  type UpdateTaskScheduleRequest,
} from "@xyzw/contracts";
import type { Db } from "../db/client.js";
import {
  configs,
  systemSchedules,
  systemTaskSchedules,
} from "../db/schema/workbench.js";
import { roles, type Role } from "../db/schema/roles.js";
import { paused, readSettings } from "../modules/roles/settings.js";
import { iso } from "../plugins/auth.js";
import { ApiError } from "../plugins/errorHandler.js";
import { users } from "../db/schema/auth.js";
import { readAutomation } from "../modules/roles/automationApproval.js";
import { shanghaiDay } from "../modules/game/reports.js";
import { GACHA_KEYS, scheduledPlan, type ScheduleScope } from "./schedules/plan.js";
import { createScheduleAdmission, MINUTE_MS, type Occurrence } from "./schedules/admission.js";
import { DAILY_CATCHUP_CRON, dailyCatchupKeys, dailyDueToday } from "./schedules/dailyCatchup.js";

export const invalidSchedule = () =>
  new ApiError(400, "VALIDATION_ERROR", "请检查五段 Cron 表达式与任务模块");
export function validateCron(value: string) {
  const expression = value.split(/\s+/).join(" ");
  const fields = expression.split(" ");
  if (
    fields.length !== 5 ||
    !fields.every((field) =>
      field
        .split(",")
        .every((part) =>
          /^(?:\*|\d{1,2}(?:-\d{1,2})?)(?:\/[1-9]\d?)?$/.test(part),
        ),
    ) ||
    !cron.validate(expression)
  )
    throw invalidSchedule();
  return expression;
}

type Timer = {
  task: ScheduledTask;
  roles: Set<string>;
  switches: Set<string>;
};

function describeDispatchError(err: unknown) {
  if (err instanceof z.ZodError) {
    const detail = err.issues
      .slice(0, 5)
      .map((issue) => {
        const path = issue.path.length ? issue.path.join(".") : "root";
        return `${issue.code}(${path})`;
      })
      .join(", ");
    return { errorName: "ZodError", reason: detail || "validation_failed" };
  }
  if (err instanceof Error) {
    return {
      errorName: err.name || "Error",
      reason: err.message.slice(0, 200),
    };
  }
  return { errorName: "UnknownError", reason: "non_error_thrown" };
}

export function createSystemSchedulesController(opts: {
  app: FastifyInstance;
  db: Db;
  cronEnabled: boolean;
  isClosing: () => boolean;
  isMaintenance: () => boolean;
  gameBusy: (roleId: string) => boolean;
  start: (role: Role, modules: GameModuleKey[], scope?: ScheduleScope) => Promise<void>;
}) {
  const { app, db, cronEnabled, isClosing, isMaintenance, gameBusy, start } =
    opts;
  const timers = new Map<string, Timer>();
  const rolePatterns = new Map<string, string>();
  const managed = new Set<string>();
  const lastRun = new Map<string, number>();
  const lastCatchupRun = new Map<string, number>();
  let catchupTimer: ScheduledTask | undefined;
  let lastTick = -1, lastCatchupTick = -1;
  const admission = createScheduleAdmission({
    isClosing,
    attempt,
    expired({ roleId, jar, afterJar, gacha, afterGacha, catchupDue }) {
      app.log.warn({ roleId }, jar
        ? "发条延后超过15分钟或已跨日，未确认重置"
        : gacha ? "扭蛋延后超过15分钟或已跨日，未执行"
        : afterGacha ? "扭蛋后的其他任务超过15分钟或已跨日，已跳过"
        : afterJar ? "发条后的其他任务超过15分钟或已跨日，已跳过"
        : catchupDue ? "日常补跑本轮等待超时，下一检查时段重新核对" : "延后任务超过5分钟或已跨日，已跳过");
    },
  });

  function eligibleRoles(id?: string) {
    return db.select({ role: roles, modules: configs.enabledModules })
      .from(roles).innerJoin(users, eq(users.id, roles.userId))
      .innerJoin(configs, eq(configs.roleId, roles.id))
      .where(and(isNull(roles.deletedAt), eq(users.status, "active"),
        eq(roles.autoTaskEnabled, true), eq(configs.enabled, true),
        id === undefined ? undefined : eq(roles.id, id)));
  }
  function ordinaryPlan(
    role: Role, modules: GameModuleKey[], values: ReturnType<typeof readSettings>["values"],
    rolePlan: boolean, due: ReadonlySet<string>,
    omitGacha = false,
  ) {
    if (!managed.size) return { modules, scope: undefined };
    // A newly enabled jar switch must not join an ordinary occurrence.
    const ordinaryDue = new Set(due);
    ordinaryDue.delete(JAR_SCHEDULE_KEY);
    return scheduledPlan(values, rolePlan ? modules : [], managed, ordinaryDue,
      () => readAutomation(db, role).approval.options, omitGacha);
  }

  function gachaKeys(values: ReturnType<typeof readSettings>["values"], due: ReadonlySet<string>) {
    return GACHA_KEYS.filter(key => values["event.gachaWorkshop"] && values[key] && due.has(key));
  }

  function attempt(item: Occurrence) {
    const { roleId, minute, due, rolePlan, jar } = item;
    try {
      const row = eligibleRoles(roleId).get();
      if (!row) return;
      const { role, modules } = row;
      const settings = readSettings(db, role);
      const jarEnabled = Boolean(due.has(JAR_SCHEDULE_KEY) && settings.values[JAR_SCHEDULE_KEY]);
      const gacha = item.gacha ? gachaKeys(settings.values, due) : [];
      const nextMinute = (Math.floor(Date.now() / MINUTE_MS) + 1) * MINUTE_MS;
      if (jar && !jarEnabled) {
        // Re-enter as ordinary work, with ordinary capacity/expiry/priority.
        return { jar: false, readyAt: Date.now() };
      }
      if (item.gacha && !gacha.length && !jar) return { jar, gacha: false, readyAt: Date.now() };
      if (isMaintenance()) return { jar, readyAt: nextMinute };
      if (paused(settings)) {
        if (jarEnabled) return { jar, readyAt: nextMinute };
        return;
      }
      if (item.catchupDue) {
        const keys = dailyCatchupKeys(db, roleId, settings.values, item.catchupDue);
        if (!keys.length) return;
        if (gameBusy(roleId)) return { jar: false, readyAt: nextMinute };
        const done = start(role, ["daily-tasks"], { keys: new Set(keys), daily: true, extras: false,
          dailyCatchup: shanghaiDay(minute * MINUTE_MS) });
        lastCatchupRun.set(roleId, minute);
        return done;
      }
      let plan: ReturnType<typeof ordinaryPlan> | undefined;
      try {
        plan = ordinaryPlan(role, modules, settings.values, rolePlan, due, item.gacha || item.afterGacha);
      } catch (err) {
        if (!jar && !gacha.length) throw err;
        app.log.error({ roleId, ...describeDispatchError(err) }, "其他任务计划读取失败，仍保留独立任务");
      }
      if (!jar && !gacha.length && !plan?.modules.length) return;
      if (gameBusy(roleId)) {
        app.log.info({ roleId, jar }, "角色占用，本次计划延后等待空闲");
        return { jar, readyAt: nextMinute };
      }
      if (jar) {
        const done = start(role, ["daily-tasks"], {
          keys: new Set([JAR_SCHEDULE_KEY]), daily: false, extras: false, scheduledJar: true,
        });
        const otherDue = new Set(due);
        otherDue.delete(JAR_SCHEDULE_KEY);
        if (plan?.modules.length || gacha.length)
          admission.enqueue({ ...item, due: otherDue, jar: false, afterJar: true }, nextMinute);
        return done;
      }
      if (gacha.length) {
        const done = start(role, ["daily-tasks"], { keys: new Set(gacha), daily: false, extras: false, scheduledGacha: true });
        if (plan?.modules.length)
          admission.enqueue({ ...item, gacha: false, afterGacha: true }, nextMinute);
        return done;
      }
      if (plan) return start(role, plan.modules, plan.scope);
    } catch (err) {
      const { errorName, reason } = describeDispatchError(err);
      app.log.error({ roleId, errorName, reason }, "延后任务调度失败");
    }
  }

  function read(): SystemSchedules {
    const rows = db.select().from(systemSchedules).all();
    const byModule = new Map(rows.map((row) => [row.moduleKey, row]));
    let latestUpdatedAt = "2026-12-26T00:00:00.000Z";
    const items: SystemScheduleItem[] = SYSTEM_SCHEDULE_DEFAULTS.map((meta) => {
      const stored = byModule.get(meta.moduleKey);
      if (stored && stored.updatedAt > latestUpdatedAt) {
        latestUpdatedAt = stored.updatedAt;
      }
      return {
        moduleKey: meta.moduleKey,
        enabled: stored ? stored.enabled : meta.defaultEnabled,
        cronExpression: stored ? stored.cronExpression : meta.defaultCron,
      };
    });
    const switchRows = db.select().from(systemTaskSchedules).all();
    const switches: SystemSwitchSchedule[] = switchRows.map((row) => {
      if (row.updatedAt > latestUpdatedAt) {
        latestUpdatedAt = row.updatedAt;
      }
      return {
        taskKey: row.taskKey,
        enabled: row.enabled,
        cronExpression: row.cronExpression,
      };
    });
    return { items, switches, updatedAt: latestUpdatedAt };
  }

  // Whichever callback fires first sees all matching expressions, including
  // the role plan. A fast job may finish before the next callback arrives.
  function dispatch(source: Timer, date: Date, scheduled: boolean) {
    if (isClosing()) return;
    const minute = Math.floor(date.getTime() / MINUTE_MS);
    if (scheduled && minute <= lastTick) return;
    if (scheduled) lastTick = minute;
    const at = new Date(minute * MINUTE_MS);
    const due = new Set<string>();
    const dueRoles = new Set<string>();
    for (const timer of timers.values()) {
      if (timer !== source && !timer.task.match(at)) continue;
      for (const key of timer.switches) due.add(key);
      for (const id of timer.roles) dueRoles.add(id);
    }
    for (const { role, modules } of eligibleRoles().all()) {
      const id = role.id;
      const rolePlan = dueRoles.has(id);
      if ((!rolePlan && !due.size) || (lastRun.get(id) ?? -1) >= minute) continue;
      try {
        const settings = readSettings(db, role);
        const jar = Boolean(due.has(JAR_SCHEDULE_KEY) && settings.values[JAR_SCHEDULE_KEY]);
        const gachaDue = gachaKeys(settings.values, due);
        const gacha = gachaDue.length > 0;
        if (!jar && (isMaintenance() || paused(settings) ||
            (!gacha && !ordinaryPlan(role, modules, settings.values, rolePlan, due).modules.length))) continue;
        const selectedDue = gacha ? new Set(due) : due;
        if (gacha) for (const key of GACHA_KEYS) if (!gachaDue.includes(key)) selectedDue.delete(key);
        admission.enqueue({ roleId: id, minute, rolePlan, due: selectedDue, jar, gacha });
        lastRun.set(id, minute);
      } catch (err) {
        if (!(err instanceof ApiError)) {
          const { errorName, reason } = describeDispatchError(err);
          app.log.error(
            { roleId: id, errorName, reason },
            `调度失败（${errorName}: ${reason}）`,
          );
        }
      }
    }
    admission.drain();
  }

  function timerFor(expression: string) {
    const existing = timers.get(expression);
    if (existing) return existing;
    const task = cron.schedule(
      expression,
      ({ date, execution }) => {
        const current = timers.get(expression);
        if (current?.task === task)
          dispatch(current, date, execution?.reason === "scheduled");
      },
      { timezone: "Asia/Shanghai", noOverlap: true, unref: true },
    );
    const timer = {
      task,
      roles: new Set<string>(),
      switches: new Set<string>(),
    };
    timers.set(expression, timer);
    return timer;
  }

  function removeUnused(pattern: string, timer: Timer) {
    if (timer.roles.size || timer.switches.size) return;
    timers.delete(pattern);
    void timer.task.destroy();
  }

  function unschedule(id: string) {
    admission.removeRole(id);
    const pattern = rolePatterns.get(id);
    if (!pattern) return;
    rolePatterns.delete(id);
    const timer = timers.get(pattern);
    if (timer) {
      timer.roles.delete(id);
      removeUnused(pattern, timer);
    }
  }

  function schedule(id: string, config: UpdateTaskScheduleRequest) {
    if (!cronEnabled || !config.enabled) return unschedule(id);
    const pattern = config.cronExpression;
    if (rolePatterns.get(id) === pattern) return;
    unschedule(id);
    timerFor(pattern).roles.add(id);
    rolePatterns.set(id, pattern);
  }

  function forgetRole(id: string) {
    unschedule(id);
    lastRun.delete(id);
    lastCatchupRun.delete(id);
  }

  function clear() {
    admission.clear();
    void catchupTimer?.destroy();
    catchupTimer = undefined;
    for (const { task } of timers.values()) void task.destroy();
    timers.clear();
    managed.clear();
    rolePatterns.clear();
    lastRun.clear();
    lastCatchupRun.clear();
  }

  function apply() {
    if (!cronEnabled) return;
    // A changed system plan must not revive an old queued override.
    admission.clear();
    managed.clear();
    for (const timer of timers.values()) timer.switches.clear();
    for (const sw of read().switches) {
      // A disabled or invalid override must not fall through to a role timer.
      managed.add(sw.taskKey);
      if (!sw.enabled) continue;
      try {
        timerFor(validateCron(sw.cronExpression)).switches.add(sw.taskKey);
      } catch {
        app.log.warn("无效的开关调度计划，已跳过");
      }
    }
    for (const [pattern, timer] of timers) removeUnused(pattern, timer);
    if (!catchupTimer) catchupTimer = cron.schedule(DAILY_CATCHUP_CRON, ({ date, execution }) => {
      if (isClosing() || isMaintenance()) return;
      const minute = Math.floor(date.getTime() / MINUTE_MS);
      if (execution?.reason === "scheduled" && minute <= lastCatchupTick) return;
      if (execution?.reason === "scheduled") lastCatchupTick = minute;
      const due = dailyDueToday(date.getTime(), timers.values(), managed);
      // Give ordinary callbacks for this minute time to enter the same queue.
      const readyAt = minute * MINUTE_MS + (execution?.reason === "scheduled" ? 2000 : 0);
      // If the queue expires under load, roles that did not get a turn go
      // first on the next check rather than yielding forever to the same jobs.
      const candidates = eligibleRoles().all().sort((a, b) =>
        (lastCatchupRun.get(a.role.id) ?? -1) - (lastCatchupRun.get(b.role.id) ?? -1));
      for (const { role, modules } of candidates) {
        try {
          const catchupDue = due(role.id, modules.includes("daily-tasks"));
          if (!catchupDue.size) continue;
          const settings = readSettings(db, role);
          if (paused(settings) || !dailyCatchupKeys(db, role.id, settings.values, catchupDue).length) continue;
          admission.enqueue({ roleId: role.id, minute, rolePlan: false, due: new Set(), jar: false, catchupDue }, readyAt);
        } catch (err) {
          app.log.error({ roleId: role.id, ...describeDispatchError(err) }, "日常补跑计划检查失败");
        }
      }
      admission.drain();
    }, { timezone: "Asia/Shanghai", noOverlap: true, unref: true });
  }

  function save(
    items: SystemScheduleItem[],
    switches?: SystemSwitchSchedule[],
  ): SystemSchedules {
    const now = iso();
    db.transaction(() => {
      for (const item of items) {
        const cronExpression = validateCron(item.cronExpression);
        db.insert(systemSchedules)
          .values({
            moduleKey: item.moduleKey,
            enabled: item.enabled,
            cronExpression,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: systemSchedules.moduleKey,
            set: {
              enabled: item.enabled,
              cronExpression,
              updatedAt: now,
            },
          })
          .run();
      }
      if (switches !== undefined) {
        db.delete(systemTaskSchedules).run();
        for (const sw of switches) {
          const cronExpression = validateCron(sw.cronExpression);
          db.insert(systemTaskSchedules)
            .values({
              taskKey: sw.taskKey,
              enabled: sw.enabled,
              cronExpression,
              updatedAt: now,
            })
            .run();
        }
      }
    });
    apply();
    return read();
  }

  return {
    read,
    apply,
    save,
    clear,
    schedule,
    unschedule: forgetRole,
    cancelPending: admission.removeRole,
    size: () => timers.size,
  };
}

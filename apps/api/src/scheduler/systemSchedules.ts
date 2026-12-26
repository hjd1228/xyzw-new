import cron, { type ScheduledTask } from "node-cron";
import { isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { GameModuleKey } from "@xyzw/shared";
import {
  SYSTEM_SCHEDULE_DEFAULTS,
  type SystemScheduleItem,
  type SystemSchedules,
  type SystemSwitchSchedule,
} from "@xyzw/contracts";
import type { Db } from "../db/client.js";
import { systemSchedules, systemTaskSchedules } from "../db/schema/workbench.js";
import { roles, type Role } from "../db/schema/roles.js";
import { paused, readSettings } from "../modules/roles/settings.js";
import { iso } from "../plugins/auth.js";
import { ApiError } from "../plugins/errorHandler.js";

function resolveModuleForTaskKey(taskKey: string): GameModuleKey {
  if (taskKey.startsWith("club.camp")) return "camp-challenge";
  if (taskKey.startsWith("event.apex")) return "apex-challenge";
  if (taskKey.startsWith("push.")) return "pushing-levels";
  return "daily-tasks";
}

export function createSystemSchedulesController(opts: {
  app: FastifyInstance;
  db: Db;
  cronEnabled: boolean;
  isClosing: () => boolean;
  isMaintenance: () => boolean;
  gameBusy: (roleId: string) => boolean;
  startModule: (role: Role, moduleKey: GameModuleKey) => void;
  validateCron: (expression: string) => string;
}) {
  const {
    app,
    db,
    cronEnabled,
    isClosing,
    isMaintenance,
    gameBusy,
    startModule,
    validateCron,
  } = opts;
  const switchTimers = new Map<string, ScheduledTask>();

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

  function clear() {
    for (const timer of switchTimers.values()) void timer.destroy();
    switchTimers.clear();
  }

  function apply() {
    clear();
    if (!cronEnabled) return;
    const current = read();
    for (const sw of current.switches) {
      if (!sw.enabled) continue;
      let validCron: string;
      try {
        validCron = validateCron(sw.cronExpression);
      } catch {
        continue;
      }
      const moduleKey = resolveModuleForTaskKey(sw.taskKey);
      const task = cron.schedule(
        validCron,
        () => {
          if (isClosing() || switchTimers.get(sw.taskKey) !== task || isMaintenance())
            return;
          const activeRoles = db
            .select()
            .from(roles)
            .where(isNull(roles.deletedAt))
            .all();
          for (const targetRole of activeRoles) {
            if (gameBusy(targetRole.id)) continue;
            try {
              const settings = readSettings(db, targetRole);
              if (paused(settings)) continue;
              const flag = (settings.values as Record<string, unknown>)[sw.taskKey];
              if (flag !== true) continue;
              startModule(targetRole, moduleKey);
            } catch (err) {
              if (!(err instanceof ApiError)) app.log.error("开关调度失败");
            }
          }
        },
        { timezone: "Asia/Shanghai", noOverlap: true, unref: true },
      );
      switchTimers.set(sw.taskKey, task);
    }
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

  return { read, apply, save, clear, size: () => switchTimers.size };
}

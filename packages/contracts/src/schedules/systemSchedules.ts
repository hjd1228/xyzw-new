import { z } from "zod";
import { GAME_MODULE_KEYS, type GameModuleKey } from "@xyzw/shared";

export interface SystemScheduleDefaultMeta {
  readonly moduleKey: GameModuleKey;
  readonly label: string;
  readonly defaultEnabled: boolean;
  readonly defaultCron: string;
  readonly windowHint: string;
}

export const SYSTEM_SCHEDULE_DEFAULTS: readonly SystemScheduleDefaultMeta[] = [
  {
    moduleKey: "daily-tasks",
    label: "日常任务",
    defaultEnabled: true,
    defaultCron: "0 8 * * *",
    windowHint: "默认每天 08:00 执行；盐场报名限周六 17:20–17:55、蟠桃报名限周日 17:20–17:55、周五 12:00 前可选跳过黑市/BOSS",
  },
  {
    moduleKey: "camp-challenge",
    label: "营地挑战",
    defaultEnabled: true,
    defaultCron: "0 10 * * 2-4",
    windowHint: "营地挑战限周二至周四 10:00–22:00；营地报名限周日 20:00–24:00",
  },
  {
    moduleKey: "apex-challenge",
    label: "逐鹿盐山",
    defaultEnabled: true,
    defaultCron: "30 8 * * *",
    windowHint: "按游戏内赛季表 ApexScheduleConf 赛程窗口执行",
  },
  {
    moduleKey: "battle-reports",
    label: "战报同步",
    defaultEnabled: false,
    defaultCron: "0 22 * * *",
    windowHint: "用于定时同步盐场、蟠桃与竞技场等历史战报",
  },
  {
    moduleKey: "legion-war",
    label: "俱乐部战",
    defaultEnabled: false,
    defaultCron: "0 21 * * 6",
    windowHint: "俱乐部战/盐场相关周期调度（建议避开不顶号时段）",
  },
  {
    moduleKey: "pushing-levels",
    label: "主线推关",
    defaultEnabled: false,
    defaultCron: "0 9 * * *",
    windowHint: "按角色推图设置与不顶号冷却规则执行",
  },
  {
    moduleKey: "lineup-assistant",
    label: "阵容助手",
    defaultEnabled: false,
    defaultCron: "0 7 * * *",
    windowHint: "定时检查并同步默认阵容状态",
  },
] as const;

export const SystemScheduleItemSchema = z.strictObject({
  moduleKey: z.enum(GAME_MODULE_KEYS),
  enabled: z.boolean(),
  cronExpression: z
    .string()
    .trim()
    .min(9)
    .max(64),
});
export type SystemScheduleItem = z.infer<typeof SystemScheduleItemSchema>;

export const SystemSwitchScheduleSchema = z.strictObject({
  taskKey: z.string().trim().min(3).max(80),
  enabled: z.boolean(),
  cronExpression: z
    .string()
    .trim()
    .min(9)
    .max(64),
});
export type SystemSwitchSchedule = z.infer<typeof SystemSwitchScheduleSchema>;

export const SystemSchedulesSchema = z.strictObject({
  items: z.array(SystemScheduleItemSchema).length(GAME_MODULE_KEYS.length),
  switches: z.array(SystemSwitchScheduleSchema).max(300).default([]),
  updatedAt: z.iso.datetime(),
});
export type SystemSchedules = z.infer<typeof SystemSchedulesSchema>;

export const UpdateSystemSchedulesRequestSchema = z.strictObject({
  items: z
    .array(SystemScheduleItemSchema)
    .min(1)
    .max(GAME_MODULE_KEYS.length)
    .refine(
      (items) => new Set(items.map((item) => item.moduleKey)).size === items.length,
      "同一调度模块不能重复配置",
    ),
  switches: z
    .array(SystemSwitchScheduleSchema)
    .max(300)
    .refine(
      (switches) =>
        new Set(switches.map((item) => item.taskKey)).size === switches.length,
      "同一任务开关不能重复配置",
    )
    .optional(),
});
export type UpdateSystemSchedulesRequest = z.infer<
  typeof UpdateSystemSchedulesRequestSchema
>;

export function getSystemScheduleMeta(
  moduleKey: GameModuleKey,
): SystemScheduleDefaultMeta {
  return (
    SYSTEM_SCHEDULE_DEFAULTS.find((item) => item.moduleKey === moduleKey) ??
    SYSTEM_SCHEDULE_DEFAULTS[0]!
  );
}

const WEEKDAY_NAMES: Readonly<Record<string, string>> = {
  "0": "周日",
  "1": "周一",
  "2": "周二",
  "3": "周三",
  "4": "周四",
  "5": "周五",
  "6": "周六",
  "7": "周日",
};

/**
 * Convert a standard 5-field cron expression (Asia/Shanghai) into a concise Chinese label.
 */
export function describeSystemCron(expression: string): string {
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== 5) return expression;
  const [min, hour, dom, month, dow] = parts as [
    string,
    string,
    string,
    string,
    string,
  ];
  const pad2 = (v: string) => (/^\d{1,2}$/.test(v) ? v.padStart(2, "0") : v);
  const timeText =
    /^\d{1,2}$/.test(hour) && /^\d{1,2}$/.test(min)
      ? `${pad2(hour)}:${pad2(min)}`
      : `${hour}时 ${min}分`;

  if (month === "*" && dom === "*" && dow === "*") {
    if (min.startsWith("*/") && hour === "*") {
      return `每 ${min.slice(2)} 分钟`;
    }
    if (hour.startsWith("*/") && /^\d{1,2}$/.test(min)) {
      return min === "0"
        ? `每 ${hour.slice(2)} 小时`
        : `每 ${hour.slice(2)} 小时（:${pad2(min)}）`;
    }
    return `每天 ${timeText}`;
  }
  if (month === "*" && dom === "*" && dow !== "*") {
    const dayLabel = /^\d-\d$/.test(dow)
      ? (() => {
          const [start, end] = dow.split("-");
          return `${WEEKDAY_NAMES[start!] ?? start}至${WEEKDAY_NAMES[end!] ?? end}`;
        })()
      : dow
          .split(",")
          .map((d) => WEEKDAY_NAMES[d] ?? `周${d}`)
          .join("、");
    if (hour.startsWith("*/") && /^\d{1,2}$/.test(min)) {
      return `${dayLabel} 每 ${hour.slice(2)} 小时`;
    }
    return `${dayLabel} ${timeText}`;
  }
  return `${expression}（北京时间）`;
}

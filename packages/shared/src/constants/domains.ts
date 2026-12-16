export const USER_ROLES = ["user", "vip", "admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const TASK_RUN_STATUSES = [
  "queued",
  "running",
  "succeeded",
  "failed",
  "cancelled",
] as const;
export type TaskRunStatus = (typeof TASK_RUN_STATUSES)[number];

export const GAME_MODULE_KEYS = [
  "daily-tasks",
  "battle-reports",
  "lineup-assistant",
  "legion-war",
  "camp-challenge",
  "pushing-levels",
  "apex-challenge",
] as const;
export type GameModuleKey = (typeof GAME_MODULE_KEYS)[number];

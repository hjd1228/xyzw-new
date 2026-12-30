export type TaskCategoryId =
  | "all"
  | "login"
  | "lineup"
  | "club"
  | "daily"
  | "event"
  | "living"
  | "dungeon"
  | "treasure"
  | "other";

export interface TaskCategoryMeta {
  id: TaskCategoryId;
  label: string;
  sectionTitle: string;
}

export const TASK_CATEGORIES: readonly TaskCategoryMeta[] = [
  { id: "all", label: "全部任务", sectionTitle: "全部设置" },
  { id: "login", label: "登录", sectionTitle: "登录设置" },
  { id: "lineup", label: "阵容", sectionTitle: "阵容设置" },
  { id: "club", label: "俱乐部", sectionTitle: "俱乐部设置" },
  { id: "daily", label: "日常任务", sectionTitle: "日常任务设置" },
  { id: "event", label: "限时活动", sectionTitle: "限时活动设置" },
  { id: "living", label: "客厅任务", sectionTitle: "客厅任务设置" },
  { id: "dungeon", label: "咸鱼副本", sectionTitle: "咸鱼副本设置" },
  { id: "treasure", label: "珍宝阁", sectionTitle: "珍宝阁设置" },
  { id: "other", label: "其他设置", sectionTitle: "其他设置" },
];

export const FISH_TYPE_OPTIONS = [
  { label: "普通鱼竿", value: 1 },
  { label: "黄金鱼竿", value: 2 },
] as const;

/**
 * 咸王梦境开放日：周日、周一、周三、周四（按上海时区判断）。
 */
export function isDreamDungeonOpen(date: Date = new Date()): boolean {
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    weekday: "short",
  }).format(date);
  return (
    weekday === "Sun" ||
    weekday === "Mon" ||
    weekday === "Wed" ||
    weekday === "Thu"
  );
}

export const DEFAULT_CRON = "0 8 * * *";
export const HOUR_INTERVAL_OPTIONS = [1, 2, 3, 4, 6, 8, 12] as const;

export const WEEKDAY_OPTIONS = [
  { value: 1, label: "一" },
  { value: 2, label: "二" },
  { value: 3, label: "三" },
  { value: 4, label: "四" },
  { value: 5, label: "五" },
  { value: 6, label: "六" },
  { value: 0, label: "日" },
] as const;

const RULE_CONSTRAINT_KEYS = new Set<string>([
  "daily.blackMarketFridayNoon",
  "daily.blackMarketFallbackBuy",
  "daily.jarSaveMode",
  "dungeon.dailyBossFridayNoon",
  "event.apexShopEnable",
  "living.normalFishMonthly",
]);

export function isRuleConstraintSwitch(key: string): boolean {
  return RULE_CONSTRAINT_KEYS.has(key);
}

export function getRecommendedCron(key: string): string {
  // 挂机奖励：每 8 小时 5 分钟领取一次
  if (key === "daily.claimHangup" || key === "daily.claimHangup5") {
    return "5 */8 * * *";
  }
  // 功法领取 & 盐罐收菜：每 4 小时
  if (
    key === "daily.claimGongfa" ||
    key === "living.refillJarClock" ||
    key.includes("jarReward") ||
    key.includes("collectJar")
  ) {
    return "0 */4 * * *";
  }
  // 自动竞猜：每 2 小时轮询一次
  if (key === "event.apexAutoBet") {
    return "0 */2 * * *";
  }
  // 黑市购买礼包（一次性）：仅周五 12:05 执行
  if (key.startsWith("event.bm.")) {
    return "5 12 * * 5";
  }
  // 固定窗口玩法
  if (key === "club.saltWarSignup") return "25 17 * * 6";
  if (key === "club.peachSignup") return "25 17 * * 0";
  if (key === "club.campSignup") return "10 20 * * 0";
  if (key.startsWith("club.camp")) return "0 10 * * 2-4";
  if (key.startsWith("dungeon.dream")) return "0 9 * * 0,1,3,4";
  if (key === "event.tenPalacePack") return "15 8 * * 1";
  if (key.startsWith("event.apex")) return "30 8 * * *";
  // 黑市日常购买、怪异塔与每日 BOSS：每天 12:05（对齐周五中午 12:00 换周）
  if (
    key === "daily.blackMarket" ||
    key === "dungeon.dailyBossTrial" ||
    key.startsWith("dungeon.weirdTower")
  ) {
    return "5 12 * * *";
  }
  // 其余日常开关默认每天 08:00
  return DEFAULT_CRON;
}

export function cronToTime24(expression: string): string {
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== 5) return "08:00";
  const [min, hour] = parts as [string, string];
  if (!/^\d{1,2}$/.test(min) || !/^\d{1,2}$/.test(hour)) return "08:00";
  const h = Math.min(23, Math.max(0, Number(hour)));
  const m = Math.min(59, Math.max(0, Number(min)));
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function time24ToCron(time24: string, previousCron: string): string {
  const match = /^(\d{2}):(\d{2})$/.exec(time24.trim());
  if (!match) return previousCron || DEFAULT_CRON;
  const hour = Number(match[1]);
  const min = Number(match[2]);
  const parts = previousCron.trim().split(/\s+/);
  const dom = parts.length === 5 ? parts[2]! : "*";
  const month = parts.length === 5 ? parts[3]! : "*";
  const dow = parts.length === 5 ? parts[4]! : "*";
  return `${min} ${hour} ${dom} ${month} ${dow}`;
}

export function getIntervalHours(expression: string): number | null {
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const match = /^\*\/(\d{1,2})$/.exec(parts[1]!);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isInteger(n) && n >= 1 && n <= 23 ? n : null;
}

export function setCronIntervalHours(previousCron: string, hours: number): string {
  const parts = previousCron.trim().split(/\s+/);
  const dom = parts.length === 5 ? parts[2]! : "*";
  const month = parts.length === 5 ? parts[3]! : "*";
  const dow = parts.length === 5 ? parts[4]! : "*";
  return `0 */${hours} ${dom} ${month} ${dow}`;
}

export function setCronFixedTime(previousCron: string, time24: string): string {
  const match = /^(\d{2}):(\d{2})$/.exec(time24.trim());
  const hour = match ? Number(match[1]) : 8;
  const min = match ? Number(match[2]) : 0;
  const parts = previousCron.trim().split(/\s+/);
  const dom = parts.length === 5 ? parts[2]! : "*";
  const month = parts.length === 5 ? parts[3]! : "*";
  const dow = parts.length === 5 ? parts[4]! : "*";
  return `${min} ${hour} ${dom} ${month} ${dow}`;
}

export function parseDowToDays(dow: string): number[] {
  const trimmed = dow.trim();
  if (!trimmed || trimmed === "*") return [];
  const days = new Set<number>();
  for (const part of trimmed.split(",")) {
    const range = /^([0-7])-([0-7])$/.exec(part);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      for (let d = start; d <= end; d++) days.add(d === 7 ? 0 : d);
      continue;
    }
    if (/^[0-7]$/.test(part)) {
      const n = Number(part);
      days.add(n === 7 ? 0 : n);
    }
  }
  return [...days];
}

export function setCronDow(previousCron: string, days: number[]): string {
  const parts = previousCron.trim().split(/\s+/);
  const min = parts.length === 5 ? parts[0]! : "0";
  const hour = parts.length === 5 ? parts[1]! : "8";
  const dom = parts.length === 5 ? parts[2]! : "*";
  const month = parts.length === 5 ? parts[3]! : "*";
  const unique = [...new Set(days)];
  const dow =
    unique.length === 0 || unique.length === 7
      ? "*"
      : unique.sort((a, b) => (a === 0 ? 7 : a) - (b === 0 ? 7 : b)).join(",");
  return `${min} ${hour} ${dom} ${month} ${dow}`;
}

import {
  AutomationKeySchema,
  DailyExtrasSchema,
  automationParent,
  type AutomationOptions,
  type RoleSettingValues,
} from "@xyzw/contracts";
import type { GameModuleKey } from "@xyzw/shared";

type Setting = keyof RoleSettingValues;
type Switch = {
  [K in Setting]: RoleSettingValues[K] extends boolean ? K : never;
}[Setting];

export type ScheduleScope = {
  keys: ReadonlySet<string>;
  extras: boolean;
  daily: boolean;
  /** Internal scope used only by the explicit manual jar-reset endpoint. */
  manualJar?: true;
  scheduledJar?: true;
  scheduledGacha?: true;
  /** Shanghai day pinned at admission; never start yesterday's catch-up after midnight. */
  dailyCatchup?: string;
};

export const GACHA_KEYS = ["event.gachaWorkshop", "event.gachaClaimTotal"] as const;

const rules = new Set<Setting>([
  "daily.jarSaveMode",
  "daily.blackMarketFridayNoon",
  "daily.blackMarketFallbackBuy",
  "dungeon.dailyBossFridayNoon",
  "event.apexShopEnable",
  "event.apexEnable",
  "dungeon.weirdTowerEnable",
  "dungeon.dreamEnable",
  "dungeon.lampEnable",
]);

function moduleFor(key: string): GameModuleKey {
  if (key.startsWith("club.camp")) return "camp-challenge";
  if (key.startsWith("event.apex")) return "apex-challenge";
  return "daily-tasks";
}

const automationKeys = new Map<string, Setting | undefined>(
  AutomationKeySchema.options.map((key) => [key, automationParent(key)]),
);
function parent(key: Switch): Setting | undefined {
  if (automationKeys.has(key)) return automationKeys.get(key);
  if (key === "daily.claimHangup5") return "daily.claimHangup";
  if (key === "daily.gongfaRaiseCap") return "daily.claimGongfa";
  if (key === "event.skinUseItems") return "event.skinEnable";
  if (key.startsWith("event.apex")) return "event.apexEnable";
  if (key.startsWith("dungeon.weirdTower")) return "dungeon.weirdTowerEnable";
  if (key.startsWith("dungeon.dream")) return "dungeon.dreamEnable";
  if (key.startsWith("dungeon.lamp") || key.startsWith("dungeon.deepSea"))
    return "dungeon.lampEnable";
}

// Only actual settings can become actions. A server-defined cron selects
// *when* an opted-in action may run, never a command or new permission.
export function scheduledPlan(
  values: RoleSettingValues,
  roleModules: GameModuleKey[],
  managed: ReadonlySet<string>,
  due: ReadonlySet<string>,
  options: () => AutomationOptions,
  omitGacha = false,
) {
  const keys = new Set<Switch>();
  const selected = new Set<GameModuleKey>();
  let daily = false;
  for (const name of Object.keys(values) as Setting[]) {
    if (values[name] !== true || name.startsWith("login.") || rules.has(name))
      continue;
    const key = name as Switch;
    if (omitGacha && GACHA_KEYS.some(k => k === key)) continue;
    const gate = parent(key);
    if (gate && !values[gate]) continue;
    // Monthly fishing replaces the single draw and normally shares its timer.
    const timing =
      key === "living.normalFishMonthly" && !managed.has(key)
        ? "living.normalFish"
        : key;
    const module = moduleFor(key);
    if (managed.has(timing) ? !due.has(timing) : !roleModules.includes(module))
      continue;
    if (key === "living.normalFish" && values["living.normalFishMonthly"])
      continue;
    keys.add(key);
    if (module === "daily-tasks" && !automationKeys.has(key)) daily = true;
    selected.add(module);
  }
  const extra = roleModules.includes("daily-tasks") ? options() : {};
  const extras = DailyExtrasSchema.keyof().options.some((k) => extra[k]);
  if (extras) selected.add("daily-tasks");
  // Keep non-switch modules on the role's own plan, in its original order.
  for (const module of roleModules)
    if (!["daily-tasks", "camp-challenge", "apex-challenge"].includes(module))
      selected.add(module);
  const modules = [...new Set([...roleModules, ...selected])].filter((m) =>
    selected.has(m),
  );
  return { modules, scope: { keys, extras, daily } };
}

// Each helper re-reads the current settings before it writes. Preserve its
// conditions, formation, limits and parent gates while narrowing actions.
export function scheduledSettings(
  values: RoleSettingValues,
  scope?: ScheduleScope,
) {
  if (!scope) return values;
  const result = { ...values };
  for (const name of Object.keys(values) as Setting[]) {
    if (values[name] !== true || rules.has(name) || name.startsWith("login."))
      continue;
    const key = name as Switch;
    const gate = parent(key);
    if (!scope.keys.has(key) || (gate && !values[gate])) result[key] = false;
  }
  // Explicit one-off user action, never supplied by the task-run body.
  if (scope.manualJar) result["living.refillJarClock"] = true;
  // The normal run keeps the configured quota; recovery only closes the
  // official daily target without using extra recruitment resources.
  if (scope.dailyCatchup && Number(result["daily.recruitTimes"]) > 2) result["daily.recruitTimes"] = "2";
  return result;
}

import { ROLE_TASK_SETTINGS_CATALOG, type RoleTaskSettingsValues } from "./catalog";

/**
 * Parent switch dependency map matching scheduler execution guards in apps/api
 * and reference taskSettingsConfig.
 */
export function getParentSwitchKey(key: string): string | null {
  if (key === "club.bossFormation" || key === "club.bossTimes") {
    return "club.bossEnable";
  }
  if (key === "club.campFormation") return "club.campAutoChallenge";
  if (key === "daily.recruitTimes" || key === "daily.recruitBuyIfShort") {
    return "daily.recruitEnable";
  }
  if (key === "daily.claimHangup5" || key === "daily.hangupDuration") {
    return "daily.claimHangup";
  }
  if (key === "daily.openBoxType") return "daily.openBoxes3";
  if (key === "daily.arenaFormation") return "daily.arena";
  if (
    key === "daily.blackMarketFridayNoon" ||
    key === "daily.blackMarketFallbackBuy"
  ) {
    return "daily.blackMarket";
  }
  if (key === "daily.blackMarketFallbackItem") {
    return "daily.blackMarketFallbackBuy";
  }
  if (key === "daily.jarSaveMode") return "daily.collectAnyJar";
  if (key === "daily.gongfaRaiseCap") return "daily.claimGongfa";
  if (
    key === "event.skinFormation" ||
    key === "event.skinUseItems" ||
    key === "event.skinKeepTimes"
  ) {
    return "event.skinEnable";
  }
  if (
    key === "event.apexAutoBet" ||
    key === "event.apexAutoCheer" ||
    key === "event.apexClaimTask" ||
    key === "event.apexClaimBet"
  ) {
    return "event.apexEnable";
  }
  if (
    key === "event.apexShopCookie" ||
    key === "event.apexShopFruit" ||
    key === "event.apexShopMirror"
  ) {
    return "event.apexShopEnable";
  }
  if (key === "event.gachaClaimTotal") return "event.gachaWorkshop";
  if (key.startsWith("dungeon.weirdTower") && key !== "dungeon.weirdTowerEnable") {
    return "dungeon.weirdTowerEnable";
  }
  if (key === "dungeon.climbTowerFormation") return "dungeon.climbTower";
  if (key === "dungeon.dailyBossFridayNoon") return "dungeon.dailyBossTrial";
  if (
    (key.startsWith("dungeon.dream.") ||
      key === "dungeon.dreamAutoClear" ||
      key === "dungeon.dreamBuyGoldItems") &&
    key !== "dungeon.dreamEnable"
  ) {
    return "dungeon.dreamEnable";
  }
  if (
    (key.startsWith("dungeon.lamp") || key.startsWith("dungeon.deepSea")) &&
    key !== "dungeon.lampEnable"
  ) {
    return "dungeon.lampEnable";
  }
  return null;
}

const CATALOG_BY_KEY = new Map(
  ROLE_TASK_SETTINGS_CATALOG.map((item) => [item.key, item])
);

export function getSettingLabel(key: string): string {
  return CATALOG_BY_KEY.get(key)?.label ?? key;
}

export function formatSettingValueDisplay(
  key: string,
  value: boolean | string | number | undefined
): string {
  if (value === undefined) return "未设置";
  const def = CATALOG_BY_KEY.get(key);
  if (typeof value === "boolean") return value ? "开" : "关";
  if (def?.options) {
    const matched = def.options.find((opt) => opt.value === String(value));
    if (matched) return matched.label;
  }
  return String(value);
}

export interface SettingDiffEntry {
  key: string;
  label: string;
  before: boolean | string | number | undefined;
  after: boolean | string | number;
}

/**
 * Computes concrete differences between current settings and incoming partial settings.
 */
export function computeSettingsDiff(
  current: Partial<RoleTaskSettingsValues>,
  incoming: Partial<RoleTaskSettingsValues>
): SettingDiffEntry[] {
  const diffs: SettingDiffEntry[] = [];
  for (const item of ROLE_TASK_SETTINGS_CATALOG) {
    if (!(item.key in incoming)) continue;
    const nextVal = incoming[item.key];
    if (nextVal === undefined) continue;
    const prevVal = current[item.key] ?? item.defaultValue;
    if (prevVal !== nextVal) {
      diffs.push({
        key: item.key,
        label: item.label,
        before: prevVal,
        after: nextVal,
      });
    }
  }
  return diffs;
}

/**
 * Returns unmet parent dependency info when a child switch is enabled (or select is active)
 * while its required parent switch is currently OFF.
 */
export function getUnmetParentDependency(
  key: string,
  values: Partial<RoleTaskSettingsValues>
): { parentKey: string; parentLabel: string } | null {
  const parentKey = getParentSwitchKey(key);
  if (!parentKey) return null;
  const parentDef = CATALOG_BY_KEY.get(parentKey);
  const parentVal = Boolean(values[parentKey] ?? parentDef?.defaultValue ?? false);
  if (parentVal) return null;
  return {
    parentKey,
    parentLabel: parentDef?.label ?? parentKey,
  };
}

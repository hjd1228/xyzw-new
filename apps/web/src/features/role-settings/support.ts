import type { GameModuleKey } from "@xyzw/shared";
import type { RoleSettingValues } from "@xyzw/contracts";

export type SettingSupportStatus =
  | "supported"
  | "unimplemented"
  | "policy_disabled";

export interface SettingSupportMeta {
  status: SettingSupportStatus;
  badgeText?: string;
  reason?: string;
}

export const UNIMPLEMENTED_TASK_BADGE = "未接入";
export const UNIMPLEMENTED_TASK_HINT = "设置可保存，调度器会跳过此项";

/**
 * 严格对齐后端 apps/api/src/scheduler/daily.ts 与 docs/migration-checklist.md：
 * 155 项设置中，124 项（107 开关 + 17 参数）有后端代码引用，
 * 其余精确 31 项布尔开关标注「未接入」（含 27 项待核实协议与 4 项安全策略禁用），统计可执行项时排除这 31 项。
 */
export const SETTING_EXECUTION_CONDITIONS: Readonly<Record<string, string>> = {
  "club.saltWarSignup":
    "执行条件：上海周六 17:20 至 17:55，团长或副团长，校验服务端报名窗口及场次",
  "club.peachSignup":
    "执行条件：上海周日 17:20 至 17:55，团长或副团长，核对蟠桃报名日期",
  "living.refillJarClock": "执行条件：盐罐计时已到期，启动后回读计时",
  "living.weeklyQuiz":
    "执行条件：服务器配置题库且整组题目都有明确答案，按本周新增正确数领奖",
  "dungeon.weirdTowerPass":
    "执行条件：怪异塔总开关开启，已购 1003 战令且当天未领，只领每日奖励",
  "dungeon.dreamAutoClear":
    "执行条件：梦境开启、主线至少 4000 关且当前武将存活。单轮至多 100 次，遇商人、失败、切换英雄或进度异常停止",
  "other.claimAchievements":
    "执行条件：按配置版本校验成就表与角色阶段，逐档领取并回读，单轮最多 20 档",
};

export function getSettingExecutionCondition(key: string): string | undefined {
  return SETTING_EXECUTION_CONDITIONS[key];
}

export const UNIMPLEMENTED_SETTINGS_MAP: Readonly<
  Record<string, Omit<SettingSupportMeta, "status"> & { status: "unimplemented" | "policy_disabled" }>
> = {
  // 俱乐部 (6)
  "club.campSignup": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: `${UNIMPLEMENTED_TASK_HINT}（涉及团长/副团长权限与周日窗口）`,
  },
  "club.campUpgradeReputation": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
  "club.campClaimReputationReward": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
  "club.campBonfireDraw": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
  "club.bigEventGift": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
  "club.monthlyCheer": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },

  // 日常 (1)
  "daily.recruitBuyIfShort": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },

  // 限时活动 · 黑市消耗 (9)
  "event.bm.welcome": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
  "event.bm.surprise": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
  "event.bm.junior": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
  "event.bm.mid": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
  "event.bm.senior": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
  "event.bm.rods": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
  "event.bm.whiteJade": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
  "event.bm.shell": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
  "event.bm.supply": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },

  // 限时活动 · 逐鹿盐山及其他 (10)
  "event.apexClaimTask": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
  "event.apexClaimBet": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
  "event.apexShopEnable": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
  "event.apexShopCookie": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
  "event.apexShopFruit": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
  "event.apexShopMirror": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
  "event.tenPalacePack": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
  "event.gachaClaimTotal": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
  "event.colorJadeVein": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
  "event.recruitWelfare": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },

  // 珍宝阁 (3 · 安全策略禁止自动付费)
  "treasure.buyPack1": {
    status: "policy_disabled",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: `${UNIMPLEMENTED_TASK_HINT}（安全策略不做自动支付）`,
  },
  "treasure.buyPack6": {
    status: "policy_disabled",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: `${UNIMPLEMENTED_TASK_HINT}（安全策略不做自动支付）`,
  },
  "treasure.buyPack18": {
    status: "policy_disabled",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: `${UNIMPLEMENTED_TASK_HINT}（安全策略不做自动支付）`,
  },

  // 其他设置 (2 · 含 1 项安全策略不做自动删信)
  "other.deleteMail": {
    status: "policy_disabled",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: `${UNIMPLEMENTED_TASK_HINT}（安全策略不做自动删信）`,
  },
  "other.unlockSkinAdventure": {
    status: "unimplemented",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: UNIMPLEMENTED_TASK_HINT,
  },
};

export const UNIMPLEMENTED_SETTING_COUNT = Object.keys(
  UNIMPLEMENTED_SETTINGS_MAP
).length;

export function getSettingSupportMeta(key: string): SettingSupportMeta {
  const meta = UNIMPLEMENTED_SETTINGS_MAP[key];
  if (meta) return meta;
  return { status: "supported" };
}

export type SettingRequiredModule = GameModuleKey | "global" | null;

const CAMP_MODULE_KEYS = new Set([
  "club.campAutoChallenge",
  "club.campFormation",
  "club.campClaimTasks",
]);

const APEX_MODULE_KEYS = new Set([
  "event.apexEnable",
  "event.apexAutoBet",
  "event.apexAutoCheer",
]);

export function getRequiredModuleForSetting(key: string): SettingRequiredModule {
  if (UNIMPLEMENTED_SETTINGS_MAP[key]) return null;
  if (key.startsWith("login.")) return "global";
  if (key === "lineup.defaultFormation") return "lineup-assistant";
  if (CAMP_MODULE_KEYS.has(key)) return "camp-challenge";
  if (APEX_MODULE_KEYS.has(key)) return "apex-challenge";
  return "daily-tasks";
}

export const MODULE_REQUIREMENT_LABELS: Record<GameModuleKey | "global", string> = {
  global: "全局防顶号门禁",
  "daily-tasks": "日常任务模块",
  "lineup-assistant": "阵容检查模块",
  "battle-reports": "战报同步模块",
  "legion-war": "实时盐场模块",
  "camp-challenge": "营地挑战模块",
  "pushing-levels": "主线推关模块",
  "apex-challenge": "逐鹿盐山模块",
};

export interface ScheduleModuleCoverage {
  module: GameModuleKey;
  activeSettingKeys: string[];
  enabledInSchedule: boolean;
  missing: boolean;
}

export interface ScheduleLinkageReport {
  byModule: Record<GameModuleKey, ScheduleModuleCoverage>;
  missingModules: GameModuleKey[];
  enabledUnimplementedKeys: string[];
}

const SETTING_DRIVEN_MODULES: readonly GameModuleKey[] = [
  "daily-tasks",
  "lineup-assistant",
  "camp-challenge",
  "apex-challenge",
];

const ALL_MODULES: readonly GameModuleKey[] = [
  "daily-tasks",
  "battle-reports",
  "lineup-assistant",
  "legion-war",
  "camp-challenge",
  "pushing-levels",
  "apex-challenge",
];

export function analyzeScheduleLinkage(
  values: Partial<Record<string, boolean | string | number>> | Partial<RoleSettingValues>,
  enabledModules: readonly GameModuleKey[]
): ScheduleLinkageReport {
  const activeByModule: Record<GameModuleKey, string[]> = {
    "daily-tasks": [],
    "battle-reports": [],
    "lineup-assistant": [],
    "legion-war": [],
    "camp-challenge": [],
    "pushing-levels": [],
    "apex-challenge": [],
  };
  const enabledUnimplementedKeys: string[] = [];

  for (const [key, val] of Object.entries(values)) {
    const isActive =
      key === "lineup.defaultFormation"
        ? typeof val === "string" && val !== "none"
        : val === true;
    if (!isActive) continue;

    if (UNIMPLEMENTED_SETTINGS_MAP[key]) {
      enabledUnimplementedKeys.push(key);
      continue;
    }

    const req = getRequiredModuleForSetting(key);
    if (req && req !== "global") {
      activeByModule[req].push(key);
    }
  }

  const enabledSet = new Set(enabledModules);
  const byModule = {} as Record<GameModuleKey, ScheduleModuleCoverage>;
  const missingModules: GameModuleKey[] = [];

  for (const mod of ALL_MODULES) {
    const activeSettingKeys = activeByModule[mod];
    const enabledInSchedule = enabledSet.has(mod);
    const missing =
      SETTING_DRIVEN_MODULES.includes(mod) &&
      activeSettingKeys.length > 0 &&
      !enabledInSchedule;
    if (missing) missingModules.push(mod);
    byModule[mod] = {
      module: mod,
      activeSettingKeys,
      enabledInSchedule,
      missing,
    };
  }

  return {
    byModule,
    missingModules,
    enabledUnimplementedKeys,
  };
}

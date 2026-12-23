import type { GameModuleKey } from "@xyzw/shared";
import {
  AutomationApprovalKeySchema,
  AutomationCostKeySchema,
  AutomationKeySchema,
  automationModule,
  automationParent,
  type AutomationKey,
  type RoleSettingValues,
} from "@xyzw/contracts";

export type SettingSupportStatus =
  | "supported"
  | "unimplemented"
  | "policy_disabled";

export type AutomationApprovalKind = "cost" | "camp_signup" | "monthly_cheer";

export interface SettingSupportMeta {
  status: SettingSupportStatus;
  badgeText?: string;
  reason?: string;
  requiresApproval?: boolean;
  approvalKind?: AutomationApprovalKind;
  parentKey?: keyof RoleSettingValues;
}

export const UNIMPLEMENTED_TASK_BADGE = "策略禁用";
export const UNIMPLEMENTED_TASK_HINT = "设置可保存，调度器按安全策略跳过此项";
export const APPROVAL_REQUIRED_BADGE = "需逐角色授权";

const AUTOMATION_KEY_SET = new Set<string>(AutomationKeySchema.options);
const AUTOMATION_APPROVAL_KEY_SET = new Set<string>(
  AutomationApprovalKeySchema.options
);
const AUTOMATION_COST_KEY_SET = new Set<string>(
  AutomationCostKeySchema.options
);

export const AUTOMATION_TASK_COUNT = AutomationKeySchema.options.length; // 27
export const AUTOMATION_APPROVAL_COUNT =
  AutomationApprovalKeySchema.options.length; // 18

export function isAutomationSettingKey(key: string): key is AutomationKey {
  return AUTOMATION_KEY_SET.has(key);
}

export function isAutomationApprovalRequired(key: string): boolean {
  return AUTOMATION_APPROVAL_KEY_SET.has(key);
}

export function getAutomationApprovalKind(
  key: string
): AutomationApprovalKind | undefined {
  if (key === "club.campSignup") return "camp_signup";
  if (key === "club.monthlyCheer") return "monthly_cheer";
  if (AUTOMATION_COST_KEY_SET.has(key)) return "cost";
  return undefined;
}

/**
 * 严格对齐后端 2026-12-19 交付与 packages/contracts/src/automation.ts：
 * 155 项设置中，151 项（134 开关 + 17 参数）均有后端处理，
 * 含新增 27 项条件调度任务（其中 18 项须逐角色显式授权确认）；
 * 仅 4 项按安全策略永久禁用（3 个人民币礼包 + 自动删信），统计可执行项时排除这 4 项。
 */
export const SETTING_EXECUTION_CONDITIONS: Readonly<Record<string, string>> = {
  // 既有 7 项条件说明
  "club.saltWarSignup":
    "执行条件：上海周六 17:20 至 17:55，团长或副团长，校验服务端报名窗口及场次",
  "club.peachSignup":
    "执行条件：上海周日 17:20 至 17:55，团长或副团长，核对蟠桃报名日期",
  "living.refillJarClock": "执行条件：盐罐计时已到期，启动后回读计时",
  "living.weeklyQuiz":
    "执行条件：默认使用服务器本地题库（亦可在扩展选项启用同版游戏题表），整组题目有明确答案且无冲突时执行，按本周新增正确数领奖",
  "dungeon.weirdTowerPass":
    "执行条件：怪异塔总开关开启，已购 1003 战令且当天未领，只领每日奖励",
  "dungeon.dreamAutoClear":
    "执行条件：梦境开启、主线至少 4000 关且当前武将存活。单轮至多 100 次，遇商人、失败、切换英雄或进度异常停止",
  "other.claimAchievements":
    "执行条件：按配置版本校验成就表与角色阶段，逐档领取并回读，单轮最多 20 档",

  // BE-15 27 项自动任务执行条件（18 项需逐角色授权 + 9 项条件领取）
  "club.campSignup":
    "执行条件（需逐角色授权军团 ID）：归属 camp-challenge，限上海周日 20:00 至零点前，校验团长/副团长身份、军团、人数、战力及周签到",
  "club.campUpgradeReputation":
    "执行条件（需逐角色授权额度）：归属 camp-challenge，按本期全量可升级声望所需费用核对已授权额度后执行",
  "club.campClaimReputationReward":
    "执行条件：归属 camp-challenge，按当版配置与任务组仅领取已达标且未领取的声望档位奖励",
  "club.campBonfireDraw":
    "执行条件（需逐角色授权额度）：归属 camp-challenge，核对费用上限后仅抽一次、不替换已有结果",
  "club.bigEventGift":
    "执行条件：归属 daily-tasks，读取首场日期和已结束的近期月赛榜单，核对领取记录后领取",
  "club.monthlyCheer":
    "执行条件（需逐角色授权目标军团，单次上限固定 1）：归属 daily-tasks，须指定当场军团且仅消耗 1 个拍手器",
  "daily.recruitBuyIfShort":
    "执行条件（需逐角色授权金砖上限，依赖招募总开关）：归属 daily-tasks，先领免费招募福利再核对库存、免费次数与缺口，仅在只差 1 张且配置版本已核实时补购 1 张",
  "event.bm.welcome":
    "执行条件（需逐角色授权金砖上限）：归属 daily-tasks，按当期实际奖励组合、金砖价格与已购量精确匹配",
  "event.bm.surprise":
    "执行条件（需逐角色授权金砖上限）：归属 daily-tasks，按当期实际奖励组合、金砖价格与已购量精确匹配",
  "event.bm.junior":
    "执行条件（需逐角色授权金砖上限）：归属 daily-tasks，按当期实际奖励组合、金砖价格与已购量精确匹配",
  "event.bm.mid":
    "执行条件（需逐角色授权金砖上限）：归属 daily-tasks，按当期实际奖励组合、金砖价格与已购量精确匹配",
  "event.bm.senior":
    "执行条件（需逐角色授权金砖上限）：归属 daily-tasks，按当期实际奖励组合、金砖价格与已购量精确匹配",
  "event.bm.rods":
    "执行条件（需逐角色授权金砖上限）：归属 daily-tasks，按当期实际奖励组合、金砖价格与已购量精确匹配",
  "event.bm.whiteJade":
    "执行条件（需逐角色授权金砖上限）：归属 daily-tasks，按当期实际奖励组合、金砖价格与已购量精确匹配（旧 1408 编号不直接复用）",
  "event.bm.shell":
    "执行条件（需逐角色授权金砖上限）：归属 daily-tasks，按当期实际奖励组合、金砖价格与已购量精确匹配",
  "event.bm.supply":
    "执行条件（需逐角色授权金砖上限）：归属 daily-tasks，按当期实际奖励组合、金砖价格与已购量精确匹配",
  "event.apexClaimTask":
    "执行条件（依赖逐鹿总开关）：归属 apex-challenge，校验周进度达标后领取逐鹿任务奖励",
  "event.apexClaimBet":
    "执行条件（依赖逐鹿总开关）：归属 apex-challenge，校验已结算且命中的竞猜记录后领取",
  "event.apexShopEnable":
    "执行条件：归属 apex-challenge，独立控制逐鹿商店兑换总开关（需同步开启具体商品并逐项授权额度）",
  "event.apexShopCookie":
    "执行条件（需逐角色授权额度，依赖逐鹿商店总开关）：归属 apex-challenge，按月限购、盐山金币与商品编号核对兑换",
  "event.apexShopFruit":
    "执行条件（需逐角色授权额度，依赖逐鹿商店总开关）：归属 apex-challenge，按月限购、盐山金币与商品编号核对兑换",
  "event.apexShopMirror":
    "执行条件（需逐角色授权额度，依赖逐鹿商店总开关）：归属 apex-challenge，按月限购、盐山金币与独立商品编号核对兑换",
  "event.tenPalacePack":
    "执行条件：归属 daily-tasks，仅在上海周一领取免费 17 号首档礼包",
  "event.gachaClaimTotal":
    "执行条件（依赖扭蛋工坊总开关）：归属 daily-tasks，按当前累抽进度逐档核对领取",
  "event.colorJadeVein":
    "执行条件（需逐角色授权晶髓总预算上限）：归属 daily-tasks，按当前等级和晶髓总预算核对后升级",
  "event.recruitWelfare":
    "执行条件：归属 daily-tasks，仅领取招募周免费 5 张招募令，不代选招募周自选奖励",
  "other.unlockSkinAdventure":
    "执行条件：归属 daily-tasks，仅解锁已满足条件且当前未拥有的咸鱼大闯关答题皮肤",
};

export function getSettingExecutionCondition(key: string): string | undefined {
  return SETTING_EXECUTION_CONDITIONS[key];
}

export const UNIMPLEMENTED_SETTINGS_MAP: Readonly<
  Record<
    string,
    Omit<SettingSupportMeta, "status"> & {
      status: "unimplemented" | "policy_disabled";
    }
  >
> = {
  // 珍宝阁 (3 · 安全策略禁止自动付费，不可提交给授权接口)
  "treasure.buyPack1": {
    status: "policy_disabled",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: `${UNIMPLEMENTED_TASK_HINT}（安全策略不做自动支付，不支持授权）`,
  },
  "treasure.buyPack6": {
    status: "policy_disabled",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: `${UNIMPLEMENTED_TASK_HINT}（安全策略不做自动支付，不支持授权）`,
  },
  "treasure.buyPack18": {
    status: "policy_disabled",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: `${UNIMPLEMENTED_TASK_HINT}（安全策略不做自动支付，不支持授权）`,
  },

  // 其他设置 (1 · 安全策略禁止自动删信，不可提交给授权接口)
  "other.deleteMail": {
    status: "policy_disabled",
    badgeText: UNIMPLEMENTED_TASK_BADGE,
    reason: `${UNIMPLEMENTED_TASK_HINT}（安全策略不做自动删信，不支持授权）`,
  },
};

export const UNIMPLEMENTED_SETTING_COUNT = Object.keys(
  UNIMPLEMENTED_SETTINGS_MAP
).length;

export function getSettingSupportMeta(key: string): SettingSupportMeta {
  const meta = UNIMPLEMENTED_SETTINGS_MAP[key];
  if (meta) return meta;
  if (isAutomationSettingKey(key)) {
    const requiresApproval = isAutomationApprovalRequired(key);
    return {
      status: "supported",
      requiresApproval,
      approvalKind: getAutomationApprovalKind(key),
      parentKey: automationParent(key),
    };
  }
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
  if (isAutomationSettingKey(key)) return automationModule(key);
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

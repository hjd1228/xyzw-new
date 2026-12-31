import type { DailyExtras, RoleSettingValues } from "@xyzw/contracts";
import type { GameModuleKey } from "@xyzw/shared";
import { campWindow } from "../../scheduler/campStrategy.js";
import { knockout } from "../../scheduler/apex.js";

export type TaskOverviewDefinition = {
  key: string;
  label: string;
  group: "daily" | "weekly" | "monthly" | "event";
  settingsKey?: keyof RoleSettingValues;
  parent?: keyof RoleSettingValues;
  option?: keyof DailyExtras;
  cadence: "once" | "each" | "cycle";
  timingKey?: string;
  module?: GameModuleKey;
  note?: string;
  window?: (at: number) => boolean | undefined;
  applicable?: (values: RoleSettingValues) => boolean;
  requiresEvidenceForEligibility?: boolean;
  perDay?: boolean;
  settingsWindow?: (at: number, values: RoleSettingValues) => boolean;
};

type Key = keyof RoleSettingValues;
type Overrides = Partial<Omit<TaskOverviewDefinition, "key" | "label" | "group" | "settingsKey">>;
const local = (at: number) => new Date(at + 8 * 3600000);
const camp = (at: number) => campWindow(at) !== null;
const signup = (day: number) => (at: number) => {
  const date = local(at);
  return date.getUTCDay() === day && date.getUTCHours() === 17 && date.getUTCMinutes() >= 20 && date.getUTCMinutes() < 55;
};
function task(group: TaskOverviewDefinition["group"], key: Key, label: string,
  overrides: Overrides = {}): TaskOverviewDefinition {
  const module = key.startsWith("club.camp") ? "camp-challenge" : key.startsWith("event.apex") ? "apex-challenge" : "daily-tasks";
  return { key, label, group, settingsKey: key, module, cadence: "once", ...overrides };
}
const daily = (key: Key, label: string, more?: Overrides) => task("daily", key, label, more);
const weekly = (key: Key, label: string, more?: Overrides) => task("weekly", key, label, { cadence: "cycle", ...more });
const uncertain = { requiresEvidenceForEligibility: true } as const;
const event = (key: Key, label: string, more?: Overrides) => task("event", key, label, { cadence: "cycle", ...uncertain, ...more });
const tower = { parent: "dungeon.weirdTowerEnable" } as const;
const apex = { parent: "event.apexEnable" } as const;
const lamp = { parent: "dungeon.lampEnable" } as const;

// Official daily conditions live in dailyStatus.ts. This catalog describes
// independent actions, never a new permission to run or spend resources.
export const taskOverviewCatalog: readonly TaskOverviewDefinition[] = [
  daily("daily.loginReward", "游戏签到奖励"),
  daily("daily.dailyDeal", "每日特惠免费奖励"),
  daily("daily.welfareCard", "福利卡领取", uncertain),
  daily("other.claimMail", "领取邮件附件"),
  daily("club.sign", "俱乐部签到"),
  daily("club.bossEnable", "俱乐部 BOSS", { applicable: v => v["club.bossTimes"] !== "0" }),
  daily("daily.claimHangup", "按时长领取挂机奖励", { cadence: "each", ...uncertain, note: "达到角色设置的挂机时长后领取，区别于官方日常的 5 次目标" }),
  daily("daily.claimGongfa", "领取功法残卷", { cadence: "each", ...uncertain, note: "需已解锁功法且有可领的残卷" }),
  daily("daily.gongfaRaiseCap", "领取功法赠送上限奖励", { parent: "daily.claimGongfa", ...uncertain }),
  daily("living.refillJarClock", "罐子发条", { cadence: "each", note: "按计划轮次核对；超过 8 小时的 VIP 自动发条不需要重置" }),
  daily("living.normalFish", "普通钓鱼（免费）", { applicable: v => !v["living.normalFishMonthly"] }),
  daily("dungeon.dailyBossTrial", "每日 BOSS 试炼", {
    settingsWindow: (at, values) => !values["dungeon.dailyBossFridayNoon"] || local(at).getUTCDay() !== 5 || local(at).getUTCHours() >= 12,
    note: "若设置周五延后，则按当日 12:00 后的规则执行" }),
  daily("dungeon.lampSweepFree", "灯神免费扫荡", { ...lamp, ...uncertain }),
  daily("treasure.claimWelfare", "珍宝阁免费福利", uncertain),
  { key: "daily.hangupExtend", label: "挂机加钟", group: "daily", cadence: "once", option: "daily.hangupExtend", module: "daily-tasks", ...uncertain },

  weekly("living.weeklyQuiz", "咸鱼学堂每周答题", { note: "按本周答题进度结算，不按每天的查询轮次重复计数" }),
  weekly("club.saltWarSignup", "盐场报名", { cadence: "each", ...uncertain, window: signup(6), note: "周六 17:20–17:55，另需符合俱乐部职位及实际开放条件" }),
  weekly("club.peachSignup", "蟠桃报名", { cadence: "each", ...uncertain, window: signup(0), note: "周日 17:20–17:55，另需符合俱乐部职位及实际开放条件" }),
  weekly("club.campSignup", "营地报名", { cadence: "each", ...uncertain, window: at => local(at).getUTCDay() === 0 && local(at).getUTCHours() >= 20, note: "周日 20:00 后；需处于赛季内且具备资格" }),
  weekly("club.campAutoChallenge", "营地挑战", { cadence: "each", ...uncertain, window: camp, note: "赛季内周二至周四 10:00–22:00" }),
  weekly("club.campClaimTasks", "领取营地任务奖励", { cadence: "each", ...uncertain, window: camp }),
  weekly("dungeon.deepSeaSweep", "深海每周扫荡", { ...lamp, ...uncertain }),
  weekly("event.gachaWorkshop", "免费扭蛋", { cadence: "each", perDay: true, ...uncertain, note: "按该角色游戏版本的免费抽取开放日显示，不按每天的检查计划推定开放" }),

  task("monthly", "living.normalFishMonthly", "月度钓鱼", { cadence: "cycle", note: "按游戏服整月累计进度计数" }),
  { key: "daily.monthlyArena", label: "月度竞技场", group: "monthly", cadence: "cycle", option: "daily.monthlyArena", module: "daily-tasks", note: "按游戏服整月累计进度计数" },
  task("monthly", "club.monthlyCheer", "俱乐部月赛助威", { cadence: "cycle", ...uncertain }),

  event("club.bigEventGift", "俱乐部大活动礼物"),
  event("club.campUpgradeReputation", "营地声望升级"),
  event("club.campClaimReputationReward", "营地声望奖励"),
  event("club.campBonfireDraw", "营地篝火抽奖"),
  event("event.gachaClaimTotal", "扭蛋累计抽取奖励", { parent: "event.gachaWorkshop" }),
  event("event.apexAutoBet", "逐鹿盐山竞猜", { ...apex, cadence: "each", window: at => Boolean(knockout(at)), note: "以游戏赛程及开放的竞猜轮次为准" }),
  event("event.apexAutoCheer", "逐鹿盐山助威", { ...apex, cadence: "each", window: at => Boolean(knockout(at)?.vote) }),
  event("event.apexClaimTask", "逐鹿盐山任务奖励", apex),
  event("event.apexClaimBet", "逐鹿盐山竞猜奖励", apex),
  event("event.reserveMatchGold", "官方赛事预约金币"),
  event("event.skinEnable", "换皮闯关"),
  event("event.tenPalacePack", "十殿礼包"),
  event("event.colorJadeVein", "彩玉矿脉"),
  event("event.recruitWelfare", "招募福利"),
  event("dungeon.weirdTowerClimb", "怪异塔爬塔", { ...tower, note: "以当前体力、阵容及爬塔回读为准" }),
  event("dungeon.weirdTowerBox", "怪异塔章节宝箱", tower),
  event("dungeon.weirdTowerKey", "怪异塔免费钥匙", tower),
  event("dungeon.weirdTowerClubReward", "怪异塔俱乐部奖励", tower),
  event("dungeon.weirdTowerAutoMerge", "怪异塔道具合成", tower),
  event("dungeon.weirdTowerMergeReward", "怪异塔合成奖励", tower),
  event("dungeon.weirdTowerPass", "怪异塔战令奖励", tower),
  event("dungeon.dreamAutoClear", "梦境挑战", { parent: "dungeon.dreamEnable", note: "按实际开放的梦境周期及角色解锁条件" }),
  event("dungeon.climbTower", "咸将塔挑战"),
  event("dungeon.lampAuto", "灯神挑战", lamp),
  event("dungeon.deepSeaAuto", "深海挑战", lamp),
  event("living.fishPointExchange", "钓鱼积分兑换"),
  event("other.claimAchievements", "领取成就奖励"),
  event("other.claimCodex", "领取图鉴奖励"),
  event("other.sevenDaySign", "七日签到"),
  { key: "daily.arenaPass", label: "竞技场通行证奖励", group: "event", cadence: "cycle", option: "daily.arenaPass", module: "daily-tasks", ...uncertain },
];

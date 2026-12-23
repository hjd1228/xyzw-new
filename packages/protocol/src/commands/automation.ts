import { z } from "zod";

const positive = z.int().positive();
const response = z.record(z.string(), z.unknown());
const command = <T extends z.ZodType>(title: string, payload: T) => ({
  title,
  payload,
  response,
});
const empty = z.strictObject({});
const date = z.strictObject({
  date: z
    .string()
    .regex(/^20\d\d\/\d\d\/\d\d$/)
    .refine((s) => z.iso.date().safeParse(s.replaceAll("/", "-")).success),
});
export const automationCommands = {
  club_getsignupcnt: command("营地报名人数", empty),
  club_signup: command("营地报名", empty),
  club_upgradelevel: command("营地提升声望", empty),
  club_claimlevelreward: command("营地声望奖励", empty),
  club_draw: command("营地篝火单次抽奖", empty),
  role_getfirstmonthdate: command("首场月赛日期", empty),
  legionwar_getmajoreventslist: command("俱乐部大事件", date),
  legion_claimwarrankreward: command("大事件礼包", date),
  warguess_getrank: command(
    "月赛助威榜",
    z.strictObject({ bfId: z.literal("") }),
  ),
  warguess_getguessinfo: command("月赛助威记录", empty),
  warguess_startguess: command(
    "月赛单票助威",
    z.strictObject({ legionId: positive, guessCoin: z.literal(1) }),
  ),
  system_buyitem: command(
    "补购一张招募令",
    z.strictObject({ itemId: z.literal(1001), buyNum: z.literal(1) }),
  ),
  activity_buystoregoods: command(
    "领取或兑换当期活动商品",
    z.strictObject({
      activityId: positive,
      goodsIndex: z.int().min(0).max(99),
      buyNum: z.literal(1),
    }),
  ),
  apex_taskclaim: command(
    "逐鹿任务奖励",
    z.strictObject({ confId: positive.max(7) }),
  ),
  apex_guessclaim: command(
    "逐鹿当场竞猜奖励",
    z.strictObject({ scheduleId: positive.max(624), teamId: z.literal("") }),
  ),
  apex_buy: command(
    "逐鹿商店单份兑换",
    z.strictObject({ shopId: z.literal([1, 2, 3]), buyCnt: z.literal(1) }),
  ),
  activity_recyclewarorderrewardclaim: command(
    "领取竞技场通行证奖励",
    z.strictObject({ actId: z.literal(1) }),
  ),
  activity_claimrolluppack: command(
    "十殿免费白玉礼包",
    z.strictObject({ id: z.literal(17) }),
  ),
  gacha_getinfo: command("扭蛋累计进度", empty),
  gacha_claimstagereward: command(
    "扭蛋累抽奖励",
    z.strictObject({ stageId: positive.max(10) }),
  ),
  activity_upgradequenchcarnivallevel: command("提升彩玉灵脉", empty),
  study_unlockskin: command(
    "解锁达标答题皮肤",
    z.strictObject({
      id: z.literal([
        10250, 10650, 10750, 10950, 11300, 11650, 11665, 11700, 11750, 11800,
        11810, 11850, 11860, 11950, 11960, 11970, 11980, 11990, 12000, 12001,
        12002, 12003, 12004, 12005, 12006, 12100,
      ]),
    }),
  ),
} as const;

// A separate allowlist for read-only inspection. Mutation is only reachable in
// the scheduler, after role, epoch, settings and cost checks.
export const automationReadNames = [
  "role_getroleinfo",
  "system_getdatabundlever",
  "activity_get",
  "club_getinfo",
  "club_getsignupcnt",
  "legion_getinfo",
  "role_getfirstmonthdate",
  "legionwar_getmajoreventslist",
  "warguess_getrank",
  "warguess_getguessinfo",
  "gacha_getinfo",
  "apex_getroleinfo",
] as const;
export type AutomationReadName = (typeof automationReadNames)[number];

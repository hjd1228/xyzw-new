import { z } from "zod";
import { MONTHLY_TARGETS, TaskOverviewInspectionSchema, type TaskOverviewInspection } from "@xyzw/contracts";
import type { Send } from "../game/actions.js";
import { shanghaiDay } from "../game/reports.js";
import { readProfileRoleId } from "../wechat/direct.js";
import { iso } from "../../plugins/auth.js";
import { ApiError, conflict } from "../../plugins/errorHandler.js";
import { dataVersion, type Definitions } from "../../scheduler/automation/definitions.js";
import { weekStart } from "../../scheduler/automation/inspect.js";
import { hangupRewardSeconds } from "../../scheduler/daily/hangupRewards.js";
import { parseGachaConstant } from "../../scheduler/progress.js";
import { taskOverviewCatalog } from "./taskOverviewCatalog.js";

type Row = TaskOverviewInspection["items"][number];
const counters = z.int().nonnegative();
const epoch = counters.max(253402300799);
const records = z.record(z.string(), z.unknown());
const nowSeconds = () => Math.floor(Date.now() / 1000);
const formatDuration = (seconds: number) => Math.floor(seconds / 3600) + " 小时 " + Math.floor(seconds % 3600 / 60) + " 分钟";
const label = new Map(taskOverviewCatalog.map(item => [item.key, item.label]));
const row = (key: string, status: Row["status"], detail: string, progress: Row["progress"] = null): Row =>
  ({ key, label: label.get(key) ?? key, status, detail, progress });
const countRow = (key: string, current: number | undefined, target: number, detail: string) => current === undefined
  ? row(key, "unknown", "游戏服未返回可核对的计数")
  : row(key, current >= target ? "completed" : "in_progress", detail, { current, target });

// No command from a request or an executor comes through this path. Partial
// optional reads stay unknown; a failed identity query cannot authorize more reads.
const reads = ["role_getroleinfo", "activity_get", "legacy_getinfo", "evotower_getinfo", "system_getdatabundlever"] as const;
type Read = typeof reads[number];

export async function inspectTaskOverview(options: {
  roleId: string;
  expectedGameRoleId: string | null;
  date: string;
  send: Send;
  signal: AbortSignal;
  duration: Parameters<typeof hangupRewardSeconds>[0];
  definitions: Definitions;
}): Promise<TaskOverviewInspection> {
  const { date, signal } = options;
  const guard = () => {
    if (signal.aborted) throw conflict();
    if (date !== shanghaiDay()) throw new ApiError(409, "CONFLICT", "北京时间已跨日，请重新查询今天的进度");
  };
  const read = async (command: Read) => {
    guard();
    const reply = await options.send(command);
    guard();
    return z.object({ success: z.literal(false) }).safeParse(reply).success ? undefined : reply;
  };
  const optional = async (command: Exclude<Read, "role_getroleinfo">) => {
    try { return await read(command); }
    catch { guard(); return undefined; }
  };

  const raw = await read("role_getroleinfo");
  const gameRoleId = raw === undefined ? undefined : readProfileRoleId(raw);
  if (!gameRoleId || (options.expectedGameRoleId && gameRoleId !== options.expectedGameRoleId))
    throw new ApiError(502, "PROTOCOL_ERROR", "未能核实游戏角色身份，未继续查询");
  const profile = z.object({ role: records }).parse(raw).role;
  const items: Row[] = [];

  const lastTime = z.object({ lastTime: epoch }).safeParse(profile.hangUp).data?.lastTime;
  const hangupKey = "daily.claimHangup";
  if (!lastTime || lastTime > nowSeconds()) items.push(row(hangupKey, "unknown", "未取得有效挂机计时"));
  else {
    const target = hangupRewardSeconds(options.duration), elapsed = nowSeconds() - lastTime;
    items.push(elapsed >= target ? row(hangupKey, "available", "已达到设定的挂机领取时长；本次未领取")
      : row(hangupKey, "in_progress", "距设定的挂机领取时长还差 " + formatDuration(target - elapsed)));
  }

  const stop = z.object({ helperStopTime: epoch }).safeParse(profile.bottleHelpers).data?.helperStopTime;
  const jarKey = "living.refillJarClock";
  const left = stop === undefined ? null : stop - nowSeconds();
  items.push(left === null ? row(jarKey, "unknown", "未取得有效发条计时")
    : left > 8 * 3600 ? row(jarKey, "not_applicable", "剩余超过 8 小时，按 VIP 自动发条处理 · 剩余 " + formatDuration(left))
      : left > 0 ? row(jarKey, "in_progress", "计时运行中 · 剩余 " + formatDuration(left))
        : row(jarKey, "available", "当前计时未运行；本次未重置发条"));

  const study = z.object({ beginTime: epoch, maxCorrectNum: counters.max(10) }).safeParse(profile.study).data;
  const quizKey = "living.weeklyQuiz";
  if (study && study.beginTime <= nowSeconds() && study.beginTime * 1000 >= weekStart(Date.now()))
    items.push(countRow(quizKey, study.maxCorrectNum, 10, "本周最高答对题数，不代表奖励已领取"));
  else if (study && study.beginTime <= nowSeconds()) items.push(row(quizKey, "available", "未查到本周答题记录；本次未开启答题"));
  else items.push(row(quizKey, "unknown", "未取得有效的本周答题记录"));

  const activityEnvelope = records.safeParse(await optional("activity_get")).data;
  const activity = records.safeParse(activityEnvelope?.body ?? activityEnvelope).data;
  const content = records.safeParse(activity?.activity ?? activity).data;
  // Absence is not the same as zero. Each counter is verified independently.
  const fish = z.object({ "2": z.object({ num: counters }) }).safeParse(content?.myMonthInfo).data?.["2"].num;
  const arena = z.object({ num: counters }).safeParse(content?.myArenaInfo).data?.num;
  items.push(countRow("living.normalFishMonthly", fish, MONTHLY_TARGETS.fish, "游戏服本月累计钓鱼次数"),
    countRow("daily.monthlyArena", arena, MONTHLY_TARGETS.arena, "游戏服本月竞技场累计进度"));

  const legacy = z.object({ roleLegacy: z.object({ hangUpBeginTime: counters.max(253402300799000) }) })
    .safeParse(await optional("legacy_getinfo")).data?.roleLegacy.hangUpBeginTime;
  const legacyStart = legacy === undefined ? undefined : legacy < 1e12 ? legacy * 1000 : legacy;
  const gongfaKey = "daily.claimGongfa";
  items.push(legacyStart === undefined || legacyStart > Date.now() ? row(gongfaKey, "unknown", "未取得有效功法计时，无法核实资格")
    : !legacyStart ? row(gongfaKey, "not_applicable", "当前无进行中的残卷计时；不代表已领取")
      : legacyStart + 60000 <= Date.now() ? row(gongfaKey, "available", "当前计时满足脚本的检查门槛；实际可领取量以游戏为准")
        : row(gongfaKey, "in_progress", "残卷计时尚未达到 1 分钟检查门槛"));

  const tower = z.object({ evoTower: z.object({ towerId: counters, energy: counters.optional() }) })
    .safeParse(await optional("evotower_getinfo")).data?.evoTower;
  const towerKey = "dungeon.weirdTowerClimb";
  items.push(!tower ? row(towerKey, "unknown", "未取得有效怪异塔状态")
    : row(towerKey, tower.energy === undefined ? "unknown" : tower.energy > 0 ? "available" : "not_applicable",
        "游戏服关卡编号 " + tower.towerId + " · " + (tower.energy === undefined ? "体力未知" : "剩余体力 " + tower.energy)));

  const gachaKey = "event.gachaWorkshop";
  const version = dataVersion.safeParse(await optional("system_getdatabundlever")).data?.dataBundleVer;
  const config = version ? await options.definitions(version).catch(() => undefined) : undefined;
  guard();
  const rule = config && config.COMMIT_ID === version ? parseGachaConstant(config.GachaConstant) : undefined;
  const weekday = new Date(Date.now() + 28800000).getUTCDay() || 7;
  const stamp = z.object({ dailyTime: epoch }).safeParse(profile.dailyTask).data?.dailyTime;
  const stats = z.object({ "gacha:free": epoch.optional() });
  const statistics = stats.safeParse(profile.statistics).data;
  const times = profile.statisticsTime === undefined ? {} : stats.safeParse(profile.statisticsTime).data;
  const lastFree = statistics && times ? Math.max(statistics["gacha:free"] ?? 0, times["gacha:free"] ?? 0) : undefined;
  if (!rule) items.push(row(gachaKey, "unknown", "未核实游戏版本的免费抽取规则"));
  else if (!rule.gachaFreeDay.includes(weekday)) items.push(row(gachaKey, "not_applicable", "今天不是此游戏版本的免费扭蛋开放日"));
  else if (!stamp || stamp > nowSeconds() || shanghaiDay(stamp * 1000) !== date || lastFree === undefined || lastFree > nowSeconds())
    items.push(row(gachaKey, "unknown", "未取得有效的当日免费扭蛋计数"));
  else if (lastFree >= stamp) items.push(countRow(gachaKey, 1, 1, "游戏服确认今日免费次数已使用"));
  else items.push(row(gachaKey, "available", "今天仍有 1 次免费抽取机会；本次未抽取"));

  const checkedAt = iso();
  guard();
  return TaskOverviewInspectionSchema.parse({ roleId: options.roleId, date, checkedAt, items });
}

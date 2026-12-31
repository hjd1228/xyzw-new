import type { CommandName } from "@xyzw/protocol";
import { ZodError } from "zod";
import { ApiError } from "../../plugins/errorHandler.js";
import { renewableReads } from "../../modules/wechat/renewal.js";
import { GameFailure } from "../gameFailure.js";
import { FormationUnconfirmed } from "../../modules/game/formation.js";

// Display-only classification. These additional queries must never expand
// the allowlist for a credential refresh and second attempt.
export const taskReads: ReadonlySet<CommandName> = new Set<CommandName>([
  ...renewableReads,
  "legacy_getinfo",
  "apex_getguesslist",
  "apex_getvotelist",
  "legion_getpayloadlegioninfo",
  "legion_storegoodslist",
  "store_getpurchase",
  "store_goodslist",
  "collection_goodslist",
  "bottlehelper_getinfo",
  "club_getdefenserecord",
  "towers_getinfo",
  "pkroom_getfightroominfo",
  "mergebox_getinfo",
]);

// Map keys and messages can be supplied by the game. Never print a raw
// Zod path, received value, exception, or the contents of an API error.
const sections = new Set([
  "dailyTask",
  "statistics",
  "statisticsTime",
  "signInReward",
  "cardTime",
  "hangUp",
  "items",
  "levelId",
  "study",
  "genie",
  "roleLegacy",
  "roleGacha",
  "apexRoleInfo",
  "evoTower",
  "mergeBox",
  "presetTeamInfo",
  "activity",
]);
const verificationFailures = new Map([
  ["Reward claim day changed", "领取任务日期已变化"],
  ["Hangup claim state unavailable", "未取得有效的挂机计时或当日进度"],
  ["Hangup claim pending verification", "挂机领取结果待核对，未重发领取指令"],
  ["Legacy claim not confirmed", "功法残卷领取结果待核对，未重发领取指令"],
  ["Free gacha not confirmed", "免费扭蛋结果待核对，未重发抽奖指令"],
  ["Dream progress unconfirmed", "梦境关卡进度未确认"],
  ["Hero star not confirmed", "武将升星结果未确认，未重发升星"],
  ["Skin start not confirmed", "换皮闯关开局未确认，未重发"],
  ["Skin level not confirmed", "换皮闯关战后关卡未确认，未重发战斗"],
  ["Skin event changed", "换皮闯关活动周期已变化"],
  ["Unconfirmed automation", "自动化结果未确认"],
  ["Automation rejected", "动作回执明确拒绝"],
  ["Automation identity changed", "自动化角色身份变化"],
  ["Automation day changed", "自动化日期或周期变化"],
]);
export type ReadFailurePhase = "before-write" | "after-write";

export function taskFailure(error: unknown, stage: string, readPhase?: ReadFailurePhase) {
  const detail = failureDetail(error, stage);
  if (readPhase === "before-write") return "前置查询失败，未下发写操作 · " + detail;
  if (readPhase === "after-write") return "写操作结果待核对，请查看本批回执，未自动重跑 · " + detail;
  return detail;
}

function failureDetail(error: unknown, stage: string) {
  if (error instanceof FormationUnconfirmed)
    return "阵容状态待核对 · " + error.message + "，已停止后续操作";
  if (error instanceof GameFailure)
    return stage.includes(" / ")
      ? stage + " · " + error.message
      : error.message;
  if (error instanceof ZodError) {
    const path = error.issues[0]?.path;
    const section = path?.[0] === "role" ? path[1] : path?.[0];
    const field =
      typeof section === "string" && sections.has(section)
        ? "（" + section + "）"
        : "";
    return stage + " · 数据校验失败" + field + "，已停止后续操作";
  }
  if (error instanceof ApiError)
    return (
      stage +
      (error.code === "PROTOCOL_ERROR"
        ? " · 游戏资料核验失败，已停止后续操作"
        : " · 角色状态或执行条件不符，已停止后续操作")
    );
  const detail = error instanceof Error ? verificationFailures.get(error.message) : undefined;
  if (detail) return stage + " · " + detail + "，已停止后续操作";
  return stage + " · 任务执行失败，请核对本轮操作记录";
}

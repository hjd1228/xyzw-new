import { parseReceipt } from "@xyzw/protocol";
import type { ObserveTask } from "../../modules/task-control/taskObservations.js";

const rewardClaims = new Set<string>([
  "daily.loginReward", "daily.dailyDeal", "daily.welfareCard", "other.claimMail",
  "club.sign", "treasure.claimWelfare",
]);

export function observeRewardReceipt(observe: ObserveTask, key: string, result: unknown) {
  if (!rewardClaims.has(key)) return;
  const { rewards } = parseReceipt(result);
  if (rewards?.length) observe(key, { status: "completed", detail: "游戏服返回了本项的有效奖励明细" });
  else observe(key, { status: "pending_verification", detail: "没有可核对的奖励明细，未记为完成" });
}

export function observeRewardError(observe: ObserveTask, key: string, error?: string) {
  if (!rewardClaims.has(key)) return;
  if (error) observe(key, { status: "not_applicable", detail: error });
  else observe(key, { status: "pending_verification", detail: "本项结果未确认，查看操作记录" });
}

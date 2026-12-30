import type { ResourceBatchReason } from "@xyzw/contracts";

export interface ResourceBatchReasonMeta {
  title: string;
  detail: string;
  tone: "info" | "warn" | "danger";
}

export const RESOURCE_BATCH_REASON_META: Readonly<
  Record<ResourceBatchReason, ResourceBatchReasonMeta>
> = {
  user_stop: {
    title: "用户主动停止",
    detail: "已禁止发起下一组消耗，已发出的分组已完成回读收尾；未发送次数不会自动续跑。",
    tone: "warn",
  },
  insufficient_balance: {
    title: "库存不足（零下发保护）",
    detail:
      "当前物品库存不足以支付下一整组消耗，已安全停止；系统不会缩小分组、自动替换物品或自动购买。",
    tone: "warn",
  },
  balance_mismatch: {
    title: "库存核对不符",
    detail:
      "回读到的库存变化与本组数量不一致（可能受同类掉落、免费次数或游戏服延迟刷新影响），已立即停止后续消耗，请手动回读核对并查看本批回执。",
    tone: "danger",
  },
  progress_mismatch: {
    title: "月度进度与消耗不符",
    detail:
      "月度任务进度增量与本组消耗数量不匹配，已立即停止后续消耗，请手动回读核对当前库存、月度进度及本批回执。",
    tone: "danger",
  },
  period_changed: {
    title: "检测到上海跨日/跨月结算",
    detail:
      "执行期间已跨越上海日或自然月边界（可能触发每日免费钓鱼次数重置或月度进度清零），系统已立即停止后续消耗。请将原周期与新周期的进度分开核对，切勿跨日或跨月混算。",
    tone: "warn",
  },
  arena_closed: {
    title: "竞技场当前休赛",
    detail:
      "竞技场未在开放时段内（上海时间 06:00–22:00 开放），已安全停止后续竞技场消耗。",
    tone: "warn",
  },
  no_eligible_target: {
    title: "没有符合条件的竞技场对手",
    detail: "当前候选均不满足避战条件，余下场次没有发出。",
    tone: "warn",
  },
  arena_fight_unconfirmed: {
    title: "竞技场战斗回执未确认",
    detail: "战斗可能已经执行，系统未重发。请先核对战报、库存和最新月度进度。",
    tone: "danger",
  },
  arena_balance_unverified: {
    title: "竞技场已回包，挑战券未核实",
    detail: "战斗已收到回执，但战后库存未能回读核实。批次已停止，请先回读核对，不要按原计划重打。",
    tone: "danger",
  },
  arena_progress_unverified: {
    title: "竞技场已回包，月度进度未核实",
    detail: "战斗已收到回执，但未能回读月度进度。批次已停止，请核对最新进度后再补齐。",
    tone: "danger",
  },
  upstream_error: {
    title: "游戏服回包异常或丢失",
    detail:
      "指令发送或回包异常，服务端已尽力回读；存在未确认数量时切勿自动重发，请点击「回读核对」并查看本批回执。",
    tone: "danger",
  },
  interrupted: {
    title: "批次执行被强制中断",
    detail:
      "服务端重启或角色连接被中断，未完成批次不会自动续跑；请点击「回读核对」核实当前库存、月度进度与本批回执。",
    tone: "danger",
  },
  lineup_unconfirmed: {
    title: "原阵容卡槽恢复未确认",
    detail:
      "竞技场补齐结束后未能确认原激活卡槽是否恢复成功，请立即前往「三塔与阵容 / 云端阵容」检查当前激活卡槽，再进行后续操作。",
    tone: "danger",
  },
};

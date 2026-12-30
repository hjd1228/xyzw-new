import { MONTHLY_TARGETS, type ResourceAction, type ResourceBatch } from "@xyzw/contracts";

type ArenaAction = Extract<ResourceAction, { actionId: "arena" }>;

export function hasUnsentFightsAtMonthlyGoal(
  batch: ResourceBatch,
  line: ResourceBatch["lines"][number],
) {
  return batch.action.actionId === "monthly.fill" && batch.status === "completed" &&
    line.key === "arena-ticket" && !line.unconfirmed && (line.remaining ?? 0) > 0 &&
    (batch.progress?.arena ?? 0) >= MONTHLY_TARGETS.arena;
}

function serializeManualLineups(action: ArenaAction): string {
  return JSON.stringify(
    (action.manualLineups ?? []).map(({ key, lineupType }) => ({
      key,
      lineupType,
    }))
  );
}

export function isSameArenaAction(a: ArenaAction, b: ArenaAction): boolean {
  return (
    a.count === b.count &&
    (a.teamId ?? undefined) === (b.teamId ?? undefined) &&
    Boolean(a.restoreTeamAfter) === Boolean(b.restoreTeamAfter) &&
    (a.preferredWinRate ?? null) === (b.preferredWinRate ?? null) &&
    Boolean(a.refreshOnAllSkipped) === Boolean(b.refreshOnAllSkipped) &&
    serializeManualLineups(a) === serializeManualLineups(b) &&
    JSON.stringify(a.avoid?.roleIds) === JSON.stringify(b.avoid?.roleIds) &&
    JSON.stringify(a.avoid?.heroIds) === JSON.stringify(b.avoid?.heroIds) &&
    JSON.stringify(a.avoid?.lineupTypes) ===
      JSON.stringify(b.avoid?.lineupTypes)
  );
}

export function formatArenaActionLabel(action: ArenaAction): string {
  const details: string[] = [`竞技场 · ${action.count} 场`];
  if (action.teamId !== undefined) {
    details.push(
      `临时切换 ${action.teamId} 号槽${
        action.restoreTeamAfter ? "（战后恢复）" : ""
      }`
    );
  }
  if (
    action.preferredWinRate !== undefined &&
    action.preferredWinRate !== null
  ) {
    details.push(`偏好胜率 ≥ ${action.preferredWinRate}%`);
  }
  if (action.refreshOnAllSkipped) {
    details.push("全跳过刷新");
  }
  if (action.manualLineups && action.manualLineups.length > 0) {
    details.push(`手动分类 ${action.manualLineups.length} 项`);
  }
  if (action.avoid) {
    details.push("已设置避战条件");
  }
  return details.join(" · ");
}

export function getBatchTeamSlotId(
  action: ResourceAction
): number | undefined {
  if (action.actionId === "monthly.fill") {
    return action.arena > 0 ? action.teamId : undefined;
  }
  if (action.actionId === "arena") {
    return action.teamId;
  }
  return undefined;
}

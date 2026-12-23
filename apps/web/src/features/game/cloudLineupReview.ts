import {
  ApplyLineupRequestSchema,
  CloudLineupSchema,
  LineupAssetDiffSchema,
  LineupAssetReasonSchema,
  LineupInterruptionSchema,
  LineupPreviewRequestSchema,
  LineupPreviewSchema,
  LineupReviewSchema,
  LineupsSchema,
  LineupStepSchema,
  TeamsSchema,
  TeamSnapshotSchema,
  type ApplyLineupRequest,
  type CloudLineup,
  type LineupAssetDiff,
  type LineupInterruption,
  type LineupPreview,
  type LineupPreviewRequest,
  type LineupReview,
  type LineupStep,
  type TeamSnapshot,
} from "@xyzw/contracts";
import type { z } from "zod";
import {
  formatFishLabel,
  formatHeroLabel,
  formatLegionTechLabel,
  formatPearlSkillLabel,
  formatPearlSlotColor,
  formatWeaponLabel,
  getPearlSkillName,
} from "@xyzw/shared";
import { ApiClientError } from "@/lib/api-client";
import { isAbortError } from "./campPreview";
import { isTimeoutError } from "./campStrategy";

export type TeamsData = z.infer<typeof TeamsSchema>;
export type LineupAssetReason = z.infer<typeof LineupAssetReasonSchema>;
export type LineupAssetField = LineupAssetDiff["field"];
export type LineupAssetStatus = LineupAssetDiff["status"];
export type LineupAssetOperation = LineupAssetDiff["operation"];
export type LineupPositionRow = LineupReview["positions"][number];
export type LineupPositionStatus = LineupPositionRow["status"];
export type LineupAssetResult = LineupReview["assetResult"];
export type HeroEquipmentMap = Extract<
  LineupAssetDiff,
  { field: "equip" }
>["saved"];
export type PearlSnapshot = Extract<
  LineupAssetDiff,
  { field: "pearls" }
>["saved"];

export type {
  ApplyLineupRequest,
  CloudLineup,
  LineupAssetDiff,
  LineupInterruption,
  LineupPreview,
  LineupPreviewRequest,
  LineupReview,
  LineupStep,
  TeamSnapshot,
};

export {
  ApplyLineupRequestSchema,
  CloudLineupSchema,
  LineupAssetDiffSchema,
  LineupAssetReasonSchema,
  LineupInterruptionSchema,
  LineupPreviewRequestSchema,
  LineupPreviewSchema,
  LineupReviewSchema,
  LineupsSchema,
  LineupStepSchema,
  TeamsSchema,
  TeamSnapshotSchema,
};

export function isOptionalAssetLineupStep(step: LineupStep): boolean {
  return (
    step.operation === "switch_toy" ||
    step.operation === "load_fish" ||
    step.operation === "load_pair" ||
    step.operation === "switch_crystal" ||
    step.operation === "switch_quench"
  );
}

export function formatLineupStepLabel(step: LineupStep): string {
  switch (step.operation) {
    case "switch_team":
      return `切换至 ${step.teamId} 号卡槽`;
    case "deploy_hero":
      return `上阵 ${formatHeroLabel(step.heroId)} → 位置 ${step.position}`;
    case "remove_hero":
      return `下阵位置 ${step.position} 的 ${formatHeroLabel(step.heroId)}`;
    case "switch_toy":
      return `切换玩具 ${formatWeaponLabel(step.toyId)}`;
    case "load_fish":
      return `为 ${formatHeroLabel(step.heroId)} 装配空闲鱼灵`;
    case "load_pair":
      return `为 ${formatHeroLabel(step.heroId)} 鱼灵+鱼珠成对装配`;
    case "switch_crystal":
      return `为 ${formatHeroLabel(step.heroId)} 切换至水晶面 ${step.face}（#${step.crystalId}）`;
    case "switch_quench":
      return `为 ${formatHeroLabel(step.heroId)} 的部位 ${step.part} 切换至洗练面 ${step.face + 1}`;
  }
}

/**
 * Extracts and validates structured interruption details from HTTP 409/502 apply errors.
 * Verifies roleId, lineupId, updatedAt, and teamId before accepting.
 */
export function parseLineupInterruptionError(
  error: unknown,
  expected: {
    roleId: string;
    lineupId: string;
    updatedAt: string;
    teamId: number;
  }
): LineupInterruption | null {
  if (
    !(error instanceof ApiClientError) ||
    (error.status !== 409 && error.status !== 502)
  ) {
    return null;
  }
  const candidate = error.details?.[0];
  if (!candidate) return null;
  const parsed = LineupInterruptionSchema.safeParse(candidate);
  if (!parsed.success) return null;
  const data = parsed.data;
  if (
    data.roleId !== expected.roleId ||
    data.lineupId !== expected.lineupId ||
    data.updatedAt !== expected.updatedAt ||
    data.teamId !== expected.teamId
  ) {
    return null;
  }
  return data;
}

export const CLOUD_LINEUP_CONNECT_WARNING =
  "预览与应用将连接游戏服并可能顶号；仅主动点击时请求，不自动重试、不自动覆盖冲突，且不会修改任务模板、排程或推图卡槽配置。";

export const CLOUD_LINEUP_RESTORE_NOTE =
  "装备恢复限已核实的洗练面切换。赐福和俱乐部科技仅比对。";

export const DEFAULT_CLOUD_LINEUP_TIMEOUT_MS = 45_000;

export const ASSET_FIELD_LABELS: Record<LineupAssetField, string> = {
  toyId: "玩具",
  clubTech: "俱乐部科技",
  equip: "装备",
  fish: "鱼灵",
  pearls: "鱼珠",
  enchant: "赐福",
  crystal: "水晶面",
  quench: "装备洗练面",
};

export const ASSET_STATUS_META: Record<
  LineupAssetStatus,
  { label: string; tone: "ok" | "warn" | "neutral" }
> = {
  matched: { label: "一致", tone: "ok" },
  different: { label: "有差异", tone: "warn" },
  unavailable: { label: "无法核实", tone: "neutral" },
};

export const POSITION_STATUS_META: Record<
  LineupPositionStatus,
  { label: string; tone: "ok" | "warn" | "danger" | "neutral" }
> = {
  matched: { label: "一致", tone: "ok" },
  different: { label: "待调整", tone: "warn" },
  hero_missing: { label: "缺武将", tone: "danger" },
  unverified: { label: "无法核实", tone: "neutral" },
};

export const ASSET_REASON_META: Record<
  LineupAssetReason,
  { label: string; tone: "ok" | "accent" | "warn" | "danger" | "neutral" }
> = {
  matched: { label: "已匹配", tone: "ok" },
  compare_only: { label: "仅比对（不自动变更）", tone: "neutral" },
  ready: { label: "可选装配", tone: "accent" },
  not_requested: { label: "未勾选装配", tone: "neutral" },
  missing: { label: "未拥有", tone: "warn" },
  occupied: { label: "被其他武将占用", tone: "warn" },
  target_occupied: { label: "目标位置已有装配（不自动拆卸）", tone: "warn" },
  hero_missing: { label: "缺少目标武将", tone: "danger" },
  unverified: { label: "缺少依据，无法核实", tone: "neutral" },
  ambiguous: { label: "资产映射冲突", tone: "warn" },
  pair_required: { label: "鱼珠不可单独装配", tone: "warn" },
  pair_blocked: { label: "配对条件不满足", tone: "warn" },
  readback_failed: { label: "写入后未确认", tone: "danger" },
  stopped: { label: "后续装配已停止", tone: "danger" },
  not_previewed: { label: "未在本次预览中确认", tone: "warn" },
};

export const ASSET_OPERATION_LABELS: Record<LineupAssetOperation, string> = {
  none: "无自动操作",
  switch_toy: "切换玩具",
  load_fish: "装配空闲鱼灵",
  load_pair: "鱼灵+鱼珠成对装配",
  switch_crystal: "切换已拥有的水晶面",
  switch_quench: "切换已核实的装备洗练面",
};

export const ASSET_RESULT_META: Record<
  LineupAssetResult,
  {
    label: string;
    tone: "ok" | "warn" | "info" | "neutral";
    description: string;
  }
> = {
  not_recorded: {
    label: "无资产记录",
    tone: "info",
    description: "该阵容快照未记录额外资产项，仅比对卡槽与站位。",
  },
  matched: {
    label: "已记录资产全部匹配",
    tone: "ok",
    description: "快照中记录的所有资产项均与实时读取一致。",
  },
  partial: {
    label: "部分资产仍有差异",
    tone: "warn",
    description: "快照中部分资产存在差异或未能核实，请逐项核对明细。",
  },
  unavailable: {
    label: "资产无法核验",
    tone: "warn",
    description: "快照中已记录的资产项目前均缺少核验依据，不可视为一致。",
  },
};

/* ==================== Formatting Helpers ==================== */

function sortNumericKeys(keys: string[]): string[] {
  return [...keys].sort((a, b) => {
    const na = Number(a);
    const nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) {
      return na - nb;
    }
    return a.localeCompare(b);
  });
}

export function formatPositionHero(heroId: number | null): string {
  return heroId === null ? "空位" : formatHeroLabel(heroId);
}

export function formatPositionTransition(row: LineupPositionRow): string {
  return `位置 ${row.position}：${formatPositionHero(row.current)} → ${formatPositionHero(row.saved)}`;
}

export interface FormattedEquipPart {
  part: string;
  summary: string;
}

export function formatEquipmentParts(
  equip: HeroEquipmentMap | null
): FormattedEquipPart[] | null {
  if (equip === null) return null;
  const keys = sortNumericKeys(Object.keys(equip));
  if (keys.length === 0) return [];
  return keys.map((part) => {
    const entry = equip[part];
    const segments: string[] = [];
    if (entry) {
      if (entry.level !== undefined) segments.push(`Lv.${entry.level}`);
      if (entry.quenchTimes !== undefined)
        segments.push(`淬炼 ${entry.quenchTimes} 次`);
      if (entry.curQuenchId !== undefined)
        segments.push(`淬炼ID ${entry.curQuenchId}`);
      if (entry.quenchAttackExt !== undefined)
        segments.push(`攻 ${entry.quenchAttackExt}`);
      if (entry.quenchDefenseExt !== undefined)
        segments.push(`防 ${entry.quenchDefenseExt}`);
      if (entry.quenchHpExt !== undefined)
        segments.push(`血 ${entry.quenchHpExt}`);
    }
    return {
      part,
      summary: segments.length > 0 ? segments.join(" / ") : "无明细字段",
    };
  });
}

const UNKNOWN_REASONS = new Set<LineupAssetReason>([
  "unverified",
  "ambiguous",
  "hero_missing",
]);

function isUnknownNull(
  status: LineupAssetStatus,
  reason?: LineupAssetReason
): boolean {
  return (
    status === "unavailable" ||
    (reason !== undefined && UNKNOWN_REASONS.has(reason))
  );
}

export function formatPearlSnapshot(
  pearl: PearlSnapshot | null,
  status: LineupAssetStatus,
  reason?: LineupAssetReason
): string {
  if (pearl === null) {
    return isUnknownNull(status, reason) ? "未知（无法核实）" : "空位（未装配）";
  }
  const parts: string[] = [`ID ${pearl.id}`];
  if (pearl.skillId === undefined) {
    parts.push("技能 未提供");
  } else {
    const skillName = getPearlSkillName(pearl.skillId);
    parts.push(
      skillName
        ? `技能 ${formatPearlSkillLabel(pearl.skillId)}`
        : `技能 ${pearl.skillId}`
    );
  }
  if (pearl.slotMap !== undefined) {
    const keys = sortNumericKeys(Object.keys(pearl.slotMap));
    if (keys.length === 0) {
      parts.push("槽位 空");
    } else {
      parts.push(
        `槽位 ${keys.map((k) => `${k}:${formatPearlSlotColor(pearl.slotMap![k]!)}`).join(" / ")}`
      );
    }
  } else {
    parts.push("槽位 未提供");
  }
  return parts.join(" · ");
}

export function formatPearlBadgeLabel(pearl: PearlSnapshot): string {
  if (pearl.skillId !== undefined) {
    const skillName = getPearlSkillName(pearl.skillId);
    if (skillName) {
      return `鱼珠 ${skillName} (#${pearl.id})`;
    }
    return `鱼珠 #${pearl.id}（技能 ${pearl.skillId}）`;
  }
  return `鱼珠 #${pearl.id}`;
}

export function formatClubTechEntries(
  map: Record<string, number> | null
): string[] | null {
  if (map === null) return null;
  const keys = sortNumericKeys(Object.keys(map));
  return keys.map((k) => `${formatLegionTechLabel(k)}: ${map[k]}`);
}

export function formatNumericMap(
  map: Record<string, number> | null,
  entryPrefix: string
): string[] | null {
  if (map === null) return null;
  const keys = sortNumericKeys(Object.keys(map));
  return keys.map((k) => `${entryPrefix}${k}: ${map[k]}`);
}

export function formatScalarAssetValue(
  field: "toyId" | "fish",
  value: number | null,
  status: LineupAssetStatus,
  reason?: LineupAssetReason
): string {
  if (value !== null) {
    return field === "toyId"
      ? formatWeaponLabel(value)
      : formatFishLabel(value);
  }
  return isUnknownNull(status, reason) ? "未知（无法核实）" : "空位（未装配）";
}

export function formatAssetNullCurrent(row: LineupAssetDiff): string {
  if (isUnknownNull(row.status, row.reason)) {
    return "未知（无法核实）";
  }
  if (row.field === "toyId" || row.field === "fish" || row.field === "pearls") {
    return "空位（未装配）";
  }
  return "未知（无法核实）";
}

export interface PlannedAssetOperationsSummary {
  totalCount: number;
  switchToyCount: number;
  loadFishHeroIds: number[];
  loadPairHeroIds: number[];
  descriptions: string[];
}

/**
 * Counts planned executable asset operations from `LineupPreview.assets`.
 * Paired `fish` + `pearls` rows sharing `operation === "load_pair"` for the same `heroId`
 * strictly count as ONE operation.
 */
export function summarizePlannedOperations(
  assets: readonly LineupAssetDiff[]
): PlannedAssetOperationsSummary {
  let switchToyCount = 0;
  const loadFishHeroSet = new Set<number>();
  const loadPairHeroSet = new Set<number>();
  const crystalHeroIds: number[] = [];
  const switches: Extract<LineupAssetDiff, { field: "quench" }>[] = [];

  for (const row of assets) {
    if (row.operation === "switch_toy") {
      switchToyCount = 1;
    } else if (row.operation === "load_fish" && "heroId" in row) {
      loadFishHeroSet.add(row.heroId);
    } else if (row.operation === "load_pair" && "heroId" in row) {
      loadPairHeroSet.add(row.heroId);
    } else if (row.operation === "switch_crystal" && row.field === "crystal") {
      crystalHeroIds.push(row.heroId);
    } else if (row.operation === "switch_quench" && row.field === "quench") {
      switches.push(row);
    }
  }

  const loadFishHeroIds = [...loadFishHeroSet].sort((a, b) => a - b);
  const loadPairHeroIds = [...loadPairHeroSet].sort((a, b) => a - b);
  const descriptions: string[] = [];

  if (switchToyCount > 0) {
    descriptions.push("切换玩具（1 次）");
  }
  for (const heroId of loadFishHeroIds) {
    descriptions.push(`${formatHeroLabel(heroId)} 装配空闲鱼灵（1 次）`);
  }
  for (const heroId of loadPairHeroIds) {
    descriptions.push(`${formatHeroLabel(heroId)} 鱼灵+鱼珠成对装配（1 次）`);
  }
  for (const heroId of crystalHeroIds.sort((a, b) => a - b)) {
    descriptions.push(`${formatHeroLabel(heroId)} 切换水晶面（1 次）`);
  }
  for (const row of switches) {
    descriptions.push(`${formatHeroLabel(row.heroId)} 部位 ${row.part} 切换至洗练面 ${row.saved.face + 1}`);
  }

  return {
    totalCount:
      switchToyCount + loadFishHeroIds.length + loadPairHeroIds.length +
      crystalHeroIds.length + switches.length,
    switchToyCount,
    loadFishHeroIds,
    loadPairHeroIds,
    descriptions,
  };
}

export interface GroupedAssetDiffSection {
  key: string;
  heroId: number | null;
  title: string;
  rows: LineupAssetDiff[];
}

export function groupAssetDiffs(
  assets: readonly LineupAssetDiff[]
): GroupedAssetDiffSection[] {
  const teamRows: LineupAssetDiff[] = [];
  const heroOrder: number[] = [];
  const byHero = new Map<number, LineupAssetDiff[]>();

  for (const row of assets) {
    if ("heroId" in row) {
      let bucket = byHero.get(row.heroId);
      if (!bucket) {
        bucket = [];
        byHero.set(row.heroId, bucket);
        heroOrder.push(row.heroId);
      }
      bucket.push(row);
    } else {
      teamRows.push(row);
    }
  }

  const sections: GroupedAssetDiffSection[] = [];
  if (teamRows.length > 0) {
    sections.push({
      key: "team",
      heroId: null,
      title: "全队共享资产",
      rows: teamRows,
    });
  }
  for (const heroId of heroOrder) {
    sections.push({
      key: `hero-${heroId}`,
      heroId,
      title: formatHeroLabel(heroId),
      rows: byHero.get(heroId)!,
    });
  }
  return sections;
}

export interface ApplyOutcomeSummary {
  tone: "ok" | "warn" | "info";
  title: string;
  message: string;
  needsRefreshWarning: boolean;
  hasReadbackFailureOrStop: boolean;
  attemptedRowsCount: number;
}

export function summarizeApplyOutcome(
  teams: TeamsData,
  review: LineupReview | null,
  lineupName: string
): ApplyOutcomeSummary {
  if (!review) {
    return {
      tone: "warn",
      title: "回执缺少核验详情（review）",
      message: `已收到卡槽回执（当前激活 ${teams.active} 号槽），但回执缺少 C1 核验详情（review），不能宣称站位与资产已完整恢复；请先同步卡槽并重新预览核对。`,
      needsRefreshWarning: true,
      hasReadbackFailureOrStop: false,
      attemptedRowsCount: 0,
    };
  }

  const hasReadbackFailed = review.assets.some(
    (row) => row.reason === "readback_failed"
  );
  const hasStopped = review.assets.some((row) => row.reason === "stopped");
  const hasReadbackFailureOrStop = hasReadbackFailed || hasStopped;
  const attemptedRowsCount = review.assets.filter(
    (row) => row.attempted
  ).length;
  const positionsMatched =
    review.active === review.saved.teamId &&
    review.positions.every((row) => row.status === "matched");

  if (hasReadbackFailureOrStop) {
    return {
      tone: "warn",
      title: "部分装配未确认或已停止，请先刷新核对",
      message: `站位已回读（当前激活 ${review.active} 号槽），但部分资产装配写入后未确认或后续装配已停止（不承诺已自动回滚）。请先同步游戏卡槽并重新预览核对当前状态。`,
      needsRefreshWarning: true,
      hasReadbackFailureOrStop: true,
      attemptedRowsCount,
    };
  }

  if (!positionsMatched) {
    return {
      tone: "warn",
      title: "站位回读存在未完全匹配项",
      message: `收到阵容「${lineupName}」应用回执（当前激活 ${review.active} 号槽），但回读站位仍有差异或未核实项，请先刷新卡槽核对。`,
      needsRefreshWarning: true,
      hasReadbackFailureOrStop: false,
      attemptedRowsCount,
    };
  }

  if (review.assetResult === "matched") {
    return {
      tone: "ok",
      title: "站位已回读 · 已记录资产全部匹配",
      message: `云端阵容「${lineupName}」已应用至 ${review.active} 号槽，回读确认站位一致且快照记录的 ${review.assets.length} 项资产均已匹配。`,
      needsRefreshWarning: false,
      hasReadbackFailureOrStop: false,
      attemptedRowsCount,
    };
  }

  if (review.assetResult === "not_recorded") {
    return {
      tone: "ok",
      title: "站位已回读 · 无资产记录",
      message: `云端阵容「${lineupName}」已应用至 ${review.active} 号槽并回读确认站位；该快照未记录额外资产项。`,
      needsRefreshWarning: false,
      hasReadbackFailureOrStop: false,
      attemptedRowsCount,
    };
  }

  if (review.assetResult === "unavailable") {
    return {
      tone: "warn",
      title: "站位已回读 · 资产无法核验",
      message: `云端阵容「${lineupName}」站位已回读（${review.active} 号槽），但快照记录的资产项均无法核验，不能视为已匹配。`,
      needsRefreshWarning: true,
      hasReadbackFailureOrStop: false,
      attemptedRowsCount,
    };
  }

  const unmatchedCount = review.assets.filter(
    (row) => row.status !== "matched"
  ).length;
  return {
    tone: "warn",
    title: "站位已回读 · 部分资产仍有差异",
    message: `云端阵容「${lineupName}」站位已回读（${review.active} 号槽），快照记录的 ${review.assets.length} 项资产中仍有 ${unmatchedCount} 项存在差异或无法核验。`,
    needsRefreshWarning: false,
    hasReadbackFailureOrStop: false,
    attemptedRowsCount,
  };
}

/* ==================== Contract Validation ==================== */

export function validateLineupPreviewResponse(
  raw: unknown,
  expected: {
    roleId: string;
    lineupId: string;
    expectedUpdatedAt: string;
    expectedTeamId?: number;
  }
): { ok: true; data: LineupPreview } | { ok: false; error: string } {
  const parsed = LineupPreviewSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "服务端返回的阵容预览数据格式异常，已拦截并清空旧预览，请稍后手动重试。",
    };
  }
  const data = parsed.data;
  if (data.roleId !== expected.roleId) {
    return {
      ok: false,
      error: "阵容预览响应所属角色与当前角色不一致，已丢弃过期结果。",
    };
  }
  if (data.lineupId !== expected.lineupId) {
    return {
      ok: false,
      error: "阵容预览响应与所选云端阵容不一致，已丢弃错位结果。",
    };
  }
  if (data.updatedAt !== expected.expectedUpdatedAt) {
    return {
      ok: false,
      error: "阵容预览响应版本与当前选中的阵容版本不一致，请刷新列表后重新预览。",
    };
  }
  if (data.saved.teamId !== data.current.teamId) {
    return {
      ok: false,
      error: "阵容预览响应中的保存卡槽与实时卡槽编号不一致，已拦截异常结果。",
    };
  }
  if (
    expected.expectedTeamId !== undefined &&
    data.saved.teamId !== expected.expectedTeamId
  ) {
    return {
      ok: false,
      error: "阵容预览响应卡槽编号与所选快照不一致，已拦截错位结果。",
    };
  }
  if (Number.isNaN(Date.parse(data.checkedAt))) {
    return {
      ok: false,
      error: "阵容预览响应核对时间格式无效，已拦截。",
    };
  }
  return { ok: true, data };
}

export function buildApplyLineupRequest(
  preview: LineupPreview,
  restoreAssets: boolean
): NonNullable<ApplyLineupRequest> {
  const payload = ApplyLineupRequestSchema.parse({
    expected: preview.current,
    preview: {
      expectedUpdatedAt: preview.updatedAt,
      previewHash: preview.previewHash,
    },
    restoreAssets,
  });
  if (!payload) {
    throw new Error("构建阵容应用请求失败。");
  }
  return payload;
}

export function validateApplyLineupResponse(
  raw: unknown,
  expected: {
    roleId: string;
    lineupId: string;
    expectedUpdatedAt: string;
    expectedTeamId: number;
  }
):
  | {
      ok: true;
      teams: TeamsData;
      review: LineupReview | null;
      reviewMissing: boolean;
    }
  | { ok: false; error: string } {
  const parsed = TeamsSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        "服务端返回的应用回执格式异常，已拦截（不会自动重试）。已发出的游戏命令可能部分生效，请先同步游戏卡槽核对。",
    };
  }

  const teams = parsed.data;
  if (!teams.review) {
    return {
      ok: true,
      teams,
      review: null,
      reviewMissing: true,
    };
  }

  const review = teams.review;
  if (review.roleId !== expected.roleId) {
    return {
      ok: false,
      error:
        "应用回执中的核验角色与当前角色不一致，已拦截；请同步游戏卡槽核对最新状态。",
    };
  }
  if (review.lineupId !== expected.lineupId) {
    return {
      ok: false,
      error:
        "应用回执中的核验阵容与本次应用的阵容不一致，已拦截；请同步游戏卡槽核对。",
    };
  }
  if (review.updatedAt !== expected.expectedUpdatedAt) {
    return {
      ok: false,
      error:
        "应用回执中的阵容版本与本次提交不一致，已拦截；请刷新列表并同步卡槽核对。",
    };
  }
  if (
    review.saved.teamId !== expected.expectedTeamId ||
    review.current.teamId !== expected.expectedTeamId
  ) {
    return {
      ok: false,
      error:
        "应用回执中的目标卡槽编号与本次应用不一致，已拦截；请同步游戏卡槽核对。",
    };
  }
  if (review.active !== teams.active) {
    return {
      ok: false,
      error:
        "应用回执中的激活卡槽与核验结果不一致，已拦截；请同步游戏卡槽核对。",
    };
  }
  const matchedSlotInItems = teams.items.find(
    (slot) => slot.teamId === expected.expectedTeamId
  );
  if (!matchedSlotInItems) {
    return {
      ok: false,
      error:
        "应用回执的卡槽列表（items）缺少目标卡槽，已拦截；请同步游戏卡槽核对。",
    };
  }
  const samePositions =
    matchedSlotInItems.heroes.length === review.current.heroes.length &&
    matchedSlotInItems.heroes.every((hero) =>
      review.current.heroes.some(
        (other) =>
          other.position === hero.position && other.heroId === hero.heroId
      )
    );
  if (!samePositions) {
    return {
      ok: false,
      error:
        "应用回执的卡槽列表（items）站位与核验详情不一致，已拦截；请同步游戏卡槽核对。",
    };
  }
  if (Number.isNaN(Date.parse(review.checkedAt))) {
    return {
      ok: false,
      error: "应用回执中的核对时间格式无效，已拦截；请同步游戏卡槽核对。",
    };
  }

  return {
    ok: true,
    teams,
    review,
    reviewMissing: false,
  };
}

/* ==================== Error Formatting ==================== */

function isZodErrorLike(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    name?: unknown;
    issues?: unknown;
    message?: unknown;
  };
  if (candidate.name === "ZodError" || Array.isArray(candidate.issues)) {
    return true;
  }
  if (typeof candidate.message === "string") {
    const trimmed = candidate.message.trim();
    if (
      trimmed.startsWith("[") &&
      trimmed.includes('"code"') &&
      trimmed.includes('"path"')
    ) {
      return true;
    }
  }
  return false;
}

export function extractErrorStatus(error: unknown): number | null {
  if (error instanceof ApiClientError) {
    return error.status;
  }
  return null;
}

export function formatCloudLineupError(
  error: unknown,
  stage: "preview" | "apply"
): string {
  const actionLabel = stage === "preview" ? "预览阵容差异" : "应用云端阵容";
  const partialEffectSuffix =
    stage === "apply"
      ? " 已发出的游戏命令可能部分生效，请先同步游戏卡槽核对，系统不会自动重试或回滚。"
      : "";

  if (isTimeoutError(error)) {
    return `${actionLabel}请求超时，未自动重试。${partialEffectSuffix}`.trim();
  }

  if (isZodErrorLike(error)) {
    return `${actionLabel}返回的数据不符合契约要求，已拦截。${partialEffectSuffix}`.trim();
  }

  if (error instanceof ApiClientError) {
    const detail = error.message.trim();
    if (error.status === 400) {
      return detail
        ? `参数校验未通过（400）：${detail}，请核对所选阵容参数后重试。`
        : `${actionLabel}参数不符合要求（400），请核对参数后重试。`;
    }
    if (error.status === 401 || error.status === 403) {
      return detail
        ? `登录态或 CSRF 校验未通过（${error.status}）：${detail}，请重新登录或刷新页面。`
        : `${actionLabel}未登录或 CSRF 校验失败（${error.status}），请恢复登录或刷新页面。`;
    }
    if (error.status === 404) {
      return detail
        ? `目标角色或云端阵容已不可见（404）：${detail}，已清空不可见阵容的预览状态。`
        : "目标角色或云端阵容不存在或已不可见（404），已清空该阵容状态。";
    }
    if (error.status === 409) {
      if (stage === "apply") {
        return detail
          ? `应用前复核发现状态或版本冲突（409）：${detail}。未自动覆盖，请重新读取并再次预览确认。`
          : "卡槽、资产或阵容版本已变化（409），未自动覆盖，请重读卡槽与列表并重新预览确认。";
      }
      return detail
        ? `当前状态冲突或版本已过期（409）：${detail}。请刷新阵容列表或游戏卡槽后重新预览。`
        : "阵容版本已变化、卡槽锁定/不存在或角色忙碌（409），请重读后重新预览。";
    }
    if (error.status === 429) {
      return detail
        ? `请求过于频繁（429）：${detail}，未自动重试，请稍后再试。`
        : `${actionLabel}触发限流（429），未自动重试，请稍后再试。`;
    }
    if (error.status === 502) {
      return detail
        ? `游戏服异常或回包无法核对（502）：${detail}。${partialEffectSuffix}`.trim()
        : `游戏服连接异常或执行失败（502）。${partialEffectSuffix}`.trim();
    }
    if (error.status === 503) {
      return detail
        ? `游戏协议未配置或服务维护中（503）：${detail}。`
        : "游戏协议尚未配置或服务暂不可用（503），请稍后再试。";
    }
    return detail
      ? `${detail}${partialEffectSuffix}`
      : `${actionLabel}失败，请稍后手动重试。${partialEffectSuffix}`.trim();
  }

  if (error instanceof Error && error.message.trim()) {
    return `${error.message.trim()}${partialEffectSuffix}`.trim();
  }
  return `${actionLabel}失败，请稍后手动重试。${partialEffectSuffix}`.trim();
}

/* ==================== Preview & Apply State Controller ==================== */

export interface CloudLineupApplyResult {
  teams: TeamsData;
  review: LineupReview | null;
  reviewMissing: boolean;
  lineupId: string;
  lineupName: string;
  restoreAssetsRequested: boolean;
}

export interface CloudLineupReviewState {
  roleId: string;
  selectedLineupId: string | null;
  selectedLineupName: string | null;
  selectedUpdatedAt: string | null;
  selectedTeamId: number | null;
  phase:
    | "idle"
    | "previewing"
    | "preview_ready"
    | "preview_error"
    | "applying"
    | "applied"
    | "apply_error";
  preview: LineupPreview | null;
  restoreAssets: boolean;
  applyResult: CloudLineupApplyResult | null;
  interruption?: LineupInterruption | null;
  error: string | null;
  errorStatus: number | null;
  staleNotice: string | null;
  slotSyncing?: boolean;
}

export function createInitialCloudLineupReviewState(
  roleId: string
): CloudLineupReviewState {
  return {
    roleId,
    selectedLineupId: null,
    selectedLineupName: null,
    selectedUpdatedAt: null,
    selectedTeamId: null,
    phase: "idle",
    preview: null,
    restoreAssets: false,
    applyResult: null,
    interruption: null,
    error: null,
    errorStatus: null,
    staleNotice: null,
    slotSyncing: false,
  };
}

export interface CloudLineupReviewController {
  getState: () => CloudLineupReviewState;
  setRole: (roleId: string) => void;
  syncLineups: (lineups: readonly CloudLineup[]) => void;
  invalidateLineup: (lineupId: string, reason?: string) => void;
  beginSlotSync: (reason?: string) => void;
  finishSlotSync: () => void;
  cancelPreview: () => void;
  dismissApplyResult: () => void;
  setRestoreAssets: (checked: boolean) => void;
  requestPreview: (item: CloudLineup) => Promise<boolean>;
  confirmApply: () => Promise<boolean>;
  dispose: () => void;
}

function createAbortWithTimeout(timeoutMs: number | undefined): {
  controller: AbortController;
  didTimeout: () => boolean;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  if (timeoutMs !== undefined && timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  }
  return {
    controller,
    didTimeout: () => timedOut,
    cleanup: () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}

export function createCloudLineupReviewController(options: {
  initialRoleId: string;
  previewLineup: (
    roleId: string,
    lineupId: string,
    request: LineupPreviewRequest,
    signal: AbortSignal
  ) => Promise<unknown>;
  applyLineup: (
    roleId: string,
    lineupId: string,
    request: NonNullable<ApplyLineupRequest>,
    signal: AbortSignal
  ) => Promise<unknown>;
  onStateChange: (state: CloudLineupReviewState) => void;
  onApplySuccess?: (teams: TeamsData) => void;
  onLineupNotFound?: (lineupId: string) => void;
  onLineupConflict?: (lineupId: string) => void;
  timeoutMs?: number;
}): CloudLineupReviewController {
  let activeRoleId = options.initialRoleId;
  let disposed = false;
  let seq = 0;
  let inFlightController: AbortController | null = null;
  let state: CloudLineupReviewState = createInitialCloudLineupReviewState(
    options.initialRoleId
  );

  const emit = (next: CloudLineupReviewState) => {
    state = next;
    if (!disposed) {
      options.onStateChange(next);
    }
  };

  const abortInFlight = () => {
    seq += 1;
    if (inFlightController) {
      inFlightController.abort();
      inFlightController = null;
    }
  };

  const setRole = (nextRoleId: string) => {
    if (nextRoleId === activeRoleId) return;
    activeRoleId = nextRoleId;
    abortInFlight();
    emit(createInitialCloudLineupReviewState(nextRoleId));
  };

  const cancelPreview = () => {
    if (disposed) return;
    if (state.phase === "applying") {
      // Do not silently hide an in-flight apply; user sees applying state until settled or closed
      return;
    }
    abortInFlight();
    emit({
      ...createInitialCloudLineupReviewState(activeRoleId),
      applyResult: state.applyResult,
    });
  };

  const dismissApplyResult = () => {
    if (disposed) return;
    emit({
      ...state,
      applyResult: null,
      phase: state.phase === "applied" ? "idle" : state.phase,
    });
  };

  const invalidateLineup = (lineupId: string, reason?: string) => {
    if (disposed) return;
    const affectsSelected = state.selectedLineupId === lineupId;
    const affectsApplied = state.applyResult?.lineupId === lineupId;
    if (!affectsSelected && !affectsApplied) return;

    if (affectsSelected) {
      abortInFlight();
    }
    emit({
      ...createInitialCloudLineupReviewState(activeRoleId),
      applyResult: affectsApplied ? null : state.applyResult,
      slotSyncing: Boolean(state.slotSyncing),
      staleNotice:
        reason ?? "所选云端阵容已修改或删除，旧预览已失效，请重新预览。",
    });
  };

  const beginSlotSync = (reason?: string) => {
    if (disposed || state.phase === "applying") return;
    const hadActivePreview =
      state.phase === "previewing" ||
      state.phase === "preview_ready" ||
      state.preview !== null ||
      state.restoreAssets;
    abortInFlight();
    emit({
      ...createInitialCloudLineupReviewState(activeRoleId),
      phase: state.applyResult ? "applied" : "idle",
      applyResult: state.applyResult,
      slotSyncing: true,
      staleNotice: hadActivePreview
        ? (reason ??
          "已重新同步游戏卡槽，旧预览与装配勾选已清空，请同步完成后手动重新预览。")
        : state.staleNotice,
    });
  };

  const finishSlotSync = () => {
    if (disposed || !state.slotSyncing) return;
    emit({
      ...state,
      slotSyncing: false,
    });
  };

  const syncLineups = (lineups: readonly CloudLineup[]) => {
    if (disposed || !state.selectedLineupId) return;
    if (state.phase === "applied") return;

    const currentItem = lineups.find((x) => x.id === state.selectedLineupId);
    if (
      !currentItem ||
      !currentItem.snapshot ||
      currentItem.updatedAt !== state.selectedUpdatedAt ||
      currentItem.name !== state.selectedLineupName ||
      currentItem.snapshot.teamId !== state.selectedTeamId
    ) {
      abortInFlight();
      emit({
        ...createInitialCloudLineupReviewState(activeRoleId),
        staleNotice: !currentItem
          ? "所选云端阵容已不在列表中，旧预览与勾选状态已清空。"
          : "所选云端阵容版本已变更（如重命名或更新），旧预览与勾选状态已失效，请重新预览。",
      });
    }
  };

  const setRestoreAssets = (checked: boolean) => {
    if (disposed || state.slotSyncing) return;
    if (
      state.phase !== "preview_ready" ||
      !state.preview ||
      !state.preview.canApply
    ) {
      return;
    }
    emit({
      ...state,
      restoreAssets: Boolean(checked),
    });
  };

  const requestPreview = async (item: CloudLineup): Promise<boolean> => {
    if (disposed || !activeRoleId || state.slotSyncing) return false;
    if (!item.snapshot) {
      emit({
        ...createInitialCloudLineupReviewState(activeRoleId),
        applyResult: state.applyResult,
        phase: "preview_error",
        error: "手工草稿不含游戏卡槽快照，不可直接预览或应用。",
      });
      return false;
    }
    if (state.phase === "applying") {
      return false;
    }
    if (
      state.phase === "previewing" &&
      state.selectedLineupId === item.id &&
      state.selectedUpdatedAt === item.updatedAt
    ) {
      // Deduplicate double-click on same lineup preview
      return false;
    }

    const reqParsed = LineupPreviewRequestSchema.safeParse({
      expectedUpdatedAt: item.updatedAt,
    });
    if (!reqParsed.success) {
      abortInFlight();
      emit({
        ...createInitialCloudLineupReviewState(activeRoleId),
        phase: "preview_error",
        error: "所选阵容的版本时间格式无效，请刷新列表后再试。",
      });
      return false;
    }

    abortInFlight();
    const mySeq = seq;
    const reqRoleId = activeRoleId;
    const expectedTeamId = item.snapshot.teamId;
    const { controller, didTimeout, cleanup } = createAbortWithTimeout(
      options.timeoutMs ?? DEFAULT_CLOUD_LINEUP_TIMEOUT_MS
    );
    inFlightController = controller;

    emit({
      roleId: reqRoleId,
      selectedLineupId: item.id,
      selectedLineupName: item.name,
      selectedUpdatedAt: item.updatedAt,
      selectedTeamId: expectedTeamId,
      phase: "previewing",
      preview: null,
      restoreAssets: false,
      applyResult: null,
      error: null,
      errorStatus: null,
      staleNotice: null,
    });

    try {
      const raw = await options.previewLineup(
        reqRoleId,
        item.id,
        reqParsed.data,
        controller.signal
      );
      cleanup();
      if (disposed || seq !== mySeq || activeRoleId !== reqRoleId) {
        return false;
      }
      inFlightController = null;

      const checked = validateLineupPreviewResponse(raw, {
        roleId: reqRoleId,
        lineupId: item.id,
        expectedUpdatedAt: item.updatedAt,
        expectedTeamId,
      });
      if (!checked.ok) {
        emit({
          roleId: reqRoleId,
          selectedLineupId: item.id,
          selectedLineupName: item.name,
          selectedUpdatedAt: item.updatedAt,
          selectedTeamId: expectedTeamId,
          phase: "preview_error",
          preview: null,
          restoreAssets: false,
          applyResult: null,
          error: checked.error,
          errorStatus: null,
          staleNotice: null,
        });
        return false;
      }

      emit({
        roleId: reqRoleId,
        selectedLineupId: item.id,
        selectedLineupName: item.name,
        selectedUpdatedAt: item.updatedAt,
        selectedTeamId: expectedTeamId,
        phase: "preview_ready",
        preview: checked.data,
        restoreAssets: false,
        applyResult: null,
        error: null,
        errorStatus: null,
        staleNotice: null,
      });
      return true;
    } catch (error) {
      cleanup();
      if (disposed || seq !== mySeq || activeRoleId !== reqRoleId) {
        return false;
      }
      inFlightController = null;
      if (isAbortError(error) && !didTimeout()) {
        return false;
      }

      const status = extractErrorStatus(error);
      const effectiveError = didTimeout()
        ? new DOMException("Timeout", "TimeoutError")
        : error;
      const message = formatCloudLineupError(effectiveError, "preview");

      if (status === 404) {
        options.onLineupNotFound?.(item.id);
        emit({
          ...createInitialCloudLineupReviewState(reqRoleId),
          phase: "preview_error",
          error: message,
          errorStatus: 404,
        });
        return false;
      }

      if (status === 409) {
        options.onLineupConflict?.(item.id);
      }

      emit({
        roleId: reqRoleId,
        selectedLineupId: item.id,
        selectedLineupName: item.name,
        selectedUpdatedAt: item.updatedAt,
        selectedTeamId: expectedTeamId,
        phase: "preview_error",
        preview: null,
        restoreAssets: false,
        applyResult: null,
        error: message,
        errorStatus: status,
        staleNotice: null,
      });
      return false;
    }
  };

  const confirmApply = async (): Promise<boolean> => {
    if (disposed || !activeRoleId || state.slotSyncing) return false;
    if (
      state.phase !== "preview_ready" ||
      !state.preview ||
      !state.preview.canApply ||
      !state.selectedLineupId ||
      !state.selectedLineupName
    ) {
      return false;
    }

    const preview = state.preview;
    const lineupId = state.selectedLineupId;
    const lineupName = state.selectedLineupName;
    const wantRestoreAssets = state.restoreAssets;
    const reqRoleId = activeRoleId;

    if (
      preview.roleId !== reqRoleId ||
      preview.lineupId !== lineupId ||
      preview.updatedAt !== state.selectedUpdatedAt ||
      preview.saved.teamId !== preview.current.teamId
    ) {
      emit({
        ...createInitialCloudLineupReviewState(reqRoleId),
        phase: "apply_error",
        error: "预览身份与当前选中阵容不匹配，已拦截应用，请重新预览。",
      });
      return false;
    }

    let payload: NonNullable<ApplyLineupRequest>;
    try {
      payload = buildApplyLineupRequest(preview, wantRestoreAssets);
    } catch (error) {
      emit({
        ...createInitialCloudLineupReviewState(reqRoleId),
        phase: "apply_error",
        error: formatCloudLineupError(error, "apply"),
      });
      return false;
    }

    abortInFlight();
    const mySeq = seq;
    const { controller, didTimeout, cleanup } = createAbortWithTimeout(
      options.timeoutMs ?? DEFAULT_CLOUD_LINEUP_TIMEOUT_MS
    );
    inFlightController = controller;

    emit({
      ...state,
      phase: "applying",
      error: null,
      errorStatus: null,
      staleNotice: null,
    });

    try {
      const raw = await options.applyLineup(
        reqRoleId,
        lineupId,
        payload,
        controller.signal
      );
      cleanup();
      if (disposed || seq !== mySeq || activeRoleId !== reqRoleId) {
        return false;
      }
      inFlightController = null;

      const checked = validateApplyLineupResponse(raw, {
        roleId: reqRoleId,
        lineupId,
        expectedUpdatedAt: preview.updatedAt,
        expectedTeamId: preview.saved.teamId,
      });

      if (!checked.ok) {
        emit({
          ...createInitialCloudLineupReviewState(reqRoleId),
          phase: "apply_error",
          error: checked.error,
        });
        return false;
      }

      options.onApplySuccess?.(checked.teams);
      emit({
        roleId: reqRoleId,
        selectedLineupId: lineupId,
        selectedLineupName: lineupName,
        selectedUpdatedAt: preview.updatedAt,
        selectedTeamId: preview.saved.teamId,
        phase: "applied",
        preview: null,
        restoreAssets: false,
        applyResult: {
          teams: checked.teams,
          review: checked.review,
          reviewMissing: checked.reviewMissing,
          lineupId,
          lineupName,
          restoreAssetsRequested: wantRestoreAssets,
        },
        error: null,
        errorStatus: null,
        staleNotice: null,
      });
      return true;
    } catch (error) {
      cleanup();
      if (disposed || seq !== mySeq || activeRoleId !== reqRoleId) {
        return false;
      }
      inFlightController = null;
      if (isAbortError(error) && !didTimeout()) {
        return false;
      }

      const status = extractErrorStatus(error);
      const effectiveError = didTimeout()
        ? new DOMException("Timeout", "TimeoutError")
        : error;
      const message = formatCloudLineupError(effectiveError, "apply");
      const interruption = parseLineupInterruptionError(error, {
        roleId: reqRoleId,
        lineupId,
        updatedAt: preview.updatedAt,
        teamId: preview.saved.teamId,
      });

      if (status === 404) {
        options.onLineupNotFound?.(lineupId);
      } else if (status === 409) {
        options.onLineupConflict?.(lineupId);
      }

      // Discard old preview & checkbox on ANY apply error so user must re-preview before re-submitting
      emit({
        ...createInitialCloudLineupReviewState(reqRoleId),
        phase: "apply_error",
        interruption,
        error: message,
        errorStatus: status,
      });
      return false;
    }
  };

  const dispose = () => {
    disposed = true;
    abortInFlight();
    state = createInitialCloudLineupReviewState(activeRoleId);
  };

  return {
    getState: () => state,
    setRole,
    syncLineups,
    invalidateLineup,
    beginSlotSync,
    finishSlotSync,
    cancelPreview,
    dismissApplyResult,
    setRestoreAssets,
    requestPreview,
    confirmApply,
    dispose,
  };
}

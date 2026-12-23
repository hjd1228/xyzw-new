import {
  confirmGameOperation,
  gameOperationCatalog,
  GameOperationListSchema,
  GameOperationOptionsSchema,
  GameOperationPreviewSchema,
  GameOperationReceiptSchema,
  GameOperationSchema,
  GameOperationVerificationSchema,
  type GameOperation,
  type GameOperationChange,
  type GameOperationCost,
  type GameOperationExecute,
  type GameOperationKind,
  type GameOperationOptions,
  type GameOperationOptionsRequest,
  type GameOperationPreview,
  type GameOperationReady,
  type GameOperationReceipt,
} from "@xyzw/contracts";
import type { z } from "zod";
import {
  formatHeroLabel,
  formatLegionTechLabel,
  formatPearlSkillLabel,
  LEGION_TECH_TYPE_NAME,
  type LegionTechTypeId,
} from "@xyzw/shared";
import {
  ApiClientError,
  isUnreadableSuccessResponseError,
} from "@/lib/api-client";
import { isAbortError } from "./campPreview";
import { isTimeoutError } from "./campStrategy";

export type GameOperationList = z.infer<typeof GameOperationListSchema>;
export type GameOperationVerification = z.infer<
  typeof GameOperationVerificationSchema
>;
export type GameOperationRisk = (typeof gameOperationCatalog)[GameOperationKind][1];
export type GameOperationOptionSection = GameOperationOptionsRequest["section"];
export type GameOperationBlocked = Extract<
  GameOperationPreview,
  { status: "blocked" }
>;
export type GameOperationBlockedReason = GameOperationBlocked["reason"];
export type GameOperationReceiptReason = NonNullable<
  GameOperationReceipt["reason"]
>;

export type HeroOperationOption = Extract<
  GameOperationOptions,
  { section: "heroes" }
>["items"][number];
export type PearlOperationOption = Extract<
  GameOperationOptions,
  { section: "pearls" }
>["items"][number];
export type StoredPearlSkillOption = NonNullable<
  Extract<GameOperationOptions, { section: "pearls" }>["storedSkills"]
>[number];
export type ResearchOperationOption = Extract<
  GameOperationOptions,
  { section: "research" }
>["items"][number];
export type CampPoolOperationOption = Extract<
  GameOperationOptions,
  { section: "camp" }
>["items"][number];

export type GameOperationGroupId =
  | "heroes"
  | "equipment_pearls"
  | "research_camp"
  | "tower_merge";

export type GameOperationValidationErrorReason =
  | "schema_invalid"
  | "role_mismatch"
  | "section_mismatch"
  | "operation_mismatch"
  | "identity_mismatch";

export type GameOperationErrorReason =
  | GameOperationValidationErrorReason
  | "unverified_identity"
  | "other";

export interface GameOperationIdentityMismatchInfo {
  source: "options" | "preview" | "execute";
  expectedGameRoleId: string;
  actualGameRoleId: string;
}

export interface RefreshedRoleIdentity {
  accountId: string;
  roleId: string;
  baseGameRoleId: string | null;
  gameRoleId: string | null;
}

export function resolveWorkbenchRoleIdentity(params: {
  accountId: string;
  roleId: string;
  roleGameRoleId: string | null | undefined;
  refreshedIdentity: RefreshedRoleIdentity | null;
}): {
  verifiedGameRoleId: string | null;
  effectiveExpectedGameRoleId: string | null;
} {
  const baseGameRoleId = params.roleGameRoleId ?? null;
  const useRefreshed =
    params.refreshedIdentity !== null &&
    params.refreshedIdentity.accountId === params.accountId &&
    params.refreshedIdentity.roleId === params.roleId &&
    params.refreshedIdentity.baseGameRoleId === baseGameRoleId;
  const activeGameRoleId = useRefreshed
    ? params.refreshedIdentity!.gameRoleId
    : baseGameRoleId;
  const verifiedGameRoleId = hasVerifiedGameRoleId(activeGameRoleId)
    ? activeGameRoleId
    : null;
  return {
    verifiedGameRoleId,
    effectiveExpectedGameRoleId: verifiedGameRoleId ?? activeGameRoleId,
  };
}

export interface GameOperationDescriptor {
  kind: GameOperationKind;
  group: GameOperationGroupId;
  title: string;
  risk: GameOperationRisk;
  notice: string;
  optionSection: GameOperationOptionSection | null;
}

export const GAME_OPERATION_GROUP_META: Readonly<
  Record<
    GameOperationGroupId,
    {
      label: string;
      shortLabel: string;
      description: string;
      kinds: readonly GameOperationKind[];
    }
  >
> = {
  heroes: {
    label: "武将与图鉴（7 项）",
    shortLabel: "武将与图鉴",
    description:
      "武将升星、升级、升阶、批量调级、互换、重生和图鉴升星。",
    kinds: [
      "book.upgrade",
      "hero.upgradeLevel",
      "hero.upgradeOrder",
      "hero.upgradeStar",
      "hero.setLevels",
      "hero.exchange",
      "hero.rebirth",
    ],
  },
  equipment_pearls: {
    label: "装备与鱼珠（8 项）",
    shortLabel: "装备与鱼珠",
    description:
      "鱼灵卸下、赐福装卸、洗练/水晶切面，以及鱼珠技能交换、替换与卸下。",
    kinds: [
      "artifact.unload",
      "equipment.cancelEnchant",
      "equipment.enchant",
      "equipment.switchQuench",
      "crystal.switch",
      "pearl.exchangeSkill",
      "pearl.replaceSkill",
      "pearl.unloadSkill",
    ],
  },
  research_camp: {
    label: "科技与营地（3 项）",
    shortLabel: "科技与营地",
    description:
      "俱乐部科技升级、按服务端配置职业重置科技，以及篝火营地单格奖池替换。",
    kinds: ["research.upgrade", "research.reset", "camp.replaceReward"],
  },
  tower_merge: {
    label: "怪异塔与合成（5 项）",
    shortLabel: "怪异塔与合成",
    description:
      "怪异塔体力购买、当日任务与军团权限领取，以及一键官方合成与累计开箱奖励领取。",
    kinds: [
      "tower.buyEnergy",
      "tower.claimTask",
      "tower.claimPrivilege",
      "merge.auto",
      "merge.claimCost",
    ],
  },
};

export const ALL_GAME_OPERATION_KINDS: readonly GameOperationKind[] = [
  ...GAME_OPERATION_GROUP_META.heroes.kinds,
  ...GAME_OPERATION_GROUP_META.equipment_pearls.kinds,
  ...GAME_OPERATION_GROUP_META.research_camp.kinds,
  ...GAME_OPERATION_GROUP_META.tower_merge.kinds,
];

export function getOptionSectionForKind(
  kind: GameOperationKind
): GameOperationOptionSection | null {
  switch (kind) {
    case "book.upgrade":
    case "hero.upgradeLevel":
    case "hero.upgradeOrder":
    case "hero.upgradeStar":
    case "hero.setLevels":
    case "hero.exchange":
    case "hero.rebirth":
    case "artifact.unload":
    case "equipment.cancelEnchant":
    case "equipment.enchant":
    case "equipment.switchQuench":
    case "crystal.switch":
      return "heroes";
    case "pearl.exchangeSkill":
    case "pearl.replaceSkill":
    case "pearl.unloadSkill":
      return "pearls";
    case "research.upgrade":
    case "research.reset":
      return "research";
    case "camp.replaceReward":
      return "camp";
    case "tower.buyEnergy":
    case "tower.claimTask":
    case "tower.claimPrivilege":
    case "merge.auto":
    case "merge.claimCost":
      return null;
  }
}

export function getGameOperationDescriptor(
  kind: GameOperationKind
): GameOperationDescriptor {
  const [title, risk, notice] = gameOperationCatalog[kind];
  let group: GameOperationGroupId = "heroes";
  if (GAME_OPERATION_GROUP_META.equipment_pearls.kinds.includes(kind)) {
    group = "equipment_pearls";
  } else if (GAME_OPERATION_GROUP_META.research_camp.kinds.includes(kind)) {
    group = "research_camp";
  } else if (GAME_OPERATION_GROUP_META.tower_merge.kinds.includes(kind)) {
    group = "tower_merge";
  }
  return {
    kind,
    group,
    title,
    risk,
    notice,
    optionSection: getOptionSectionForKind(kind),
  };
}

export const GAME_OPERATION_RISK_META: Readonly<
  Record<
    GameOperationRisk,
    {
      label: string;
      badgeTone: "ok" | "accent" | "warn" | "danger";
      requiresExplicitAck: boolean;
      warning: string;
    }
  >
> = {
  claim: {
    label: "领取类",
    badgeTone: "ok",
    requiresExplicitAck: false,
    warning: "核对当前角色与领取目标后确认，一次仅执行当前一项。",
  },
  change: {
    label: "变更类",
    badgeTone: "accent",
    requiresExplicitAck: false,
    warning: "无费用不代表可自动回滚，请确认前后状态与目标对象。",
  },
  spend: {
    label: "消耗类",
    badgeTone: "warn",
    requiresExplicitAck: false,
    warning: "将产生游戏内资源消耗，请逐项核对费用、余额与目标变化。",
  },
  reset: {
    label: "高风险重置",
    badgeTone: "danger",
    requiresExplicitAck: true,
    warning:
      "该操作会直接改变武将成长、装备归属或科技等级，不承诺自动返还或恢复；需手动勾选确认后才可提交。",
  },
};

export const GAME_OPERATION_BLOCKED_REASON_LABELS: Readonly<
  Record<GameOperationBlockedReason, string>
> = {
  not_eligible: "当前不满足执行资格",
  incomplete: "角色状态或必要依据不完整",
  outside_window: "当前不在活动或开放时段",
  insufficient_balance: "资源或材料余额不足",
  occupied: "目标位置或资产已被占用",
  unchanged: "操作前后无实际变化",
  config_unavailable: "服务端配置暂不可用",
};

export const GAME_OPERATION_RECEIPT_STATUS_META: Readonly<
  Record<
    GameOperationReceipt["status"],
    { label: string; tone: "accent" | "ok" | "warn" | "danger" }
  >
> = {
  pending: { label: "待处理（可本地重查）", tone: "accent" },
  confirmed: { label: "已核对确认", tone: "ok" },
  unconfirmed: { label: "待核对（结果未确认）", tone: "warn" },
};

export const GAME_OPERATION_RECEIPT_REASON_META: Readonly<
  Record<
    GameOperationReceiptReason,
    { label: string; detail: string }
  >
> = {
  reply_unconfirmed: {
    label: "游戏服响应不明",
    detail: "指令已发出但未收到可信回包，切勿自动重发，请先手动复查状态。",
  },
  readback_failed: {
    label: "执行后回读失败",
    detail: "服务端未能完成执行后状态回读，请稍后手动点击「主动复查」核实。",
  },
  state_mismatch: {
    label: "回读状态与预期不符",
    detail: "回读到的数值或余额与预览报价不一致，请核对下方观测明细。",
  },
  interrupted: {
    label: "服务端重启或连接中断",
    detail: "执行途中服务重启或连接断开，未自动重试；请先手动复查当前状态。",
  },
};

export const EQUIPMENT_PART_LABELS: Readonly<Record<number, string>> = {
  1: "武器（部位 1）",
  2: "头盔（部位 2）",
  3: "护甲（部位 3）",
  4: "战马（部位 4）",
};

export const TOWER_TASK_OPTIONS = [
  { taskId: 1 as const, label: "当日挑战任务 1" },
  { taskId: 2 as const, label: "当日挑战任务 2" },
  { taskId: 3 as const, label: "当日挑战任务 3" },
] as const;

export const HERO_UPGRADE_LEVEL_OPTIONS = [1, 5, 10, 50] as const;

const GAME_ROLE_ID_RE = /^[1-9]\d{0,30}$/;

export function hasVerifiedGameRoleId(
  gameRoleId: string | null | undefined
): gameRoleId is string {
  return typeof gameRoleId === "string" && GAME_ROLE_ID_RE.test(gameRoleId);
}

export function formatOperationCostCurrency(cost: GameOperationCost): string {
  switch (cost.currency) {
    case "gold":
      return "金币";
    case "diamond":
      return "金砖";
    case "item":
      return `物品 #${cost.itemId}`;
    case "pearl_skill":
      return cost.itemId !== null
        ? `库存鱼珠技能 ${formatPearlSkillLabel(cost.itemId)}`
        : "库存鱼珠技能";
  }
}

export function formatOperationCostLine(cost: GameOperationCost): string {
  const unit = formatOperationCostCurrency(cost);
  const freeSuffix = cost.allowFree
    ? "（可能免单，按最高金额确认）"
    : "";
  return `${unit}：消耗 ${cost.amount.toLocaleString()} · 当前余额 ${cost.balance.toLocaleString()}${freeSuffix}`;
}

export function formatOperationExpectedValue(
  change: Pick<GameOperationChange, "expected">
): string {
  return change.expected === null ? "结果待核对" : change.expected;
}

export function formatOperationTargetSummary(operation: GameOperation): string {
  switch (operation.kind) {
    case "book.upgrade":
      return `武将 ${formatHeroLabel(operation.heroId)} · 提升 1 级图鉴星级`;
    case "hero.upgradeLevel":
      return `武将 ${formatHeroLabel(operation.heroId)} · 升级 +${operation.levels} 级`;
    case "hero.upgradeOrder":
      return `武将 ${formatHeroLabel(operation.heroId)} · 升阶 +1`;
    case "hero.upgradeStar":
      return `武将 ${formatHeroLabel(operation.heroId)} · 星级 +1`;
    case "hero.setLevels":
      return operation.levels
        .map((row) => `${formatHeroLabel(row.heroId, { includeId: false })}→Lv.${row.level}`)
        .join("，");
    case "hero.exchange":
      return `${formatHeroLabel(operation.heroId)} ⇄ ${formatHeroLabel(operation.targetHeroId)}`;
    case "hero.rebirth":
      return `已下阵武将 ${formatHeroLabel(operation.heroId)} · 重生至 1 级 0 阶`;
    case "artifact.unload":
      return `武将 ${formatHeroLabel(operation.heroId)} · 卸下鱼灵`;
    case "equipment.cancelEnchant":
      return `武将 ${formatHeroLabel(operation.heroId)} · ${EQUIPMENT_PART_LABELS[operation.part] ?? `部位 ${operation.part}`} · 面 ${operation.face}`;
    case "equipment.enchant":
      return `${formatHeroLabel(operation.heroId)}（${EQUIPMENT_PART_LABELS[operation.part] ?? `部位 ${operation.part}`} 面 ${operation.face}）→ ${formatHeroLabel(operation.targetHeroId)} 当前面`;
    case "equipment.switchQuench":
      return `武将 ${formatHeroLabel(operation.heroId)} · ${EQUIPMENT_PART_LABELS[operation.part] ?? `部位 ${operation.part}`} 切换洗练面`;
    case "crystal.switch":
      return `武将 ${formatHeroLabel(operation.heroId)} · 切换水晶双面`;
    case "pearl.exchangeSkill":
      return `鱼珠 #${operation.pearlId} ⇄ 鱼珠 #${operation.targetPearlId}`;
    case "pearl.replaceSkill":
      return `鱼珠 #${operation.pearlId} → ${formatPearlSkillLabel(operation.skillId)}`;
    case "pearl.unloadSkill":
      return `鱼珠 #${operation.pearlId} · 卸下当前技能`;
    case "research.upgrade":
      return `${formatLegionTechLabel(operation.researchId)} · ${operation.mode === "max" ? "升满" : "升一级"}`;
    case "research.reset": {
      const label =
        LEGION_TECH_TYPE_NAME[operation.type as LegionTechTypeId] ??
        `职业 #${operation.type}`;
      return `重置科技职业：${label}（type=${operation.type}）`;
    }
    case "camp.replaceReward":
      return `篝火奖池第 ${operation.index + 1} 格（index=${operation.index}）`;
    case "tower.buyEnergy":
      return `购买怪异塔体力 × ${operation.energy}`;
    case "tower.claimTask":
      return `领取怪异塔当日挑战任务 #${operation.taskId}`;
    case "tower.claimPrivilege":
      return "领取怪异塔军团权限下一档";
    case "merge.auto":
      return "怪异塔一键官方合成（一次）";
    case "merge.claimCost":
      return "领取怪异塔累计开箱奖励下一档";
  }
}

export function isSameGameOperation(
  a: GameOperation,
  b: GameOperation
): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "artifact.unload":
    case "book.upgrade":
    case "hero.upgradeOrder":
    case "hero.upgradeStar":
    case "hero.rebirth":
    case "crystal.switch":
      return b.kind === a.kind && a.heroId === b.heroId;
    case "hero.upgradeLevel":
      return (
        b.kind === "hero.upgradeLevel" &&
        a.heroId === b.heroId &&
        a.levels === b.levels
      );
    case "hero.setLevels":
      return (
        b.kind === "hero.setLevels" &&
        a.levels.length === b.levels.length &&
        a.levels.every(
          (row, idx) =>
            b.levels[idx]?.heroId === row.heroId &&
            b.levels[idx]?.level === row.level
        )
      );
    case "hero.exchange":
      return (
        b.kind === "hero.exchange" &&
        a.heroId === b.heroId &&
        a.targetHeroId === b.targetHeroId
      );
    case "equipment.cancelEnchant":
      return (
        b.kind === "equipment.cancelEnchant" &&
        a.heroId === b.heroId &&
        a.part === b.part &&
        a.face === b.face
      );
    case "equipment.switchQuench":
      return (
        b.kind === "equipment.switchQuench" &&
        a.heroId === b.heroId &&
        a.part === b.part
      );
    case "equipment.enchant":
      return (
        b.kind === "equipment.enchant" &&
        a.heroId === b.heroId &&
        a.targetHeroId === b.targetHeroId &&
        a.part === b.part &&
        a.face === b.face
      );
    case "pearl.exchangeSkill":
      return (
        b.kind === "pearl.exchangeSkill" &&
        a.pearlId === b.pearlId &&
        a.targetPearlId === b.targetPearlId
      );
    case "pearl.replaceSkill":
      return (
        b.kind === "pearl.replaceSkill" &&
        a.pearlId === b.pearlId &&
        a.skillId === b.skillId
      );
    case "pearl.unloadSkill":
      return b.kind === "pearl.unloadSkill" && a.pearlId === b.pearlId;
    case "research.upgrade":
      return (
        b.kind === "research.upgrade" &&
        a.researchId === b.researchId &&
        a.mode === b.mode
      );
    case "research.reset":
      return b.kind === "research.reset" && a.type === b.type;
    case "camp.replaceReward":
      return b.kind === "camp.replaceReward" && a.index === b.index;
    case "tower.buyEnergy":
      return b.kind === "tower.buyEnergy" && a.energy === b.energy;
    case "tower.claimTask":
      return b.kind === "tower.claimTask" && a.taskId === b.taskId;
    case "tower.claimPrivilege":
    case "merge.auto":
    case "merge.claimCost":
      return true;
  }
}

/* ==================== Strict Contract Validators ==================== */

export function validateGameOperationOptionsResponse(
  raw: unknown,
  expected: {
    roleId: string;
    section: GameOperationOptionSection;
    expectedGameRoleId?: string | null;
  }
):
  | { ok: true; data: GameOperationOptions }
  | {
      ok: false;
      error: string;
      reason: GameOperationValidationErrorReason;
      mismatch?: { expectedGameRoleId: string; actualGameRoleId: string };
    } {
  const parsed = GameOperationOptionsSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      reason: "schema_invalid",
      error: "服务端返回的候选列表不符合共享契约，已拒绝使用。",
    };
  }
  const data = parsed.data;
  if (data.roleId !== expected.roleId) {
    return {
      ok: false,
      reason: "role_mismatch",
      error: "候选列表所属角色与当前角色不一致，已丢弃过期结果。",
    };
  }
  if (data.section !== expected.section) {
    return {
      ok: false,
      reason: "section_mismatch",
      error: "候选列表分类与请求不一致，已丢弃错位结果。",
    };
  }
  if (
    hasVerifiedGameRoleId(expected.expectedGameRoleId) &&
    data.gameRoleId !== expected.expectedGameRoleId
  ) {
    return {
      ok: false,
      reason: "identity_mismatch",
      mismatch: {
        expectedGameRoleId: expected.expectedGameRoleId,
        actualGameRoleId: data.gameRoleId,
      },
      error: `候选列表游戏角色 ID（${data.gameRoleId}）与当前角色记录（${expected.expectedGameRoleId}）不一致，请先刷新角色资料核对。`,
    };
  }
  return { ok: true, data };
}

export function validateGameOperationPreviewResponse(
  raw: unknown,
  expected: {
    roleId: string;
    operation: GameOperation;
    expectedGameRoleId?: string | null;
  }
):
  | { ok: true; data: GameOperationPreview }
  | {
      ok: false;
      error: string;
      reason: GameOperationValidationErrorReason;
      mismatch?: { expectedGameRoleId: string; actualGameRoleId: string };
    } {
  const parsed = GameOperationPreviewSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      reason: "schema_invalid",
      error: "服务端返回的操作预览数据不符合共享契约，已拒绝确认。",
    };
  }
  const data = parsed.data;
  if (data.roleId !== expected.roleId) {
    return {
      ok: false,
      reason: "role_mismatch",
      error: "操作预览响应所属角色与当前角色不一致，已丢弃。",
    };
  }
  if (!isSameGameOperation(data.operation, expected.operation)) {
    return {
      ok: false,
      reason: "operation_mismatch",
      error: "操作预览响应的动作或目标参数与当前请求不一致，已丢弃。",
    };
  }
  if (
    hasVerifiedGameRoleId(expected.expectedGameRoleId) &&
    data.gameRoleId !== expected.expectedGameRoleId
  ) {
    return {
      ok: false,
      reason: "identity_mismatch",
      mismatch: {
        expectedGameRoleId: expected.expectedGameRoleId,
        actualGameRoleId: data.gameRoleId,
      },
      error: `操作预览的游戏角色 ID（${data.gameRoleId}）与当前角色记录（${expected.expectedGameRoleId}）不一致，禁止确认，请先刷新角色资料。`,
    };
  }
  return { ok: true, data };
}

export function validateGameOperationReceiptResponse(
  raw: unknown,
  expected: {
    roleId: string;
    requestId?: string;
    gameRoleId?: string;
    operation?: GameOperation;
  }
): { ok: true; data: GameOperationReceipt } | { ok: false; error: string } {
  const parsed = GameOperationReceiptSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "服务端返回的操作回执不符合共享契约，已拦截（请按原请求号核查，切勿重复提交）。",
    };
  }
  const data = parsed.data;
  if (data.preview.roleId !== expected.roleId) {
    return {
      ok: false,
      error: "操作回执所属角色与当前角色不一致，已丢弃。",
    };
  }
  if (expected.requestId && data.preview.requestId !== expected.requestId) {
    return {
      ok: false,
      error: "操作回执请求号与原请求号不一致，已丢弃错位结果。",
    };
  }
  if (expected.gameRoleId && data.preview.gameRoleId !== expected.gameRoleId) {
    return {
      ok: false,
      error: "操作回执的游戏角色 ID 与原预览不一致，已丢弃。",
    };
  }
  if (
    expected.operation &&
    !isSameGameOperation(data.preview.operation, expected.operation)
  ) {
    return {
      ok: false,
      error: "操作回执动作参数与原请求不一致，已丢弃。",
    };
  }
  return { ok: true, data };
}

export function validateGameOperationListResponse(
  raw: unknown,
  expected: { roleId: string }
): { ok: true; data: GameOperationList } | { ok: false; error: string } {
  const parsed = GameOperationListSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "服务端返回的最近操作列表不符合共享契约，已拒绝展示。",
    };
  }
  if (parsed.data.roleId !== expected.roleId) {
    return {
      ok: false,
      error: "最近操作列表所属角色与当前角色不一致，已丢弃。",
    };
  }
  return { ok: true, data: parsed.data };
}

export function validateGameOperationVerificationResponse(
  raw: unknown,
  expected: {
    roleId: string;
    requestId: string;
    gameRoleId: string;
    preview: GameOperationReady;
  }
): { ok: true; data: GameOperationVerification } | { ok: false; error: string } {
  const parsed = GameOperationVerificationSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "服务端返回的复查结果不符合共享契约，已保留原历史回执。",
    };
  }
  const data = parsed.data;
  if (
    data.roleId !== expected.roleId ||
    data.requestId !== expected.requestId ||
    data.gameRoleId !== expected.gameRoleId
  ) {
    return {
      ok: false,
      error: "复查结果与目标角色或原请求号不匹配，已忽略并保留原历史回执。",
    };
  }
  if (
    data.evidence.values.length !== expected.preview.changes.length ||
    data.evidence.balances.length !== expected.preview.costs.length
  ) {
    return {
      ok: false,
      error: "复查观测字段长度与原预览不一致，已忽略并保留原历史回执。",
    };
  }
  return { ok: true, data };
}

/* ==================== Error Classification & Formatting ==================== */

export function isAmbiguousOperationExecuteError(error: unknown): boolean {
  if (isTimeoutError(error)) return true;
  if (error instanceof ApiClientError) {
    if (isUnreadableSuccessResponseError(error)) return true;
    return (
      (error.status >= 200 && error.status < 300) ||
      error.status === 0 ||
      error.status === 408 ||
      error.status === 500 ||
      error.status === 502 ||
      error.status === 504
    );
  }
  return true;
}

export function formatGameOperationError(
  error: unknown,
  stage: "options" | "preview" | "execute" | "list" | "lookup" | "verify"
): string {
  const stageLabel: Record<typeof stage, string> = {
    options: "读取候选对象",
    preview: "生成操作预览",
    execute: "提交执行操作",
    list: "读取最近操作记录",
    lookup: "按原请求号查询回执",
    verify: "主动复查状态",
  };
  const label = stageLabel[stage];

  if (isTimeoutError(error)) {
    return stage === "execute"
      ? "提交响应超时，无法确认服务端是否已受理；已锁定重复提交，请按原请求号查询回执。"
      : `${label}超时，未自动重试，请稍后手动重试。`;
  }

  if (error instanceof ApiClientError) {
    if (isUnreadableSuccessResponseError(error)) {
      return stage === "execute"
        ? `服务端返回成功状态（HTTP ${error.status}）但响应正文不完整，已按原请求号锁定核查，禁止重复提交。`
        : `${label}收到不完整的成功响应（HTTP ${error.status}），请手动重新查询。`;
    }
    if (error.status === 400) {
      return `参数校验未通过（400）：${error.message}`;
    }
    if (error.status === 401) {
      return "工作台登录会话已失效（401），请重新登录工作台账号后再继续操作。";
    }
    if (error.status === 403) {
      return `权限或 CSRF 校验未通过（403）：${error.message}`;
    }
    if (error.status === 404) {
      if (stage === "lookup") {
        return "暂未在本站查到该请求号的操作记录（404）；请勿自动换号重发，可稍后再查或先核对游戏状态。";
      }
      return `目标角色或记录不可见（404）：${error.message}`;
    }
    if (error.status === 409) {
      if (stage === "execute") {
        return `执行前状态已变化、预览已失效或角色被占用（409）：${error.message}。已清空旧确认，请先核对最近记录后重新预览。`;
      }
      if (stage === "verify") {
        return `当前记录状态暂不支持复查（409）：${error.message}`;
      }
      return `角色当前忙碌、暂停或状态冲突（409）：${error.message}`;
    }
    if (error.status === 429) {
      return `${label}触发限流（429），请稍后再试。`;
    }
    if (error.status === 502) {
      return `游戏上游通信异常或游戏角色凭证已失效（502）：${error.message}。如游戏凭证过期，请通过微信扫码或更新凭据，前端不代换游戏凭证。`;
    }
    if (error.status === 503) {
      if (error.code === "PROTOCOL_UNCONFIGURED") {
        return `游戏协议尚未配置（503）：${error.message}`;
      }
      if (error.code === "MAINTENANCE_MODE") {
        return `系统正在维护中（503）：${error.message}`;
      }
      return `服务暂不可用（503）：${error.message}`;
    }
    return error.message;
  }

  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }
  return `${label}失败，请稍后重试。`;
}

/* ==================== Account + Role Scoped Pending Store ==================== */

export interface PendingGameOperationRecord {
  accountId: string;
  roleId: string;
  requestId: string;
  gameRoleId: string;
  operation: GameOperation;
  savedAt: string;
  notFoundOnce: boolean;
  serverAcknowledged: boolean;
}

const PENDING_STORAGE_KEY = "xyzw:pending-game-operations:v1";
const pendingMemoryStore = new Map<string, PendingGameOperationRecord>();
const activeExecuteLockByRole = new Set<string>();
const pendingStoreListeners = new Set<() => void>();

interface RolePreviewEpoch {
  epoch: number;
  ownerId: number;
}

let nextControllerInstanceId = 1;
const previewEpochByRole = new Map<string, RolePreviewEpoch>();
const previewEpochListeners = new Set<() => void>();

function pendingKey(accountId: string, roleId: string): string {
  return `${accountId}::${roleId}`;
}

function notifyPendingStoreListeners() {
  for (const listener of pendingStoreListeners) {
    listener();
  }
}

function notifyPreviewEpochListeners() {
  for (const listener of previewEpochListeners) {
    listener();
  }
}

function claimRolePreviewEpoch(
  accountId: string,
  roleId: string,
  ownerId: number
): number {
  const key = pendingKey(accountId, roleId);
  const nextEpoch = (previewEpochByRole.get(key)?.epoch ?? 0) + 1;
  previewEpochByRole.set(key, { epoch: nextEpoch, ownerId });
  notifyPreviewEpochListeners();
  return nextEpoch;
}

function isCurrentRolePreviewEpoch(
  accountId: string,
  roleId: string,
  epoch: number,
  ownerId: number
): boolean {
  const current = previewEpochByRole.get(pendingKey(accountId, roleId));
  return (
    current !== undefined &&
    current.epoch === epoch &&
    current.ownerId === ownerId
  );
}

function subscribeRolePreviewEpoch(listener: () => void): () => void {
  previewEpochListeners.add(listener);
  return () => {
    previewEpochListeners.delete(listener);
  };
}

function matchesPendingOperationReceipt(
  pending: PendingGameOperationRecord | null,
  receipt: GameOperationReceipt
): boolean {
  return (
    pending !== null &&
    receipt.preview.roleId === pending.roleId &&
    receipt.preview.requestId === pending.requestId &&
    receipt.preview.gameRoleId === pending.gameRoleId &&
    isSameGameOperation(receipt.preview.operation, pending.operation)
  );
}

export function subscribeGameOperationPendingStore(
  listener: () => void
): () => void {
  pendingStoreListeners.add(listener);
  return () => {
    pendingStoreListeners.delete(listener);
  };
}

function persistPendingStoreToSession() {
  if (typeof window === "undefined" || !window.sessionStorage) return;
  try {
    const entries = [...pendingMemoryStore.values()];
    if (entries.length === 0) {
      window.sessionStorage.removeItem(PENDING_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(PENDING_STORAGE_KEY, JSON.stringify(entries));
    }
  } catch {
    // Ignore quota/privacy errors
  }
}

function hydratePendingStoreFromSession() {
  if (typeof window === "undefined" || !window.sessionStorage) return;
  try {
    const raw = window.sessionStorage.getItem(PENDING_STORAGE_KEY);
    if (!raw) return;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Partial<PendingGameOperationRecord>;
      const opCheck = GameOperationSchema.safeParse(rec.operation);
      if (
        typeof rec.accountId === "string" &&
        typeof rec.roleId === "string" &&
        typeof rec.requestId === "string" &&
        typeof rec.gameRoleId === "string" &&
        typeof rec.savedAt === "string" &&
        opCheck.success
      ) {
        const key = pendingKey(rec.accountId, rec.roleId);
        if (!pendingMemoryStore.has(key)) {
          pendingMemoryStore.set(key, {
            accountId: rec.accountId,
            roleId: rec.roleId,
            requestId: rec.requestId,
            gameRoleId: rec.gameRoleId,
            operation: opCheck.data,
            savedAt: rec.savedAt,
            notFoundOnce: Boolean(rec.notFoundOnce),
            serverAcknowledged: Boolean(rec.serverAcknowledged),
          });
        }
      }
    }
  } catch {
    // Ignore malformed sessionStorage
  }
}

export function readPendingGameOperation(
  accountId: string,
  roleId: string
): PendingGameOperationRecord | null {
  hydratePendingStoreFromSession();
  return pendingMemoryStore.get(pendingKey(accountId, roleId)) ?? null;
}

export function writePendingGameOperation(
  record: PendingGameOperationRecord
): void {
  pendingMemoryStore.set(pendingKey(record.accountId, record.roleId), record);
  persistPendingStoreToSession();
  notifyPendingStoreListeners();
}

export function clearPendingGameOperation(
  accountId: string,
  roleId: string,
  expectedRequestId?: string
): boolean {
  hydratePendingStoreFromSession();
  const key = pendingKey(accountId, roleId);
  const current = pendingMemoryStore.get(key);
  if (!current) return false;
  if (
    expectedRequestId !== undefined &&
    current.requestId !== expectedRequestId
  ) {
    return false;
  }
  if (pendingMemoryStore.delete(key)) {
    persistPendingStoreToSession();
    notifyPendingStoreListeners();
    return true;
  }
  return false;
}

export function clearGameOperationPendingStore(): void {
  pendingMemoryStore.clear();
  activeExecuteLockByRole.clear();
  previewEpochByRole.clear();
  if (typeof window !== "undefined" && window.sessionStorage) {
    try {
      window.sessionStorage.removeItem(PENDING_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  notifyPendingStoreListeners();
  notifyPreviewEpochListeners();
}

export function isRoleOperationExecuteLocked(roleId: string): boolean {
  return activeExecuteLockByRole.has(roleId);
}

/* ==================== Reusable State Machine Controller ==================== */

export interface GameOperationViewState {
  accountId: string;
  roleId: string;
  expectedGameRoleId: string | null;
  options: Partial<Record<GameOperationOptionSection, GameOperationOptions>>;
  optionsLoading: GameOperationOptionSection | null;
  optionsError: string | null;
  optionsErrorReason: GameOperationErrorReason | null;
  draftOperation: GameOperation | null;
  preview: GameOperationPreview | null;
  previewLoading: boolean;
  previewError: string | null;
  previewErrorReason: GameOperationErrorReason | null;
  resetAcknowledged: boolean;
  executing: boolean;
  executeError: string | null;
  executeErrorReason: GameOperationErrorReason | null;
  identityMismatch: GameOperationIdentityMismatchInfo | null;
  pendingExecution: PendingGameOperationRecord | null;
  recovering: boolean;
  pendingPollCount: number;
  activeReceipt: GameOperationReceipt | null;
  recentReceipts: GameOperationReceipt[];
  listLoading: boolean;
  listError: string | null;
  verifyingRequestId: string | null;
  verifyError: string | null;
  verificationsByRequestId: Record<string, GameOperationVerification>;
  notice: { tone: "info" | "ok" | "warn" | "danger"; message: string } | null;
}

export function createInitialGameOperationState(
  accountId: string,
  roleId: string,
  expectedGameRoleId: string | null = null
): GameOperationViewState {
  return {
    accountId,
    roleId,
    expectedGameRoleId,
    options: {},
    optionsLoading: null,
    optionsError: null,
    optionsErrorReason: null,
    draftOperation: null,
    preview: null,
    previewLoading: false,
    previewError: null,
    previewErrorReason: null,
    resetAcknowledged: false,
    executing: false,
    executeError: null,
    executeErrorReason: null,
    identityMismatch: null,
    pendingExecution: roleId ? readPendingGameOperation(accountId, roleId) : null,
    recovering: false,
    pendingPollCount: 0,
    activeReceipt: null,
    recentReceipts: [],
    listLoading: false,
    listError: null,
    verifyingRequestId: null,
    verifyError: null,
    verificationsByRequestId: {},
    notice: null,
  };
}

export function isPreviewExpired(
  preview: GameOperationPreview | null,
  nowMs = Date.now()
): boolean {
  if (!preview || preview.status !== "ready") return true;
  return nowMs >= Date.parse(preview.expiresAt);
}

export function getPreviewRemainingSeconds(
  preview: GameOperationPreview | null,
  nowMs = Date.now()
): number {
  if (!preview || preview.status !== "ready") return 0;
  return Math.max(0, Math.ceil((Date.parse(preview.expiresAt) - nowMs) / 1000));
}

export function canConfirmGameOperation(
  state: GameOperationViewState,
  nowMs = Date.now()
): boolean {
  if (!state.roleId || !state.preview || state.preview.status !== "ready") {
    return false;
  }
  if (state.preview.roleId !== state.roleId) return false;
  if (!hasVerifiedGameRoleId(state.expectedGameRoleId)) return false;
  if (
    !hasVerifiedGameRoleId(state.preview.gameRoleId) ||
    state.preview.gameRoleId !== state.expectedGameRoleId
  ) {
    return false;
  }
  if (
    !state.draftOperation ||
    !isSameGameOperation(state.preview.operation, state.draftOperation)
  ) {
    return false;
  }
  if (isPreviewExpired(state.preview, nowMs)) return false;
  if (state.executing || state.recovering || state.previewLoading) return false;
  if (state.pendingExecution !== null) return false;
  if (isRoleOperationExecuteLocked(state.roleId)) return false;
  if (state.preview.risk === "reset" && !state.resetAcknowledged) return false;
  return true;
}

export interface GameOperationController {
  getState: () => GameOperationViewState;
  setContext: (
    accountId: string,
    roleId: string,
    expectedGameRoleId?: string | null
  ) => void;
  loadOptions: (section: GameOperationOptionSection) => Promise<boolean>;
  setDraftOperation: (operation: GameOperation | null) => void;
  setResetAcknowledged: (checked: boolean) => void;
  requestPreview: (operation: GameOperation) => Promise<boolean>;
  clearPreview: (reasonNotice?: string) => void;
  confirmAndExecute: () => Promise<boolean>;
  loadRecentReceipts: () => Promise<boolean>;
  lookupReceiptByRequestId: (
    requestId?: string
  ) => Promise<GameOperationReceipt | null>;
  selectReceipt: (receipt: GameOperationReceipt | null) => void;
  dismissPendingExecution: () => void;
  verifyReceipt: (requestId: string) => Promise<boolean>;
  dispose: () => void;
}

export interface GameOperationControllerOptions {
  accountId: string;
  roleId: string;
  expectedGameRoleId?: string | null;
  fetchOptions: (
    roleId: string,
    request: GameOperationOptionsRequest,
    signal: AbortSignal
  ) => Promise<unknown>;
  previewOperation: (
    roleId: string,
    operation: GameOperation,
    signal: AbortSignal
  ) => Promise<unknown>;
  executeOperation: (
    roleId: string,
    payload: GameOperationExecute,
    signal: AbortSignal
  ) => Promise<unknown>;
  fetchList: (roleId: string, signal: AbortSignal) => Promise<unknown>;
  fetchReceipt: (
    roleId: string,
    requestId: string,
    signal: AbortSignal
  ) => Promise<unknown>;
  verifyOperation: (
    roleId: string,
    requestId: string,
    signal: AbortSignal
  ) => Promise<unknown>;
  now?: () => number;
  maxLocalPendingChecks?: number;
  onStateChange: (state: GameOperationViewState) => void;
  onTerminalReceipt?: (receipt: GameOperationReceipt) => void;
}

export function createGameOperationController(
  options: GameOperationControllerOptions
): GameOperationController {
  const nowFn = options.now ?? (() => Date.now());
  const maxLocalPendingChecks = options.maxLocalPendingChecks ?? 5;
  const instanceId = nextControllerInstanceId++;

  let disposed = false;
  let contextSeq = 0;
  let optionsSeq = 0;
  let previewSeq = 0;
  let listSeq = 0;
  let inFlightLookupCount = 0;
  let activePreviewEpoch: number | null = null;
  let optionsAbort: AbortController | null = null;
  let previewAbort: AbortController | null = null;
  let listAbort: AbortController | null = null;
  let state: GameOperationViewState = createInitialGameOperationState(
    options.accountId,
    options.roleId,
    options.expectedGameRoleId ?? null
  );

  const emit = (next: GameOperationViewState) => {
    state = next;
    if (!disposed) {
      options.onStateChange(next);
    }
  };

  const invalidateInFlightOptions = () => {
    optionsSeq += 1;
    if (optionsAbort) {
      optionsAbort.abort();
      optionsAbort = null;
    }
  };

  const invalidateInFlightPreview = () => {
    previewSeq += 1;
    activePreviewEpoch = null;
    if (previewAbort) {
      previewAbort.abort();
      previewAbort = null;
    }
  };

  const invalidateInFlightList = () => {
    listSeq += 1;
    if (listAbort) {
      listAbort.abort();
      listAbort = null;
    }
  };

  const abortReads = () => {
    contextSeq += 1;
    inFlightLookupCount = 0;
    invalidateInFlightOptions();
    invalidateInFlightPreview();
    invalidateInFlightList();
  };

  const upsertRecentReceipt = (
    list: readonly GameOperationReceipt[],
    incoming: GameOperationReceipt
  ): GameOperationReceipt[] => {
    const filtered = list.filter(
      (item) => item.preview.requestId !== incoming.preview.requestId
    );
    return [incoming, ...filtered].slice(0, 20);
  };

  const unsubscribePending = subscribeGameOperationPendingStore(() => {
    if (disposed || !state.roleId) return;
    const latestPending = readPendingGameOperation(state.accountId, state.roleId);
    if (
      latestPending?.requestId !== state.pendingExecution?.requestId ||
      latestPending?.notFoundOnce !== state.pendingExecution?.notFoundOnce ||
      latestPending?.serverAcknowledged !==
        state.pendingExecution?.serverAcknowledged
    ) {
      if (latestPending) {
        invalidateInFlightPreview();
      }
      emit({
        ...state,
        pendingExecution: latestPending,
        // If another view started/locked an execution for this role, clear any stale preview here
        preview: latestPending ? null : state.preview,
        previewLoading: latestPending ? false : state.previewLoading,
        resetAcknowledged: latestPending ? false : state.resetAcknowledged,
      });
    }
  });

  const unsubscribePreviewEpoch = subscribeRolePreviewEpoch(() => {
    if (disposed || !state.roleId) return;
    const current = previewEpochByRole.get(
      pendingKey(state.accountId, state.roleId)
    );
    if (!current) return;
    const isForeignOrSuperseded =
      current.ownerId !== instanceId ||
      (activePreviewEpoch !== null && current.epoch !== activePreviewEpoch);
    if (!isForeignOrSuperseded) return;
    if (
      state.preview !== null ||
      state.previewLoading ||
      state.resetAcknowledged ||
      previewAbort !== null
    ) {
      const hadReadyPreview = state.preview?.status === "ready";
      invalidateInFlightPreview();
      emit({
        ...state,
        preview: null,
        previewLoading: false,
        resetAcknowledged: false,
        notice: hadReadyPreview
          ? {
              tone: "info",
              message:
                "同角色在其他操作入口发起了新预览，已清空此处旧确认，请以最新预览为准。",
            }
          : state.notice,
      });
    }
  });

  const lookupReceiptInternal = async (
    targetRequestId: string,
    expected?: {
      gameRoleId?: string;
      operation?: GameOperation;
      fromRecovery?: boolean;
    }
  ): Promise<GameOperationReceipt | null> => {
    if (disposed || !state.roleId) return null;
    const reqRoleId = state.roleId;
    const reqAccountId = state.accountId;
    const mySeq = contextSeq;
    const ctrl = new AbortController();
    const pendingAtStart = readPendingGameOperation(reqAccountId, reqRoleId);
    const hasOtherPendingAtStart =
      pendingAtStart !== null && pendingAtStart.requestId !== targetRequestId;
    inFlightLookupCount += 1;
    emit({
      ...state,
      recovering: true,
      executeError:
        expected?.fromRecovery || hasOtherPendingAtStart
          ? state.executeError
          : null,
      executeErrorReason:
        expected?.fromRecovery || hasOtherPendingAtStart
          ? state.executeErrorReason
          : null,
      listError: hasOtherPendingAtStart ? null : state.listError,
    });
    try {
      const raw = await options.fetchReceipt(reqRoleId, targetRequestId, ctrl.signal);
      if (disposed || contextSeq !== mySeq || state.roleId !== reqRoleId) {
        return null;
      }
      inFlightLookupCount = Math.max(0, inFlightLookupCount - 1);
      const checked = validateGameOperationReceiptResponse(raw, {
        roleId: reqRoleId,
        requestId: targetRequestId,
        gameRoleId: expected?.gameRoleId,
        operation: expected?.operation,
      });
      if (!checked.ok) {
        const currentPendingNow = readPendingGameOperation(reqAccountId, reqRoleId);
        const hasOtherPendingNow =
          currentPendingNow !== null &&
          currentPendingNow.requestId !== targetRequestId;
        emit({
          ...state,
          recovering: inFlightLookupCount > 0,
          executeError: hasOtherPendingNow ? state.executeError : checked.error,
          executeErrorReason: hasOtherPendingNow
            ? state.executeErrorReason
            : "other",
          listError: hasOtherPendingNow ? checked.error : state.listError,
        });
        return null;
      }
      const receipt = checked.data;
      const isTerminal = receipt.status !== "pending";
      const latestPendingBefore = readPendingGameOperation(
        reqAccountId,
        reqRoleId
      );
      const matchesLockedPending = matchesPendingOperationReceipt(
        latestPendingBefore,
        receipt
      );
      const hasOtherPending =
        latestPendingBefore !== null && !matchesLockedPending;
      if (isTerminal) {
        if (matchesLockedPending) {
          clearPendingGameOperation(
            reqAccountId,
            reqRoleId,
            receipt.preview.requestId
          );
        }
        options.onTerminalReceipt?.(receipt);
      }
      const latestPendingAfter = readPendingGameOperation(
        reqAccountId,
        reqRoleId
      );
      const nextPollCount = matchesLockedPending
        ? receipt.status === "pending"
          ? state.pendingPollCount + 1
          : 0
        : state.pendingPollCount;
      const nextActiveReceipt =
        !hasOtherPending ||
        state.activeReceipt === null ||
        state.activeReceipt.preview.requestId === receipt.preview.requestId
          ? receipt
          : state.activeReceipt;
      emit({
        ...state,
        recovering: inFlightLookupCount > 0,
        executeError: hasOtherPending ? state.executeError : null,
        executeErrorReason: hasOtherPending ? state.executeErrorReason : null,
        preview: matchesLockedPending ? null : state.preview,
        resetAcknowledged: matchesLockedPending ? false : state.resetAcknowledged,
        pendingExecution: latestPendingAfter,
        pendingPollCount: nextPollCount,
        activeReceipt: nextActiveReceipt,
        recentReceipts: upsertRecentReceipt(state.recentReceipts, receipt),
        notice: hasOtherPending
          ? state.notice
          : receipt.status === "confirmed"
            ? {
                tone: "ok",
                message: `操作「${receipt.preview.title}」已核对确认（请求号 #${receipt.preview.requestId.slice(0, 8)}）。`,
              }
            : receipt.status === "pending"
              ? {
                  tone: "info",
                  message: `操作「${receipt.preview.title}」处于待处理状态，可点击「查询原请求号回执」继续本地核查（剩余建议次数 ${Math.max(0, maxLocalPendingChecks - nextPollCount)}）。`,
                }
              : {
                  tone: "warn",
                  message: `操作「${receipt.preview.title}」结果为待核对（${receipt.reason ? GAME_OPERATION_RECEIPT_REASON_META[receipt.reason].label : "未知原因"}），切勿重复提交，可点击「主动复查」核实。`,
                },
      });
      return receipt;
    } catch (error) {
      if (disposed || contextSeq !== mySeq || state.roleId !== reqRoleId) {
        return null;
      }
      inFlightLookupCount = Math.max(0, inFlightLookupCount - 1);
      if (isAbortError(error)) {
        emit({ ...state, recovering: inFlightLookupCount > 0 });
        return null;
      }
      const currentPending = readPendingGameOperation(reqAccountId, reqRoleId);
      if (
        error instanceof ApiClientError &&
        error.status === 404 &&
        currentPending &&
        currentPending.requestId === targetRequestId
      ) {
        const updated: PendingGameOperationRecord = {
          ...currentPending,
          notFoundOnce: true,
        };
        writePendingGameOperation(updated);
        emit({
          ...state,
          recovering: inFlightLookupCount > 0,
          pendingExecution: updated,
          executeError: formatGameOperationError(error, "lookup"),
          executeErrorReason: "other",
        });
        return null;
      }
      const hasOtherPending =
        currentPending !== null && currentPending.requestId !== targetRequestId;
      const formatted = formatGameOperationError(error, "lookup");
      emit({
        ...state,
        recovering: inFlightLookupCount > 0,
        executeError: hasOtherPending ? state.executeError : formatted,
        executeErrorReason: hasOtherPending
          ? state.executeErrorReason
          : "other",
        listError: hasOtherPending ? formatted : state.listError,
      });
      return null;
    }
  };

  return {
    getState: () => state,

    setContext: (accountId, roleId, expectedGameRoleId = null) => {
      if (disposed) return;
      if (
        state.accountId === accountId &&
        state.roleId === roleId &&
        state.expectedGameRoleId === expectedGameRoleId
      ) {
        return;
      }
      abortReads();
      emit(
        createInitialGameOperationState(accountId, roleId, expectedGameRoleId)
      );
    },

    loadOptions: async (section) => {
      if (disposed || !state.roleId) return false;
      const reqRoleId = state.roleId;
      const expectedGameRoleId = state.expectedGameRoleId;
      invalidateInFlightOptions();
      invalidateInFlightPreview();
      const ctrl = new AbortController();
      optionsAbort = ctrl;
      const myContextSeq = contextSeq;
      const myOptionsSeq = optionsSeq;

      emit({
        ...state,
        optionsLoading: section,
        optionsError: null,
        optionsErrorReason: null,
        identityMismatch:
          state.identityMismatch?.source === "options"
            ? null
            : state.identityMismatch,
        previewLoading: false,
      });

      try {
        const raw = await options.fetchOptions(
          reqRoleId,
          { section },
          ctrl.signal
        );
        if (optionsAbort === ctrl) {
          optionsAbort = null;
        }
        if (
          disposed ||
          contextSeq !== myContextSeq ||
          optionsSeq !== myOptionsSeq ||
          state.roleId !== reqRoleId
        ) {
          return false;
        }
        const checked = validateGameOperationOptionsResponse(raw, {
          roleId: reqRoleId,
          section,
          expectedGameRoleId,
        });
        if (!checked.ok) {
          emit({
            ...state,
            optionsLoading: null,
            optionsError: checked.error,
            optionsErrorReason: checked.reason,
            identityMismatch:
              checked.reason === "identity_mismatch" && checked.mismatch
                ? { source: "options", ...checked.mismatch }
                : state.identityMismatch?.source === "options"
                  ? null
                  : state.identityMismatch,
          });
          return false;
        }
        emit({
          ...state,
          options: {
            ...state.options,
            [section]: checked.data,
          },
          optionsLoading: null,
          optionsError: null,
          optionsErrorReason: null,
          identityMismatch:
            state.identityMismatch?.source === "options"
              ? null
              : state.identityMismatch,
        });
        return true;
      } catch (error) {
        if (optionsAbort === ctrl) {
          optionsAbort = null;
        }
        if (
          disposed ||
          contextSeq !== myContextSeq ||
          optionsSeq !== myOptionsSeq ||
          state.roleId !== reqRoleId
        ) {
          return false;
        }
        if (isAbortError(error)) {
          emit({ ...state, optionsLoading: null });
          return false;
        }
        emit({
          ...state,
          optionsLoading: null,
          optionsError: formatGameOperationError(error, "options"),
          optionsErrorReason: "other",
          identityMismatch:
            state.identityMismatch?.source === "options"
              ? null
              : state.identityMismatch,
        });
        return false;
      }
    },

    setDraftOperation: (operation) => {
      if (disposed) return;
      const changed =
        !state.draftOperation ||
        !operation ||
        !isSameGameOperation(state.draftOperation, operation);
      if (changed) {
        invalidateInFlightPreview();
      }
      emit({
        ...state,
        draftOperation: operation,
        preview: changed ? null : state.preview,
        previewLoading: changed ? false : state.previewLoading,
        previewError: changed ? null : state.previewError,
        previewErrorReason: changed ? null : state.previewErrorReason,
        resetAcknowledged: changed ? false : state.resetAcknowledged,
        executeError: changed ? null : state.executeError,
        executeErrorReason: changed ? null : state.executeErrorReason,
        identityMismatch: changed
          ? state.identityMismatch?.source === "options"
            ? state.identityMismatch
            : null
          : state.identityMismatch,
      });
    },

    setResetAcknowledged: (checked) => {
      if (disposed) return;
      emit({ ...state, resetAcknowledged: checked });
    },

    requestPreview: async (operation) => {
      if (disposed || !state.roleId) return false;
      const opParsed = GameOperationSchema.safeParse(operation);
      if (!opParsed.success) {
        invalidateInFlightPreview();
        emit({
          ...state,
          preview: null,
          previewLoading: false,
          resetAcknowledged: false,
          previewError: "操作参数不符合共享契约要求，请检查所选对象与数值范围。",
          previewErrorReason: "schema_invalid",
          identityMismatch:
            state.identityMismatch?.source === "preview"
              ? null
              : state.identityMismatch,
        });
        return false;
      }

      const reqAccountId = state.accountId;
      const reqRoleId = state.roleId;
      const expectedGameRoleId = state.expectedGameRoleId;
      invalidateInFlightOptions();
      invalidateInFlightPreview();
      const myRolePreviewEpoch = claimRolePreviewEpoch(
        reqAccountId,
        reqRoleId,
        instanceId
      );
      activePreviewEpoch = myRolePreviewEpoch;
      const ctrl = new AbortController();
      previewAbort = ctrl;
      const myContextSeq = contextSeq;
      const myPreviewSeq = previewSeq;

      emit({
        ...state,
        draftOperation: opParsed.data,
        optionsLoading: null,
        preview: null,
        previewLoading: true,
        previewError: null,
        previewErrorReason: null,
        resetAcknowledged: false,
        executeError: null,
        executeErrorReason: null,
        identityMismatch:
          state.identityMismatch?.source === "options"
            ? state.identityMismatch
            : null,
        notice: null,
      });

      try {
        const raw = await options.previewOperation(
          reqRoleId,
          opParsed.data,
          ctrl.signal
        );
        if (previewAbort === ctrl) {
          previewAbort = null;
        }
        if (
          disposed ||
          contextSeq !== myContextSeq ||
          previewSeq !== myPreviewSeq ||
          state.roleId !== reqRoleId ||
          !isCurrentRolePreviewEpoch(
            reqAccountId,
            reqRoleId,
            myRolePreviewEpoch,
            instanceId
          )
        ) {
          return false;
        }
        const checked = validateGameOperationPreviewResponse(raw, {
          roleId: reqRoleId,
          operation: opParsed.data,
          expectedGameRoleId,
        });
        if (!checked.ok) {
          emit({
            ...state,
            preview: null,
            previewLoading: false,
            previewError: checked.error,
            previewErrorReason: checked.reason,
            identityMismatch:
              checked.reason === "identity_mismatch" && checked.mismatch
                ? { source: "preview", ...checked.mismatch }
                : state.identityMismatch?.source === "options"
                  ? state.identityMismatch
                  : null,
          });
          return false;
        }
        emit({
          ...state,
          preview: checked.data,
          previewLoading: false,
          previewError: null,
          previewErrorReason: null,
          identityMismatch:
            state.identityMismatch?.source === "options"
              ? state.identityMismatch
              : null,
          resetAcknowledged: false,
        });
        return true;
      } catch (error) {
        if (previewAbort === ctrl) {
          previewAbort = null;
        }
        if (
          disposed ||
          contextSeq !== myContextSeq ||
          previewSeq !== myPreviewSeq ||
          state.roleId !== reqRoleId ||
          !isCurrentRolePreviewEpoch(
            reqAccountId,
            reqRoleId,
            myRolePreviewEpoch,
            instanceId
          )
        ) {
          return false;
        }
        if (isAbortError(error)) {
          emit({ ...state, previewLoading: false });
          return false;
        }
        emit({
          ...state,
          preview: null,
          previewLoading: false,
          previewError: formatGameOperationError(error, "preview"),
          previewErrorReason: "other",
          identityMismatch:
            state.identityMismatch?.source === "options"
              ? state.identityMismatch
              : null,
        });
        return false;
      }
    },

    clearPreview: (reasonNotice) => {
      if (disposed) return;
      invalidateInFlightPreview();
      emit({
        ...state,
        preview: null,
        previewLoading: false,
        resetAcknowledged: false,
        previewError: null,
        previewErrorReason: null,
        identityMismatch:
          state.identityMismatch?.source === "options"
            ? state.identityMismatch
            : null,
        notice: reasonNotice
          ? { tone: "warn", message: reasonNotice }
          : state.notice,
      });
    },

    confirmAndExecute: async () => {
      if (disposed) return false;
      if (
        activePreviewEpoch !== null &&
        !isCurrentRolePreviewEpoch(
          state.accountId,
          state.roleId,
          activePreviewEpoch,
          instanceId
        )
      ) {
        invalidateInFlightPreview();
        emit({
          ...state,
          preview: null,
          previewLoading: false,
          resetAcknowledged: false,
          executeError: "同角色已在其他入口生成更新预览，此处旧确认已作废，请重新预览。",
          executeErrorReason: "other",
        });
        return false;
      }
      if (!canConfirmGameOperation(state, nowFn())) {
        if (state.preview && isPreviewExpired(state.preview, nowFn())) {
          emit({
            ...state,
            preview: null,
            resetAcknowledged: false,
            executeError: "当前预览已过期，旧确认已作废，请重新预览。",
            executeErrorReason: "other",
          });
        } else if (
          state.preview?.status === "ready" &&
          !hasVerifiedGameRoleId(state.expectedGameRoleId)
        ) {
          emit({
            ...state,
            executeError:
              "当前角色缺少已核实的游戏角色 ID，禁止确认执行；请先刷新角色资料核对后再重新预览。",
            executeErrorReason: "unverified_identity",
          });
        } else if (
          state.preview?.status === "ready" &&
          hasVerifiedGameRoleId(state.expectedGameRoleId) &&
          state.preview.gameRoleId !== state.expectedGameRoleId
        ) {
          emit({
            ...state,
            preview: null,
            resetAcknowledged: false,
            executeError: `当前角色记录的游戏 ID（${state.expectedGameRoleId}）与预览结果（${state.preview.gameRoleId}）不一致，已清空旧确认，请先刷新角色资料后重新预览。`,
            executeErrorReason: "identity_mismatch",
            identityMismatch: {
              source: "execute",
              expectedGameRoleId: state.expectedGameRoleId,
              actualGameRoleId: state.preview.gameRoleId,
            },
          });
        }
        return false;
      }
      const preview = state.preview as GameOperationReady;
      const reqRoleId = state.roleId;
      const reqAccountId = state.accountId;

      let executeBody: GameOperationExecute;
      try {
        executeBody = confirmGameOperation(preview, true);
      } catch {
        emit({
          ...state,
          preview: null,
          resetAcknowledged: false,
          executeError: "构造确认请求失败，已拦截提交，请重新预览。",
          executeErrorReason: "other",
        });
        return false;
      }

      const pendingRecord: PendingGameOperationRecord = {
        accountId: reqAccountId,
        roleId: reqRoleId,
        requestId: preview.requestId,
        gameRoleId: preview.gameRoleId,
        operation: preview.operation,
        savedAt: new Date(nowFn()).toISOString(),
        notFoundOnce: false,
        serverAcknowledged: false,
      };
      activeExecuteLockByRole.add(reqRoleId);
      writePendingGameOperation(pendingRecord);

      const mySeq = contextSeq;
      const ctrl = new AbortController();
      emit({
        ...state,
        executing: true,
        executeError: null,
        executeErrorReason: null,
        pendingExecution: pendingRecord,
        notice: null,
      });

      try {
        const raw = await options.executeOperation(
          reqRoleId,
          executeBody,
          ctrl.signal
        );
        activeExecuteLockByRole.delete(reqRoleId);
        if (disposed || contextSeq !== mySeq || state.roleId !== reqRoleId) {
          return false;
        }
        const checked = validateGameOperationReceiptResponse(raw, {
          roleId: reqRoleId,
          requestId: preview.requestId,
          gameRoleId: preview.gameRoleId,
          operation: preview.operation,
        });
        if (!checked.ok) {
          // 2xx with contract mismatch: server may have executed -> lock & recover by original requestId
          const ackRecord: PendingGameOperationRecord = {
            ...pendingRecord,
            serverAcknowledged: true,
          };
          writePendingGameOperation(ackRecord);
          emit({
            ...state,
            executing: false,
            preview: null,
            resetAcknowledged: false,
            pendingExecution: ackRecord,
            executeError: checked.error,
            executeErrorReason: "other",
          });
          await lookupReceiptInternal(preview.requestId, {
            gameRoleId: preview.gameRoleId,
            operation: preview.operation,
            fromRecovery: true,
          });
          return false;
        }

        const receipt = checked.data;
        const isTerminal = receipt.status !== "pending";
        if (isTerminal) {
          clearPendingGameOperation(reqAccountId, reqRoleId, preview.requestId);
          options.onTerminalReceipt?.(receipt);
        }
        emit({
          ...state,
          executing: false,
          executeError: null,
          executeErrorReason: null,
          preview: null,
          resetAcknowledged: false,
          pendingExecution: readPendingGameOperation(reqAccountId, reqRoleId),
          pendingPollCount: 0,
          activeReceipt: receipt,
          recentReceipts: upsertRecentReceipt(state.recentReceipts, receipt),
          notice:
            receipt.status === "confirmed"
              ? {
                  tone: "ok",
                  message: `操作「${receipt.preview.title}」已核对确认（请求号 #${receipt.preview.requestId.slice(0, 8)}）。受影响缓存已失效，如需最新游戏数据请手动刷新。`,
                }
              : receipt.status === "pending"
                ? {
                    tone: "info",
                    message: `操作「${receipt.preview.title}」已受理（待处理），请点击「查询原请求号回执」跟踪本地状态。`,
                  }
                : {
                    tone: "warn",
                    message: `操作「${receipt.preview.title}」状态为待核对（${receipt.reason ? GAME_OPERATION_RECEIPT_REASON_META[receipt.reason].label : "状态未明"}），切勿重复提交，可稍后点击「主动复查」。`,
                  },
        });
        return true;
      } catch (error) {
        activeExecuteLockByRole.delete(reqRoleId);
        if (disposed || contextSeq !== mySeq || state.roleId !== reqRoleId) {
          return false;
        }
        if (isAbortError(error)) {
          emit({ ...state, executing: false });
          return false;
        }

        if (isAmbiguousOperationExecuteError(error)) {
          const ackRecord: PendingGameOperationRecord = {
            ...pendingRecord,
            serverAcknowledged: isUnreadableSuccessResponseError(error),
          };
          writePendingGameOperation(ackRecord);
          emit({
            ...state,
            executing: false,
            preview: null,
            resetAcknowledged: false,
            pendingExecution: ackRecord,
            executeError: formatGameOperationError(error, "execute"),
            executeErrorReason: "other",
          });
          await lookupReceiptInternal(preview.requestId, {
            gameRoleId: preview.gameRoleId,
            operation: preview.operation,
            fromRecovery: true,
          });
          return false;
        }

        // 409 on execute: clear stale preview & check local GET once in case server already saved receipt
        if (error instanceof ApiClientError && error.status === 409) {
          clearPendingGameOperation(reqAccountId, reqRoleId, preview.requestId);
          emit({
            ...state,
            executing: false,
            preview: null,
            resetAcknowledged: false,
            pendingExecution: readPendingGameOperation(reqAccountId, reqRoleId),
            executeError: formatGameOperationError(error, "execute"),
            executeErrorReason: "other",
          });
          return false;
        }

        // Definitive pre-execution failure (400/401/403/404/429/503)
        clearPendingGameOperation(reqAccountId, reqRoleId, preview.requestId);
        emit({
          ...state,
          executing: false,
          preview: null,
          resetAcknowledged: false,
          pendingExecution: readPendingGameOperation(reqAccountId, reqRoleId),
          executeError: formatGameOperationError(error, "execute"),
          executeErrorReason: "other",
        });
        return false;
      }
    },

    loadRecentReceipts: async () => {
      if (disposed || !state.roleId) return false;
      const reqRoleId = state.roleId;
      const reqAccountId = state.accountId;
      invalidateInFlightList();
      const ctrl = new AbortController();
      listAbort = ctrl;
      const myContextSeq = contextSeq;
      const myListSeq = listSeq;

      emit({ ...state, listLoading: true, listError: null });
      try {
        const raw = await options.fetchList(reqRoleId, ctrl.signal);
        if (listAbort === ctrl) {
          listAbort = null;
        }
        if (
          disposed ||
          contextSeq !== myContextSeq ||
          listSeq !== myListSeq ||
          state.roleId !== reqRoleId
        ) {
          return false;
        }
        const checked = validateGameOperationListResponse(raw, {
          roleId: reqRoleId,
        });
        if (!checked.ok) {
          emit({
            ...state,
            listLoading: false,
            listError: checked.error,
          });
          return false;
        }

        const items = checked.data.items;
        const currentPending = readPendingGameOperation(reqAccountId, reqRoleId);
        let nextPending = currentPending;
        let nextActive = state.activeReceipt;
        let clearedPendingTerminal = false;
        if (currentPending) {
          const matched = items.find((r) =>
            matchesPendingOperationReceipt(currentPending, r)
          );
          if (matched) {
            nextActive = matched;
            if (matched.status !== "pending") {
              clearedPendingTerminal = clearPendingGameOperation(
                reqAccountId,
                reqRoleId,
                currentPending.requestId
              );
              nextPending = readPendingGameOperation(reqAccountId, reqRoleId);
              if (clearedPendingTerminal) {
                options.onTerminalReceipt?.(matched);
              }
            }
          }
        } else if (!nextActive && items[0]) {
          nextActive = items[0];
        }

        emit({
          ...state,
          listLoading: false,
          listError: null,
          executeError: clearedPendingTerminal ? null : state.executeError,
          executeErrorReason: clearedPendingTerminal
            ? null
            : state.executeErrorReason,
          recentReceipts: items,
          activeReceipt: nextActive,
          pendingExecution: nextPending,
        });
        return true;
      } catch (error) {
        if (listAbort === ctrl) {
          listAbort = null;
        }
        if (
          disposed ||
          contextSeq !== myContextSeq ||
          listSeq !== myListSeq ||
          state.roleId !== reqRoleId
        ) {
          return false;
        }
        if (isAbortError(error)) {
          emit({ ...state, listLoading: false });
          return false;
        }
        emit({
          ...state,
          listLoading: false,
          listError: formatGameOperationError(error, "list"),
        });
        return false;
      }
    },

    lookupReceiptByRequestId: async (requestId) => {
      const targetId =
        requestId ??
        state.pendingExecution?.requestId ??
        state.activeReceipt?.preview.requestId;
      if (!targetId) return null;
      const matchPending =
        state.pendingExecution?.requestId === targetId
          ? state.pendingExecution
          : null;
      const knownReceipt =
        state.activeReceipt?.preview.requestId === targetId
          ? state.activeReceipt
          : state.recentReceipts.find((r) => r.preview.requestId === targetId) ??
            null;
      return lookupReceiptInternal(targetId, {
        gameRoleId: matchPending?.gameRoleId ?? knownReceipt?.preview.gameRoleId,
        operation: matchPending?.operation ?? knownReceipt?.preview.operation,
      });
    },

    selectReceipt: (receipt) => {
      if (disposed) return;
      emit({ ...state, activeReceipt: receipt, verifyError: null });
    },

    dismissPendingExecution: () => {
      if (disposed || !state.pendingExecution) return;
      if (
        !state.pendingExecution.notFoundOnce ||
        state.pendingExecution.serverAcknowledged
      ) {
        return;
      }
      clearPendingGameOperation(
        state.accountId,
        state.roleId,
        state.pendingExecution.requestId
      );
      emit({
        ...state,
        pendingExecution: readPendingGameOperation(state.accountId, state.roleId),
        executeError: null,
        executeErrorReason: null,
        notice: {
          tone: "info",
          message:
            "已解除原请求号锁定。请确认游戏内状态后再重新预览，系统未自动重发。",
        },
      });
    },

    verifyReceipt: async (requestId) => {
      if (disposed || !state.roleId) return false;
      const target =
        state.activeReceipt?.preview.requestId === requestId
          ? state.activeReceipt
          : state.recentReceipts.find((r) => r.preview.requestId === requestId);
      if (!target || target.status === "pending") {
        emit({
          ...state,
          verifyError: "仅终态回执（已确认或待核对）支持主动复查。",
        });
        return false;
      }
      const reqRoleId = state.roleId;
      const mySeq = contextSeq;
      const ctrl = new AbortController();

      emit({
        ...state,
        verifyingRequestId: requestId,
        verifyError: null,
      });

      try {
        const raw = await options.verifyOperation(
          reqRoleId,
          requestId,
          ctrl.signal
        );
        if (disposed || contextSeq !== mySeq || state.roleId !== reqRoleId) {
          return false;
        }
        const checked = validateGameOperationVerificationResponse(raw, {
          roleId: reqRoleId,
          requestId,
          gameRoleId: target.preview.gameRoleId,
          preview: target.preview,
        });
        if (!checked.ok) {
          emit({
            ...state,
            verifyingRequestId: null,
            verifyError: checked.error,
          });
          return false;
        }
        // Strictly store as standalone observation; NEVER mutate historical receipt!
        emit({
          ...state,
          verifyingRequestId: null,
          verifyError: null,
          verificationsByRequestId: {
            ...state.verificationsByRequestId,
            [requestId]: checked.data,
          },
          notice: {
            tone: checked.data.evidence.matches ? "ok" : "warn",
            message: checked.data.evidence.matches
              ? "本次主动复查观测与原预览预期一致（独立观测结果，不改写历史回执状态）。"
              : "本次主动复查观测与原预览预期不一致，请核对下方观测值与余额（不改写历史回执）。",
          },
        });
        return true;
      } catch (error) {
        if (disposed || contextSeq !== mySeq || state.roleId !== reqRoleId) {
          return false;
        }
        if (isAbortError(error)) return false;
        emit({
          ...state,
          verifyingRequestId: null,
          verifyError: formatGameOperationError(error, "verify"),
        });
        return false;
      }
    },

    dispose: () => {
      disposed = true;
      abortReads();
      unsubscribePending();
      unsubscribePreviewEpoch();
    },
  };
}

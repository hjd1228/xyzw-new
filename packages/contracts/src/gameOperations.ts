import { z } from "zod";

// The web client describes an operation. Only the server builds a BON request.
const positive = z.int().positive();
const heroId = positive.min(101).max(599);
const part = positive.max(4);
const face = z.literal([0, 1]);
const level = positive.max(6000);
const researchId = positive
  .min(101)
  .max(614)
  .refine((n) => n % 100 >= 1 && n % 100 <= 14);
const heroPair = z.strictObject({ heroId, targetHeroId: heroId });
const levels = z
  .array(z.strictObject({ heroId, level }))
  .min(1)
  .max(5)
  .refine((rows) => new Set(rows.map((r) => r.heroId)).size === rows.length);
export const GameOperationSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("artifact.unload"), heroId }),
  z.strictObject({ kind: z.literal("book.upgrade"), heroId }),
  z.strictObject({
    kind: z.literal("camp.replaceReward"),
    index: z.int().min(0).max(9),
  }),
  z.strictObject({
    kind: z.literal("equipment.cancelEnchant"),
    heroId,
    part,
    face,
  }),
  z.strictObject({ kind: z.literal("equipment.switchQuench"), heroId, part }),
  heroPair
    .extend({ kind: z.literal("equipment.enchant"), part, face })
    .refine((v) => v.heroId !== v.targetHeroId),
  z.strictObject({
    kind: z.literal("tower.buyEnergy"),
    energy: positive.max(9999),
  }),
  z.strictObject({ kind: z.literal("tower.claimPrivilege") }),
  z.strictObject({
    kind: z.literal("tower.claimTask"),
    taskId: z.literal([1, 2, 3]),
  }),
  z.strictObject({ kind: z.literal("hero.setLevels"), levels }),
  heroPair
    .extend({ kind: z.literal("hero.exchange") })
    .refine((v) => v.heroId !== v.targetHeroId),
  z.strictObject({
    kind: z.literal("hero.upgradeLevel"),
    heroId,
    levels: z.literal([1, 5, 10, 50]),
  }),
  z.strictObject({ kind: z.literal("hero.upgradeOrder"), heroId }),
  z.strictObject({ kind: z.literal("hero.upgradeStar"), heroId }),
  z.strictObject({ kind: z.literal("hero.rebirth"), heroId }),
  z.strictObject({
    kind: z.literal("research.upgrade"),
    researchId,
    mode: z.enum(["one", "max"]),
  }),
  z.strictObject({
    kind: z.literal("research.reset"),
    type: z.int().min(1).max(6),
  }),
  z.strictObject({ kind: z.literal("merge.auto") }),
  z.strictObject({ kind: z.literal("merge.claimCost") }),
  z
    .strictObject({
      kind: z.literal("pearl.exchangeSkill"),
      pearlId: positive,
      targetPearlId: positive,
    })
    .refine((v) => v.pearlId !== v.targetPearlId),
  z.strictObject({
    kind: z.literal("pearl.replaceSkill"),
    pearlId: positive,
    skillId: positive,
  }),
  z.strictObject({ kind: z.literal("pearl.unloadSkill"), pearlId: positive }),
  z.strictObject({ kind: z.literal("crystal.switch"), heroId }),
]);
export type GameOperation = z.infer<typeof GameOperationSchema>;
export type GameOperationKind = GameOperation["kind"];
const risk = z.enum(["claim", "change", "spend", "reset"]);
export const gameOperationCatalog = {
  "artifact.unload": [
    "卸下鱼灵",
    "change",
    "只卸下选定武将当前的鱼灵，关联鱼珠可能一并卸下。",
  ],
  "book.upgrade": ["图鉴升星", "claim", "仅提升一次图鉴星级，不领取积分奖励。"],
  "camp.replaceReward": [
    "替换篝火奖池奖励",
    "spend",
    "只替换指定的一格，替换结果随机，原奖励可能丢失。",
  ],
  "equipment.cancelEnchant": [
    "卸下赐福",
    "change",
    "只解除所选装备面的当前赐福关系。",
  ],
  "equipment.switchQuench": [
    "切换装备洗练面",
    "change",
    "仅切换已存在的两个洗练面。",
  ],
  "equipment.enchant": [
    "装配赐福",
    "change",
    "从指定武将和装备面装到目标武将同部位的当前面，不自动解除占用。",
  ],
  "tower.buyEnergy": [
    "购买怪异塔体力",
    "spend",
    "按本期单价一次购买指定体力，不自动追加。",
  ],
  "tower.claimPrivilege": [
    "领取怪异塔军团权限",
    "claim",
    "仅领取当前满足人数条件的下一档。",
  ],
  "tower.claimTask": [
    "领取怪异塔挑战奖励",
    "claim",
    "只领取所选的当日挑战任务。",
  ],
  "hero.setLevels": [
    "批量调整武将等级",
    "reset",
    "只调整所列在阵武将。降级可能返还材料，不自动下阵或继续升级。",
  ],
  "hero.exchange": [
    "武将互换",
    "reset",
    "互换可能同时改变等级、阶数、装备和阵容，不自动换回。",
  ],
  "hero.upgradeLevel": ["武将升级", "spend", "仅升级指定次数，不自动跨阶。"],
  "hero.upgradeOrder": ["武将升阶", "spend", "只提升一阶，不自动升级。"],
  "hero.upgradeStar": [
    "武将升星",
    "spend",
    "只给指定武将升一个单位星级，消耗其专属碎片。",
  ],
  "hero.rebirth": [
    "武将重生",
    "reset",
    "将已下阵的指定武将重置至初始成长状态，装备和材料可能变化，不自动恢复。",
  ],
  "research.upgrade": [
    "研究俱乐部科技",
    "spend",
    "按明确选择升一级或升满，资源不足不改为其他档位。",
  ],
  "research.reset": [
    "重置俱乐部科技",
    "reset",
    "清空所选职业的科技，可能消耗金砖，返还资源不作保证。",
  ],
  "merge.auto": [
    "怪异塔一键合成",
    "change",
    "调用一次已解锁的官方合成，不开箱、不购买钥匙。",
  ],
  "merge.claimCost": [
    "领取累计开箱奖励",
    "claim",
    "只领取下一档累计奖励，不自动开箱或合成。",
  ],
  "pearl.exchangeSkill": [
    "交换鱼珠技能",
    "change",
    "仅交换指定两颗鱼珠的技能。",
  ],
  "pearl.replaceSkill": [
    "替换鱼珠技能",
    "spend",
    "使用一份已持有的技能，原技能会被替换。",
  ],
  "pearl.unloadSkill": [
    "卸下鱼珠技能",
    "change",
    "仅卸下当前技能，不分解或购买技能。",
  ],
  "crystal.switch": [
    "切换水晶面",
    "change",
    "仅切换已经解锁的水晶面，不购买或洗练。",
  ],
} as const satisfies Record<
  GameOperationKind,
  readonly [string, z.infer<typeof risk>, string]
>;

const amount = z.int().nonnegative();
const charge = z
  .strictObject({
    currency: z.enum(["gold", "diamond", "item", "pearl_skill"]),
    itemId: positive.nullable(),
    amount: positive,
    allowFree: z.boolean(),
  })
  .refine(
    (v) =>
      (v.itemId !== null) ===
        (v.currency === "item" || v.currency === "pearl_skill") &&
      (!v.allowFree || v.currency === "diamond"),
  );
export const GameOperationCostSchema = charge.safeExtend({ balance: amount });
export type GameOperationCost = z.infer<typeof GameOperationCostSchema>;
const value = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[^\p{Cc}]+$/u);
const fact = z.strictObject({
  key: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_.-]{0,79}$/),
  label: z.string().trim().min(1).max(80),
  before: value,
  expected: value.nullable(),
});
export type GameOperationChange = z.infer<typeof fact>;
const costs = z
  .array(GameOperationCostSchema)
  .max(4)
  .refine(
    (rows) =>
      new Set(rows.map((r) => r.currency + "." + r.itemId)).size ===
      rows.length,
  );
const facts = z
  .array(fact)
  .min(1)
  .max(40)
  .refine((rows) => new Set(rows.map((r) => r.key)).size === rows.length);
const gameRoleId = z.string().regex(/^[1-9]\d{0,30}$/);
const context = {
  roleId: z.uuid(),
  gameRoleId,
  operation: GameOperationSchema,
  checkedAt: z.iso.datetime(),
  title: z.string().min(1).max(48),
  risk,
  notice: z.string().min(1).max(200),
};
export const GameOperationPreviewRequestSchema = z.strictObject({
  operation: GameOperationSchema,
});
export const GameOperationReadySchema = z
  .strictObject({
    ...context,
    status: z.literal("ready"),
    requestId: z.uuid(),
    expiresAt: z.iso.datetime(),
    configVersion: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,96}$/)
      .nullable(),
    costs,
    changes: facts,
  })
  .refine(
    (v) =>
      Date.parse(v.expiresAt) > Date.parse(v.checkedAt) &&
      Date.parse(v.expiresAt) - Date.parse(v.checkedAt) <= 120000 &&
      v.risk === gameOperationCatalog[v.operation.kind][1] &&
      v.changes.some((change) => change.before !== change.expected) &&
      v.changes.every(
        (change) =>
          change.expected !== null ||
          (v.operation.kind === "merge.auto" &&
            change.key === "merge.pieces") ||
          (v.operation.kind === "camp.replaceReward" &&
            change.key === "camp.reward." + v.operation.index),
      ) &&
      v.costs.every(
        (c) => !c.allowFree || v.operation.kind === "research.reset",
      ) &&
      v.costs.every((c) => c.balance >= c.amount) &&
      (v.risk !== "spend" || !!v.costs.length),
  );
export type GameOperationReady = z.infer<typeof GameOperationReadySchema>;
export const GameOperationBlockedReasonSchema = z.enum([
  "not_eligible",
  "incomplete",
  "outside_window",
  "insufficient_balance",
  "occupied",
  "unchanged",
  "config_unavailable",
]);
export const GameOperationPreviewSchema = z.union([
  GameOperationReadySchema,
  z.strictObject({
    ...context,
    status: z.literal("blocked"),
    reason: GameOperationBlockedReasonSchema,
    message: z.string().min(1).max(160),
  }),
]);
export type GameOperationPreview = z.infer<typeof GameOperationPreviewSchema>;
export const GameOperationExecuteSchema = z
  .strictObject({
    requestId: z.uuid(),
    expectedGameRoleId: gameRoleId,
    operation: GameOperationSchema,
    confirm: z.literal(true),
    acceptedRisk: risk,
    acceptedCosts: z.array(charge).max(4),
  })
  .refine((v) => gameOperationCatalog[v.operation.kind][1] === v.acceptedRisk);
export type GameOperationExecute = z.infer<typeof GameOperationExecuteSchema>;
// Only call this after showing the complete preview and obtaining a fresh
// confirmation. Copy the quote without the informational balance fields.
export function confirmGameOperation(
  preview: GameOperationReady,
  confirm: true,
): GameOperationExecute {
  return GameOperationExecuteSchema.parse({
    requestId: preview.requestId,
    operation: preview.operation,
    expectedGameRoleId: preview.gameRoleId,
    confirm,
    acceptedRisk: preview.risk,
    acceptedCosts: preview.costs.map(({ balance: _, ...rest }) => rest),
  });
}
export const GameOperationParamsSchema = z.strictObject({
  roleId: z.uuid(),
  requestId: z.uuid(),
});
const evidence = z.strictObject({
  values: z.array(value).min(1).max(40),
  balances: z.array(amount).max(4),
  checkedAt: z.iso.datetime(),
  matches: z.boolean(),
});
export type GameOperationEvidence = z.infer<typeof evidence>;
export function matchesGameOperation(
  preview: GameOperationReady,
  values: readonly string[],
  balances: readonly number[],
) {
  return (
    values.length === preview.changes.length &&
    balances.length === preview.costs.length &&
    preview.changes.every((change, i) => {
      if (change.expected !== null) return change.expected === values[i];
      if (change.key === "merge.pieces")
        return (
          /^\d+$/.test(values[i]!) && Number(values[i]) < Number(change.before)
        );
      return change.before !== values[i];
    }) &&
    preview.costs.every((cost, i) => {
      const charged = cost.balance - balances[i]!;
      return charged === cost.amount || (cost.allowFree && charged === 0);
    })
  );
}
export const GameOperationReceiptSchema = z
  .strictObject({
    preview: GameOperationReadySchema,
    submittedAt: z.iso.datetime(),
    status: z.enum(["pending", "confirmed", "unconfirmed"]),
    reason: z
      .enum([
        "reply_unconfirmed",
        "readback_failed",
        "state_mismatch",
        "interrupted",
      ])
      .nullable(),
    evidence: evidence.nullable(),
    finishedAt: z.iso.datetime().nullable(),
  })
  .refine((v) => {
    const submitted = Date.parse(v.submittedAt);
    if (
      submitted < Date.parse(v.preview.checkedAt) ||
      submitted >= Date.parse(v.preview.expiresAt) ||
      (v.finishedAt && Date.parse(v.finishedAt) < submitted)
    )
      return false;
    if (
      v.evidence &&
      (v.evidence.values.length !== v.preview.changes.length ||
        v.evidence.balances.length !== v.preview.costs.length ||
        Date.parse(v.evidence.checkedAt) < submitted ||
        (v.finishedAt &&
          Date.parse(v.evidence.checkedAt) > Date.parse(v.finishedAt)) ||
        (v.evidence.matches &&
          !matchesGameOperation(
            v.preview,
            v.evidence.values,
            v.evidence.balances,
          )))
    )
      return false;
    if (v.status === "pending")
      return !v.finishedAt && !v.evidence && !v.reason;
    if (v.reason === "state_mismatch" && v.evidence?.matches !== false)
      return false;
    if (
      (v.reason === "readback_failed" || v.reason === "interrupted") &&
      v.evidence !== null
    )
      return false;
    return (
      !!v.finishedAt &&
      (v.status === "confirmed"
        ? v.reason === null && v.evidence?.matches === true
        : v.reason !== null)
    );
  });
export type GameOperationReceipt = z.infer<typeof GameOperationReceiptSchema>;
export const GameOperationListSchema = z
  .strictObject({
    roleId: z.uuid(),
    items: z.array(GameOperationReceiptSchema).max(20),
  })
  .refine(
    (v) =>
      v.items.every((r) => r.preview.roleId === v.roleId) &&
      new Set(v.items.map((r) => r.preview.requestId)).size === v.items.length,
  );
export const GameOperationVerificationSchema = GameOperationParamsSchema.extend(
  {
    gameRoleId,
    evidence,
  },
);
export const GameOperationVerifyRequestSchema = z.strictObject({});

// Only identifiers needed by the selection controls are returned. This read
// does not issue a requestId and can never be submitted as a preview.
const optionSection = z.enum(["heroes", "pearls", "research", "camp"]);
export const GameOperationOptionsRequestSchema = z.strictObject({
  section: optionSection,
});
export type GameOperationOptionsRequest = z.infer<
  typeof GameOperationOptionsRequestSchema
>;
const optionContext = {
  roleId: z.uuid(),
  gameRoleId,
  checkedAt: z.iso.datetime(),
};
const uniqueNumbers = (ids: number[]) => new Set(ids).size === ids.length;
const equipmentOption = z.strictObject({
  part,
  activeFace: face.nullable(),
  faces: z
    .array(z.strictObject({ face, granted: z.boolean().nullable() }))
    .max(2)
    .refine((rows) => uniqueNumbers(rows.map((row) => row.face))),
});
const heroOption = z.strictObject({
  heroId,
  level: level.nullable(),
  order: amount.max(19).nullable(),
  star: amount.nullable(),
  bookStar: z.int().min(-1).nullable(),
  deployed: z.boolean().nullable(),
  artifactId: amount.nullable(),
  pearlId: amount.nullable(),
  crystals: z.tuple([positive, positive]).nullable(),
  equipment: z
    .array(equipmentOption)
    .max(4)
    .refine((rows) => uniqueNumbers(rows.map((row) => row.part)))
    .nullable(),
});
const pearlOption = z.strictObject({
  pearlId: positive,
  skillId: amount,
  artifactId: amount.nullable(),
});
const storedSkill = z.strictObject({ skillId: positive, count: positive });
const techOption = z
  .strictObject({
    researchId,
    type: positive.max(6),
    level: amount,
    maxLevel: positive.max(100),
  })
  .refine((r) => r.level <= r.maxLevel);
const poolOption = z.strictObject({
  index: amount.max(9),
  type: positive,
  itemId: amount,
  quantity: positive,
});
export const GameOperationOptionsSchema = z.discriminatedUnion("section", [
  z.strictObject({
    ...optionContext,
    section: z.literal("heroes"),
    items: z
      .array(heroOption)
      .max(499)
      .refine((rows) => uniqueNumbers(rows.map((r) => r.heroId))),
  }),
  z.strictObject({
    ...optionContext,
    section: z.literal("pearls"),
    items: z
      .array(pearlOption)
      .max(4096)
      .refine((rows) => uniqueNumbers(rows.map((r) => r.pearlId))),
    storedSkills: z
      .array(storedSkill)
      .max(4096)
      .refine((rows) => uniqueNumbers(rows.map((r) => r.skillId)))
      .nullable(),
  }),
  z.strictObject({
    ...optionContext,
    section: z.literal("research"),
    items: z
      .array(techOption)
      .max(84)
      .refine((rows) => uniqueNumbers(rows.map((r) => r.researchId))),
  }),
  z.strictObject({
    ...optionContext,
    section: z.literal("camp"),
    boxId: positive,
    phase: z.string().regex(/^\d{6}$/),
    items: z
      .array(poolOption)
      .min(1)
      .max(10)
      .refine((rows) => rows.every((r, i) => r.index === i)),
  }),
]);
export type GameOperationOptions = z.infer<typeof GameOperationOptionsSchema>;

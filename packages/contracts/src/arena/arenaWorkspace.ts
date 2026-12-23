import { z } from "zod";
import { TeamIdSchema } from "../gameplay.js";

/**
 * 竞技场流派预置清单（前后端唯一数据源）
 * 参考旧版 `arenaLineupPresets.js`，用于跳过过滤、手动分类与榜单展示。
 */
export const ARENA_LINEUP_PRESET_VALUES = [
  "吕赵",
  "吕布华佗",
  "吕布",
  "赵云",
  "典韦",
  "姜维",
  "三蜀",
  "关羽",
  "吴",
  "毒",
  "俱乐部",
  "未知",
] as const;

export const ARENA_DEFAULT_SKIP_LINEUPS = ["吕赵", "关羽"] as const;

export const ARENA_FIGHT_COUNT_PRESETS = [1, 3, 5, 10, 20] as const;

const gameId = z.string().regex(/^[1-9]\d{0,31}$/);
const safeName = z.string().trim().min(1).max(100);
const lineupLabel = z.string().trim().min(1).max(48);
const powerText = z.string().regex(/^\d{1,40}$/);
const avatarUrl = z
  .string()
  .url()
  .max(1024)
  .refine((value) => value.startsWith("https://"), "Avatar must use HTTPS");
const nonnegative = z.int().nonnegative();
const positive = z.int().positive();
const heroId = z.int().min(101).max(599);

const distinct = <T>(items: readonly T[]) => new Set(items).size === items.length;

/**
 * 手动对手流派分类条目
 * key 规范：角色 ID（纯数字字符串）或 `name:<昵称>`
 */
export const ArenaManualLineupEntrySchema = z
  .strictObject({
    key: z.string().trim().min(1).max(110),
    roleId: gameId.nullable(),
    name: safeName.nullable(),
    lineupType: lineupLabel,
    updatedAt: z.iso.datetime(),
  })
  .refine(
    (entry) =>
      (entry.roleId !== null && entry.key === entry.roleId) ||
      (entry.name !== null && entry.key === `name:${entry.name}`),
    "Manual lineup key must match roleId or name:<name>",
  );
export type ArenaManualLineupEntry = z.infer<
  typeof ArenaManualLineupEntrySchema
>;

/**
 * 角色级竞技场偏好配置（GET/PUT /api/v1/game/roles/:roleId/arena/preferences）
 */
export const ArenaPreferencesPayloadSchema = z.strictObject({
  formationId: TeamIdSchema.nullable(),
  fightCount: z.int().min(1).max(100),
  preferredWinRate: z.int().min(0).max(100).nullable(),
  skipLineups: z.array(lineupLabel).max(32).refine(distinct),
  avoidRoleIds: z.array(positive).max(100).refine(distinct),
  avoidHeroIds: z.array(heroId).max(50).refine(distinct),
  manualLineups: z
    .array(ArenaManualLineupEntrySchema)
    .max(200)
    .refine((items) => distinct(items.map((item) => item.key))),
});
export type ArenaPreferencesPayload = z.infer<
  typeof ArenaPreferencesPayloadSchema
>;

export const ArenaPreferencesSchema = ArenaPreferencesPayloadSchema.extend({
  roleId: z.uuid(),
  updatedAt: z.iso.datetime().nullable(),
});
export type ArenaPreferences = z.infer<typeof ArenaPreferencesSchema>;

export const UpdateArenaPreferencesRequestSchema =
  ArenaPreferencesPayloadSchema.extend({
    expectedUpdatedAt: z.iso.datetime().nullable(),
  });
export type UpdateArenaPreferencesRequest = z.infer<
  typeof UpdateArenaPreferencesRequestSchema
>;

/**
 * 竞技场榜单条目（Top 20+）
 */
export const ArenaRankItemSchema = z.strictObject({
  rank: positive.nullable(),
  roleId: gameId,
  name: safeName.nullable(),
  serverId: gameId.nullable(),
  score: nonnegative.nullable(),
  power: powerText.nullable(),
  avatarUrl: avatarUrl.nullable(),
  lineupType: lineupLabel.nullable(),
  heroIds: z.array(heroId).max(5).optional(),
  isSelf: z.boolean(),
});
export type ArenaRankItem = z.infer<typeof ArenaRankItemSchema>;

/**
 * 竞技场候选目标池条目（基于 arena_getareatarget）
 */
export const ArenaTargetCandidateSchema = z.strictObject({
  roleId: gameId,
  name: safeName.nullable(),
  rank: positive.nullable(),
  score: nonnegative.nullable(),
  power: powerText.nullable(),
  avatarUrl: avatarUrl.nullable(),
  lineupType: lineupLabel.nullable(),
  heroIds: z.array(heroId).max(5).optional(),
});
export type ArenaTargetCandidate = z.infer<typeof ArenaTargetCandidateSchema>;

/**
 * 竞技场概览刷新请求与响应（POST /api/v1/game/roles/:roleId/arena/overview）
 */
export const ArenaOverviewRequestSchema = z.strictObject({
  enrichTopLineups: z.boolean().optional(),
  includeCandidates: z.boolean().optional(),
  syncRecords: z.boolean().optional(),
});
export type ArenaOverviewRequest = z.infer<typeof ArenaOverviewRequestSchema>;

export const ArenaSelfSummarySchema = z.strictObject({
  gameRoleId: gameId.nullable(),
  rank: positive.nullable(),
  score: nonnegative.nullable(),
  todayScoreDelta: z.int().nullable(),
  tickets: nonnegative.nullable(),
  activeTeamId: TeamIdSchema.nullable(),
});
export type ArenaSelfSummary = z.infer<typeof ArenaSelfSummarySchema>;

export const ArenaOverviewSchema = z
  .strictObject({
    roleId: z.uuid(),
    checkedAt: z.iso.datetime(),
    activityOpen: z.boolean(),
    openWindow: z.literal("06:00-22:00"),
    rankSource: z.enum(["area_rank", "peak_fallback"]),
    self: ArenaSelfSummarySchema,
    rankList: z.array(ArenaRankItemSchema).max(200),
    candidates: z.array(ArenaTargetCandidateSchema).max(50),
    recordsSyncedCount: nonnegative.nullable(),
  })
  .refine(
    (value) => distinct(value.rankList.map((item) => item.roleId)),
    "Duplicate roleId in arena rankList",
  );
export type ArenaOverview = z.infer<typeof ArenaOverviewSchema>;

/**
 * 竞技场结构化对战记录（GET /arena/records & POST /arena/records/sync）
 */
export const ArenaRecordItemSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  roleId: z.uuid(),
  foughtAt: z.iso.datetime(),
  direction: z.enum(["attack", "defense", "unknown"]),
  opponentRoleId: gameId.nullable(),
  opponentName: safeName.nullable(),
  opponentAvatarUrl: avatarUrl.nullable(),
  detectedLineupType: lineupLabel.nullable(),
  isWin: z.boolean().nullable(),
  scoreDelta: z.int().nullable(),
  source: z.enum(["game", "auto", "manual"]),
});
export type ArenaRecordItem = z.infer<typeof ArenaRecordItemSchema>;

export const ArenaRecordsResponseSchema = z.strictObject({
  roleId: z.uuid(),
  updatedAt: z.iso.datetime().nullable(),
  retentionDays: z.int().min(1).max(365),
  items: z.array(ArenaRecordItemSchema).max(500),
});
export type ArenaRecordsResponse = z.infer<typeof ArenaRecordsResponseSchema>;

export const ArenaRecordsSyncRequestSchema = z.strictObject({});
export type ArenaRecordsSyncRequest = z.infer<
  typeof ArenaRecordsSyncRequestSchema
>;

export const ArenaRecordsSyncResponseSchema =
  ArenaRecordsResponseSchema.extend({
    syncedCount: nonnegative,
  });
export type ArenaRecordsSyncResponse = z.infer<
  typeof ArenaRecordsSyncResponseSchema
>;

/**
 * 后端扩展参考：竞技场智能批次挑战附加策略参数（交接给 resource-batches actionId="arena"）
 */
export const ArenaSmartBattleOptionsSchema = z.strictObject({
  teamId: TeamIdSchema.optional(),
  restoreTeamAfter: z.boolean().optional(),
  preferredWinRate: z.int().min(0).max(100).nullable().optional(),
  refreshOnAllSkipped: z.boolean().optional(),
  manualLineups: z
    .array(
      z.strictObject({
        key: z.string().trim().min(1).max(110),
        lineupType: lineupLabel,
      }),
    )
    .max(200)
    .optional(),
});
export type ArenaSmartBattleOptions = z.infer<
  typeof ArenaSmartBattleOptionsSchema
>;

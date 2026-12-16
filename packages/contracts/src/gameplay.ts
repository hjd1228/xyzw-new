import { z } from "zod";
import { DuelSummarySchema, TowerProgressSchema } from "./rankings.js";
import {
  AllianceHintSchema,
  AllianceNameSchema,
  ClubAnnouncementSchema,
  SaltScorePartsSchema,
  WarDateSchema,
} from "./war.js";
import {
  BinParamsSchema,
  RoleSummarySchema,
  TaskLogEntrySchema,
  TaskRunSummarySchema,
} from "./workbench.js";
import {
  LineupPresetSchema,
  SaveLineupPresetRequestSchema,
  BattleReportSummarySchema,
} from "./game.js";
import {
  onShanghaiDate,
  ResourceItemSchema,
  ResourceKeySchema,
  ResourceLogsSchema,
  ResourcesSchema,
  type ResourceKey,
  type ResourcesSnapshot,
} from "./resources.js";
export {
  ResourceItemSchema,
  ResourceKeySchema,
  ResourceLogsSchema,
  ResourcesSchema,
  type ResourceKey,
  type ResourcesSnapshot,
};
export const TeamIdSchema = z.int().min(1).max(6);
const numericMap = z
  .record(z.string().regex(/^\d{1,10}$/), z.int().nonnegative())
  .refine((v) => Object.keys(v).length <= 256);
export const HeroEquipmentSchema = z.record(
  z.string().regex(/^\d{1,2}$/),
  z.object({
    level: z.int().nonnegative().optional(),
    quenchTimes: z.int().nonnegative().optional(),
    curQuenchId: z.int().nonnegative().optional(),
    quenchAttackExt: z.int().optional(),
    quenchDefenseExt: z.int().optional(),
    quenchHpExt: z.int().optional(),
  }),
);
export const TeamSnapshotSchema = z.strictObject({
  teamId: TeamIdSchema,
  toyId: z.int().positive().optional(),
  clubTech: numericMap.optional(),
  heroes: z
    .array(
      z.strictObject({
        position: z.int().min(0).max(5),
        heroId: z.int().positive(),
        equip: HeroEquipmentSchema.optional(),
        fish: z.int().positive().optional(),
        pearls: z
          .object({
            id: z.int().positive(),
            skillId: z.int().nonnegative().optional(),
            slotMap: numericMap.optional(),
          })
          .optional(),
        enchant: numericMap.optional(),
      }),
    )
    .max(5)
    .refine(
      (heroes) =>
        new Set(heroes.map((h) => h.position)).size === heroes.length &&
        new Set(heroes.map((h) => h.heroId)).size === heroes.length &&
        !(
          heroes.some((h) => h.position === 0) &&
          heroes.some((h) => h.position === 5)
        ),
    ),
});
export type TeamSnapshot = z.infer<typeof TeamSnapshotSchema>;
export const LineupPreviewRequestSchema = z.strictObject({
  expectedUpdatedAt: z.iso.datetime(),
});
export type LineupPreviewRequest = z.infer<typeof LineupPreviewRequestSchema>;
const previewHash = z.string().regex(/^[0-9a-f]{64}$/);
export const LineupPreviewRefSchema = LineupPreviewRequestSchema.extend({
  previewHash,
});
export const ApplyLineupRequestSchema = z
  .strictObject({
    expected: TeamSnapshotSchema.optional(),
    restoreAssets: z.boolean().optional(),
    preview: LineupPreviewRefSchema.optional(),
  })
  .refine((v) => !v.preview || !!v.expected)
  .nullish();
export type ApplyLineupRequest = z.infer<typeof ApplyLineupRequestSchema>;

const assetStatus = z.enum(["matched", "different", "unavailable"]);
const assetField = z.enum([
  "toyId",
  "clubTech",
  "equip",
  "fish",
  "pearls",
  "enchant",
]);
export const LineupAssetReasonSchema = z.enum([
  "matched",
  "compare_only",
  "ready",
  "not_requested",
  "missing",
  "occupied",
  "target_occupied",
  "hero_missing",
  "unverified",
  "ambiguous",
  "pair_required",
  "pair_blocked",
  "readback_failed",
  "stopped",
  "not_previewed",
]);
const assetBase = {
  status: assetStatus,
  reason: LineupAssetReasonSchema,
  operation: z.enum(["none", "switch_toy", "load_fish", "load_pair"]),
  attempted: z.boolean(),
  holderHeroId: z.int().positive().optional(),
};
const heroAsset = { ...assetBase, heroId: z.int().positive() };
const pearl = TeamSnapshotSchema.shape.heroes.element.shape.pearls.unwrap();
const assetValues = <S extends z.ZodType>(schema: S) => ({
  saved: schema,
  current: schema.nullable(),
});
export const LineupAssetDiffSchema = z.discriminatedUnion("field", [
  z.strictObject({
    ...assetBase,
    field: z.literal("toyId"),
    ...assetValues(z.int().positive()),
  }),
  z.strictObject({
    ...assetBase,
    field: z.literal("clubTech"),
    ...assetValues(numericMap),
  }),
  z.strictObject({
    ...heroAsset,
    field: z.literal("equip"),
    ...assetValues(HeroEquipmentSchema),
  }),
  z.strictObject({
    ...heroAsset,
    field: z.literal("fish"),
    ...assetValues(z.int().positive()),
  }),
  z.strictObject({
    ...heroAsset,
    field: z.literal("pearls"),
    ...assetValues(pearl),
  }),
  z.strictObject({
    ...heroAsset,
    field: z.literal("enchant"),
    ...assetValues(numericMap),
  }),
]);
export type LineupAssetDiff = z.infer<typeof LineupAssetDiffSchema>;
export function lineupAssetResult(
  assets: readonly Pick<LineupAssetDiff, "status">[],
) {
  if (!assets.length) return "not_recorded";
  if (assets.every((row) => row.status === "matched")) return "matched";
  return assets.every((row) => row.status === "unavailable")
    ? "unavailable"
    : "partial";
}
// Compare validated snapshot values without relying on numeric-map insertion order.
function sameLineupValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) =>
        Object.hasOwn(b, key) &&
        sameLineupValue(Reflect.get(a, key), Reflect.get(b, key)),
    )
  );
}
function consistentAsset(
  row: LineupAssetDiff,
  saved: TeamSnapshot,
  current: TeamSnapshot,
) {
  if ("heroId" in row) {
    const hero = saved.heroes.find((h) => h.heroId === row.heroId);
    const live = current.heroes.find((h) => h.heroId === row.heroId);
    if (!hero || !sameLineupValue(row.saved, hero[row.field])) return false;
    // A hero outside the slot can still have readable inventory in the role profile.
    if (live && !sameLineupValue(row.current, live[row.field] ?? null))
      return false;
  } else if (
    !sameLineupValue(row.saved, saved[row.field]) ||
    !sameLineupValue(row.current, current[row.field] ?? null)
  )
    return false;
  if (row.status !== "matched") return true;
  if (row.field === "pearls")
    return (
      row.current !== null &&
      row.current.id === row.saved.id &&
      (row.saved.skillId === undefined ||
        row.saved.skillId === row.current.skillId) &&
      (row.saved.slotMap === undefined ||
        sameLineupValue(row.saved.slotMap, row.current.slotMap))
    );
  return sameLineupValue(row.saved, row.current);
}
export const LineupReviewSchema = z
  .strictObject({
    roleId: z.uuid(),
    lineupId: z.uuid(),
    updatedAt: z.iso.datetime(),
    checkedAt: z.iso.datetime(),
    active: TeamIdSchema,
    saved: TeamSnapshotSchema,
    current: TeamSnapshotSchema,
    canApply: z.boolean(),
    positions: z
      .array(
        z.strictObject({
          position: z.int().min(0).max(5),
          saved: z.int().positive().nullable(),
          current: z.int().positive().nullable(),
          status: z.enum([
            "matched",
            "different",
            "hero_missing",
            "unverified",
          ]),
        }),
      )
      .max(6),
    assets: z.array(LineupAssetDiffSchema).max(22),
    assetResult: z.enum(["not_recorded", "matched", "partial", "unavailable"]),
  })
  .refine(({ saved, current, positions, assets, assetResult, canApply }) => {
    if (
      !saved.heroes.length ||
      saved.teamId !== current.teamId ||
      assetResult !== lineupAssetResult(assets)
    )
      return false;
    const expectedPositions = new Set(
      [...saved.heroes, ...current.heroes].map((h) => h.position),
    );
    for (const row of positions) {
      if (
        !expectedPositions.delete(row.position) ||
        row.saved !==
          (saved.heroes.find((h) => h.position === row.position)?.heroId ??
            null) ||
        row.current !==
          (current.heroes.find((h) => h.position === row.position)?.heroId ??
            null) ||
        (row.status === "matched") !== (row.saved === row.current) ||
        (canApply &&
          (row.status === "hero_missing" || row.status === "unverified"))
      )
        return false;
    }
    const fields = new Set<string>();
    for (const key of ["toyId", "clubTech"] as const)
      if (saved[key] !== undefined) fields.add(key);
    for (const hero of saved.heroes)
      for (const key of ["fish", "pearls", "equip", "enchant"] as const)
        if (hero[key] !== undefined) fields.add(hero.heroId + "." + key);
    for (const row of assets) {
      if (!consistentAsset(row, saved, current)) return false;
      if (
        !fields.delete(
          "heroId" in row ? row.heroId + "." + row.field : row.field,
        )
      )
        return false;
      if (
        (row.status === "matched") !== (row.reason === "matched") ||
        (row.status === "matched" && row.current === null)
      )
        return false;
      if ((row.reason === "ready") !== (row.operation !== "none")) return false;
    }
    return expectedPositions.size === 0 && fields.size === 0;
  });
export type LineupReview = z.infer<typeof LineupReviewSchema>;
export const LineupPreviewSchema = LineupReviewSchema.safeExtend({
  previewHash,
}).refine((v) => v.assets.every((row) => !row.attempted));
export type LineupPreview = z.infer<typeof LineupPreviewSchema>;
export const TeamsSchema = z
  .object({
    active: TeamIdSchema,
    items: z.array(TeamSnapshotSchema).max(6),
    review: LineupReviewSchema.optional(),
    assetChecks: z
      .array(
        z.strictObject({
          heroId: z.int().positive().optional(),
          field: assetField,
          status: assetStatus,
        }),
      )
      .max(22)
      .optional(),
  })
  .refine(({ items, active, review, assetChecks }) => {
    if (new Set(items.map((t) => t.teamId)).size !== items.length) return false;
    if (!review) return true;
    const current = items.find((t) => t.teamId === review.current.teamId);
    if (review.active !== active || !sameLineupValue(current, review.current))
      return false;
    if (!assetChecks) return true;
    return (
      assetChecks.length === review.assets.length &&
      review.assets.every((asset) =>
        assetChecks.some(
          (row) =>
            row.field === asset.field &&
            row.heroId === ("heroId" in asset ? asset.heroId : undefined) &&
            row.status === asset.status,
        ),
      )
    );
  });
export const CloudLineupSchema = LineupPresetSchema.extend({
  snapshot: TeamSnapshotSchema.nullable(),
});
export type CloudLineup = z.infer<typeof CloudLineupSchema>;
export const LineupsSchema = z.object({ items: z.array(CloudLineupSchema) });
export const CreateLineupSchema = z.union([
  SaveLineupPresetRequestSchema.strict().refine(
    (v) => new Set(v.slots.map((s) => s.slot)).size === v.slots.length,
  ),
  SaveLineupPresetRequestSchema.omit({ slots: true })
    .extend({ teamId: TeamIdSchema })
    .strict(),
]);
export const RenameLineupSchema = SaveLineupPresetRequestSchema.pick({
  name: true,
}).strict();
export const ItemIdSchema = z.strictObject({ id: z.uuid() });
export const LineupParamsSchema = ItemIdSchema.extend({ roleId: z.uuid() });
export const H5FeatureIdSchema = z
  .string()
  .regex(/^(d([1-9]|1[0-3])|f[1-5]|e[1-9])$/);
export const H5BundleParamsSchema = z.strictObject({
  name: z.string().regex(/^[A-Za-z0-9_-]{1,64}\.js$/),
});
export const H5BundleSchema = z
  .string()
  .min(1)
  .max(512 * 1024);
export const H5PresetSchema = z.strictObject({
  enabled: z
    .array(H5FeatureIdSchema)
    .max(27)
    .refine((a) => a.length === new Set(a).size),
});
export const H5StatusSchema = z.strictObject({
  state: z.enum(["ready", "paused", "busy"]),
});
export const H5IdentityQuerySchema = z
  .strictObject({
    binId: BinParamsSchema.shape.binId.optional(),
    candidateId: BinParamsSchema.shape.binId.optional(),
  })
  .refine((query) => !(query.binId && query.candidateId));
export type H5IdentityQuery = z.infer<typeof H5IdentityQuerySchema>;
export const H5IdentitySchema = z.strictObject({
  state: z.enum(["matched", "mismatch", "unverified", "missing"]),
  binId: BinParamsSchema.shape.binId.optional(),
  gameRoleId: z.string().min(1).max(128).optional(),
  serverId: z.int().positive().optional(),
  fileRoleId: z.string().min(1).max(128).optional(),
  fileServerId: z.int().positive().optional(),
});
export type H5Identity = z.infer<typeof H5IdentitySchema>;
export const H5LeaseSchema = z.strictObject({ leaseId: z.uuid() });
export type H5Lease = z.infer<typeof H5LeaseSchema>;
export const H5LaunchRequestSchema = H5PresetSchema.partial()
  .extend({ binId: BinParamsSchema.shape.binId.optional() })
  .refine((input) => input.enabled !== undefined || input.binId !== undefined)
  .nullish();
export const H5LaunchSchema = H5LeaseSchema.extend({
  expiresAt: z.iso.datetime(),
  role: RoleSummarySchema.pick({ id: true, name: true, server: true }).strict(),
  binId: BinParamsSchema.shape.binId.optional(),
});
export const H5ContextSchema = H5LaunchSchema.omit({ leaseId: true }).extend({
  preset: H5PresetSchema,
});
export type H5Context = z.infer<typeof H5ContextSchema>;
export const H5FrameEventSchema = z.discriminatedUnion("type", [
  z.strictObject({
    channel: z.literal("multi-game"),
    version: z.literal(1),
    scope: z.literal(""),
    type: z.literal("ready"),
  }),
  z.strictObject({
    channel: z.literal("multi-game"),
    version: z.literal(1),
    scope: z.literal(""),
    type: z.literal("fatal"),
    code: z.enum([
      "sdk-unavailable",
      "load-failed",
      "startup-timeout",
      "bridge-install-failed",
      "login-unavailable",
    ]),
  }),
]);
export type H5FrameEvent = z.infer<typeof H5FrameEventSchema>;
// The game shell in the reference client calls /api/h5/* directly. It stores
// expiresAt as epoch milliseconds and only accepts a { success, data } body.
export const H5RuntimeScriptSchema = z
  .string()
  .regex(/^[^/\\]+\.js$/i)
  .max(256);
export const H5RuntimeSessionSchema = z.strictObject({
  cookieName: z.string().regex(/^XYFB_H5_[A-Za-z0-9_-]{16,128}$/),
  expiresAt: z.int().positive(),
  heartbeatIntervalSeconds: z.int().min(15).max(600),
  serverId: z.string().max(128),
  scripts: z.array(H5RuntimeScriptSchema).max(64),
});
export type H5RuntimeSession = z.infer<typeof H5RuntimeSessionSchema>;
export const H5SessionBootstrapSchema = z.strictObject({
  type: z.literal("xyfb-h5-session-bootstrap"),
  session: H5RuntimeSessionSchema,
});
export type H5SessionBootstrap = z.infer<typeof H5SessionBootstrapSchema>;
export const H5RuntimeHeadersSchema = z.looseObject({
  "x-h5-cookie": z.string().regex(/^XYFB_H5_[A-Za-z0-9_-]{16,128}$/),
  "x-h5-device": z.string().regex(/^[A-Za-z0-9_-]{16,128}$/),
});
export const H5AuthContextSchema = z.strictObject({
  success: z.literal(true),
  data: z.strictObject({
    accountBase64: z
      .string()
      .min(1)
      .regex(
        /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/,
      ),
    filename: z
      .string()
      .regex(/^[^/\\]+\.bin$/i)
      .max(256),
    scripts: z.array(H5RuntimeScriptSchema).max(64),
    expiresAt: z.int().positive(),
  }),
});
export type H5AuthContext = z.infer<typeof H5AuthContextSchema>;
export const H5AuthHeartbeatSchema = z.strictObject({
  success: z.literal(true),
  data: z.strictObject({ expiresAt: z.int().positive() }),
});
export type H5AuthHeartbeat = z.infer<typeof H5AuthHeartbeatSchema>;
export const H5BinSchema = z
  .unknown()
  .refine(
    (value): value is Uint8Array =>
      value instanceof Uint8Array && value.byteLength > 4,
  )
  .meta({
    type: "string",
    format: "binary",
    description: "LX BIN 文件，按 application/octet-stream 读取",
  });
export const H5ClosedSchema = z.strictObject({ closed: z.literal(true) });
export const ReportModeSchema = z.enum([
  ...BattleReportSummarySchema.shape.mode.options,
  "peach",
  "camp",
  "tower",
]);
export const ReportQuerySchema = z.strictObject({
  roleId: z.uuid().optional(),
  mode: ReportModeSchema.optional(),
});
export const MatchReportSchema = BattleReportSummarySchema.extend({
  duel: DuelSummarySchema.optional(),
  mode: ReportModeSchema,
  opponentName: z.string().max(100).nullable(),
  opponentServer: z.string().max(64).nullable(),
  result: z.enum(["win", "loss"]).nullable(),
  rounds: z.int().positive().nullable(),
  powerSelf: z.string().max(40).nullable(),
  powerOpponent: z.string().max(40).nullable(),
  notes: z.string().max(240).optional(),
  direction: z.enum(["attack", "defense"]).optional(),
});
const kills = z.int().nonnegative();
const member = z.object({
  id: z.string().max(32).nullable(),
  name: z.string().max(100).nullable(),
  kills,
  deaths: kills.optional(),
  buildings: kills.optional(),
  revives: kills.optional(),
  streak: kills.optional(),
  pills: kills.optional(),
});
const clubSummary = z.object({
  id: z.string().max(32).nullable(),
  name: z.string().max(100).nullable(),
  memberCount: kills,
  alliance: AllianceHintSchema.optional(),
  pills: kills.optional(),
  kills,
  deaths: kills.optional(),
  buildings: kills.optional(),
  revives: kills.optional(),
});
const clubDetail = clubSummary.extend({
  members: z.array(member).max(500),
  announcement: ClubAnnouncementSchema.optional(),
});
const warSummary = z.object({
  id: z.uuid(),
  roleId: z.uuid(),
  kind: z.literal("standings"),
  mode: z.enum(["club_war", "peach"]),
  date: z.iso.date(),
  updatedAt: z.iso.datetime(),
  outcome: z.enum(["win", "loss"]).optional(),
  counterSource: z.literal("explicit").optional(),
  own: clubSummary,
  opponent: clubSummary.nullable(),
});
export const WarReportSchema = warSummary.extend({
  own: clubDetail,
  opponent: clubDetail.nullable(),
});
export const ReportSchema = z.union([MatchReportSchema, WarReportSchema]);
export type Report = z.infer<typeof ReportSchema>;
export const ReportListItemSchema = z.union([MatchReportSchema, warSummary]);
export const ReportsSchema = z.object({ items: z.array(ReportListItemSchema) });
export const OpponentHeroSchema = z.object({
  slot: z.int().min(1).max(5),
  heroId: z.int().positive(),
  name: z.string().max(100).optional(),
  level: kills.optional(),
  power: z.string().max(40).optional(),
});
const target = z.int().positive();
const count = z.int().min(1).max(100);
const heroId = z.int().min(101).max(599);
const distinct = <T>(items: T[]) => new Set(items).size === items.length;
export const ArenaAvoidSchema = z
  .strictObject({
    roleIds: z.array(target).min(1).max(100).refine(distinct).optional(),
    heroIds: z.array(heroId).min(1).max(50).refine(distinct).optional(),
    lineupTypes: z
      .array(z.string().trim().min(1).max(48))
      .min(1)
      .max(32)
      .refine(distinct)
      .optional(),
  })
  .refine((v) => v.roleIds || v.heroIds || v.lineupTypes);
export type ArenaAvoid = z.infer<typeof ArenaAvoidSchema>;
export const ResourceActionSchema = z.discriminatedUnion("actionId", [
  z.strictObject({
    actionId: z.literal("monthly.fill"),
    fish: z.int().min(0).max(320),
    arena: z.int().min(0).max(240),
    teamId: TeamIdSchema.optional(),
  }),
  z.strictObject({
    actionId: z.literal("chest"),
    itemId: z.int().min(2001).max(2005),
    count,
  }),
  z.strictObject({
    actionId: z.literal("fish"),
    type: z.literal([1, 2]),
    count,
  }),
  z.strictObject({ actionId: z.literal("recruit"), count }),
]);
export type ResourceAction = z.infer<typeof ResourceActionSchema>;
export const RoleActionSchema = z.discriminatedUnion("actionId", [
  z.strictObject({
    actionId: z.enum([
      "level",
      "push.start",
      "push.stop",
      "push.logs",
      "monthly",
      "friends",
      "rank",
      "club",
      "tower",
      "camp",
      "arena.records",
      "salt.live",
      "salt.map",
      "rank.greatRoute",
      "hangup.status",
      "hangup.extend",
      "hangup.claim",
      "consumption",
      "chest.points",
      "chest.claim",
      "recruit.week",
      "jar.status",
      "jar.reset",
      "tower.challenge",
      "boss.challenge",
      "apex",
    ]),
  }),
  z.strictObject({
    actionId: z.enum(["salt", "peach"]),
    includeAnnouncements: z.boolean().optional(),
    date: z.iso.date().optional(),
  }),
  z.strictObject({ actionId: z.enum(["opponent", "duel"]), targetId: target }),
  ...ResourceActionSchema.options,
  z.strictObject({ actionId: z.literal("dream.challenge"), heroId }),
  z.strictObject({
    actionId: z.literal("recruit.claim"),
    activityId: target,
    selectRewardsMap: z
      .record(z.string().regex(/^(?:0|[1-9]\d?)$/), z.int().positive().max(100))
      .refine((values) => Object.keys(values).length > 0),
  }),
  z.strictObject({
    actionId: z.literal("arena"),
    count,
    avoid: ArenaAvoidSchema.optional(),
  }),
]);
export type RoleAction = z.infer<typeof RoleActionSchema>;
export const MonthlySchema = z.object({
  fish: z.int().nonnegative(),
  arena: z.int().nonnegative(),
});
export const MonthlyPeriodSchema = z.strictObject({
  date: z.iso.date(),
  day: z.int().min(1).max(31),
  days: z.int().min(28).max(31),
  arenaOpen: z.boolean(),
});
export const MonthlyStopSchema = z.enum([
  "arena_closed",
  "period_changed",
  "progress_mismatch",
]);
export const PushStatusSchema = z.strictObject({
  running: z.boolean(),
  level: z.int().nonnegative().nullable(),
  run: TaskRunSummarySchema.nullable(),
  logs: z.array(TaskLogEntrySchema).max(100),
});
export const CAMP_DAILY_LIMIT = 10;
export const CAMP_ROUND_LIMIT = 3;
const campCount = z.int().min(0).max(CAMP_DAILY_LIMIT);
export const CampPreviewRequestSchema = z.strictObject({
  reserveCount: campCount.optional(),
});
export type CampPreviewRequest = z.infer<typeof CampPreviewRequestSchema>;
export const CampPreviewSchema = z.strictObject({
  roleId: z.uuid(),
  date: z.iso.date(),
  checkedAt: z.iso.datetime(),
  windowSource: z.literal("estimated"),
  status: z.enum([
    "ready",
    "outside_window",
    "stale",
    "incomplete",
    "exhausted",
    "reserved",
    "no_target",
  ]),
  reserveCount: campCount,
  used: z.int().nonnegative().nullable(),
  remaining: campCount.nullable(),
  plannedCount: z.int().min(0).max(CAMP_ROUND_LIMIT),
  targets: z
    .array(
      z.strictObject({
        nodeId: z.int().nonnegative(),
        targetId: z.int().positive(),
        reason: z.enum([
          "candidate",
          "defeated",
          "duplicate",
          "limit",
          "reserved",
          "exhausted",
        ]),
      }),
    )
    .max(100),
});
export type CampPreview = z.infer<typeof CampPreviewSchema>;
const nonnegative = z.int().nonnegative();
const clubId = z.string().regex(/^[1-9]\d{0,31}$/);
export const SaltMapSchema = z.strictObject({
  buildings: z
    .array(
      z.strictObject({
        id: z.string().regex(/^-?\d{1,4}_-?\d{1,4}$/),
        type: nonnegative,
        clubId: clubId.nullable(),
        point: nonnegative,
        hp: nonnegative.optional(),
        maxHp: nonnegative.optional(),
      }),
    )
    .max(5000),
  clubs: z
    .array(
      z.strictObject({
        id: clubId,
        name: z.string().trim().min(1).max(100),
        kills: nonnegative,
        participants: nonnegative,
        scoreParts: SaltScorePartsSchema.optional(),
        alliance: AllianceHintSchema.optional(),
        online: nonnegative,
        revives: nonnegative,
        score: nonnegative,
      }),
    )
    .max(500),
});
export const ActionResponseSchema = z.strictObject({
  batchId: z.uuid().optional(),
  saltMap: SaltMapSchema.nullable().optional(),
  hangup: z
    .strictObject({
      lastTime: nonnegative,
      hangUpTime: nonnegative,
      elapsed: nonnegative,
      remaining: nonnegative,
    })
    .optional(),
  jar: z
    .strictObject({ helperStopTime: nonnegative, remaining: nonnegative })
    .optional(),
  consumption: z
    .array(
      z.strictObject({
        activityId: z.string().regex(/^\d{1,16}$/),
        recruit: nonnegative.nullable(),
        chest: nonnegative.nullable(),
        catch: nonnegative.nullable(),
        jar: nonnegative.nullable(),
        gold: nonnegative,
      }),
    )
    .max(100)
    .optional(),
  boxPoint: nonnegative.optional(),
  recruitWeek: z
    .strictObject({
      activityId: target,
      rounds: nonnegative,
      num: nonnegative,
      maxRounds: target,
      maxNum: target,
      completedRounds: nonnegative,
      unclaimedRounds: nonnegative,
    })
    .nullable()
    .optional(),
  isWin: z.boolean().optional(),
  arenaStopped: z.literal("no_eligible_target").optional(),
  greatRoute: z
    .strictObject({
      date: z.string().regex(/^\d{6}$/),
      warType: z.int().min(18).max(25),
      items: z
        .array(
          z.strictObject({
            id: z.string().regex(/^[1-9]\d{0,31}$/),
            name: z.string().trim().min(1).max(100),
            rank: z.int().positive(),
            score: nonnegative,
            serverId: z.string().max(32).optional(),
          }),
        )
        .max(1000),
    })
    .optional(),
  standings: z
    .array(
      z.strictObject({
        name: z.string().trim().min(1).max(100),
        score: nonnegative,
        clubId: clubId.optional(),
        level: nonnegative.optional(),
        serverId: z.string().max(32).optional(),
      }),
    )
    .max(500)
    .optional(),
  apex: z
    .object({
      rounds: z
        .array(
          z.object({
            scheduleId: z.int().nonnegative(),
            picks: z.int().nonnegative(),
          }),
        )
        .max(128),
    })
    .optional(),
  actionId: z.string(),
  executedAt: z.iso.datetime(),
  level: z.int().nonnegative().optional(),
  tower: TowerProgressSchema.optional(),
  heroes: z.array(OpponentHeroSchema).max(5).optional(),
  opponentTarget: z
    .strictObject({
      roleId: z.uuid(),
      targetId: z.int().positive(),
      verified: z.boolean(),
    })
    .optional(),
  running: z.boolean().optional(),
  runId: z.uuid().optional(),
  logs: z.array(z.string()).max(100).optional(),
  progress: MonthlySchema.optional(),
  completed: MonthlySchema.optional(),
  period: MonthlyPeriodSchema.optional(),
  stoppedReason: MonthlyStopSchema.optional(),
  items: z
    .array(
      z.object({
        id: z.int().nonnegative(),
        name: z.string().max(100),
        power: z.string().max(40).optional(),
        server: z.string().max(64).optional(),
        rank: z.int().nonnegative().optional(),
        score: z.int().optional(),
      }),
    )
    .max(500)
    .optional(),
  count: z.int().nonnegative().optional(),
  reportId: z.uuid().optional(),
});

export const H5FeaturesSchema = z.strictObject({
  items: z
    .array(
      z.strictObject({
        id: H5FeatureIdSchema,
        name: z.string().min(1).max(64),
        category: z.string().min(1).max(32),
        published: z.boolean(),
        version: z.string().min(1).max(64).optional(),
      }),
    )
    .max(27),
});
const monthSelector = z.strictObject({
  roleId: z.uuid(),
  mode: warSummary.shape.mode,
  month: z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/),
});
export const MonthlyReportsQuerySchema = monthSelector.extend({
  includeCsv: z.enum(["true", "false"]).optional(),
});
export type MonthlyReportsQuery = z.infer<typeof MonthlyReportsQuerySchema>;
const monthlyCounts = z.strictObject({
  matches: kills.positive(),
  kills: kills.nullable(),
  deaths: kills.nullable(),
  buildings: kills.nullable(),
  revives: kills.nullable(),
  pills: kills.nullable(),
});
const identity = member.pick({ id: true, name: true });
export const MonthlyReportsSchema = monthSelector
  .extend({
    matchCount: kills.max(31),
    source: z.literal("synced"),
    asOf: z.iso.date(),
    scheduleVersion: z.string().max(40).nullable(),
    calendar: z.array(WarDateSchema).max(31),
    missingDates: z.array(z.iso.date()).max(31),
    legacyDates: z.array(z.iso.date()).max(31),
    clubTotals: z.array(monthlyCounts.extend(identity.shape)).max(62),
    memberRankings: z
      .array(
        monthlyCounts.extend({
          ...identity.shape,
          clubId: clubSummary.shape.id,
          streak: kills.nullable(),
        }),
      )
      .max(31000),
    alliances: z
      .array(
        monthlyCounts.extend({
          name: AllianceNameSchema,
          source: z.literal("announcement"),
          clubCount: kills.positive(),
        }),
      )
      .max(7),
    csv: z.string().nullable(),
  })
  .refine((r) => {
    const synced = r.calendar.filter((d) => d.status === "synced");
    const missing = r.calendar.filter((d) => d.status === "missing");
    return (
      synced.length === r.matchCount &&
      missing.length === r.missingDates.length &&
      missing.every((d, i) => d.date === r.missingDates[i]) &&
      r.legacyDates.every((date) => synced.some((d) => d.date === date)) &&
      r.calendar.every(
        (d, i) =>
          d.date.startsWith(r.month + "-") &&
          (!i || d.date > r.calendar[i - 1]!.date) &&
          (d.status === "synced"
            ? !!d.reportId && !!d.updatedAt
            : d.reportId === null &&
              d.updatedAt === null &&
              d.status === (d.date > r.asOf ? "upcoming" : "missing")),
      )
    );
  });
export type MonthlyReports = z.infer<typeof MonthlyReportsSchema>;
export const DailyClaimStateSchema = z.enum([
  "claimed",
  "claimable",
  "reached",
  "incomplete",
  "unknown",
]);
export type DailyClaimState = z.infer<typeof DailyClaimStateSchema>;
export const DailyStatusQuerySchema = z.strictObject({
  verifyRewards: z.enum(["true", "false"]).optional(),
  date: z.iso.date().optional(),
  refresh: z.enum(["true", "false"]).optional(),
});
export const DailyStatusSchema = z
  .strictObject({
    roleId: z.uuid(),
    sampledAt: z.iso.datetime().nullable(),
    configVersion: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,96}$/)
      .nullable(),
    date: z.iso.date(),
    items: z.array(
      z.strictObject({
        key: z.string().min(1).max(80),
        condition: z.int().positive(),
        progress: z.int().nonnegative().nullable(),
        target: z.int().positive(),
        rewardId: z.int().positive().nullable(),
        claimState: DailyClaimStateSchema,
        status: z.enum(["pending", "done", "failed", "skipped"]),
        updatedAt: z.iso.datetime(),
        detail: z.string().max(128).optional(),
      }),
    ),
  })
  .refine(({ date, sampledAt, configVersion, items }) => {
    if (!sampledAt) return items.length === 0 && configVersion === null;
    if (!onShanghaiDate(sampledAt, date) || !items.length || items.length > 10)
      return false;
    const rewards = items.flatMap((row) =>
      row.rewardId === null ? [] : [row.rewardId],
    );
    if (
      new Set(items.map((x) => x.key)).size !== items.length ||
      new Set(items.map((x) => x.condition)).size !== items.length ||
      new Set(rewards).size !== rewards.length ||
      (!configVersion && rewards.length)
    )
      return false;
    return items.every((row) => {
      if (!onShanghaiDate(row.updatedAt, date)) return false;
      const { claimState, progress, target, status, rewardId } = row;
      switch (claimState) {
        case "claimed":
          return status === "done" && progress === null;
        case "claimable":
          return (
            status === "done" &&
            rewardId !== null &&
            progress !== null &&
            progress >= target
          );
        case "reached":
          return (
            status === "done" &&
            rewardId === null &&
            progress !== null &&
            progress >= target
          );
        case "incomplete":
          return status !== "done" && progress !== null && progress < target;
        case "unknown":
          return status !== "done" && progress === null;
      }
    });
  });

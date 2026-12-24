import { z } from "zod";

const player = z.int().positive();
export const DuelSeriesSelectionSchema = z.discriminatedUnion("source", [
  z.strictObject({
    source: z.literal("player"),
    targetId: player,
    count: z.int().min(1).max(500),
  }),
  z.strictObject({
    source: z.literal("peach"),
    date: z.iso.date(),
    opponentClubId: z.string().regex(/^[1-9]\d{0,31}$/),
    reportId: z.uuid().optional(),
    targetIds: z
      .array(player)
      .min(1)
      .max(500)
      .refine((ids) => new Set(ids).size === ids.length),
  }),
]);
export const StartDuelSeriesSchema = z.strictObject({
  requestId: z.uuid(),
  selection: DuelSeriesSelectionSchema,
});
export type StartDuelSeries = z.infer<typeof StartDuelSeriesSchema>;
export const RoleRequestParamsSchema = z.strictObject({
  roleId: z.uuid(),
  requestId: z.uuid(),
});
export const DuelSeriesSchema = z
  .strictObject({
    roleId: z.uuid(),
    requestId: z.uuid(),
    selection: DuelSeriesSelectionSchema,
    status: z.enum([
      "running",
      "stopping",
      "stopped",
      "completed",
      "interrupted",
    ]),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    inFlight: player.nullable(),
    message: z.string().max(180).nullable(),
    rounds: z
      .array(
        z.strictObject({
          targetId: player,
          reportId: z.uuid(),
          outcome: z.enum(["win", "loss", "unknown"]),
          selfDefeated: z.int().min(0).max(5).nullish(),
          opponentDefeated: z.int().min(0).max(5).nullish(),
        }),
      )
      .max(500),
  })
  .refine((s) => {
    const sel = s.selection;
    const planned = sel.source === "player" ? sel.count : sel.targetIds.length;
    const target = (index: number) =>
      sel.source === "player" ? sel.targetId : sel.targetIds[index];
    return (
      s.rounds.length <= planned &&
      s.rounds.every((r, i) => r.targetId === target(i)) &&
      new Set(s.rounds.map((r) => r.reportId)).size === s.rounds.length &&
      (s.inFlight === null ||
        (s.rounds.length < planned &&
          s.inFlight === target(s.rounds.length))) &&
      (s.status !== "completed" ||
        (s.rounds.length === planned && s.inFlight === null)) &&
      (s.status !== "stopped" || s.inFlight === null)
    );
  });
export const DuelSeriesLookupSchema = z.strictObject({
  series: DuelSeriesSchema.nullable(),
});
export type DuelSeries = z.infer<typeof DuelSeriesSchema>;

export const FullLineupStageSchema = z.enum([
  "team",
  "research",
  "pearl_unload",
  "enchant_unload",
  "toy",
  "equipment",
  "growth",
  "battle",
  "quench",
  "enchant_restore",
  "trump",
  "artifact",
  "pearl_restore",
]);
export type FullLineupStage = z.infer<typeof FullLineupStageSchema>;
export const fullLineupStageLabels: Record<FullLineupStage, string> = {
  team: "卡槽切换",
  research: "俱乐部科技",
  pearl_unload: "鱼珠清空",
  enchant_unload: "赐福卸载",
  toy: "玩具切换",
  equipment: "装备归属",
  growth: "武将成长",
  battle: "站位恢复",
  quench: "洗练面恢复",
  enchant_restore: "赐福恢复",
  trump: "水晶面恢复",
  artifact: "鱼灵装卸",
  pearl_restore: "鱼珠技能恢复",
};
export const FullLineupPreviewSchema = z.strictObject({
  roleId: z.uuid(),
  lineupId: z.uuid(),
  updatedAt: z.iso.datetime(),
  previewHash: z.string().regex(/^[0-9a-f]{64}$/),
  stages: z
    .array(
      z.strictObject({
        stage: FullLineupStageSchema,
        targets: z.array(z.string().min(1).max(160)).max(256),
      }),
    )
    .max(13),
  notes: z.array(z.string().min(1).max(180)).max(12),
});
export const ConfirmFullLineupSchema = FullLineupPreviewSchema.pick({
  previewHash: true,
  updatedAt: true,
}).extend({ requestId: z.uuid() });
export const FullLineupReceiptSchema = z.strictObject({
  roleId: z.uuid(),
  lineupId: z.uuid(),
  requestId: z.uuid(),
  updatedAt: z.iso.datetime(),
  status: z.enum(["running", "applied", "interrupted", "rejected"]),
  stages: z
    .array(
      z.strictObject({
        stage: FullLineupStageSchema,
        status: z.enum(["waiting", "running", "verified"]),
        writes: z.int().nonnegative(),
      }),
    )
    .max(13),
  pending: z.string().max(160).nullable(),
  message: z.string().max(180).nullable(),
});
export type FullLineupPreview = z.infer<typeof FullLineupPreviewSchema>;
export type ConfirmFullLineup = z.infer<typeof ConfirmFullLineupSchema>;
export type FullLineupReceipt = z.infer<typeof FullLineupReceiptSchema>;

const gesture = z.strictObject({
  phase: z.enum(["start", "move", "end", "cancel"]),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  pointerId: z.int().min(0).max(2147483647),
  device: z.enum(["mouse", "touch", "pen"]),
});
export const H5CanvasGestureSchema = z.strictObject({
  type: z.literal("xyzw-h5-canvas-gesture"),
  gesture,
});
export const H5ReplayGestureSchema = z.strictObject({
  type: z.literal("xyzw-h5-replay-gesture"),
  gesture,
});
export const H5SyncModeSchema = z.strictObject({
  type: z.literal("xyzw-h5-sync-mode"),
  mode: z.enum(["off", "source", "target"]),
});
export type H5CanvasGesture = z.infer<typeof gesture>;

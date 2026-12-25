import { z } from "zod";

export const TeamIdSchema = z.int().min(1).max(6);

export const GameActionRequestSchema = z.object({
  roleId: z.string().min(1),
  actionId: z.string().min(1),
  params: z.record(z.string(), z.unknown()).optional(),
});

export type GameActionRequest = z.infer<typeof GameActionRequestSchema>;

export const GameActionResultSchema = z.object({
  actionId: z.string(),
  command: z.string(),
  ok: z.boolean(),
  summary: z.string(),
  executedAt: z.string().datetime(),
});

export type GameActionResult = z.infer<typeof GameActionResultSchema>;

export const BattleReportSummarySchema = z.object({
  id: z.string(),
  roleId: z.string(),
  mode: z.enum(["arena", "club_war", "apex", "duel"]),
  opponentName: z.string(),
  opponentServer: z.string(),
  result: z.enum(["win", "loss"]),
  rounds: z.number().int().positive(),
  powerSelf: z.string(),
  powerOpponent: z.string(),
  foughtAt: z.string().datetime(),
  notes: z.string().optional(),
});

export type BattleReportSummary = z.infer<typeof BattleReportSummarySchema>;

export const LineupHeroSlotSchema = z.object({
  slot: z.number().int().min(1).max(5),
  heroName: z.string().trim().min(1).max(32),
  roleTag: z.enum(["主C", "副C", "控制", "辅助", "前排"]),
  artifact: z.string().trim().max(32).optional(),
});

export type LineupHeroSlot = z.infer<typeof LineupHeroSlotSchema>;

export const LineupPresetSchema = z.object({
  id: z.string(),
  name: z.string().trim().min(1, "请输入阵容名称").max(48),
  scenario: z.enum(["推图", "爬塔", "盐场", "竞技场", "Boss"]),
  slots: z.array(LineupHeroSlotSchema).min(1).max(5),
  notes: z.string().max(240).optional(),
  updatedAt: z.string().datetime(),
});

export type LineupPreset = z.infer<typeof LineupPresetSchema>;

export const SaveLineupPresetRequestSchema = LineupPresetSchema.omit({
  id: true,
  updatedAt: true,
});

export type SaveLineupPresetRequest = z.infer<
  typeof SaveLineupPresetRequestSchema
>;

import { z } from "zod";
import { CAMP_DAILY_LIMIT, CampPreviewSchema } from "./gameplay.js";

const unique = (items: readonly unknown[]) =>
  new Set(items).size === items.length;
const difficulty = z.enum(["easy", "hard", "inferno"]);
const rank = z.enum(["commander", "general", "vanguard"]);
const lane = z.enum(["top", "middle", "bottom"]);
const heroGroup = z.array(z.int().positive()).min(1).max(5).refine(unique);
export const CampStrategySchema = z
  .strictObject({
    enabled: z.boolean(),
    difficulties: z.array(difficulty).min(1).max(3).refine(unique),
    ranks: z.array(rank).min(1).max(3).refine(unique),
    lanes: z.array(lane).min(1).max(3).refine(unique),
    reserveCount: z.int().min(0).max(CAMP_DAILY_LIMIT),
    targetLineups: z.array(heroGroup).max(16),
    order: z.enum([
      "node",
      "lowest_power",
      "highest_campfire",
      "closest_break",
    ]),
    petFallback: z.boolean(),
  })
  .refine((value) => !value.petFallback || value.enabled);
export type CampStrategy = z.infer<typeof CampStrategySchema>;
export function defaultCampStrategy(): CampStrategy {
  return {
    enabled: false,
    difficulties: [...difficulty.options],
    ranks: [...rank.options],
    lanes: [...lane.options],
    reserveCount: 0,
    targetLineups: [],
    order: "node",
    petFallback: false,
  };
}
export const CampStrategyRecordSchema = z.strictObject({
  roleId: z.uuid(),
  strategy: CampStrategySchema,
  updatedAt: z.iso.datetime(),
});
export type CampStrategyRecord = z.infer<typeof CampStrategyRecordSchema>;
export const UpdateCampStrategySchema = z.strictObject({
  strategy: CampStrategySchema,
  expectedUpdatedAt: z.iso.datetime(),
});
export type UpdateCampStrategy = z.infer<typeof UpdateCampStrategySchema>;
export const CampStrategyPreviewRequestSchema = z.strictObject({
  strategy: CampStrategySchema,
});
export type CampStrategyPreviewRequest = z.infer<
  typeof CampStrategyPreviewRequestSchema
>;
const baseTarget = CampPreviewSchema.shape.targets.element;
export const CampStrategyPreviewSchema = CampPreviewSchema.extend({
  strategy: CampStrategySchema,
  petFallbackEligible: z.boolean().optional(),
  targets: z
    .array(
      baseTarget.extend({
        reason: z.enum([
          ...baseTarget.shape.reason.options,
          "difficulty",
          "rank",
          "lane",
          "lineup",
          "unknown",
        ]),
        difficulty: difficulty.nullable(),
        rank: rank.nullable(),
        lane: lane.nullable(),
        wins: z.int().nonnegative().nullable(),
        teamPower: z
          .string()
          .regex(/^\d{1,42}$/)
          .nullable(),
        estimatedCampfire: z.int().nonnegative().nullable(),
      }),
    )
    .max(100),
});
export type CampStrategyPreview = z.infer<typeof CampStrategyPreviewSchema>;

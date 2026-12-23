import { z } from "zod";
import { AuthUserSchema, RegisterRequestSchema } from "./auth.js";
import { TaskLogEntrySchema } from "./workbench.js";
export const ReferralParamsSchema = z.object({
  code: RegisterRequestSchema.shape.username,
});
export const ReferralStatusSchema = z.object({ valid: z.boolean() });
export const ReferralSummarySchema = z.object({
  referralCode: z.string(),
  invitedCount: z.int().nonnegative(),
  items: z.array(
    z.object({
      registeredAt: z.iso.datetime(),
      converted: z.boolean(),
      convertedAt: z.iso.datetime().nullable(),
    }),
  ),
});
const profile = {
  displayName: z.string().trim().min(1).max(48),
  bio: z.string().trim().max(240),
};
export const ProfileSchema = AuthUserSchema.extend(profile);
export const UpdateProfileSchema = z
  .strictObject(profile)
  .partial()
  .refine((v) => Object.keys(v).length > 0);
export const SecurityEventsSchema = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      action: z.string(),
      status: z.int(),
      createdAt: z.iso.datetime(),
    }),
  ),
});
export const ContactParamsSchema = z.strictObject({
  slug: z.string().regex(/^[a-z0-9-]{1,48}$/),
});
export const ContactSchema = ContactParamsSchema.extend({
  label: z.string().trim().min(1).max(64),
  wechatId: z.string().trim().min(2).max(64),
  enabled: z.boolean(),
});
export const ContactsSchema = z.strictObject({
  items: z
    .array(ContactSchema)
    .max(100)
    .refine((a) => new Set(a.map((c) => c.slug)).size === a.length),
});
export const AdminTaskLogsSchema = z.object({
  items: z.array(
    TaskLogEntrySchema.extend({ roleId: z.uuid(), userId: z.uuid() }),
  ),
});
const metric = z.int().nonnegative();
export const IntegrationStatusSchema = z.strictObject({
  gameConfigured: z.boolean(),
  smtpConfigured: z.boolean(),
  authorizationConfigured: z.boolean(),
  importConfigured: z.boolean(),
});
export type IntegrationStatus = z.infer<typeof IntegrationStatusSchema>;
export const GameCapabilitiesSchema = z.strictObject({
  localQuizQuestions: metric,
  publishedH5Scripts: metric.max(27),
  saltMapConfigured: z.boolean(),
  assetRootConfigured: z.boolean(),
});
export type GameCapabilities = z.infer<typeof GameCapabilitiesSchema>;
export const AdminSystemStatusSchema = z.object({
  gameCapabilities: GameCapabilitiesSchema.optional(),
  database: z.object({ driver: z.literal("sqlite"), connections: metric }),
  integrations: IntegrationStatusSchema,
  gameConnections: z
    .strictObject({
      connecting: metric,
      connected: metric,
      pendingCommands: metric,
      perConnectionLimit: metric.positive(),
    })
    .nullable(),
  scheduler: z.object({
    enabled: z.boolean(),
    enabledPlans: metric,
    timers: metric,
    interactive: metric,
    jobs: metric,
    queued: metric,
    running: metric,
  }),
  websocketClients: metric,
  uptimeSeconds: metric,
  maintenance: z.boolean(),
});

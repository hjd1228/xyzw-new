import { z } from "zod";
import { USER_ROLES } from "@xyzw/shared";

export const AdminUserSummarySchema = z.object({
  id: z.string(),
  username: z.string(),
  email: z.string().email().nullable(),
  role: z.enum(USER_ROLES),
  status: z.enum(["active", "suspended"]),
  mfaEnabled: z.boolean(),
  roleCount: z.number().int().nonnegative(),
  lastLoginAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});

export type AdminUserSummary = z.infer<typeof AdminUserSummarySchema>;

export const UpdateAdminUserRequestSchema = z.object({
  role: z.enum(USER_ROLES).optional(),
  status: z.enum(["active", "suspended"]).optional(),
});

export type UpdateAdminUserRequest = z.infer<
  typeof UpdateAdminUserRequestSchema
>;

export const CodeBatchTypeSchema = z.enum(["invite", "activation"]);
export type CodeBatchType = z.infer<typeof CodeBatchTypeSchema>;

export const AccessCodeItemSchema = z.object({
  id: z.string(),
  code: z.string(),
  type: CodeBatchTypeSchema,
  planDays: z.number().int().nonnegative().optional(),
  status: z.enum(["unused", "used", "revoked"]),
  usedBy: z.string().nullable(),
  createdAt: z.string().datetime(),
  expiresAt: z.string().datetime().nullable(),
});

export type AccessCodeItem = z.infer<typeof AccessCodeItemSchema>;

export const GenerateAccessCodesRequestSchema = z.object({
  type: CodeBatchTypeSchema,
  count: z.number().int().min(1).max(100),
  planDays: z.number().int().min(1).max(3650).optional(),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});

export type GenerateAccessCodesRequest = z.infer<
  typeof GenerateAccessCodesRequestSchema
>;

export const FeedbackTicketSchema = z.object({
  id: z.string(),
  userId: z.string(),
  username: z.string(),
  category: z.enum(["bug", "feature", "account", "other"]),
  title: z.string().trim().min(2).max(100),
  content: z.string().trim().min(5).max(2000),
  status: z.enum(["open", "in_progress", "resolved"]),
  adminReply: z.string().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type FeedbackTicket = z.infer<typeof FeedbackTicketSchema>;

export const CreateFeedbackRequestSchema = z.object({
  category: z.enum(["bug", "feature", "account", "other"]),
  title: z.string().trim().min(2, "标题至少 2 个字").max(100),
  content: z.string().trim().min(5, "描述至少 5 个字").max(2000),
});

export type CreateFeedbackRequest = z.infer<typeof CreateFeedbackRequestSchema>;

export const ReplyFeedbackRequestSchema = z.object({
  status: z.enum(["open", "in_progress", "resolved"]),
  adminReply: z.string().trim().min(1, "请输入回复内容").max(1000),
});

export type ReplyFeedbackRequest = z.infer<typeof ReplyFeedbackRequestSchema>;

export const MaintenanceConfigSchema = z.object({
  enabled: z.boolean(),
  title: z.string().trim().min(1).max(80),
  message: z.string().trim().min(1).max(400),
  estimatedEndAt: z.string().nullable(),
  updatedAt: z.string().datetime(),
});

export type MaintenanceConfig = z.infer<typeof MaintenanceConfigSchema>;

export const UpdateMaintenanceRequestSchema = MaintenanceConfigSchema.omit({
  updatedAt: true,
}).extend({
  estimatedEndAt: z.iso.datetime({ offset: true }).nullable(),
});
export const AdminUserParamsSchema = z.object({ userId: z.uuid() });
export const AdminUserListSchema = z.object({
  items: z.array(AdminUserSummarySchema),
});
export const AccessCodeListSchema = z.object({
  items: z.array(AccessCodeItemSchema),
});
export const AccessCodeParamsSchema = z.object({ codeId: z.uuid() });
export const RedeemActivationRequestSchema = z.strictObject({
  code: z.string().trim().min(4).max(64),
});
export const RedeemActivationResponseSchema = z.object({
  activated: z.literal(true),
  expiresAt: z.iso.datetime(),
});
export const FeedbackListSchema = z.object({
  items: z.array(FeedbackTicketSchema),
});
export const FeedbackParamsSchema = z.object({ ticketId: z.uuid() });

export const ChangelogEntrySchema = z.object({
  pinned: z.boolean().optional(),
  updatedAt: z.iso.datetime().optional(),
  confirmationRequired: z.boolean().optional(),
  id: z.string(),
  version: z.string(),
  title: z.string(),
  summary: z.string(),
  highlights: z.array(z.string()),
  publishedAt: z.string().datetime(),
});

export type ChangelogEntry = z.infer<typeof ChangelogEntrySchema>;

export const BroadcastRequestSchema = z.strictObject({
  version: z.string().trim().min(1).max(40),
  title: z.string().trim().min(1).max(120),
  summary: z.string().trim().min(1).max(2000),
  highlights: z.array(z.string().trim().min(1).max(400)).max(32),
  announce: z.boolean().optional(),
  pinned: z.boolean().optional(),
  confirmationRequired: z.boolean().optional(),
});
export const ChangelogListSchema = z.object({
  items: z.array(ChangelogEntrySchema),
});
export const NotificationSchema = ChangelogEntrySchema.extend({
  confirmedAt: z.iso.datetime().nullable().optional(),
  readAt: z.iso.datetime().nullable(),
});
export const NotificationListSchema = z.object({
  items: z.array(NotificationSchema),
});
export const NotificationParamsSchema = z.object({ id: z.uuid() });

export const ManagedReleaseSchema = ChangelogEntrySchema.extend({
  id: z.uuid(),
  announce: z.boolean(),
  pinned: z.boolean(),
  updatedAt: z.iso.datetime(),
  confirmationRequired: z.boolean(),
  withdrawnAt: z.iso.datetime().nullable(),
  recipients: z.int().nonnegative(),
  readCount: z.int().nonnegative(),
  confirmedCount: z.int().nonnegative(),
});
export const ManagedReleaseListSchema = z.strictObject({
  items: z.array(ManagedReleaseSchema).max(100),
});
export const EditReleaseSchema = BroadcastRequestSchema.partial()
  .extend({
    expectedUpdatedAt: z.iso.datetime(),
  })
  .refine((v) => Object.keys(v).some((k) => k !== "expectedUpdatedAt"));
export const ReleaseVersionSchema = z.strictObject({
  expectedUpdatedAt: z.iso.datetime(),
});
export const NotificationConfirmationListSchema = z.strictObject({
  id: z.uuid(),
  updatedAt: z.iso.datetime(),
  items: z
    .array(
      z.strictObject({
        userId: z.uuid(),
        readAt: z.iso.datetime().nullable(),
        confirmedAt: z.iso.datetime().nullable(),
      }),
    )
    .max(100),
  nextCursor: z.uuid().nullable(),
});
export const ConfirmationQuerySchema = z.strictObject({
  cursor: z.uuid().optional(),
});

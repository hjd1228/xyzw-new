import { z } from "zod";

export const ErrorCodeSchema = z.enum([
  "VALIDATION_ERROR",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "CSRF_INVALID",
  "AUTH_INVALID_CREDENTIALS",
  "AUTH_MFA_REQUIRED",
  "AUTH_TOKEN_EXPIRED",
  "RESOURCE_NOT_FOUND",
  "CONFLICT",
  "RATE_LIMITED",
  "MAINTENANCE_MODE",
  "PROTOCOL_UNCONFIGURED",
  "PROTOCOL_ERROR",
  "INTERNAL_ERROR",
]);

export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ResponseMetaSchema = z.object({
  requestId: z.string(),
  timestamp: z.string().datetime(),
});

export const ApiErrorBodySchema = z.object({
  ok: z.literal(false),
  error: z.object({
    code: ErrorCodeSchema,
    message: z.string(),
    details: z.array(z.unknown()).optional(),
  }),
  meta: ResponseMetaSchema,
});

export type ApiErrorBody = z.infer<typeof ApiErrorBodySchema>;

export function createSuccessSchema<T extends z.ZodTypeAny>(dataSchema: T) {
  return z.object({
    ok: z.literal(true),
    data: dataSchema,
    meta: ResponseMetaSchema,
  });
}

export const PaginationMetaSchema = z.object({
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1).max(100),
  total: z.number().int().min(0),
  totalPages: z.number().int().min(0),
});

export type PaginationMeta = z.infer<typeof PaginationMetaSchema>;

export function createPaginatedSchema<T extends z.ZodTypeAny>(itemSchema: T) {
  return createSuccessSchema(
    z.object({
      items: z.array(itemSchema),
      pagination: PaginationMetaSchema,
    }),
  );
}

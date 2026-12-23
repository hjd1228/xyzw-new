import { z } from "zod";

export const ResourceKeySchema = z.enum([
  "diamond",
  "colored-jade",
  "recruit-token",
  "salty-fish-coin",
  "gold",
  "white-jade",
  "advance-stone",
  "iron",
  "nightmare-crystal",
  "pearl",
  "resurrection-pill",
  "spirit-shell",
  "red-jade",
  "blue-jade",
  "fish-pearl",
  "gold-fishing-rod",
  "normal-fishing-rod",
  "arena-ticket",
  "wooden-chest",
  "bronze-chest",
  "golden-chest",
  "platinum-chest",
  "diamond-chest",
]);

export const ResourceItemSchema = z.strictObject({
  key: ResourceKeySchema,
  value: z.int().nonnegative(),
  delta: z.int(),
});

export const ResourceSourcesSchema = z.strictObject({
  "salty-fish-coin": z.enum(["coin", "field", "name", "unknown", "conflict"]),
  "spirit-shell": z.enum(["item", "field", "name", "unknown", "conflict"]),
  "fish-pearl": z.enum(["item", "field", "name", "unknown", "conflict"]),
});
export type ResourceSources = z.infer<typeof ResourceSourcesSchema>;
export const ResourcesSchema = z.object({
  sources: ResourceSourcesSchema.optional(),
  sampleId: z.uuid().optional(),
  items: z
    .array(
      z.union([
        ResourceItemSchema,
        ResourceItemSchema.extend({ value: z.null(), delta: z.null() }),
      ]),
    )
    .length(23)
    .refine((items) => new Set(items.map((i) => i.key)).size === 23),
  sampledAt: z.iso.datetime(),
});
export const ResourcesRefreshRequestSchema = z.strictObject({});

export const LogPageQuerySchema = z.strictObject({
  page: z
    .string()
    .regex(/^[1-9]\d{0,5}$/)
    .optional(),
  pageSize: z
    .string()
    .regex(/^(?:[1-9]|[1-9]\d|100)$/)
    .optional(),
  date: z.iso.date().optional(),
});
export const LogPageSchema = z.strictObject({
  page: z.int().positive(),
  pageSize: z.int().min(1).max(100),
  total: z.int().nonnegative(),
  hasMore: z.boolean(),
});
export function onShanghaiDate(iso: string, date: string | null | undefined) {
  if (!date) return true;
  const ms = Date.parse(iso);
  return (
    Number.isFinite(ms) &&
    new Date(ms + 8 * 3600000).toISOString().slice(0, 10) === date
  );
}
export function matchesLogPage(
  p: z.infer<typeof LogPageSchema>,
  length: number,
) {
  const offset = (p.page - 1) * p.pageSize;
  return (
    length === Math.min(p.pageSize, Math.max(0, p.total - offset)) &&
    p.hasMore === offset + p.pageSize < p.total
  );
}
export const LogAnchorSchema = z.string().regex(/^\d{1,15}$/);
export const ResourceLogsQuerySchema = LogPageQuerySchema.extend({
  key: ResourceKeySchema.optional(),
  anchor: LogAnchorSchema.optional(),
});
export type ResourceLogsQuery = z.infer<typeof ResourceLogsQuerySchema>;
export const ResourceLogsSchema = z
  .object({
    roleId: z.uuid(),
    date: z.iso.date().nullable(),
    key: ResourceKeySchema.nullable(),
    anchor: z.int().nonnegative(),
    pagination: LogPageSchema,
    items: z
      .array(
        ResourceItemSchema.extend({
          id: z.int().positive(),
          sampleId: z.uuid().nullable(),
          createdAt: z.iso.datetime(),
        }),
      )
      .max(100),
  })
  .refine(
    ({ pagination, items, anchor, key, date }) =>
      matchesLogPage(pagination, items.length) &&
      items.every(
        (row, i) =>
          row.id <= anchor &&
          (i === 0 || items[i - 1]!.id > row.id) &&
          (!key || key === row.key) &&
          onShanghaiDate(row.createdAt, date),
      ),
  );

export type ResourceKey = z.infer<typeof ResourceKeySchema>;
export type ResourcesSnapshot = z.infer<typeof ResourcesSchema>;

import { z } from "zod";
import { CreateRoleRequestSchema } from "./workbench.js";
const { name, server } = CreateRoleRequestSchema.shape;
export const ImportUrlSchema = z.strictObject({
  url: z
    .string()
    .max(2048)
    .pipe(z.url({ protocol: /^https$/ }))
    .refine((raw) => {
      const u = new URL(raw);
      return (
        !u.username &&
        !u.password &&
        !u.hash &&
        !u.port &&
        !Array.from(u.searchParams.keys()).some((k) =>
          /token|credential|password|secret|authorization/i.test(k),
        )
      );
    }),
  name: name.optional(),
  server: server.optional(),
});
export const AuthorizedRoleSchema = z.strictObject({
  id: z.string().min(1).max(128),
  name,
  server,
  slot: z.int().min(0).max(2).optional(),
  power: z.number().nonnegative().nullable().optional(),
});
export const AuthorizedRolesSchema = z.object({
  items: z
    .array(AuthorizedRoleSchema)
    .max(100)
    .refine((items) => new Set(items.map((r) => r.id)).size === items.length),
});
export const ScanParamsSchema = z.strictObject({ scanId: z.uuid() });
const https = z.url({ protocol: /^https$/ });
export const ScanStartSchema = ScanParamsSchema.extend({
  qrUrl: https,
  expiresAt: z.iso.datetime(),
});
export const ScanStatusSchema = z.strictObject({
  status: z.enum(["pending", "approved", "expired"]),
});
export const WechatAvailabilitySchema = z.strictObject({
  configured: z.boolean(),
});
export const ScanImportSchema = z
  .strictObject({
    ids: z
      .array(AuthorizedRoleSchema.shape.id)
      .min(1)
      .max(100)
      .refine((ids) => new Set(ids).size === ids.length),
    template: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^(?:\{server\}|\{name\}|[^{}])+$/u)
      .default("{server}-{name}"),
  })
  .describe("导入已选角色。直连扫码会保存并关联已核验角色的 BIN。");
export const SwitchServerSchema = z.strictObject({
  id: AuthorizedRoleSchema.shape.id,
});

export const BinImportPreviewSchema = AuthorizedRolesSchema.extend({
  uploadToken: z.uuid(),
  expiresAt: z.iso.datetime(),
});
export const BinImportRequestSchema = ScanImportSchema.extend({
  uploadToken: z.uuid(),
});

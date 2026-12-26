import { z } from "zod";
import { USER_ROLES } from "@xyzw/shared";

export const UserRoleSchema = z.enum(USER_ROLES);

export const AuthUserSchema = z.object({
  id: z.string(),
  username: z.string(),
  email: z.string().email().nullable(),
  role: UserRoleSchema,
  mfaEnabled: z.boolean(),
  gameAccessEnabled: z.boolean(),
  vipUntil: z.iso.datetime().nullish(),
  createdAt: z.string().datetime(),
});

export type AuthUser = z.infer<typeof AuthUserSchema>;

export const MfaMethodSchema = z.enum(["totp", "recovery_code"]);
export type MfaMethod = z.infer<typeof MfaMethodSchema>;

export const TotpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, "请输入 6 位数字验证码");

export const RecoveryCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/i, "恢复码格式应为 XXXX-XXXX");

export const PasswordSchema = z
  .string()
  .min(8, "密码长度至少 8 位")
  .max(128, "密码长度不能超过 128 位")
  .regex(/[A-Za-z]/, "密码需包含字母")
  .regex(/\d/, "密码需包含数字");

export const LoginRequestSchema = z.object({
  identifier: z.string().trim().min(2, "请输入用户名或邮箱").max(128),
  password: z.string().min(8, "密码至少 8 位").max(128),
  totpCode: TotpCodeSchema.optional(),
});

export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const LoginResponseSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("authenticated"),
    user: AuthUserSchema,
  }),
  z.object({
    status: z.literal("mfa_required"),
    mfaChallengeToken: z.string().min(16),
    methods: z.array(MfaMethodSchema).min(1),
    expiresAt: z.string().datetime(),
  }),
]);

export type LoginResponse = z.infer<typeof LoginResponseSchema>;

export const MfaVerifyLoginRequestSchema = z.object({
  mfaChallengeToken: z.string().min(16),
  method: MfaMethodSchema,
  code: z.string().trim().min(6).max(32),
});

export type MfaVerifyLoginRequest = z.infer<typeof MfaVerifyLoginRequestSchema>;

export const RegisterRequestSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "用户名至少 3 个字符")
    .max(32, "用户名不能超过 32 个字符")
    .regex(/^[a-zA-Z0-9_-]+$/, "用户名仅支持字母、数字、下划线和短横线"),
  email: z.string().trim().email("请输入有效的邮箱地址"),
  password: PasswordSchema,
  inviteCode: z
    .string()
    .trim()
    .min(4, "邀请码长度需为 4–64 位")
    .max(64, "邀请码长度需为 4–64 位")
    .optional(),
  referralCode: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{3,32}$/)
    .optional(),
});

export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const RegisterResponseSchema = z.object({
  user: AuthUserSchema,
});

export type RegisterResponse = z.infer<typeof RegisterResponseSchema>;

export const PasswordResetRequestSchema = z.object({
  email: z.string().trim().email("请输入注册邮箱"),
});

export type PasswordResetRequest = z.infer<typeof PasswordResetRequestSchema>;

export const PasswordResetConfirmSchema = z.object({
  email: z.string().trim().email("请输入注册邮箱"),
  code: z.string().trim().min(6, "请输入验证码").max(16),
  newPassword: PasswordSchema,
});

export type PasswordResetConfirm = z.infer<typeof PasswordResetConfirmSchema>;

export const MfaSetupResponseSchema = z.object({
  secret: z.string().min(16),
  otpauthUrl: z.string().startsWith("otpauth://totp/"),
  issuer: z.string(),
  accountName: z.string(),
});

export type MfaSetupResponse = z.infer<typeof MfaSetupResponseSchema>;

export const MfaConfirmSetupRequestSchema = z.object({
  totpCode: TotpCodeSchema,
});

export type MfaConfirmSetupRequest = z.infer<
  typeof MfaConfirmSetupRequestSchema
>;

export const MfaConfirmSetupResponseSchema = z.object({
  enabled: z.literal(true),
  recoveryCodes: z.array(z.string()).min(6),
});

export type MfaConfirmSetupResponse = z.infer<
  typeof MfaConfirmSetupResponseSchema
>;

export const MfaDisableRequestSchema = z.object({
  password: z.string().min(8, "请输入当前密码").max(128),
  totpCode: TotpCodeSchema,
});

export type MfaDisableRequest = z.infer<typeof MfaDisableRequestSchema>;

export const MfaResetRequestSchema = z.object({
  identifier: z.string().trim().min(2, "请输入用户名或邮箱").max(128),
  password: z.string().min(8, "请输入账号密码").max(128),
  recoveryCode: RecoveryCodeSchema,
});

export type MfaResetRequest = z.infer<typeof MfaResetRequestSchema>;

export const CsrfTokenResponseSchema = z.object({
  csrfToken: z.string().min(16),
});

export type CsrfTokenResponse = z.infer<typeof CsrfTokenResponseSchema>;

export const MfaVerifyLoginResponseSchema = RegisterResponseSchema;
export const RefreshResponseSchema = RegisterResponseSchema;
export const LogoutResponseSchema = z.object({ loggedOut: z.literal(true) });
export const PasswordResetResponseSchema = z.object({ sent: z.literal(true) });
export const ResetConfirmResponseSchema = z.object({ reset: z.literal(true) });
export const MfaDisableResponseSchema = z.object({ enabled: z.literal(false) });
export const CsrfHeaderSchema = z.object({
  "x-csrf-token": z.string().min(16).max(128),
});

export const AccessPolicySchema = z.strictObject({
  inviteCodeRequired: z.boolean(),
  activationRequired: z.boolean(),
  updatedAt: z.iso.datetime(),
});
export type AccessPolicy = z.infer<typeof AccessPolicySchema>;

export const UpdateAccessPolicyRequestSchema = z
  .strictObject({
    inviteCodeRequired: z.boolean().optional(),
    activationRequired: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.inviteCodeRequired !== undefined || v.activationRequired !== undefined,
    "至少需要更新一个开关",
  );
export type UpdateAccessPolicyRequest = z.infer<
  typeof UpdateAccessPolicyRequestSchema
>;

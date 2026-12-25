import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import {
  ArrowLeft,
  ArrowRight,
  Loader2,
  Lock,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  LoginRequestSchema,
  RecoveryCodeSchema,
  TotpCodeSchema,
  type MfaMethod,
} from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { BrandMark } from "@/components/ui/BrandMark";
import { Input } from "@/components/ui/Input";
import { OtpInput } from "@/components/ui/OtpInput";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { ApiClientError } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { useAuthStore } from "@/stores/auth.store";
import {
  useLoginMutation,
  useVerifyMfaLoginMutation,
} from "@/features/auth/api";
import {
  MfaErrorFeedback,
  MfaSuccessCeremonyOverlay,
} from "@/features/auth/components/MfaVerifyCeremony";

const MFA_SUCCESS_DELAY_MS = 2000;
const MFA_PORTAL_EXIT_LEAD_MS = 280;
type MfaVerifyStatus = "idle" | "verifying" | "success" | "error";

const OBSIDIAN_INPUT_CLASS =
  "border-white/10 bg-black/45 text-white placeholder:text-slate-500 focus:border-sky-400/65 focus:bg-black/65 focus:ring-sky-400/20";

function resolveSafeNextPath(rawNext: string | null): string {
  if (!rawNext || !rawNext.startsWith("/") || rawNext.startsWith("//")) {
    return "/workspace/tokens";
  }
  return rawNext;
}

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const nextPath = resolveSafeNextPath(searchParams.get("next"));
  const pendingMfa = useAuthStore((state) => state.pendingMfa);
  const setPendingMfa = useAuthStore((state) => state.setPendingMfa);

  const loginMutation = useLoginMutation();
  const verifyMfaMutation = useVerifyMfaLoginMutation({
    deferSessionCommit: true,
  });

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [mfaMethod, setMfaMethod] = useState<MfaMethod>("totp");
  const [totpCode, setTotpCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [mfaStatus, setMfaStatus] = useState<MfaVerifyStatus>("idle");
  const [exitingToWorkspace, setExitingToWorkspace] = useState(false);
  const [errorAnimKey, setErrorAnimKey] = useState(0);
  const mfaSubmittingRef = useRef(false);
  const lastAutoSubmittedTotpRef = useRef<string | null>(null);
  const successTimerRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    lastAutoSubmittedTotpRef.current = null;
    setMfaStatus("idle");
    setExitingToWorkspace(false);
  }, [pendingMfa?.mfaChallengeToken, mfaMethod]);

  useEffect(() => {
    return () => {
      if (successTimerRef.current !== null) {
        window.clearTimeout(successTimerRef.current);
        successTimerRef.current = null;
      }
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, []);

  const handleCredentialsSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const parsed = LoginRequestSchema.safeParse({ identifier, password });
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? "请检查登录信息");
      return;
    }

    try {
      const result = await loginMutation.mutateAsync(parsed.data);
      if (result.status === "authenticated") {
        navigate(nextPath, { replace: true });
      }
    } catch (error) {
      if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage("无法连接认证服务，请确认后端已启动。");
      }
    }
  };

  const submitMfaVerification = async (method: MfaMethod, rawCode: string) => {
    if (!pendingMfa || mfaSubmittingRef.current || mfaStatus === "success") {
      return;
    }
    setErrorMessage(null);

    const code = method === "totp" ? rawCode : rawCode.toUpperCase();
    const validator = method === "totp" ? TotpCodeSchema : RecoveryCodeSchema;
    const parsed = validator.safeParse(code);
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? "验证码格式不正确");
      setMfaStatus("error");
      setErrorAnimKey((prev) => prev + 1);
      return;
    }

    mfaSubmittingRef.current = true;
    setMfaStatus("verifying");
    try {
      const result = await verifyMfaMutation.mutateAsync({
        mfaChallengeToken: pendingMfa.mfaChallengeToken,
        method,
        code: parsed.data,
      });
      setMfaStatus("success");
      exitTimerRef.current = window.setTimeout(() => {
        exitTimerRef.current = null;
        setExitingToWorkspace(true);
      }, MFA_SUCCESS_DELAY_MS - MFA_PORTAL_EXIT_LEAD_MS);
      successTimerRef.current = window.setTimeout(() => {
        successTimerRef.current = null;
        verifyMfaMutation.commitSession(result.user);
        navigate(nextPath, { replace: true });
      }, MFA_SUCCESS_DELAY_MS);
    } catch (error) {
      setMfaStatus("error");
      setErrorAnimKey((prev) => prev + 1);
      if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage("二次验证请求失败，请检查网络连接。");
      }
      mfaSubmittingRef.current = false;
    }
  };

  const handleTotpCodeChange = (nextValue: string) => {
    if (mfaStatus === "success") return;
    setTotpCode(nextValue);
    setErrorMessage(null);
    if (mfaStatus === "error") {
      setMfaStatus("idle");
    }
    if (nextValue.length < 6) {
      lastAutoSubmittedTotpRef.current = null;
      return;
    }
    if (
      /^\d{6}$/.test(nextValue) &&
      lastAutoSubmittedTotpRef.current !== nextValue
    ) {
      lastAutoSubmittedTotpRef.current = nextValue;
      void submitMfaVerification("totp", nextValue);
    }
  };

  const handleMfaSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const rawCode = mfaMethod === "totp" ? totpCode : recoveryCode;
    await submitMfaVerification(mfaMethod, rawCode);
  };

  if (pendingMfa) {
    return (
      <div
        className={cn(
          "w-full max-w-[440px]",
          exitingToWorkspace ? "xyzw-mfa-portal-exit" : "xyzw-hero-enter"
        )}
      >
        <div
          data-mfa-state={mfaStatus}
          className="xyzw-beam-frame xyzw-beam-orbit shadow-[0_32px_90px_-20px_rgba(0,0,0,0.88),0_0_70px_-24px_rgba(56,189,248,0.34)] transition-shadow duration-300"
        >
          <div className="relative overflow-hidden rounded-[21px] bg-[#080d16]/94 p-6 backdrop-blur-2xl sm:p-8">
            {mfaStatus === "error" && (
              <div
                key={`vignette-${errorAnimKey}`}
                aria-hidden="true"
                className="xyzw-mfa-crimson-vignette pointer-events-none absolute inset-0 rounded-[21px]"
                style={{
                  background:
                    "radial-gradient(340px circle at 50% 0%, rgba(244, 63, 94, 0.16), transparent 68%)",
                }}
              />
            )}

            <div
              className={cn(
                "relative transition-[opacity,transform] duration-250 ease-out",
                mfaStatus === "success" && "pointer-events-none scale-[0.975] opacity-15"
              )}
            >
              <div className="mb-6 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/12 px-3 py-1 font-mono text-[11px] font-medium text-emerald-300">
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>MFA CHALLENGE</span>
                  </div>
                  <button
                    type="button"
                    disabled={mfaStatus === "verifying" || mfaStatus === "success"}
                    onClick={() => {
                      if (successTimerRef.current !== null) {
                        window.clearTimeout(successTimerRef.current);
                        successTimerRef.current = null;
                      }
                      if (exitTimerRef.current !== null) {
                        window.clearTimeout(exitTimerRef.current);
                        exitTimerRef.current = null;
                      }
                      mfaSubmittingRef.current = false;
                      setMfaStatus("idle");
                      setExitingToWorkspace(false);
                      setPendingMfa(null);
                      setTotpCode("");
                      setRecoveryCode("");
                      setErrorMessage(null);
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[12px] text-slate-300 transition-colors hover:border-white/25 hover:text-white disabled:pointer-events-none disabled:opacity-45"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    切换账号
                  </button>
                </div>

                <div className="space-y-1">
                  <h1 className="text-[22px] font-bold tracking-[-0.025em] text-white">
                    二次身份验证
                  </h1>
                  <p className="text-[13px] leading-6 text-slate-400">
                    正在验证账号{" "}
                    <span className="font-mono font-medium text-sky-300">
                      {pendingMfa.identifier}
                    </span>
                    ，请输入身份验证器生成的动态码。
                  </p>
                </div>
              </div>

              <div className="mb-5 grid grid-cols-2 gap-1 rounded-full border border-white/10 bg-black/50 p-1">
                <button
                  type="button"
                  disabled={mfaStatus === "verifying" || mfaStatus === "success"}
                  onClick={() => {
                    setMfaMethod("totp");
                    setErrorMessage(null);
                    setMfaStatus("idle");
                  }}
                  className={cn(
                    "h-9 cursor-pointer rounded-full text-[12px] font-medium transition-[background-color,color] duration-150 disabled:pointer-events-none disabled:opacity-50",
                    mfaMethod === "totp"
                      ? "bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/35"
                      : "text-slate-400 hover:text-slate-200"
                  )}
                >
                  6 位动态码
                </button>
                <button
                  type="button"
                  disabled={mfaStatus === "verifying" || mfaStatus === "success"}
                  onClick={() => {
                    setMfaMethod("recovery_code");
                    setErrorMessage(null);
                    setMfaStatus("idle");
                  }}
                  className={cn(
                    "h-9 cursor-pointer rounded-full text-[12px] font-medium transition-[background-color,color] duration-150 disabled:pointer-events-none disabled:opacity-50",
                    mfaMethod === "recovery_code"
                      ? "bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/35"
                      : "text-slate-400 hover:text-slate-200"
                  )}
                >
                  一次性恢复码
                </button>
              </div>

              <form onSubmit={handleMfaSubmit} className="space-y-4">
                {mfaMethod === "totp" ? (
                  <div className="space-y-2">
                    <label className="block text-[12px] font-medium text-slate-200">
                      身份验证器 6 位数字
                    </label>
                    <div className={cn(mfaStatus === "error" && "xyzw-mfa-shake")}>
                      <OtpInput
                        value={totpCode}
                        onChange={handleTotpCodeChange}
                        disabled={
                          mfaStatus === "verifying" || mfaStatus === "success"
                        }
                        tone={
                          mfaStatus === "verifying"
                            ? "verifying"
                            : mfaStatus === "success"
                              ? "success"
                              : mfaStatus === "error"
                                ? "error"
                                : "default"
                        }
                        autoFocus
                        idPrefix="login-mfa"
                      />
                    </div>
                    <p className="text-[11px] text-slate-400">
                      输入完 6 位数字后将自动验证并登录。
                    </p>
                  </div>
                ) : (
                  <div
                    className={cn(
                      "space-y-1.5",
                      mfaStatus === "error" && "xyzw-mfa-shake"
                    )}
                  >
                    <label
                      htmlFor="login-recovery-code"
                      className="block text-[12px] font-medium text-slate-200"
                    >
                      8 位恢复码
                    </label>
                    <Input
                      id="login-recovery-code"
                      placeholder="例如 A4F9-K2M8"
                      className={cn(
                        OBSIDIAN_INPUT_CLASS,
                        "font-mono uppercase tracking-wider",
                        mfaStatus === "success" &&
                          "border-emerald-400/60 bg-emerald-500/10 text-emerald-200",
                        mfaStatus === "error" &&
                          "border-rose-400/65 bg-rose-500/10 text-rose-200"
                      )}
                      value={recoveryCode}
                      onChange={(e) => {
                        setRecoveryCode(e.target.value);
                        setErrorMessage(null);
                        if (mfaStatus === "error") setMfaStatus("idle");
                      }}
                      disabled={
                        mfaStatus === "verifying" || mfaStatus === "success"
                      }
                      required
                    />
                    <p className="text-[11px] text-slate-400">
                      每个恢复码仅可使用一次，使用后立即作废。
                    </p>
                  </div>
                )}

                {mfaStatus === "error" && errorMessage && (
                  <MfaErrorFeedback
                    message={errorMessage}
                    animKey={errorAnimKey}
                  />
                )}

                <button
                  type="submit"
                  disabled={
                    mfaStatus === "verifying" || mfaStatus === "success"
                  }
                  className="xyzw-cta-shimmer group inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-gradient-to-b from-sky-400 to-blue-600 px-6 text-[14px] font-semibold text-white shadow-[0_0_0_1px_rgba(125,211,252,0.4),0_14px_34px_-10px_rgba(47,140,255,0.75)] transition-[transform,filter,opacity] duration-150 ease-out hover:brightness-110 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-65"
                >
                  {mfaStatus === "verifying" && (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  <span>
                    {mfaStatus === "verifying"
                      ? "正在核验动态密钥..."
                      : "确认并进入工作台"}
                  </span>
                  {mfaStatus !== "verifying" && (
                    <ArrowRight
                      className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  )}
                </button>
              </form>

              <div className="mt-5 border-t border-white/[0.08] pt-4 text-center text-[12px] text-slate-400">
                验证器设备丢失？
                <Link
                  to="/mfa-reset"
                  className="ml-1.5 font-medium text-sky-300 no-underline transition-colors hover:text-sky-200 hover:underline"
                >
                  使用恢复码重置 MFA
                </Link>
              </div>
            </div>

            {mfaStatus === "success" && (
              <MfaSuccessCeremonyOverlay identifier={pendingMfa.identifier} />
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="xyzw-hero-enter w-full max-w-[440px]">
      <div className="xyzw-beam-frame xyzw-beam-orbit shadow-[0_32px_90px_-20px_rgba(0,0,0,0.88),0_0_70px_-24px_rgba(56,189,248,0.34)]">
        <div className="rounded-[21px] bg-[#080d16]/94 p-6 backdrop-blur-2xl sm:p-8">
          {/* Top Brand & Mode Switcher */}
          <div className="mb-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.05] px-3 py-1 font-mono text-[11px] text-sky-300">
                <Lock className="h-3 w-3" aria-hidden="true" />
                <span>ZERO-TRUST SIGN IN</span>
              </div>
              <BrandMark size="sm" className="ring-white/20" />
            </div>

            <div className="space-y-1.5">
              <h1 className="text-[24px] font-bold tracking-[-0.03em] text-white sm:text-[26px]">
                <span className="xyzw-gradient-text bg-gradient-to-r from-white via-sky-100 to-sky-300 bg-clip-text text-transparent">
                  登录 XYZW 控制台
                </span>
              </h1>
              <p className="text-[13px] leading-6 text-slate-400">
                会话采用 HttpOnly Cookie 与 CSRF 双重校验，开启 MFA
                的账号将在下一步核验动态码。
              </p>
            </div>

            {/* Clean Login / Register Switch Pill */}
            <div className="grid grid-cols-2 gap-1 rounded-full border border-white/[0.08] bg-black/50 p-1">
              <span
                aria-current="page"
                className="flex h-8 items-center justify-center rounded-full bg-sky-500/20 text-[12px] font-semibold text-sky-200 ring-1 ring-sky-400/35"
              >
                账号登录
              </span>
              <Link
                to="/register"
                className="flex h-8 items-center justify-center rounded-full text-[12px] font-medium text-slate-400 no-underline transition-colors hover:text-white"
              >
                注册新账号
              </Link>
            </div>
          </div>

          <form onSubmit={handleCredentialsSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="login-identifier"
                className="block text-[12px] font-medium text-slate-200"
              >
                用户名或邮箱
              </label>
              <Input
                id="login-identifier"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="next"
                placeholder="输入用户名或注册邮箱"
                className={OBSIDIAN_INPUT_CLASS}
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                disabled={loginMutation.isPending}
                required
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="login-password"
                  className="block text-[12px] font-medium text-slate-200"
                >
                  密码
                </label>
                <Link
                  to="/forgot-password"
                  className="text-[12px] text-sky-300 no-underline transition-colors hover:text-sky-200 hover:underline"
                >
                  忘记密码？
                </Link>
              </div>
              <PasswordInput
                id="login-password"
                autoComplete="current-password"
                enterKeyHint="go"
                placeholder="至少 8 位字符"
                className={OBSIDIAN_INPUT_CLASS}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={loginMutation.isPending}
                required
              />
            </div>

            {errorMessage && <Alert tone="danger">{errorMessage}</Alert>}

            <button
              type="submit"
              disabled={loginMutation.isPending}
              className="xyzw-cta-shimmer group inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-gradient-to-b from-sky-400 to-blue-600 px-6 text-[14px] font-semibold text-white shadow-[0_0_0_1px_rgba(125,211,252,0.4),0_14px_34px_-10px_rgba(47,140,255,0.75)] transition-[transform,filter,opacity] duration-150 ease-out hover:brightness-110 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-55"
            >
              <span>{loginMutation.isPending ? "验证凭据..." : "登录工作台"}</span>
              <ArrowRight
                className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </button>
          </form>

          <div className="mt-5 flex items-center justify-between border-t border-white/[0.08] pt-4 text-[12px] text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
              <span>还没有账号？</span>
            </span>
            <Link
              to="/register"
              className="font-medium text-sky-300 no-underline transition-colors hover:text-sky-200 hover:underline"
            >
              立即创建账号 →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

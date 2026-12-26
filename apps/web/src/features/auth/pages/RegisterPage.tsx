import { useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ArrowRight, Check, Circle, ShieldCheck, UserPlus } from "lucide-react";
import { RegisterRequestSchema } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { BrandMark } from "@/components/ui/BrandMark";
import { Input } from "@/components/ui/Input";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { ApiClientError } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { useRegisterMutation } from "@/features/auth/api";
import { useSystemAccessPolicyQuery } from "@/features/admin/api";

const OBSIDIAN_INPUT_CLASS =
  "border-white/10 bg-black/45 text-white placeholder:text-slate-500 focus:border-sky-400/65 focus:bg-black/65 focus:ring-sky-400/20";

export function RegisterPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const registerMutation = useRegisterMutation();
  const policyQuery = useSystemAccessPolicyQuery();
  const inviteCodeRequired = policyQuery.data?.inviteCodeRequired ?? true;

  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [inviteCode, setInviteCode] = useState(
    () => searchParams.get("invite") ?? ""
  );
  const [referralCode, setReferralCode] = useState(
    () => searchParams.get("ref") ?? ""
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const passwordRules = useMemo(
    () => [
      { label: "长度至少 8 位", met: password.length >= 8 },
      { label: "包含英文字母", met: /[A-Za-z]/.test(password) },
      { label: "包含数字", met: /\d/.test(password) },
    ],
    [password]
  );

  const metCount = passwordRules.filter((rule) => rule.met).length;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (password !== confirmPassword) {
      setErrorMessage("两次输入的密码不一致");
      return;
    }

    const trimmedInviteCode = inviteCode.trim();
    if (inviteCodeRequired && !trimmedInviteCode) {
      setErrorMessage("请输入邀请码");
      return;
    }
    if (
      trimmedInviteCode &&
      (trimmedInviteCode.length < 4 || trimmedInviteCode.length > 64)
    ) {
      setErrorMessage("邀请码长度需为 4–64 位");
      return;
    }

    const parsed = RegisterRequestSchema.safeParse({
      username,
      email,
      password,
      inviteCode: trimmedInviteCode || undefined,
      referralCode: referralCode.trim() || undefined,
    });

    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? "请检查注册表单");
      return;
    }

    try {
      await registerMutation.mutateAsync(parsed.data);
      navigate("/workspace/tokens", { replace: true });
    } catch (error) {
      if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage("无法连接注册服务，请确认后端已启动。");
      }
    }
  };

  return (
    <div className="xyzw-hero-enter w-full max-w-[470px]">
      <div className="xyzw-beam-frame xyzw-beam-orbit shadow-[0_32px_90px_-20px_rgba(0,0,0,0.88),0_0_70px_-24px_rgba(56,189,248,0.34)]">
        <div className="rounded-[21px] bg-[#080d16]/94 p-6 backdrop-blur-2xl sm:p-8">
          {/* Top Brand & Mode Switcher */}
          <div className="mb-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.05] px-3 py-1 font-mono text-[11px] text-emerald-300">
                <UserPlus className="h-3 w-3" aria-hidden="true" />
                <span>CREATE WORKBENCH ACCOUNT</span>
              </div>
              <BrandMark size="sm" className="ring-white/20" />
            </div>

            <div className="space-y-1.5">
              <h1 className="text-[24px] font-bold tracking-[-0.03em] text-white sm:text-[26px]">
                <span className="xyzw-gradient-text bg-gradient-to-r from-white via-cyan-100 to-amber-200 bg-clip-text text-transparent">
                  创建 XYZW 账号
                </span>
              </h1>
              <p className="text-[13px] leading-6 text-slate-400">
                注册后可在「个人与安全」中绑定 TOTP 二次验证，保护角色 Token
                与自动化调度权限。
              </p>
            </div>

            {/* Clean Login / Register Switch Pill */}
            <div className="grid grid-cols-2 gap-1 rounded-full border border-white/[0.08] bg-black/50 p-1">
              <Link
                to="/login"
                className="flex h-8 items-center justify-center rounded-full text-[12px] font-medium text-slate-400 no-underline transition-colors hover:text-white"
              >
                账号登录
              </Link>
              <span
                aria-current="page"
                className="flex h-8 items-center justify-center rounded-full bg-sky-500/20 text-[12px] font-semibold text-sky-200 ring-1 ring-sky-400/35"
              >
                注册新账号
              </span>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="reg-username"
                  className="block text-[12px] font-medium text-slate-200"
                >
                  用户名
                </label>
                <Input
                  id="reg-username"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="next"
                  placeholder="3–32 位字母数字"
                  className={OBSIDIAN_INPUT_CLASS}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={registerMutation.isPending}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="reg-email"
                  className="block text-[12px] font-medium text-slate-200"
                >
                  邮箱地址
                </label>
                <Input
                  id="reg-email"
                  type="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="next"
                  placeholder="name@example.com"
                  className={OBSIDIAN_INPUT_CLASS}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={registerMutation.isPending}
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="reg-password"
                className="block text-[12px] font-medium text-slate-200"
              >
                设置密码
              </label>
              <PasswordInput
                id="reg-password"
                autoComplete="new-password"
                placeholder="至少 8 位，需含字母与数字"
                className={OBSIDIAN_INPUT_CLASS}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={registerMutation.isPending}
                required
              />

              {/* Animated 3-segment strength bar */}
              <div className="grid grid-cols-3 gap-1.5 pt-1" aria-hidden="true">
                {[1, 2, 3].map((level) => {
                  const active = metCount >= level;
                  const barColor =
                    metCount === 3
                      ? "bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.65)]"
                      : metCount === 2
                        ? "bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.55)]"
                        : "bg-amber-400";
                  return (
                    <span
                      key={level}
                      className={cn(
                        "h-1 rounded-full transition-[background-color,box-shadow] duration-200",
                        active ? barColor : "bg-white/10"
                      )}
                    />
                  );
                })}
              </div>

              <ul className="grid grid-cols-3 gap-1.5 pt-1 text-[11px]">
                {passwordRules.map((rule) => (
                  <li
                    key={rule.label}
                    className={cn(
                      "flex items-center gap-1 transition-colors duration-150",
                      rule.met ? "text-emerald-300" : "text-slate-500"
                    )}
                  >
                    {rule.met ? (
                      <Check
                        className="h-3 w-3 shrink-0 text-emerald-400"
                        aria-hidden="true"
                      />
                    ) : (
                      <Circle
                        className="h-2.5 w-2.5 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span className="truncate">{rule.label}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="reg-confirm-password"
                className="block text-[12px] font-medium text-slate-200"
              >
                确认密码
              </label>
              <PasswordInput
                id="reg-confirm-password"
                autoComplete="new-password"
                placeholder="再次输入密码"
                className={OBSIDIAN_INPUT_CLASS}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={registerMutation.isPending}
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="reg-invite"
                  className="block text-[12px] font-medium text-slate-200"
                >
                  {inviteCodeRequired ? "邀请码" : "邀请码（可选）"}
                  {inviteCodeRequired && (
                    <span className="ml-1 text-rose-400" aria-hidden="true">
                      *
                    </span>
                  )}
                </label>
                <Input
                  id="reg-invite"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="next"
                  minLength={inviteCodeRequired ? 4 : undefined}
                  maxLength={64}
                  placeholder={
                    inviteCodeRequired
                      ? "请输入邀请码"
                      : "已关闭校验，可留空"
                  }
                  className={cn(OBSIDIAN_INPUT_CLASS, "font-mono")}
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  disabled={registerMutation.isPending}
                  required={inviteCodeRequired}
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="reg-referral"
                  className="block text-[12px] font-medium text-slate-400"
                >
                  推广码（可选）
                </label>
                <Input
                  id="reg-referral"
                  placeholder="链接自动带入"
                  className={cn(OBSIDIAN_INPUT_CLASS, "font-mono")}
                  value={referralCode}
                  onChange={(e) => setReferralCode(e.target.value)}
                  disabled={registerMutation.isPending}
                />
              </div>
            </div>

            {errorMessage && <Alert tone="danger">{errorMessage}</Alert>}

            <button
              type="submit"
              disabled={registerMutation.isPending}
              className="xyzw-cta-shimmer group inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-gradient-to-b from-sky-400 to-blue-600 px-6 text-[14px] font-semibold text-white shadow-[0_0_0_1px_rgba(125,211,252,0.4),0_14px_34px_-10px_rgba(47,140,255,0.75)] transition-[transform,filter,opacity] duration-150 ease-out hover:brightness-110 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-55"
            >
              <span>{registerMutation.isPending ? "创建账号中..." : "完成注册"}</span>
              <ArrowRight
                className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </button>
          </form>

          <div className="mt-5 flex items-center justify-between border-t border-white/[0.08] pt-4 text-[12px] text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck
                className="h-3.5 w-3.5 text-emerald-400"
                aria-hidden="true"
              />
              <span>已有账号？</span>
            </span>
            <Link
              to="/login"
              className="font-medium text-sky-300 no-underline transition-colors hover:text-sky-200 hover:underline"
            >
              返回登录 →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

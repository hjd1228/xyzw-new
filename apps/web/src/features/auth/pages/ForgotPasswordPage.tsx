import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { KeyRound } from "lucide-react";
import {
  PasswordResetConfirmSchema,
  PasswordResetRequestSchema,
} from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Panel } from "@/components/ui/Panel";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { ApiClientError } from "@/lib/api-client";
import {
  usePasswordResetConfirmMutation,
  usePasswordResetRequestMutation,
} from "@/features/auth/api";

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const requestMutation = usePasswordResetRequestMutation();
  const confirmMutation = usePasswordResetConfirmMutation();

  const [step, setStep] = useState<"request" | "confirm">("request");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const handleRequestCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const parsed = PasswordResetRequestSchema.safeParse({ email });
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? "请输入有效邮箱");
      return;
    }

    try {
      await requestMutation.mutateAsync(parsed.data);
      setStep("confirm");
      setCooldown(60);
      setSuccessMessage("如果该邮箱已注册，重置验证码已发送，请查收邮件。");
    } catch (error) {
      if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage("发送失败，请确认后端认证服务已启动。");
      }
    }
  };

  const handleConfirmReset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (newPassword !== confirmPassword) {
      setErrorMessage("两次输入的新密码不一致");
      return;
    }

    const parsed = PasswordResetConfirmSchema.safeParse({
      email,
      code,
      newPassword,
    });
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? "请检查输入信息");
      return;
    }

    try {
      await confirmMutation.mutateAsync(parsed.data);
      navigate("/login", { replace: true });
    } catch (error) {
      if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage("重置密码失败，请稍后重试。");
      }
    }
  };

  return (
    <Panel className="w-full max-w-[420px] p-6">
      <div className="mb-6 space-y-1.5">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]">
          <KeyRound className="h-4 w-4 text-[var(--accent-primary)]" />
          <span>重置账号密码</span>
        </div>
        <p className="text-xs text-[var(--ink-secondary)]">
          {step === "request"
            ? "输入注册邮箱，系统将发送一次性密码重置验证码。"
            : "输入邮件中的验证码并设置新密码，成功后所有旧会话将自动失效。"}
        </p>
      </div>

      {step === "request" ? (
        <form onSubmit={handleRequestCode} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="reset-email"
              className="block text-xs font-medium text-[var(--ink-primary)]"
            >
              注册邮箱
            </label>
            <Input
              id="reset-email"
              type="email"
              autoComplete="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={requestMutation.isPending}
              required
            />
          </div>

          {errorMessage && <Alert tone="danger">{errorMessage}</Alert>}

          <Button
            type="submit"
            className="w-full"
            disabled={requestMutation.isPending}
          >
            {requestMutation.isPending ? "发送中..." : "发送重置验证码"}
          </Button>
        </form>
      ) : (
        <form onSubmit={handleConfirmReset} className="space-y-4">
          {successMessage && <Alert tone="ok">{successMessage}</Alert>}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="reset-code"
                className="block text-xs font-medium text-[var(--ink-primary)]"
              >
                邮箱验证码
              </label>
              <button
                type="button"
                disabled={cooldown > 0 || requestMutation.isPending}
                onClick={() => {
                  setErrorMessage(null);
                  requestMutation.mutate(
                    { email },
                    { onSuccess: () => setCooldown(60) }
                  );
                }}
                className="text-xs text-[var(--accent-primary)] disabled:text-[var(--ink-muted)] hover:underline cursor-pointer disabled:cursor-not-allowed"
              >
                {cooldown > 0 ? `${cooldown}s 后重发` : "重新发送"}
              </button>
            </div>
            <Input
              id="reset-code"
              className="font-mono tracking-widest"
              placeholder="输入邮件验证码"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              disabled={confirmMutation.isPending}
              required
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="reset-new-password"
              className="block text-xs font-medium text-[var(--ink-primary)]"
            >
              新密码
            </label>
            <PasswordInput
              id="reset-new-password"
              autoComplete="new-password"
              placeholder="至少 8 位，需含字母与数字"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              disabled={confirmMutation.isPending}
              required
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="reset-confirm-password"
              className="block text-xs font-medium text-[var(--ink-primary)]"
            >
              确认新密码
            </label>
            <PasswordInput
              id="reset-confirm-password"
              autoComplete="new-password"
              placeholder="再次输入新密码"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={confirmMutation.isPending}
              required
            />
          </div>

          {errorMessage && <Alert tone="danger">{errorMessage}</Alert>}

          <Button
            type="submit"
            className="w-full"
            disabled={confirmMutation.isPending}
          >
            {confirmMutation.isPending ? "重置中..." : "确认重置密码"}
          </Button>
        </form>
      )}

      <div className="mt-5 border-t border-[var(--border-subtle)] pt-4 text-center text-xs text-[var(--ink-secondary)]">
        <Link
          to="/login"
          className="font-medium text-[var(--accent-primary)] hover:underline"
        >
          返回登录页
        </Link>
      </div>
    </Panel>
  );
}

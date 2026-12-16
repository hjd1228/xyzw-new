import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { ShieldAlert } from "lucide-react";
import { MfaResetRequestSchema } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Panel } from "@/components/ui/Panel";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { ApiClientError } from "@/lib/api-client";
import { useMfaResetMutation } from "@/features/auth/api";

export function MfaResetPage() {
  const navigate = useNavigate();
  const resetMutation = useMfaResetMutation();

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const parsed = MfaResetRequestSchema.safeParse({
      identifier,
      password,
      recoveryCode: recoveryCode.toUpperCase(),
    });
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? "请检查重置信息");
      return;
    }

    try {
      await resetMutation.mutateAsync(parsed.data);
      setDone(true);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage("无法完成 MFA 重置，请确认后端服务已启动。");
      }
    }
  };

  return (
    <Panel className="w-full max-w-[420px] p-6">
      <div className="mb-5 space-y-1.5">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]">
          <ShieldAlert className="h-4 w-4 text-[var(--status-warn)]" />
          <span>自助重置二次验证（MFA）</span>
        </div>
        <p className="text-xs text-[var(--ink-secondary)]">
          更换手机或丢失验证器时，可凭账号密码和启用 MFA 时保存的一次性恢复码解除绑定。
        </p>
      </div>

      {done ? (
        <div className="space-y-4">
          <Alert tone="ok" title="二次验证已解除">
            您的账号已重置 MFA，请立即重新登录并在「个人与安全」中绑定新设备。
          </Alert>
          <Button className="w-full" onClick={() => navigate("/login")}>
            前往登录
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="mfa-reset-id"
              className="block text-xs font-medium text-[var(--ink-primary)]"
            >
              用户名或邮箱
            </label>
            <Input
              id="mfa-reset-id"
              placeholder="输入用户名或注册邮箱"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              disabled={resetMutation.isPending}
              required
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="mfa-reset-pw"
              className="block text-xs font-medium text-[var(--ink-primary)]"
            >
              账号密码
            </label>
            <PasswordInput
              id="mfa-reset-pw"
              autoComplete="current-password"
              placeholder="输入当前账号密码"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={resetMutation.isPending}
              required
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="mfa-reset-code"
              className="block text-xs font-medium text-[var(--ink-primary)]"
            >
              8 位一次性恢复码
            </label>
            <Input
              id="mfa-reset-code"
              placeholder="例如 A4F9-K2M8"
              className="font-mono uppercase tracking-wider"
              value={recoveryCode}
              onChange={(e) => setRecoveryCode(e.target.value)}
              disabled={resetMutation.isPending}
              required
            />
          </div>

          {errorMessage && <Alert tone="danger">{errorMessage}</Alert>}

          <Button
            type="submit"
            className="w-full"
            disabled={resetMutation.isPending}
          >
            {resetMutation.isPending ? "核验并重置..." : "验证并解除 MFA 绑定"}
          </Button>
        </form>
      )}

      <div className="mt-5 border-t border-[var(--border-subtle)] pt-4 text-center text-xs text-[var(--ink-secondary)]">
        <Link
          to="/login"
          className="font-medium text-[var(--accent-primary)] hover:underline"
        >
          返回登录
        </Link>
      </div>
    </Panel>
  );
}

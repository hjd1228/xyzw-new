import { useState, type FormEvent } from "react";
import { Check, Copy, Download, Shield, ShieldCheck } from "lucide-react";
import {
  MfaDisableRequestSchema,
  TotpCodeSchema,
  type MfaSetupResponse,
} from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { OtpInput } from "@/components/ui/OtpInput";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { QrCodeSvg } from "@/components/ui/QrCodeSvg";
import { ApiClientError } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth.store";
import {
  useMfaConfirmSetupMutation,
  useMfaDisableMutation,
  useMfaSetupMutation,
} from "@/features/auth/api";

type MfaPanelStep = "idle" | "setup" | "recovery" | "disable";

export function MfaSettingsPanel() {
  const user = useAuthStore((state) => state.user);
  const setupMutation = useMfaSetupMutation();
  const confirmMutation = useMfaConfirmSetupMutation();
  const disableMutation = useMfaDisableMutation();

  const [step, setStep] = useState<MfaPanelStep>("idle");
  const [setupData, setSetupData] = useState<MfaSetupResponse | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);

  const [totpCode, setTotpCode] = useState("");
  const [disablePassword, setDisablePassword] = useState("");
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);
  const [savedConfirmed, setSavedConfirmed] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mfaEnabled = user?.mfaEnabled ?? false;

  const startSetup = async () => {
    setErrorMessage(null);
    try {
      const data = await setupMutation.mutateAsync();
      setSetupData(data);
      setTotpCode("");
      setStep("setup");
    } catch (error) {
      if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage("无法初始化 MFA 绑定，请确认后端已启动且已登录。");
      }
    }
  };

  const handleConfirmSetup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const parsed = TotpCodeSchema.safeParse(totpCode);
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? "请输入 6 位数字验证码");
      return;
    }

    try {
      const result = await confirmMutation.mutateAsync({
        totpCode: parsed.data,
      });
      setRecoveryCodes(result.recoveryCodes);
      setSavedConfirmed(false);
      setStep("recovery");
    } catch (error) {
      if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage("核验失败，请确认设备时间准确后重试。");
      }
    }
  };

  const handleDisable = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const parsed = MfaDisableRequestSchema.safeParse({
      password: disablePassword,
      totpCode,
    });
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? "请检查密码与验证码");
      return;
    }

    try {
      await disableMutation.mutateAsync(parsed.data);
      setDisablePassword("");
      setTotpCode("");
      setStep("idle");
    } catch (error) {
      if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage("关闭 MFA 失败，请稍后重试。");
      }
    }
  };

  const copyText = async (text: string, kind: "secret" | "codes") => {
    await navigator.clipboard.writeText(text);
    if (kind === "secret") {
      setCopiedSecret(true);
      window.setTimeout(() => setCopiedSecret(false), 2000);
    } else {
      setCopiedCodes(true);
      window.setTimeout(() => setCopiedCodes(false), 2000);
    }
  };

  const downloadRecoveryCodes = () => {
    const content = [
      "XYZW 控制台 — MFA 一次性恢复码（请离线妥善保管）",
      `导出时间: ${new Date().toISOString()}`,
      "",
      ...recoveryCodes,
      "",
    ].join("\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "xyzw-mfa-recovery-codes.txt";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="px-4 py-4 space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-sm font-medium text-[var(--ink-primary)]">
            {mfaEnabled ? (
              <ShieldCheck className="h-4 w-4 text-[var(--status-ok)]" />
            ) : (
              <Shield className="h-4 w-4 text-[var(--accent-primary)]" />
            )}
            <span>TOTP 二次验证（MFA）</span>
            <Badge tone={mfaEnabled ? "ok" : "neutral"}>
              {mfaEnabled ? "已开启" : "未开启"}
            </Badge>
          </div>
          <p className="text-xs text-[var(--ink-secondary)]">
            支持 1Password、Google Authenticator、Apple 密码等标准 TOTP 验证器，二维码全程在浏览器本地生成。
          </p>
        </div>

        {step === "idle" && (
          <div className="flex flex-wrap items-center gap-2">
            {!mfaEnabled ? (
              <Button
                size="sm"
                onClick={startSetup}
                disabled={setupMutation.isPending}
              >
                {setupMutation.isPending ? "准备中..." : "启用二次验证"}
              </Button>
            ) : (
              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  setErrorMessage(null);
                  setTotpCode("");
                  setDisablePassword("");
                  setStep("disable");
                }}
              >
                关闭二次验证
              </Button>
            )}
          </div>
        )}
      </div>

      {errorMessage && <Alert tone="danger">{errorMessage}</Alert>}

      {step === "setup" && setupData && (
        <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-4 space-y-4">
          <div className="grid gap-5 md:grid-cols-[192px_1fr] md:items-start">
            <div className="flex flex-col items-center gap-2">
              <QrCodeSvg value={setupData.otpauthUrl} size={176} />
              <span className="text-[11px] text-[var(--ink-muted)]">
                本地离网生成，密钥不经过第三方
              </span>
            </div>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-[var(--ink-primary)]">
                  第一步：扫码或手动录入密钥
                </div>
                <p className="text-xs text-[var(--ink-secondary)]">
                  打开验证器 App 扫描左侧二维码，或复制下方 Base32 密钥手动添加（签发方{" "}
                  <span className="font-mono">{setupData.issuer}</span>）。
                </p>
                <div className="flex items-center gap-2 rounded-[6px] border border-[var(--border-strong)] bg-[var(--surface-panel)] px-3 py-2">
                  <code className="flex-1 break-all font-mono text-xs text-[var(--ink-primary)]">
                    {setupData.secret}
                  </code>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => copyText(setupData.secret, "secret")}
                  >
                    {copiedSecret ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" />
                        已复制
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        复制密钥
                      </>
                    )}
                  </Button>
                </div>
              </div>

              <form onSubmit={handleConfirmSetup} className="space-y-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[var(--ink-primary)]">
                    第二步：输入验证器显示的 6 位动态码完成激活
                  </label>
                  <div className="max-w-[300px]">
                    <OtpInput
                      value={totpCode}
                      onChange={setTotpCode}
                      disabled={confirmMutation.isPending}
                      idPrefix="mfa-setup"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={confirmMutation.isPending}
                  >
                    {confirmMutation.isPending ? "激活中..." : "核验并开启 MFA"}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setStep("idle");
                      setSetupData(null);
                      setErrorMessage(null);
                    }}
                  >
                    取消
                  </Button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {step === "recovery" && (
        <div className="rounded-[8px] border border-[var(--status-warn)]/35 bg-[var(--surface-canvas)] p-4 space-y-4">
          <Alert tone="warn" title="请立即离线保存以下一次性恢复码">
            恢复码仅展示这一次。如未来更换或丢失手机，可凭恢复码在登录页解除 MFA 绑定。
          </Alert>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {recoveryCodes.map((code) => (
              <div
                key={code}
                className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-2 text-center font-mono text-xs font-semibold text-[var(--ink-primary)] tabular-nums"
              >
                {code}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => copyText(recoveryCodes.join("\n"), "codes")}
            >
              {copiedCodes ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" />
                  已复制全部
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  复制全部恢复码
                </>
              )}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={downloadRecoveryCodes}
            >
              <Download className="h-3.5 w-3.5" />
              下载 .txt 备份
            </Button>
          </div>

          <div className="flex flex-col gap-3 border-t border-[var(--border-subtle)] pt-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="inline-flex items-center gap-2 text-xs text-[var(--ink-primary)] cursor-pointer">
              <input
                type="checkbox"
                checked={savedConfirmed}
                onChange={(e) => setSavedConfirmed(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
              />
              <span>我已妥善保存这组一次性恢复码</span>
            </label>
            <Button
              type="button"
              size="sm"
              disabled={!savedConfirmed}
              onClick={() => {
                setStep("idle");
                setSetupData(null);
                setRecoveryCodes([]);
              }}
            >
              完成配置
            </Button>
          </div>
        </div>
      )}

      {step === "disable" && (
        <form
          onSubmit={handleDisable}
          className="rounded-[8px] border border-[var(--status-danger)]/30 bg-[var(--surface-canvas)] p-4 space-y-4"
        >
          <div className="text-xs font-semibold text-[var(--status-danger)]">
            关闭二次验证需要核验当前密码与 6 位动态码
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="mfa-disable-pw"
                className="block text-xs font-medium text-[var(--ink-primary)]"
              >
                当前密码
              </label>
              <PasswordInput
                id="mfa-disable-pw"
                autoComplete="current-password"
                placeholder="输入当前账号密码"
                value={disablePassword}
                onChange={(e) => setDisablePassword(e.target.value)}
                disabled={disableMutation.isPending}
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--ink-primary)]">
                当前 6 位动态码
              </label>
              <OtpInput
                value={totpCode}
                onChange={setTotpCode}
                disabled={disableMutation.isPending}
                idPrefix="mfa-disable"
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="submit"
              variant="danger"
              size="sm"
              disabled={disableMutation.isPending}
            >
              {disableMutation.isPending ? "关闭中..." : "确认关闭 MFA"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setStep("idle");
                setErrorMessage(null);
              }}
            >
              取消
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

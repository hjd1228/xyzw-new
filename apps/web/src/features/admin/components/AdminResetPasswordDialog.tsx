import { useState } from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import type { AdminUserSummary } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { ApiClientError } from "@/lib/api-client";
import { useAdminResetPasswordMutation } from "@/features/admin/api";

export function AdminResetPasswordDialog({
  target,
  onClose,
}: {
  target: AdminUserSummary | null;
  onClose: () => void;
}) {
  const resetMutation = useAdminResetPasswordMutation();
  const [tempPassword, setTempPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClose = () => {
    setTempPassword(null);
    setCopied(false);
    setError(null);
    onClose();
  };

  const handleConfirm = async () => {
    if (!target) return;
    setError(null);
    try {
      const res = await resetMutation.mutateAsync(target.id);
      setTempPassword(res.temporaryPassword);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "重置密码失败，请稍后重试"
      );
    }
  };

  const handleCopy = async () => {
    if (!tempPassword) return;
    await navigator.clipboard.writeText(tempPassword);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <Dialog
      open={Boolean(target)}
      onOpenChange={(open) => {
        if (!open) handleClose();
      }}
      title={target ? `重置密码 · ${target.username}` : "重置密码"}
      description="系统将生成高强度随机临时密码，同时踢出该账号全部已登录设备并停止运行中的任务。"
    >
      <div className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}

        {tempPassword ? (
          <div className="space-y-3">
            <Alert tone="warn">
              该临时密码<strong>仅展示一次</strong>，服务端不保存明文。请复制后通过安全渠道发送给用户，并提醒登录后立即修改密码。
            </Alert>
            <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-fill)]/70 px-3 py-2.5">
              <code className="break-all font-mono text-[13px] font-semibold text-[var(--ink-primary)]">
                {tempPassword}
              </code>
              <Button size="sm" variant="secondary" onClick={() => void handleCopy()}>
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    已复制
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    复制
                  </>
                )}
              </Button>
            </div>
            <div className="flex justify-end">
              <Button onClick={handleClose}>我已妥善保存，关闭</Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-[10px] bg-[var(--surface-fill)]/45 px-3 py-2.5 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
              确认要为账号{" "}
              <strong className="text-[var(--ink-primary)]">
                {target?.username}
              </strong>{" "}
              生成 20 位随机强密码吗？原密码将立即失效。
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={handleClose}>
                取消
              </Button>
              <Button
                variant="danger"
                disabled={resetMutation.isPending}
                onClick={() => void handleConfirm()}
              >
                <KeyRound className="h-3.5 w-3.5" />
                {resetMutation.isPending ? "正在重置..." : "生成随机临时密码"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}

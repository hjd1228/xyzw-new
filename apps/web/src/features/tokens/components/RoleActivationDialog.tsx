import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { KeyRound } from "lucide-react";
import {
  RedeemActivationRequestSchema,
  type RoleSummary,
} from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { apiFetch, ApiClientError } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";

interface RoleActivationDialogProps {
  role: RoleSummary | null;
  onOpenChange: (open: boolean) => void;
  onActivated?: (roleId: string, expiresAt: string) => void;
}

export function RoleActivationDialog({
  role,
  onOpenChange,
  onActivated,
}: RoleActivationDialogProps) {
  const queryClient = useQueryClient();
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<{
    tone: "ok" | "warn" | "danger";
    message: string;
  } | null>(null);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!role) return;
    const parsed = RedeemActivationRequestSchema.safeParse({ code });
    if (!parsed.success) {
      setStatus({
        tone: "danger",
        message: parsed.error.issues[0]?.message ?? "请输入有效的激活码（4–64 位）",
      });
      return;
    }

    setSubmitting(true);
    setStatus(null);
    try {
      const res = await apiFetch<{ activated: true; expiresAt: string }>(
        "/api/v1/account/activate",
        {
          method: "POST",
          body: JSON.stringify(parsed.data),
        }
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.authMe });
      setStatus({
        tone: "ok",
        message: `VIP 激活码已核销生效，账号权益有效期至 ${new Date(res.expiresAt).toLocaleString()}`,
      });
      onActivated?.(role.id, res.expiresAt);
      setCode("");
    } catch (err) {
      setStatus({
        tone: "danger",
        message:
          err instanceof ApiClientError
            ? err.message
            : "核销激活码失败，请检查激活码是否有效或已过期。",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={Boolean(role)}
      onOpenChange={(open) => {
        if (!open) {
          setCode("");
          setStatus(null);
        }
        onOpenChange(open);
      }}
      title={role ? `VIP 激活与续期 · ${role.name}` : "VIP 激活与续期"}
      description="核销账号 VIP 激活码（默认 30 天，支持重复叠加续期），开通全账号角色托管与任务调度权益。"
    >
      {role && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex items-center justify-between rounded-[12px] bg-[var(--surface-fill)]/70 px-3.5 py-3 text-[13px]">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[var(--accent-primary)]" />
              <span className="font-medium text-[var(--ink-primary)]">
                {role.name}
              </span>
            </div>
            <Badge tone="neutral" className="font-mono">
              {role.server}
            </Badge>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="role-activation-code"
              className="block text-[13px] font-medium text-[var(--ink-primary)]"
            >
              VIP 激活码
            </label>
            <Input
              id="role-activation-code"
              placeholder="输入后台发放的完整激活码"
              className="font-mono uppercase tracking-wider"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              disabled={submitting}
              required
            />
          </div>

          {status && <Alert tone={status.tone}>{status.message}</Alert>}

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
            >
              关闭
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "核销中..." : "确认核销"}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

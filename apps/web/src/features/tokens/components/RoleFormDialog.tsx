import { useEffect, useState, type FormEvent } from "react";
import {
  CreateRoleRequestSchema,
  UpdateRoleRequestSchema,
  type CreateRoleRequest,
  type RoleSummary,
  type UpdateRoleRequest,
} from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { Switch } from "@/components/ui/Switch";

interface RoleFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingRole: RoleSummary | null;
  submitting: boolean;
  onCreate: (payload: CreateRoleRequest) => Promise<void>;
  onUpdate: (roleId: string, payload: UpdateRoleRequest) => Promise<void>;
}

export function RoleFormDialog({
  open,
  onOpenChange,
  editingRole,
  submitting,
  onCreate,
  onUpdate,
}: RoleFormDialogProps) {
  const [name, setName] = useState("");
  const [server, setServer] = useState("");
  const [rawToken, setRawToken] = useState("");
  const [autoTaskEnabled, setAutoTaskEnabled] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editingRole) {
      setName(editingRole.name);
      setServer(editingRole.server);
      setRawToken("");
      setAutoTaskEnabled(editingRole.autoTaskEnabled);
    } else {
      setName("");
      setServer("");
      setRawToken("");
      setAutoTaskEnabled(true);
    }
    setErrorMessage(null);
  }, [open, editingRole]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (editingRole) {
      const payload: UpdateRoleRequest = {
        name,
        server,
        autoTaskEnabled,
        ...(rawToken.trim() ? { rawToken } : {}),
      };
      const parsed = UpdateRoleRequestSchema.safeParse(payload);
      if (!parsed.success) {
        setErrorMessage(parsed.error.issues[0]?.message ?? "请检查表单字段");
        return;
      }
      try {
        await onUpdate(editingRole.id, parsed.data);
        onOpenChange(false);
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : "保存失败，请稍后重试"
        );
      }
      return;
    }

    const parsed = CreateRoleRequestSchema.safeParse({
      name,
      server,
      rawToken,
      autoTaskEnabled,
    });
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? "请检查表单字段");
      return;
    }
    try {
      await onCreate(parsed.data);
      onOpenChange(false);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "添加角色失败，请稍后重试"
      );
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={editingRole ? "编辑角色配置" : "添加游戏角色"}
      description={
        editingRole
          ? "Token 留空则保持服务端现有加密凭证不变。"
          : "角色 Token 提交后将由后端使用 AES-256-GCM 加密落盘，不再明文回传。"
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor="role-form-name"
              className="block text-xs font-medium text-[var(--ink-primary)]"
            >
              角色名称
            </label>
            <Input
              id="role-form-name"
              placeholder="例如 一区主号"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={submitting}
              required
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="role-form-server"
              className="block text-xs font-medium text-[var(--ink-primary)]"
            >
              所属区服
            </label>
            <Input
              id="role-form-server"
              placeholder="例如 S1024"
              className="font-mono"
              value={server}
              onChange={(e) => setServer(e.target.value)}
              disabled={submitting}
              required
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="role-form-token"
            className="block text-xs font-medium text-[var(--ink-primary)]"
          >
            {editingRole ? "更新角色 Token（留空不修改）" : "角色 Token"}
          </label>
          <textarea
            id="role-form-token"
            rows={4}
            placeholder="粘贴抓包或导出的角色凭证原文..."
            value={rawToken}
            onChange={(e) => setRawToken(e.target.value)}
            disabled={submitting}
            required={!editingRole}
            className="w-full rounded-[6px] border border-[var(--border-strong)] bg-[var(--surface-panel)] p-3 font-mono text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-50"
          />
        </div>

        <div className="flex items-center justify-between rounded-[6px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2.5">
          <div className="space-y-0.5">
            <div className="text-xs font-medium text-[var(--ink-primary)]">
              纳入自动任务调度
            </div>
            <div className="text-[11px] text-[var(--ink-secondary)]">
              开启后可在「任务调度控制」中按 Cron 自动执行。
            </div>
          </div>
          <Switch
            checked={autoTaskEnabled}
            onCheckedChange={setAutoTaskEnabled}
            disabled={submitting}
            label="纳入自动任务调度"
          />
        </div>

        {errorMessage && <Alert tone="danger">{errorMessage}</Alert>}

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button type="submit" size="sm" disabled={submitting}>
            {submitting
              ? "保存中..."
              : editingRole
                ? "保存更改"
                : "确认添加"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

import { useRef, useState, type ChangeEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Download, FileUp, ShieldCheck } from "lucide-react";
import {
  RoleBackupSnapshotSchema,
  type RoleBackupSnapshot,
  type RoleSummary,
} from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { apiFetch, ApiClientError } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";

interface BackupRestoreSectionProps {
  roles: RoleSummary[];
}

export function BackupRestoreSection({ roles }: BackupRestoreSectionProps) {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [previewSnapshot, setPreviewSnapshot] =
    useState<RoleBackupSnapshot | null>(null);
  const [exporting, setExporting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleExport = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setExporting(true);
    try {
      const snapshot = await apiFetch<RoleBackupSnapshot>(
        "/api/v1/roles/backup/export",
        { method: "POST" }
      );

      const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `xyzw-roles-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setSuccessMessage(
        `已从服务端导出 ${snapshot.roles.length} 个角色的脱敏配置快照（含分组与托管开关）。`
      );
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError
          ? error.message
          : "服务端导出配置快照失败，请稍后重试。"
      );
    } finally {
      setExporting(false);
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const content = await file.text();
      const raw: unknown = JSON.parse(content);
      const parsed = RoleBackupSnapshotSchema.safeParse(raw);
      if (!parsed.success) {
        setPreviewSnapshot(null);
        setErrorMessage(
          `快照校验失败：${parsed.error.issues[0]?.message ?? "版本或字段不符合 v3.0 契约"}`
        );
        return;
      }
      setPreviewSnapshot(parsed.data);
    } catch {
      setPreviewSnapshot(null);
      setErrorMessage("无法解析所选文件，请上传有效的 JSON 备份文件。");
    }
  };

  const handleRestore = async () => {
    if (!previewSnapshot) return;
    setErrorMessage(null);
    setSuccessMessage(null);
    setRestoring(true);
    try {
      const result = await apiFetch<{
        updatedCount: number;
        skippedCount: number;
      }>("/api/v1/roles/backup/restore", {
        method: "POST",
        body: JSON.stringify(previewSnapshot),
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.roles });
      void queryClient.invalidateQueries({ queryKey: queryKeys.taskConfigs });
      void queryClient.invalidateQueries({ queryKey: ["roles"] });
      setSuccessMessage(
        `服务端事务恢复完成：成功更新 ${result.updatedCount} 个角色，跳过未匹配 ${result.skippedCount} 项。`
      );
      setPreviewSnapshot(null);
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError
          ? error.message
          : "恢复配置快照失败，请重试。"
      );
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-4">
      <Alert tone="info" title="安全边界提示">
        服务端配置备份仅导出角色名称、区服、分组标签与自动任务开关，<strong>绝不包含明文游戏 Token</strong>，避免离线备份文件泄露凭证风险。
      </Alert>

      <div className="grid gap-4 md:grid-cols-2">
        <Panel className="flex flex-col justify-between gap-4 p-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]">
              <Download className="h-4 w-4 text-[var(--accent-primary)]" />
              <span>导出脱敏配置快照</span>
            </div>
            <p className="text-xs leading-5 text-[var(--ink-secondary)]">
              调用后端导出当前 {roles.length} 个角色的 v3.0 标准 JSON 快照（含服务端分组标签），用于多环境核对与配置迁移。
            </p>
          </div>
          <div>
            <Button
              size="sm"
              disabled={exporting}
              onClick={() => void handleExport()}
            >
              <Download className="h-3.5 w-3.5" />
              {exporting ? "导出中..." : "下载 JSON 快照"}
            </Button>
          </div>
        </Panel>

        <Panel className="flex flex-col justify-between gap-4 p-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]">
              <FileUp className="h-4 w-4 text-[var(--accent-primary)]" />
              <span>校验并恢复配置快照</span>
            </div>
            <p className="text-xs leading-5 text-[var(--ink-secondary)]">
              选择本地 JSON 快照文件，经 Zod 校验预览后按「角色名 + 区服」原子匹配更新已有角色，不覆盖暂停时间与细项设置。
            </p>
          </div>
          <div>
            <input
              ref={inputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleFileChange}
              className="hidden"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => inputRef.current?.click()}
            >
              <FileUp className="h-3.5 w-3.5" />
              选择快照文件
            </Button>
          </div>
        </Panel>
      </div>

      {errorMessage && <Alert tone="danger">{errorMessage}</Alert>}
      {successMessage && <Alert tone="ok">{successMessage}</Alert>}

      {previewSnapshot && (
        <Panel className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-fill)]/55 px-4 py-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ink-primary)]">
              <ShieldCheck className="h-4 w-4 text-[var(--status-ok)]" />
              <span>快照校验通过（v{previewSnapshot.version}）</span>
            </div>
            <div className="flex items-center gap-2">
              <Badge tone="ok">{previewSnapshot.roles.length} 条角色</Badge>
              <Button
                size="sm"
                disabled={restoring}
                onClick={() => void handleRestore()}
              >
                {restoring ? "写入中..." : "应用配置"}
              </Button>
            </div>
          </div>

          <div className="divide-y divide-[var(--border-subtle)] text-xs">
            {previewSnapshot.roles.map((r, idx) => (
              <div
                key={`${r.server}-${r.name}-${idx}`}
                className="flex items-center justify-between px-4 py-2.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-[var(--ink-primary)]">
                    {r.name}
                  </span>
                  <span className="font-mono text-[var(--ink-muted)]">
                    {r.server}
                  </span>
                  {r.groupLabel && <Badge tone="neutral">{r.groupLabel}</Badge>}
                </div>
                <Badge tone={r.autoTaskEnabled ? "ok" : "neutral"}>
                  {r.autoTaskEnabled ? "调度开启" : "调度关闭"}
                </Badge>
              </div>
            ))}
          </div>
        </Panel>
      )}
    </div>
  );
}

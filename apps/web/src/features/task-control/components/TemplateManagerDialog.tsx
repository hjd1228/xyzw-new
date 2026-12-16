import { useEffect, useState, type FormEvent } from "react";
import {
  BookmarkPlus,
  Check,
  CloudUpload,
  Copy,
  Download,
  Pencil,
  RefreshCw,
  Save,
  Trash2,
  Upload,
} from "lucide-react";
import {
  TASK_TEMPLATE_LIMIT,
  type RoleSettingValues,
  type RoleTaskTemplate,
  type UpdateTaskTemplate,
} from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { ApiClientError } from "@/lib/api-client";
import {
  useCreateTaskTemplateMutation,
  useDeleteTaskTemplateMutation,
  useTaskTemplatesQuery,
  useUpdateTaskTemplateMutation,
} from "@/features/task-control/api";
import { GAME_MODULE_SHORT_LABELS } from "@/features/task-control/components/ScheduleEditorDialog";
import {
  loadLegacyLocalTemplates,
  normalizeTemplateSchedule,
  parseImportedTemplatesJson,
  pickValidRoleSettingValues,
  removeLegacyLocalTemplates,
  summarizeTemplateValues,
  toCreateTaskTemplatePayload,
  type LegacyLocalTemplate,
  type TemplateScheduleSnapshot,
} from "@/features/task-control/templates";

interface TemplateManagerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sourceLabel: string;
  targetDescription: string;
  currentValues: Partial<RoleSettingValues> | null;
  currentSchedule?: TemplateScheduleSnapshot | null;
  applying?: boolean;
  onApplyTemplate: (
    template: RoleTaskTemplate,
    includeSchedule: boolean
  ) => Promise<void>;
}

export function TemplateManagerDialog({
  open,
  onOpenChange,
  sourceLabel,
  targetDescription,
  currentValues,
  currentSchedule,
  applying = false,
  onApplyTemplate,
}: TemplateManagerDialogProps) {
  const templatesQuery = useTaskTemplatesQuery(open);
  const createMutation = useCreateTaskTemplateMutation();
  const updateMutation = useUpdateTaskTemplateMutation();
  const deleteMutation = useDeleteTaskTemplateMutation();

  const [name, setName] = useState("");
  const [includeScheduleOnSave, setIncludeScheduleOnSave] = useState(true);
  const [includeScheduleOnApply, setIncludeScheduleOnApply] = useState(true);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [legacyItems, setLegacyItems] = useState<LegacyLocalTemplate[]>([]);
  const [selectedLegacyIds, setSelectedLegacyIds] = useState<string[]>([]);
  const [migrating, setMigrating] = useState(false);
  const [importingJson, setImportingJson] = useState(false);
  const [notice, setNotice] = useState<{
    tone: "ok" | "info" | "warn" | "danger";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    const found = loadLegacyLocalTemplates();
    setLegacyItems(found);
    setSelectedLegacyIds([]);
  }, [open]);

  const templates = templatesQuery.data?.items ?? [];
  const mutating =
    createMutation.isPending ||
    updateMutation.isPending ||
    deleteMutation.isPending ||
    migrating ||
    importingJson;

  const handleCreate = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setNotice(null);
    const trimmed = name.trim();
    if (!trimmed) return;
    if (!currentValues) {
      setNotice({ tone: "danger", message: "当前尚未加载角色配置，无法保存模板。" });
      return;
    }

    const payload = toCreateTaskTemplatePayload({
      name: trimmed,
      values: currentValues,
      schedule: includeScheduleOnSave ? currentSchedule : undefined,
    });
    if (!payload) {
      setNotice({
        tone: "danger",
        message: "模板名称或角色设置不符合服务端契约（至少需包含一项有效设置）。",
      });
      return;
    }

    try {
      const created = await createMutation.mutateAsync(payload);
      setName("");
      setNotice({
        tone: "ok",
        message: `已保存云端模板「${created.name}」。`,
      });
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 409) {
        setNotice({
          tone: "warn",
          message: `云端模板数量已达上限（每账号最多 ${TASK_TEMPLATE_LIMIT} 份），请先删除不用的模板。`,
        });
      } else {
        setNotice({
          tone: "danger",
          message:
            error instanceof ApiClientError ? error.message : "保存云端模板失败。",
        });
      }
    }
  };

  const handleUpdateTemplate = async (
    tpl: RoleTaskTemplate,
    patch: Omit<UpdateTaskTemplate, "expectedUpdatedAt">,
    successMessage: string
  ) => {
    setNotice(null);
    try {
      await updateMutation.mutateAsync({
        id: tpl.id,
        payload: {
          ...patch,
          expectedUpdatedAt: tpl.updatedAt,
        },
      });
      setEditingId(null);
      setEditingName("");
      setNotice({ tone: "ok", message: successMessage });
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 409) {
        void templatesQuery.refetch();
        setEditingId(null);
        setNotice({
          tone: "warn",
          message: "该模板已在其他设备更新，已自动重新读取最新版本，请确认后再修改。",
        });
      } else {
        setNotice({
          tone: "danger",
          message:
            error instanceof ApiClientError ? error.message : "更新云端模板失败。",
        });
      }
    }
  };

  const handleConfirmRename = async (tpl: RoleTaskTemplate) => {
    const trimmed = editingName.trim();
    if (!trimmed || trimmed === tpl.name) {
      setEditingId(null);
      return;
    }
    await handleUpdateTemplate(
      tpl,
      { name: trimmed },
      `已重命名云端模板为「${trimmed}」。`
    );
  };

  const handleOverwriteWithCurrent = async (tpl: RoleTaskTemplate) => {
    if (!currentValues) {
      setNotice({ tone: "danger", message: "当前尚未加载角色配置，无法覆盖更新。" });
      return;
    }
    const cleanValues = pickValidRoleSettingValues(
      currentValues as Record<string, unknown>
    );
    if (Object.keys(cleanValues).length === 0) {
      setNotice({ tone: "danger", message: "当前没有可写入的有效设置项。" });
      return;
    }
    const nextSchedule = includeScheduleOnSave
      ? normalizeTemplateSchedule(currentSchedule)
      : null;
    await handleUpdateTemplate(
      tpl,
      {
        values: cleanValues,
        schedule: nextSchedule ?? null,
      },
      `已用「${sourceLabel}」的最新配置覆盖云端模板「${tpl.name}」。`
    );
  };

  const handleDelete = async (tpl: RoleTaskTemplate) => {
    setNotice(null);
    try {
      await deleteMutation.mutateAsync(tpl.id);
      setNotice({ tone: "info", message: `已删除云端模板「${tpl.name}」。` });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "删除云端模板失败。",
      });
    }
  };

  const handleApply = async (tpl: RoleTaskTemplate) => {
    setNotice(null);
    try {
      await onApplyTemplate(tpl, includeScheduleOnApply && Boolean(tpl.schedule));
      onOpenChange(false);
    } catch (err) {
      setNotice({
        tone: "danger",
        message: err instanceof Error ? err.message : "套用模板失败，请重试。",
      });
    }
  };

  const handleCopyAllJson = async () => {
    if (templates.length === 0) return;
    const exported = templates.map((t) => ({
      name: t.name,
      values: t.values,
      ...(t.schedule ? { schedule: t.schedule } : {}),
    }));
    await navigator.clipboard.writeText(JSON.stringify(exported, null, 2));
    setNotice({ tone: "ok", message: `已复制 ${templates.length} 个云端模板的 JSON 配置。` });
  };

  const handleDownloadJson = () => {
    if (templates.length === 0) return;
    const exported = templates.map((t) => ({
      name: t.name,
      values: t.values,
      ...(t.schedule ? { schedule: t.schedule } : {}),
    }));
    const blob = new Blob([JSON.stringify(exported, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `xyzw-task-templates-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = async () => {
    setNotice(null);
    const { templates: parsed, error } = parseImportedTemplatesJson(importText);
    if (error) {
      setNotice({ tone: "danger", message: error });
      return;
    }

    setImportingJson(true);
    let importedCount = 0;
    let firstError = "";
    try {
      for (const payload of parsed) {
        try {
          await createMutation.mutateAsync(payload);
          importedCount += 1;
        } catch (err) {
          if (!firstError) {
            firstError =
              err instanceof ApiClientError && err.status === 409
                ? `已达到云端模板数量上限（${TASK_TEMPLATE_LIMIT} 份）`
                : err instanceof ApiClientError
                  ? err.message
                  : "上传模板失败";
          }
          break;
        }
      }
      if (importedCount > 0) {
        setImportText("");
        setImportOpen(false);
      }
      if (firstError) {
        setNotice({
          tone: importedCount > 0 ? "warn" : "danger",
          message:
            importedCount > 0
              ? `已导入 ${importedCount} 个模板至云端，其余中断：${firstError}。`
              : `导入失败：${firstError}。`,
        });
      } else {
        setNotice({
          tone: "ok",
          message: `已上传 ${importedCount} 个任务模板至当前账号云端。`,
        });
      }
    } finally {
      setImportingJson(false);
    }
  };

  const toggleLegacySelection = (localId: string) => {
    setSelectedLegacyIds((prev) =>
      prev.includes(localId)
        ? prev.filter((id) => id !== localId)
        : [...prev, localId]
    );
  };

  const handleMigrateLegacy = async () => {
    const targets = legacyItems.filter((item) =>
      selectedLegacyIds.includes(item.localId)
    );
    if (targets.length === 0) return;
    setNotice(null);
    setMigrating(true);
    const uploadedLocalIds: string[] = [];
    let firstError = "";
    try {
      for (const item of targets) {
        const payload = toCreateTaskTemplatePayload({
          name: item.name,
          values: item.values,
          schedule: item.schedule,
        });
        if (!payload) continue;
        try {
          await createMutation.mutateAsync(payload);
          uploadedLocalIds.push(item.localId);
        } catch (err) {
          firstError =
            err instanceof ApiClientError && err.status === 409
              ? `云端模板数量已达上限（${TASK_TEMPLATE_LIMIT} 份）`
              : err instanceof ApiClientError
                ? err.message
                : "迁移本地模板失败";
          break;
        }
      }

      if (uploadedLocalIds.length > 0) {
        removeLegacyLocalTemplates(uploadedLocalIds);
        const remaining = loadLegacyLocalTemplates();
        setLegacyItems(remaining);
        setSelectedLegacyIds((prev) =>
          prev.filter((id) => !uploadedLocalIds.includes(id))
        );
      }

      if (firstError) {
        setNotice({
          tone: uploadedLocalIds.length > 0 ? "warn" : "danger",
          message:
            uploadedLocalIds.length > 0
              ? `已导入 ${uploadedLocalIds.length} 份本地旧模板至当前账号，其余中断：${firstError}。`
              : `导入失败：${firstError}。`,
        });
      } else {
        setNotice({
          tone: "ok",
          message: `已将所选 ${uploadedLocalIds.length} 份浏览器旧模板导入当前账号云端，并从本地缓存移除。`,
        });
      }
    } finally {
      setMigrating(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setNotice(null);
          setImportOpen(false);
          setEditingId(null);
        }
        onOpenChange(next);
      }}
      title="云端任务模板管理"
      description={`保存「${sourceLabel}」的 155 项服务端设置与排程模块至账号云端（上限 ${TASK_TEMPLATE_LIMIT} 份），一键套用至${targetDescription}。`}
      maxWidthClassName="sm:max-w-[680px]"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--ink-secondary)]">
          <span>
            按当前登录账号云端同步，跨设备更新时自动校验版本号防止覆盖。
          </span>
          <div className="flex items-center gap-1.5">
            <Badge tone="neutral" className="tabular-nums">
              {templates.length} / {TASK_TEMPLATE_LIMIT}
            </Badge>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="刷新云端模板"
              onClick={() => void templatesQuery.refetch()}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${templatesQuery.isFetching ? "animate-spin" : ""}`}
              />
            </Button>
          </div>
        </div>

        {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

        {templatesQuery.isError && (
          <Alert tone="danger">
            {templatesQuery.error instanceof ApiClientError
              ? templatesQuery.error.message
              : "读取云端任务模板失败，请稍后重试。"}
          </Alert>
        )}

        {/* Legacy local browser template opt-in migration */}
        {legacyItems.length > 0 && (
          <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-fill)]/45 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[12px]">
                <span className="font-semibold text-[var(--ink-primary)]">
                  检测到 {legacyItems.length} 份浏览器本地旧模板
                </span>
                <span className="ml-1.5 text-[var(--ink-secondary)]">
                  请手动勾选需要导入当前云端账号的模板（不会自动上传）
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={selectedLegacyIds.length === 0 || mutating}
                onClick={() => void handleMigrateLegacy()}
              >
                <CloudUpload className="h-3.5 w-3.5" />
                {migrating
                  ? "导入中..."
                  : `导入已选 (${selectedLegacyIds.length})`}
              </Button>
            </div>
            <div className="max-h-32 overflow-y-auto divide-y divide-[var(--border-subtle)] rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[12px]">
              {legacyItems.map((item) => {
                const checked = selectedLegacyIds.includes(item.localId);
                const stats = summarizeTemplateValues(item.values);
                return (
                  <label
                    key={item.localId}
                    className="flex items-center justify-between gap-2 px-3 py-2 cursor-pointer hover:bg-[var(--surface-fill)]/35"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleLegacySelection(item.localId)}
                        className="h-3.5 w-3.5 accent-[var(--accent-primary)]"
                      />
                      <span className="truncate font-medium text-[var(--ink-primary)]">
                        {item.name}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                      可执行 {stats.executableSwitches} 项
                      {item.schedule ? " · 含排程" : ""}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        <form onSubmit={(e) => void handleCreate(e)} className="space-y-2.5">
          <div className="flex gap-2">
            <Input
              placeholder="输入新模板名称（如：主力日清 + 营地）"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={48}
              required
            />
            <Button
              type="submit"
              size="md"
              className="shrink-0"
              disabled={!currentValues || applying || mutating}
            >
              <BookmarkPlus className="h-4 w-4" />
              {createMutation.isPending ? "保存中..." : "存为云端模板"}
            </Button>
          </div>

          {currentSchedule && (
            <label className="inline-flex items-center gap-2 text-[12px] text-[var(--ink-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={includeScheduleOnSave}
                onChange={(e) => setIncludeScheduleOnSave(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--accent-primary)]"
              />
              <span>
                保存/覆盖模板时同时记录当前排程（Cron{" "}
                <span className="font-mono">{currentSchedule.cronExpression}</span> ·{" "}
                {currentSchedule.enabledModules.length} 个模块）
              </span>
            </label>
          )}
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <label className="inline-flex items-center gap-2 text-[var(--ink-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={includeScheduleOnApply}
              onChange={(e) => setIncludeScheduleOnApply(e.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--accent-primary)]"
            />
            <span>套用时同步覆盖排程 Cron 与模块（模板含排程时生效）</span>
          </label>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setImportOpen((v) => !v)}
            >
              <Upload className="h-3.5 w-3.5" />
              导入 JSON
            </Button>
            {templates.length > 0 && (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void handleCopyAllJson()}
                >
                  <Copy className="h-3.5 w-3.5" />
                  复制
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleDownloadJson}
                >
                  <Download className="h-3.5 w-3.5" />
                  导出
                </Button>
              </>
            )}
          </div>
        </div>

        {importOpen && (
          <div className="space-y-2 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-fill)]/50 p-3">
            <textarea
              rows={4}
              placeholder="粘贴导出的任务模板 JSON（仅上传 name、values 及可选 schedule，由服务端生成模板 ID）..."
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              className="w-full rounded-[8px] border border-transparent bg-[var(--surface-panel)] p-2.5 font-mono text-[12px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setImportOpen(false)}
              >
                取消
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!importText.trim() || mutating}
                onClick={() => void handleImportJson()}
              >
                {importingJson ? "上传中..." : "上传至云端"}
              </Button>
            </div>
          </div>
        )}

        <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border-subtle)] rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)]">
          {templatesQuery.isPending ? (
            <div className="p-6 text-center text-[13px] text-[var(--ink-muted)]">
              正在加载云端任务模板...
            </div>
          ) : templates.length === 0 ? (
            <div className="p-6 text-center text-[13px] text-[var(--ink-muted)]">
              暂无云端任务模板，填写名称点击「存为云端模板」或导入 JSON 创建。
            </div>
          ) : (
            templates.map((tpl) => {
              const stats = summarizeTemplateValues(tpl.values);
              const isEditing = editingId === tpl.id;
              return (
                <div
                  key={tpl.id}
                  className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    {isEditing ? (
                      <div className="flex items-center gap-1.5">
                        <Input
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          maxLength={48}
                          className="h-8 w-44 text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          disabled={mutating || !editingName.trim()}
                          onClick={() => void handleConfirmRename(tpl)}
                        >
                          保存
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setEditingId(null)}
                        >
                          取消
                        </Button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5 text-[14px] font-semibold text-[var(--ink-primary)]">
                        <span className="truncate">{tpl.name}</span>
                        <Badge tone="accent" className="tabular-nums">
                          可执行 {stats.executableSwitches} 项
                        </Badge>
                        {stats.unimplementedSwitches > 0 && (
                          <Badge tone="neutral" className="tabular-nums">
                            含 {stats.unimplementedSwitches} 项未接入
                          </Badge>
                        )}
                      </div>
                    )}
                    <div className="text-[12px] text-[var(--ink-secondary)]">
                      {tpl.schedule ? (
                        <span>
                          排程{" "}
                          <span className="font-mono">
                            {tpl.schedule.cronExpression}
                          </span>{" "}
                          ·{" "}
                          {tpl.schedule.enabledModules
                            .map((m) => GAME_MODULE_SHORT_LABELS[m] ?? m)
                            .join(" / ") || "无模块"}
                        </span>
                      ) : (
                        <span>仅包含任务细则（不含排程）</span>
                      )}
                      <span className="ml-2 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                        更新于 {new Date(tpl.updatedAt).toLocaleString()}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={applying || mutating}
                      onClick={() => void handleApply(tpl)}
                    >
                      <Check className="h-3.5 w-3.5" />
                      {applying ? "套用中..." : "套用"}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={!currentValues || applying || mutating}
                      title="用当前角色配置覆盖此模板"
                      aria-label={`用当前配置更新模板 ${tpl.name}`}
                      onClick={() => void handleOverwriteWithCurrent(tpl)}
                    >
                      <Save className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={applying || mutating}
                      title="重命名模板"
                      aria-label={`重命名模板 ${tpl.name}`}
                      onClick={() => {
                        setEditingId(tpl.id);
                        setEditingName(tpl.name);
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={applying || mutating}
                      aria-label={`删除模板 ${tpl.name}`}
                      onClick={() => void handleDelete(tpl)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-[var(--status-danger)]" />
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </Dialog>
  );
}

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, GripVertical, RotateCcw } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { resolveGameRoleId } from "@/features/tokens/roleResourceCache";
import {
  formatRoleCardPower,
  type RoleWithOptionalPower,
} from "@/features/tokens/roleListUtils";

interface RoleOrderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roles: RoleWithOptionalPower[];
  saving?: boolean;
  updatedAt?: string | null;
  errorMessage?: string | null;
  onSaveOrder: (orderedIds: string[]) => Promise<void> | void;
}

export function RoleOrderDialog({
  open,
  onOpenChange,
  roles,
  saving = false,
  updatedAt,
  errorMessage,
  onSaveOrder,
}: RoleOrderDialogProps) {
  const [draft, setDraft] = useState<RoleWithOptionalPower[]>([]);
  const [initialIds, setInitialIds] = useState<string[]>([]);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft([...roles]);
    setInitialIds(roles.map((r) => r.id));
    setDraggingId(null);
  }, [open, roles]);

  const hasChanged = draft.some((item, idx) => item.id !== initialIds[idx]);

  const moveItem = (id: string, targetIndex: number) => {
    if (saving || targetIndex < 0 || targetIndex >= draft.length) return;
    setDraft((prev) => {
      const fromIndex = prev.findIndex((item) => item.id === id);
      if (fromIndex < 0 || fromIndex === targetIndex) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      if (!moved) return prev;
      next.splice(targetIndex, 0, moved);
      return next;
    });
  };

  const handleSave = async () => {
    if (saving) return;
    try {
      await onSaveOrder(draft.map((r) => r.id));
      onOpenChange(false);
    } catch {
      // Error feedback is handled by parent and displayed via errorMessage
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!saving) onOpenChange(next);
      }}
      title="自定义角色排序"
      description="拖动角色或点击上下箭头调整顺序，保存后同步至云端并支持跨设备保持一致。"
      maxWidthClassName="sm:max-w-[560px]"
    >
      <div className="space-y-4">
        <Alert tone="info">
          排序会通过云端接口持久化保存（新导入角色默认追加至末尾）。
          {updatedAt
            ? ` 上次云端同步：${new Date(updatedAt).toLocaleString()}。`
            : ""}
        </Alert>

        {errorMessage && <Alert tone="danger">{errorMessage}</Alert>}

        {draft.length === 0 ? (
          <div className="rounded-[12px] border border-[var(--border-subtle)] p-6 text-center text-[13px] text-[var(--ink-muted)]">
            暂无可排序的角色
          </div>
        ) : (
          <ol
            aria-label="自定义角色排序列表"
            className="max-h-[360px] divide-y divide-[var(--border-subtle)] overflow-y-auto rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)]"
          >
            {draft.map((role, index) => {
              const gameId = resolveGameRoleId(role);
              const isDragging = draggingId === role.id;
              return (
                <li
                  key={role.id}
                  draggable
                  onDragStart={(e) => {
                    setDraggingId(role.id);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", role.id);
                  }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (draggingId) moveItem(draggingId, index);
                    setDraggingId(null);
                  }}
                  onDragEnd={() => setDraggingId(null)}
                  className={`flex items-center justify-between gap-2.5 px-3 py-2.5 transition-colors ${
                    isDragging
                      ? "bg-[var(--accent-primary-soft)]/50 opacity-75"
                      : "hover:bg-[var(--surface-fill)]/45"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <GripVertical
                      className="h-4 w-4 shrink-0 cursor-grab text-[var(--ink-muted)]"
                      aria-hidden="true"
                    />
                    <span className="w-6 shrink-0 text-center font-mono text-[12px] font-semibold text-[var(--ink-secondary)] tabular-nums">
                      {index + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[13px] font-semibold text-[var(--ink-primary)]">
                          {role.name}
                        </span>
                        <Badge tone="neutral" className="font-mono text-[10px]">
                          {role.server}
                        </Badge>
                      </div>
                      <div className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                        游戏ID {gameId ?? "待同步"} · 战力{" "}
                        {formatRoleCardPower(role.power)}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={index === 0}
                      aria-label={`上移 ${role.name}`}
                      onClick={() => moveItem(role.id, index - 1)}
                    >
                      <ArrowUp className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={index === draft.length - 1}
                      aria-label={`下移 ${role.name}`}
                      onClick={() => moveItem(role.id, index + 1)}
                    >
                      <ArrowDown className="h-4 w-4" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!hasChanged || saving}
            onClick={() => setDraft([...roles])}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            还原
          </Button>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={saving}
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              disabled={draft.length === 0 || !hasChanged || saving}
              onClick={() => void handleSave()}
            >
              {saving ? "云端保存中..." : "保存到云端"}
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

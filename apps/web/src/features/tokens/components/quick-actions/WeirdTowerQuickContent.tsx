import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ApiClientError } from "@/lib/api-client";
import { useAutoFetch } from "@/lib/useAutoFetch";
import {
  useRoleActionMutation,
  type ActionResponse,
} from "@/features/game/api";
import { ClubTowerProgressSection } from "@/features/game/components/ClubTowerProgressSection";
import { GameOperationWorkbench } from "@/features/game/components/GameOperationWorkbench";
import type { QuickActionProps } from "./quickActionShared";
import { ReportListSection } from "./QuickReportListSection";

export function WeirdTowerContent({ role, onClose }: QuickActionProps) {
  const [towerResult, setTowerResult] = useState<ActionResponse | null>(null);
  const [towerInitialDone, setTowerInitialDone] = useState(false);
  const [notice, setNotice] = useState<{
    tone: "ok" | "danger";
    message: string;
  } | null>(null);
  const actionMutation = useRoleActionMutation(role.id);

  const handleQuery = async (silentSuccess = false) => {
    setNotice(null);
    try {
      const res = await actionMutation.mutateAsync({ actionId: "tower" });
      setTowerResult(res);
      if (!silentSuccess) {
        setNotice({
          tone: "ok",
          message: res.tower
            ? `已同步怪异塔进度：第 ${res.tower.chapter} 章 第 ${res.tower.floor} 层。`
            : `已同步塔层信息（level: ${res.level ?? "未知"}）。`,
        });
      }
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "查询怪异塔失败",
      });
    } finally {
      setTowerInitialDone(true);
    }
  };

  useAutoFetch(role.id, () => handleQuery(true));

  return (
    <div className="min-w-0 max-w-full space-y-4">
      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[12px] text-[var(--ink-secondary)]">
          自动爬塔、合成与领奖开关可在「任务设置 → 咸鱼副本 → 怪异塔」中配置
        </div>
        <Button
          size="sm"
          disabled={actionMutation.isPending}
          onClick={() => void handleQuery()}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${actionMutation.isPending ? "animate-spin" : ""}`}
          />
          查询当前层数
        </Button>
      </div>

      {towerResult?.tower && (
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-[12px] bg-[var(--surface-fill)]/65 px-3 py-2.5 text-center">
            <div className="text-[11px] text-[var(--ink-muted)]">塔 ID</div>
            <div className="mt-0.5 font-mono text-[15px] font-semibold text-[var(--ink-primary)] tabular-nums">
              {towerResult.tower.towerId}
            </div>
          </div>
          <div className="rounded-[12px] bg-[var(--surface-fill)]/65 px-3 py-2.5 text-center">
            <div className="text-[11px] text-[var(--ink-muted)]">章节</div>
            <div className="mt-0.5 font-mono text-[15px] font-semibold text-[var(--ink-primary)] tabular-nums">
              第 {towerResult.tower.chapter} 章
            </div>
          </div>
          <div className="rounded-[12px] bg-[var(--surface-fill)]/65 px-3 py-2.5 text-center">
            <div className="text-[11px] text-[var(--ink-muted)]">当前层</div>
            <div className="mt-0.5 font-mono text-[15px] font-semibold text-[var(--accent-primary)] tabular-nums">
              第 {towerResult.tower.floor} 层
            </div>
          </div>
        </div>
      )}

      <ClubTowerProgressSection roleId={role.id} compact autoLoad={towerInitialDone} />

      <GameOperationWorkbench
        role={role}
        allowedGroups={["tower_merge"]}
        defaultKind="tower.buyEnergy"
        title="怪异塔体力、任务与一键合成"
        compact
      />

      <ReportListSection
        roleId={role.id}
        mode="tower"
        emptyText="暂无爬塔战报记录。"
      />

      <div className="flex justify-end border-t border-[var(--border-subtle)] pt-3">
        <Button variant="secondary" onClick={onClose}>
          关闭
        </Button>
      </div>
    </div>
  );
}

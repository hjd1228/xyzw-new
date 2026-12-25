import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Tabs } from "@/components/ui/Tabs";
import { ApiClientError } from "@/lib/api-client";
import { useAutoFetch } from "@/lib/useAutoFetch";
import { useRoleActionMutation } from "@/features/game/api";
import { CampPreviewCard } from "@/features/game/components/CampPreviewCard";
import { CampStrategyCard } from "@/features/game/components/CampStrategyCard";
import { GameOperationWorkbench } from "@/features/game/components/GameOperationWorkbench";
import { CampRecordsCard } from "@/features/game/components/GameReadQueriesPanel";
import type { QuickActionProps } from "./quickActionShared";
import { ReportListSection } from "./QuickReportListSection";

const CAMP_STAGES = ["报名", "匹配", "布阵", "预览", "挑战", "结算"] as const;

export function CampChallengeContent({ role, onClose }: QuickActionProps) {
  const [campTab, setCampTab] = useState<
    "report" | "records" | "preview" | "strategy" | "ops"
  >("report");
  const [notice, setNotice] = useState<{
    tone: "ok" | "danger";
    message: string;
  } | null>(null);
  const actionMutation = useRoleActionMutation(role.id);

  const handleSync = async (silentSuccess = false) => {
    setNotice(null);
    try {
      const res = await actionMutation.mutateAsync({ actionId: "camp" });
      if (!silentSuccess) {
        setNotice({
          tone: "ok",
          message: `已同步营地战报（${res.count ?? 0} 条）`,
        });
      }
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "同步营地战报失败",
      });
    }
  };

  useAutoFetch(role.id, () => handleSync(true));

  return (
    <div className="space-y-3.5">
      <div className="relative overflow-hidden rounded-[16px] border border-white/20 bg-gradient-to-r from-[var(--accent-hero-from)] via-[var(--accent-hero-via)] to-[var(--accent-hero-to)] p-4 text-white shadow-[0_10px_24px_rgba(20,87,64,0.16)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] font-bold tracking-[0.14em] text-white/70 uppercase">
              CAMP CHALLENGE
            </div>
            <h3 className="m-0 mt-0.5 text-[18px] font-bold text-white">
              营地挑战 · {role.name}
            </h3>
          </div>
          <button
            type="button"
            disabled={actionMutation.isPending}
            onClick={() => void handleSync()}
            className="inline-flex h-[34px] shrink-0 cursor-pointer items-center gap-1.5 rounded-[9px] border border-white/50 bg-white/12 px-3 text-[12px] font-semibold text-white transition-colors hover:bg-white/22 disabled:opacity-45"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${actionMutation.isPending ? "animate-spin" : ""}`}
            />
            <span>{actionMutation.isPending ? "刷新中..." : "刷新战况"}</span>
          </button>
        </div>

        <div className="mt-3 grid grid-cols-6 gap-1.5">
          {CAMP_STAGES.map((stage) => (
            <div
              key={stage}
              className="rounded-[8px] border border-white/20 bg-white/10 py-1 text-center text-[11px] font-semibold text-white/90"
            >
              {stage}
            </div>
          ))}
        </div>
      </div>

      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

      <Tabs<"report" | "records" | "preview" | "strategy" | "ops">
        value={campTab}
        onValueChange={setCampTab}
        items={[
          { value: "report", label: "全员战况" },
          { value: "records", label: "营地记录" },
          { value: "preview", label: "篝火预览" },
          { value: "strategy", label: "选敌策略" },
          { value: "ops", label: "科技与奖池" },
        ]}
      />

      {campTab === "report" && (
        <ReportListSection
          roleId={role.id}
          mode="camp"
          emptyText="暂无营地战报，点击右上角「刷新战况」获取"
        />
      )}

      {campTab === "records" && (
        <CampRecordsCard
          roleId={role.id}
          compact
          autoLoad={!actionMutation.isPending}
        />
      )}

      {campTab === "preview" && (
        <CampPreviewCard
          roleId={role.id}
          roleName={role.name}
          compact
          autoLoad={!actionMutation.isPending}
        />
      )}

      {campTab === "strategy" && (
        <CampStrategyCard roleId={role.id} roleName={role.name} compact />
      )}

      {campTab === "ops" && (
        <GameOperationWorkbench
          role={role}
          allowedGroups={["research_camp"]}
          defaultKind="camp.replaceReward"
          title="篝火奖池替换与俱乐部科技操作"
          compact
        />
      )}

      <div className="flex justify-end border-t border-[var(--border-subtle)] pt-3">
        <Button variant="secondary" onClick={onClose}>
          关闭
        </Button>
      </div>
    </div>
  );
}

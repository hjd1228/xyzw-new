import { useState } from "react";
import { Mountain, RefreshCw } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ApiClientError } from "@/lib/api-client";
import { useAutoFetch } from "@/lib/useAutoFetch";
import {
  useRoleActionMutation,
  type ActionResponse,
} from "@/features/game/api";
import type { QuickActionProps } from "./quickActionShared";
import { ReportListSection } from "./QuickReportListSection";

export function ApexProgressContent({ role, onClose }: QuickActionProps) {
  const [apexResult, setApexResult] = useState<ActionResponse | null>(null);
  const [notice, setNotice] = useState<{
    tone: "ok" | "danger";
    message: string;
  } | null>(null);
  const actionMutation = useRoleActionMutation(role.id);

  const rounds = apexResult?.apex?.rounds ?? [];
  const totalPicks = rounds.reduce((sum, r) => sum + r.picks, 0);

  const handleQuery = async (silentSuccess = false) => {
    setNotice(null);
    try {
      const res = await actionMutation.mutateAsync({ actionId: "apex" });
      setApexResult(res);
      const list = res.apex?.rounds ?? [];
      const picks = list.reduce((sum, r) => sum + r.picks, 0);
      if (!silentSuccess) {
        setNotice({
          tone: "ok",
          message: `已同步 ${list.length} 个阶段 · 已选 ${picks} 支队伍`,
        });
      }
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "查询逐鹿盐山失败",
      });
    }
  };

  useAutoFetch(role.id, () => handleQuery(true));

  return (
    <div className="space-y-3.5">
      <div className="relative overflow-hidden rounded-[16px] border border-white/20 bg-gradient-to-r from-[var(--accent-hero-from)] via-[var(--accent-hero-via)] to-[var(--accent-hero-to)] p-4 text-white shadow-[0_10px_24px_rgba(20,87,64,0.16)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] font-bold tracking-[0.14em] text-white/70 uppercase">
              APEX SALT MOUNTAIN
            </div>
            <h3 className="m-0 mt-0.5 text-[18px] font-bold text-white">
              逐鹿盐山 · {role.name}
            </h3>
          </div>
          <button
            type="button"
            disabled={actionMutation.isPending}
            onClick={() => void handleQuery()}
            className="inline-flex h-[34px] shrink-0 cursor-pointer items-center gap-1.5 rounded-[9px] border border-white/50 bg-white/12 px-3 text-[12px] font-semibold text-white transition-colors hover:bg-white/22 disabled:opacity-45"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${actionMutation.isPending ? "animate-spin" : ""}`}
            />
            <span>{actionMutation.isPending ? "查询中..." : "刷新进度"}</span>
          </button>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <div className="rounded-[12px] border border-white/25 bg-white/12 px-3 py-2">
            <div className="text-[10px] text-white/75">当前阶段</div>
            <div className="mt-0.5 font-mono text-[17px] font-bold text-white tabular-nums">
              {apexResult?.apex ? `${rounds.length} 阶段` : "—"}
            </div>
          </div>
          <div className="rounded-[12px] border border-white/25 bg-white/12 px-3 py-2">
            <div className="text-[10px] text-white/75">累计竞猜</div>
            <div className="mt-0.5 font-mono text-[17px] font-bold text-white tabular-nums">
              {apexResult?.apex ? `${totalPicks} 支` : "—"}
            </div>
          </div>
        </div>
      </div>

      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

      {apexResult?.apex && (
        <div className="overflow-hidden rounded-[14px] border border-[var(--border-subtle)] bg-white dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)]">
          <div className="border-b border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-3.5 py-2 text-[12px] font-semibold text-[var(--ink-primary)] dark:border-[var(--border-subtle)] dark:bg-[var(--surface-elevated)]">
            阶段竞猜明细
          </div>
          {rounds.length === 0 ? (
            <div className="p-4 text-center text-[12px] text-[var(--ink-muted)]">
              暂无已选队伍
            </div>
          ) : (
            <div className="max-h-52 divide-y divide-[var(--border-subtle)] overflow-y-auto text-[12px] dark:divide-[var(--border-subtle)]">
              {rounds.map((r) => (
                <div
                  key={r.scheduleId}
                  className="flex items-center justify-between px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-2">
                    <Mountain className="h-3.5 w-3.5 text-[var(--accent-primary)] dark:text-[var(--accent-primary)]" />
                    <span className="font-mono font-medium text-[var(--ink-primary)]">
                      阶段 #{r.scheduleId}
                    </span>
                  </div>
                  <Badge
                    tone={r.picks > 0 ? "accent" : "neutral"}
                    className="font-mono tabular-nums"
                  >
                    已选 {r.picks} 支
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <ReportListSection
        roleId={role.id}
        mode="apex"
        emptyText="暂无逐鹿盐山战报"
      />

      <div className="flex justify-end border-t border-[var(--border-subtle)] pt-3">
        <Button variant="secondary" onClick={onClose}>
          关闭
        </Button>
      </div>
    </div>
  );
}

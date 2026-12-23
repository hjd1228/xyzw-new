import { useState } from "react";
import { ScrollText } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Tabs } from "@/components/ui/Tabs";
import {
  ResourceBatchCard,
  ResourceBatchReceiptsSlot,
} from "@/features/game/components/ResourceBatchCard";
import { useArenaQuickController } from "@/features/game/arena/useArenaQuickController";
import type { QuickActionProps } from "../quickActionShared";
import { ArenaHeroAndToolbar } from "./ArenaHeroAndToolbar";
import { ArenaPreferencesSection } from "./ArenaPreferencesSection";
import { ArenaRankListSection } from "./ArenaRankListSection";
import { ArenaRecordsSection } from "./ArenaRecordsSection";
import { ArenaTargetsAndRunSection } from "./ArenaTargetsAndRunSection";

type ArenaSubTab = "rank" | "targets" | "records" | "logs";

export function ArenaQuickContent({ role, onClose }: QuickActionProps) {
  const [activeTab, setActiveTab] = useState<ArenaSubTab>("rank");
  const ctrl = useArenaQuickController(role);

  return (
    <div className="min-w-0 max-w-full space-y-3.5">
      <ArenaHeroAndToolbar
        role={role}
        apiMode={ctrl.apiMode}
        activityOpen={ctrl.activityOpen}
        overview={ctrl.overview}
        hasResources={Boolean(ctrl.effectiveResources)}
        effectiveTicketCount={ctrl.effectiveTicketCount}
        todayScoreDelta={ctrl.todayScoreDelta}
        preferences={ctrl.preferences}
        customCountMode={ctrl.customCountMode}
        customCountInput={ctrl.customCountInput}
        loading={ctrl.loading}
        recordSyncing={ctrl.recordSyncing}
        resourceRefreshing={ctrl.resourceRefreshing}
        batchRunning={ctrl.batchRunning}
        batchStartLocked={ctrl.batchStartLocked}
        onSetCustomCountMode={ctrl.setCustomCountMode}
        onSetCustomCountInput={ctrl.setCustomCountInput}
        onUpdatePreferences={ctrl.handleUpdatePreferences}
        onRefresh={() => void ctrl.handleRefreshOverview()}
        onStartBattles={ctrl.handleStartBattles}
      />

      {ctrl.notice && (
        <Alert tone={ctrl.notice.tone}>{ctrl.notice.message}</Alert>
      )}

      <ArenaPreferencesSection
        preferences={ctrl.preferences}
        disabled={ctrl.loading || ctrl.batchRunning}
        targetOptions={ctrl.manualTargetOptions}
        manualTargetKey={ctrl.manualTargetKey}
        manualRoleId={ctrl.manualRoleId}
        manualName={ctrl.manualName}
        manualLineup={ctrl.manualLineup}
        classificationOpen={ctrl.classificationOpen}
        onClassificationOpenChange={ctrl.setClassificationOpen}
        onManualTargetChange={ctrl.handleManualTargetChange}
        onManualRoleIdChange={ctrl.setManualRoleId}
        onManualNameChange={ctrl.setManualName}
        onManualLineupChange={ctrl.setManualLineup}
        onUpdatePreferences={ctrl.handleUpdatePreferences}
        onSaveManualLineup={ctrl.handleSaveManualLineup}
        onRemoveManualLineup={ctrl.handleRemoveManualLineup}
      />

      <div ref={ctrl.batchCardRef}>
        <ResourceBatchCard
          roleId={role.id}
          roleName={`${role.name} · ${role.server}`}
          state={ctrl.batchState}
          compact
          onRefreshLatest={() => {
            const current = ctrl.batchControllerRef.current?.getState().batch;
            if (
              current &&
              (current.status === "running" || current.status === "stopping")
            ) {
              void ctrl.batchControllerRef.current?.pollNow();
            } else {
              void ctrl.batchControllerRef.current?.loadLatest();
            }
          }}
          onConfirmStart={() =>
            void ctrl.batchControllerRef.current?.confirmStart()
          }
          onCancelConfirmation={() =>
            ctrl.batchControllerRef.current?.cancelConfirmation()
          }
          onRecoverPendingStart={() =>
            void ctrl.batchControllerRef.current?.recoverPendingStart()
          }
          onDismissPendingStart={() =>
            ctrl.batchControllerRef.current?.dismissPendingStart()
          }
          onStopBatch={() =>
            void ctrl.batchControllerRef.current?.stopCurrentBatch()
          }
          onVerifyBatch={() =>
            void ctrl.batchControllerRef.current?.verifyCurrentBatch()
          }
          onViewReceipts={(batchId) => {
            ctrl.bindReceipts(batchId);
            setActiveTab("logs");
          }}
        />
      </div>

      <div className="space-y-3">
        <Tabs<ArenaSubTab>
          value={activeTab}
          onValueChange={setActiveTab}
          items={[
            {
              value: "rank",
              label: "前 20 榜单",
              count: Math.min(ctrl.overview?.rankList.length ?? 0, 20),
            },
            {
              value: "targets",
              label: "目标与战果",
              count: ctrl.targetListView.recommendedTargets.length,
            },
            {
              value: "records",
              label: "对战记录",
              count: ctrl.records.length,
            },
            {
              value: "logs",
              label: "运行日志",
              count: ctrl.battleLogs.length,
            },
          ]}
        />

        {activeTab === "rank" && (
          <ArenaRankListSection
            rankList={ctrl.overview?.rankList ?? []}
            rankSource={ctrl.overview?.rankSource ?? null}
            manualLookup={ctrl.manualLookup}
            onQuickClassify={ctrl.handleQuickClassify}
          />
        )}

        {activeTab === "targets" && (
          <ArenaTargetsAndRunSection
            targetListView={ctrl.targetListView}
            latestRunView={ctrl.latestRunView}
          />
        )}

        {activeTab === "records" && (
          <ArenaRecordsSection
            records={ctrl.records}
            winRateSummary={ctrl.winRateSummary}
            opponentWinRates={ctrl.opponentWinRates}
            manualLookup={ctrl.manualLookup}
            syncing={ctrl.recordSyncing}
            disabled={ctrl.loading || ctrl.batchRunning}
            onPullRecords={() => void ctrl.handlePullRecords()}
            onExportPng={ctrl.handleExportPng}
            onClearLocalRecords={ctrl.handleClearLocalRecords}
          />
        )}

        {activeTab === "logs" && (
          <div className="space-y-3">
            <div className="space-y-2 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5">
              <div className="flex items-center gap-1.5 text-[13px] font-bold text-[var(--ink-primary)]">
                <ScrollText
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
                <span>本次会话日志</span>
              </div>
              {ctrl.battleLogs.length > 0 ? (
                <div className="max-h-52 space-y-1.5 overflow-y-auto font-mono text-[11px]">
                  {ctrl.battleLogs.map((log) => (
                    <div
                      key={log.id}
                      className="flex items-start gap-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] px-2.5 py-1.5"
                    >
                      <span className="shrink-0 text-[var(--ink-muted)] tabular-nums">
                        {log.time}
                      </span>
                      <span className="min-w-0 text-[var(--ink-primary)]">
                        {log.text}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="py-4 text-center text-[12px] text-[var(--ink-muted)]">
                  暂无会话日志，刷新数据或发起挑战后将实时记录。
                </p>
              )}
            </div>

            <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5">
              <ResourceBatchReceiptsSlot
                roleId={role.id}
                receipts={ctrl.receipts}
                onClearExternalFilter={ctrl.clearReceiptsFilter}
                compact
                title="后端批次操作回执"
              />
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
        <span className="text-[11px] text-[var(--ink-muted)]">
          {ctrl.apiMode === "native"
            ? "已连接竞技场专用后端接口"
            : "兼容模式：已支持避战批次挑战、峰值榜与战报同步"}
        </span>
        <Button variant="secondary" size="sm" onClick={onClose}>
          关闭
        </Button>
      </div>
    </div>
  );
}

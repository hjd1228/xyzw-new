import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Eye,
  Pencil,
  RefreshCw,
  Save,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import type { CloudLineup, RoleSummary } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Panel } from "@/components/ui/Panel";
import { ApiClientError } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import {
  applyCloudLineupRaw,
  previewCloudLineupRaw,
  useCloudLineupsQuery,
  useCreateCloudLineupMutation,
  useCurrentLineupsQuery,
  useDeleteCloudLineupMutation,
  useRenameCloudLineupMutation,
} from "@/features/game/api";
import { formatShanghaiDateTime } from "@/features/game/warAnalytics";
import {
  ASSET_FIELD_LABELS,
  ASSET_OPERATION_LABELS,
  ASSET_REASON_META,
  ASSET_RESULT_META,
  ASSET_STATUS_META,
  CLOUD_LINEUP_CONNECT_WARNING,
  CLOUD_LINEUP_RESTORE_NOTE,
  POSITION_STATUS_META,
  createCloudLineupReviewController,
  createInitialCloudLineupReviewState,
  formatAssetNullCurrent,
  formatEquipmentParts,
  formatNumericMap,
  formatPearlSnapshot,
  formatPositionHero,
  formatScalarAssetValue,
  groupAssetDiffs,
  summarizeApplyOutcome,
  summarizePlannedOperations,
  type CloudLineupReviewController,
  type CloudLineupReviewState,
  type LineupAssetDiff,
  type LineupReview,
} from "@/features/game/cloudLineupReview";

const SCENARIO_OPTIONS = ["推图", "爬塔", "盐场", "竞技场", "Boss"] as const;

export interface CloudLineupWorkspaceProps {
  role: RoleSummary;
  compact?: boolean;
  onClose?: () => void;
  /** Optional preloaded review state for SSR / component unit tests. */
  initialReviewState?: CloudLineupReviewState;
}

function renderAssetValue(
  row: LineupAssetDiff,
  side: "saved" | "current"
) {
  if (side === "current" && row.current === null) {
    return (
      <span className="text-[var(--ink-muted)]">
        {formatAssetNullCurrent(row)}
      </span>
    );
  }

  switch (row.field) {
    case "toyId": {
      const val = side === "saved" ? row.saved : row.current;
      return (
        <span className="font-mono tabular-nums">
          {formatScalarAssetValue("toyId", val, row.status, row.reason)}
        </span>
      );
    }
    case "fish": {
      const val = side === "saved" ? row.saved : row.current;
      return (
        <span className="font-mono tabular-nums">
          {formatScalarAssetValue("fish", val, row.status, row.reason)}
        </span>
      );
    }
    case "pearls": {
      const val = side === "saved" ? row.saved : row.current;
      return (
        <span className="font-mono tabular-nums break-words">
          {formatPearlSnapshot(val, row.status, row.reason)}
        </span>
      );
    }
    case "equip": {
      const val = side === "saved" ? row.saved : row.current;
      const parts = formatEquipmentParts(val);
      if (parts === null) {
        return (
          <span className="text-[var(--ink-muted)]">未知（无法核实）</span>
        );
      }
      if (parts.length === 0) {
        return <span className="text-[var(--ink-muted)]">空记录</span>;
      }
      return (
        <ul className="space-y-0.5 font-mono text-[11px] tabular-nums">
          {parts.map((part) => (
            <li key={part.part} className="break-words">
              <span className="text-[var(--ink-muted)]">部位 {part.part}：</span>
              <span>{part.summary}</span>
            </li>
          ))}
        </ul>
      );
    }
    case "clubTech": {
      const val = side === "saved" ? row.saved : row.current;
      const entries = formatNumericMap(val, "科技 #");
      if (entries === null) {
        return (
          <span className="text-[var(--ink-muted)]">未知（无法核实）</span>
        );
      }
      if (entries.length === 0) {
        return <span className="text-[var(--ink-muted)]">空记录</span>;
      }
      return (
        <div className="flex flex-wrap gap-1 font-mono text-[11px] tabular-nums">
          {entries.map((text) => (
            <span
              key={text}
              className="rounded bg-[var(--surface-fill)] px-1.5 py-0.5"
            >
              {text}
            </span>
          ))}
        </div>
      );
    }
    case "enchant": {
      const val = side === "saved" ? row.saved : row.current;
      const entries = formatNumericMap(val, "部位 ");
      if (entries === null) {
        return (
          <span className="text-[var(--ink-muted)]">未知（无法核实）</span>
        );
      }
      if (entries.length === 0) {
        return <span className="text-[var(--ink-muted)]">空记录</span>;
      }
      return (
        <div className="flex flex-wrap gap-1 font-mono text-[11px] tabular-nums">
          {entries.map((text) => (
            <span
              key={text}
              className="rounded bg-[var(--surface-fill)] px-1.5 py-0.5"
            >
              {text}
            </span>
          ))}
        </div>
      );
    }
  }
}

function ReviewDetailBody({
  review,
  mode,
  compact,
}: {
  review: LineupReview;
  mode: "preview" | "readback";
  compact: boolean;
}) {
  const assetGroups = useMemo(
    () => groupAssetDiffs(review.assets),
    [review.assets]
  );
  const resultMeta = ASSET_RESULT_META[review.assetResult];
  const slotSwitching = review.active !== review.saved.teamId;

  return (
    <div className="min-w-0 max-w-full space-y-3">
      {/* Meta badges */}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <Badge tone="accent">当前激活：{review.active} 号槽</Badge>
        <Badge tone={slotSwitching ? "warn" : "ok"}>
          目标卡槽：{review.saved.teamId} 号槽
          {mode === "preview"
            ? slotSwitching
              ? `（将从 ${review.active} 号切至 ${review.saved.teamId} 号）`
              : "（保持激活）"
            : ""}
        </Badge>
        <Badge
          tone={
            resultMeta.tone === "info" ? "neutral" : resultMeta.tone
          }
        >
          资产核验：{resultMeta.label}
        </Badge>
        <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
          核对时间：{formatShanghaiDateTime(review.checkedAt)}
        </span>
      </div>

      {/* Positions comparison */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1 text-[12px]">
          <span className="font-semibold text-[var(--ink-primary)]">
            站位比对（当前 → 保存，保留原始位置编号）
          </span>
          <span className="text-[11px] text-[var(--ink-muted)]">
            共 {review.positions.length} 个位置
          </span>
        </div>

        <div
          role="region"
          tabIndex={0}
          aria-label="站位差异对比表"
          className="max-w-full overflow-x-auto rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-panel)]"
        >
          <table className="w-full min-w-[280px] border-collapse text-left text-[11px]">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--surface-fill)]/50 text-[var(--ink-secondary)]">
                <th className="px-2.5 py-1.5 font-medium whitespace-nowrap">
                  原始位置
                </th>
                <th className="px-2.5 py-1.5 font-medium whitespace-nowrap">
                  当前 → 保存
                </th>
                <th className="px-2.5 py-1.5 font-medium whitespace-nowrap">
                  状态
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] font-mono tabular-nums">
              {review.positions.map((pos) => {
                const statusMeta = POSITION_STATUS_META[pos.status];
                return (
                  <tr key={pos.position}>
                    <td className="px-2.5 py-1.5 font-semibold text-[var(--ink-primary)] whitespace-nowrap">
                      位置 {pos.position}
                    </td>
                    <td className="px-2.5 py-1.5 text-[var(--ink-primary)] whitespace-nowrap">
                      <span
                        className={
                          pos.current === null
                            ? "text-[var(--ink-muted)]"
                            : undefined
                        }
                      >
                        {formatPositionHero(pos.current)}
                      </span>
                      <span className="mx-1.5 text-[var(--ink-muted)]">→</span>
                      <span
                        className={
                          pos.saved === null
                            ? "text-[var(--ink-muted)]"
                            : "font-semibold"
                        }
                      >
                        {formatPositionHero(pos.saved)}
                      </span>
                    </td>
                    <td className="px-2.5 py-1.5 whitespace-nowrap">
                      <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Assets comparison */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-1 text-[12px]">
          <span className="font-semibold text-[var(--ink-primary)]">
            快照资产明细（仅列快照已记录项，共 {review.assets.length} 项）
          </span>
          <span className="text-[11px] text-[var(--ink-muted)]">
            {resultMeta.description}
          </span>
        </div>

        {review.assets.length === 0 ? (
          <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-2.5 text-[11px] text-[var(--ink-secondary)]">
            该阵容快照未记录玩具、科技或武将养成资产，仅执行卡槽与站位比对。
          </div>
        ) : (
          <div className="space-y-2">
            {assetGroups.map((group) => (
              <div
                key={group.key}
                className="min-w-0 max-w-full overflow-hidden rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-panel)]"
              >
                <div className="border-b border-[var(--border-subtle)] bg-[var(--surface-fill)]/45 px-3 py-1.5 text-[11px] font-semibold text-[var(--ink-primary)]">
                  {group.title}
                </div>
                <div className="divide-y divide-[var(--border-subtle)]">
                  {group.rows.map((row) => {
                    const statusMeta = ASSET_STATUS_META[row.status];
                    const reasonMeta = ASSET_REASON_META[row.reason];
                    const rowKey = `${"heroId" in row ? row.heroId : "team"}-${row.field}`;
                    return (
                      <div
                        key={rowKey}
                        className={`px-3 py-2 text-[11px] ${
                          compact ? "space-y-1.5" : "space-y-1.5"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-[var(--ink-primary)]">
                              {ASSET_FIELD_LABELS[row.field]}
                            </span>
                            <Badge tone={statusMeta.tone}>
                              {statusMeta.label}
                            </Badge>
                            <Badge tone={reasonMeta.tone}>
                              {reasonMeta.label}
                            </Badge>
                            {row.holderHeroId !== undefined && (
                              <Badge tone="warn" className="font-mono">
                                占用武将 ID {row.holderHeroId}
                              </Badge>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {mode === "preview" && row.operation !== "none" && (
                              <Badge tone="accent">
                                预计操作：{ASSET_OPERATION_LABELS[row.operation]}
                                {row.operation === "load_pair"
                                  ? "（配对计 1 次）"
                                  : ""}
                              </Badge>
                            )}
                            {mode === "readback" && row.attempted && (
                              <Badge tone="neutral">
                                已尝试发送命令（不代表成功）
                              </Badge>
                            )}
                          </div>
                        </div>

                        <div className="grid gap-1.5 sm:grid-cols-2">
                          <div className="min-w-0 rounded-[8px] bg-[var(--surface-fill)]/40 px-2.5 py-1.5">
                            <div className="mb-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                              保存快照值
                            </div>
                            <div className="text-[var(--ink-primary)]">
                              {renderAssetValue(row, "saved")}
                            </div>
                          </div>
                          <div className="min-w-0 rounded-[8px] bg-[var(--surface-fill)]/40 px-2.5 py-1.5">
                            <div className="mb-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                              实时读取值
                            </div>
                            <div className="text-[var(--ink-primary)]">
                              {renderAssetValue(row, "current")}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function CloudLineupWorkspace({
  role,
  compact = false,
  onClose,
  initialReviewState,
}: CloudLineupWorkspaceProps) {
  const queryClient = useQueryClient();
  const restoreCheckboxId = useId();
  const [selectedSlot, setSelectedSlot] = useState<number>(1);
  const [newName, setNewName] = useState("");
  const [scenario, setScenario] =
    useState<(typeof SCENARIO_OPTIONS)[number]>("推图");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: "ok" | "info" | "danger";
    message: string;
  } | null>(null);

  const cloudQuery = useCloudLineupsQuery(role.id, true);
  const currentTeamsQuery = useCurrentLineupsQuery(role.id, false);
  const createMutation = useCreateCloudLineupMutation(role.id);
  const renameMutation = useRenameCloudLineupMutation(role.id);
  const deleteMutation = useDeleteCloudLineupMutation(role.id);

  const [reviewState, setReviewState] = useState<CloudLineupReviewState>(
    () => initialReviewState ?? createInitialCloudLineupReviewState(role.id)
  );
  const controllerRef = useRef<CloudLineupReviewController | null>(null);

  const currentTeams = currentTeamsQuery.data;
  const savedLineups = cloudQuery.data?.items ?? [];

  useEffect(() => {
    const controller = createCloudLineupReviewController({
      initialRoleId: role.id,
      previewLineup: previewCloudLineupRaw,
      applyLineup: applyCloudLineupRaw,
      onStateChange: setReviewState,
      onApplySuccess: (teams) => {
        queryClient.setQueryData(queryKeys.gameCurrentLineups(role.id), teams);
        setSelectedSlot(teams.active);
      },
      onLineupNotFound: (missingId) => {
        queryClient.setQueryData<{ items: CloudLineup[] }>(
          queryKeys.gameCloudLineups(role.id),
          (prev) =>
            prev
              ? { items: prev.items.filter((item) => item.id !== missingId) }
              : prev
        );
        void queryClient.invalidateQueries({
          queryKey: queryKeys.gameCloudLineups(role.id),
        });
      },
      onLineupConflict: () => {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.gameCloudLineups(role.id),
        });
      },
    });
    controllerRef.current = controller;
    if (!initialReviewState) {
      setReviewState(controller.getState());
    }
    return () => {
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [role.id, queryClient]);

  useEffect(() => {
    setNotice(null);
    setRenamingId(null);
    setRenameText("");
    setConfirmDeleteId(null);
    setSelectedSlot(1);
    controllerRef.current?.setRole(role.id);
  }, [role.id]);

  useEffect(() => {
    if (currentTeams?.active) {
      setSelectedSlot(currentTeams.active);
    }
  }, [currentTeams?.active]);

  useEffect(() => {
    if (!cloudQuery.data) return;
    controllerRef.current?.syncLineups(cloudQuery.data.items);
  }, [cloudQuery.data]);

  const activeSlotSnapshot = currentTeams?.items.find(
    (t) => t.teamId === selectedSlot
  );

  const handleSaveSlot = async () => {
    setNotice(null);
    const name = newName.trim() || `${selectedSlot}号槽-${scenario}`;
    try {
      await createMutation.mutateAsync({
        name,
        scenario,
        teamId: selectedSlot,
      });
      setNewName("");
      setNotice({
        tone: "ok",
        message: `已从游戏服采集 ${selectedSlot} 号卡槽并保存为云端阵容「${name}」。`,
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "采集保存阵容失败",
      });
    }
  };

  const handleRename = async (id: string) => {
    const trimmed = renameText.trim();
    if (!trimmed) return;
    setNotice(null);
    controllerRef.current?.invalidateLineup(
      id,
      "已重命名该云端阵容，旧预览与勾选状态已清空，请重新预览。"
    );
    try {
      await renameMutation.mutateAsync({ id, name: trimmed });
      setRenamingId(null);
      setRenameText("");
      setNotice({ tone: "ok", message: `已重命名为「${trimmed}」。` });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "重命名失败",
      });
    }
  };

  const handleDelete = async (item: CloudLineup) => {
    setNotice(null);
    controllerRef.current?.invalidateLineup(
      item.id,
      `已删除云端阵容「${item.name}」，旧预览与勾选状态已清空。`
    );
    try {
      await deleteMutation.mutateAsync(item.id);
      setConfirmDeleteId(null);
      setNotice({ tone: "ok", message: `已删除云端阵容「${item.name}」。` });
    } catch (error) {
      setNotice({
        tone: "danger",
        message: error instanceof ApiClientError ? error.message : "删除失败",
      });
    }
  };

  const handleRequestPreview = (item: CloudLineup) => {
    setNotice(null);
    void controllerRef.current?.requestPreview(item);
  };

  const handleConfirmApply = () => {
    setNotice(null);
    void controllerRef.current?.confirmApply();
  };

  const isBusyApplying = reviewState.phase === "applying";
  const isSlotSyncing =
    Boolean(reviewState.slotSyncing) || currentTeamsQuery.isFetching;

  const handleManualSyncSlots = async () => {
    if (isBusyApplying || isSlotSyncing) return;
    setNotice(null);
    controllerRef.current?.beginSlotSync();
    try {
      await currentTeamsQuery.refetch();
    } finally {
      controllerRef.current?.finishSlotSync();
    }
  };

  const matchedPreview =
    !isSlotSyncing &&
    reviewState.roleId === role.id &&
    reviewState.phase === "preview_ready" &&
    reviewState.preview &&
    reviewState.preview.roleId === role.id
      ? reviewState.preview
      : null;

  const matchedApplyResult =
    reviewState.roleId === role.id &&
    reviewState.applyResult &&
    (!reviewState.applyResult.review ||
      reviewState.applyResult.review.roleId === role.id)
      ? reviewState.applyResult
      : null;

  const plannedOps = useMemo(
    () =>
      matchedPreview
        ? summarizePlannedOperations(matchedPreview.assets)
        : null,
    [matchedPreview]
  );

  const applyOutcome = useMemo(
    () =>
      matchedApplyResult
        ? summarizeApplyOutcome(
            matchedApplyResult.teams,
            matchedApplyResult.review,
            matchedApplyResult.lineupName
          )
        : null,
    [matchedApplyResult]
  );

  const selectedLineupInList = reviewState.selectedLineupId
    ? savedLineups.find((x) => x.id === reviewState.selectedLineupId) ?? null
    : null;

  const slotCardClass = compact
    ? "rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5 space-y-3"
    : "p-4 space-y-3";

  const listCardClass = compact
    ? "rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] overflow-hidden"
    : "overflow-hidden";

  const SlotWrapper = compact ? "div" : Panel;
  const ListWrapper = compact ? "div" : Panel;

  return (
    <div className="min-w-0 max-w-full space-y-4">
      <Alert tone="info">{CLOUD_LINEUP_CONNECT_WARNING}</Alert>

      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

      {reviewState.staleNotice && (
        <Alert tone="warn">{reviewState.staleNotice}</Alert>
      )}

      {(cloudQuery.isError || currentTeamsQuery.isError) && (
        <Alert tone="danger">
          {currentTeamsQuery.error instanceof ApiClientError
            ? currentTeamsQuery.error.message
            : cloudQuery.error instanceof ApiClientError
              ? cloudQuery.error.message
              : "读取云端阵容或游戏卡槽失败"}
        </Alert>
      )}

      {/* 1. Live Game Slots 1-6 (Standalone Sync & Capture) */}
      <SlotWrapper className={slotCardClass}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[14px] font-semibold text-[var(--ink-primary)]">
              游戏 1–6 号卡槽快照
            </span>
            {currentTeams && (
              <Badge tone="accent">当前激活：{currentTeams.active} 号槽</Badge>
            )}
          </div>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={isSlotSyncing || isBusyApplying}
            onClick={() => void handleManualSyncSlots()}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isSlotSyncing ? "animate-spin" : ""}`}
            />
            {isSlotSyncing ? "读取中..." : "同步游戏卡槽"}
          </Button>
        </div>

        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
          {[1, 2, 3, 4, 5, 6].map((slot) => {
            const snap = currentTeams?.items.find((t) => t.teamId === slot);
            const active = selectedSlot === slot;
            return (
              <button
                key={slot}
                type="button"
                onClick={() => setSelectedSlot(slot)}
                className={`rounded-[10px] py-2 text-center text-[12px] font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-[var(--accent-primary)] text-white"
                    : "bg-[var(--surface-fill)] text-[var(--ink-primary)] hover:bg-[var(--surface-fill-hover)]"
                }`}
              >
                <div>{slot} 号槽</div>
                <div className="mt-0.5 text-[10px] opacity-80 tabular-nums">
                  {snap ? `${snap.heroes.length} 武将` : "未同步"}
                </div>
              </button>
            );
          })}
        </div>

        {activeSlotSnapshot && (
          <div className="space-y-1.5 rounded-[10px] bg-[var(--surface-fill)]/55 p-2.5 text-[11px] font-mono">
            <div className="flex flex-wrap gap-1.5">
              {activeSlotSnapshot.heroes.length === 0 ? (
                <span className="text-[var(--ink-muted)]">该卡槽暂无武将</span>
              ) : (
                activeSlotSnapshot.heroes.map((h) => (
                  <Badge key={`${h.position}-${h.heroId}`} tone="neutral">
                    位置 {h.position} · 武将 {h.heroId}
                    {h.fish ? ` · 鱼灵 ${h.fish}` : ""}
                    {h.pearls ? ` · 鱼珠 ${h.pearls.id}` : ""}
                  </Badge>
                ))
              )}
            </div>
            {(activeSlotSnapshot.toyId !== undefined ||
              (activeSlotSnapshot.clubTech &&
                Object.keys(activeSlotSnapshot.clubTech).length > 0)) && (
              <div className="flex flex-wrap items-center gap-2 text-[10px] text-[var(--ink-secondary)]">
                {activeSlotSnapshot.toyId !== undefined && (
                  <span>玩具 ID {activeSlotSnapshot.toyId}</span>
                )}
                {activeSlotSnapshot.clubTech &&
                  Object.keys(activeSlotSnapshot.clubTech).length > 0 && (
                    <span>
                      俱乐部科技{" "}
                      {Object.keys(activeSlotSnapshot.clubTech).length} 项已记录
                    </span>
                  )}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={`保存 ${selectedSlot} 号槽名称（如：盐场主力）`}
            className="flex-1 min-w-[150px]"
          />
          <select
            aria-label="阵容场景"
            value={scenario}
            onChange={(e) =>
              setScenario(e.target.value as (typeof SCENARIO_OPTIONS)[number])
            }
            className="h-9 rounded-[10px] bg-[var(--surface-fill)] px-3 text-[12px] text-[var(--ink-primary)]"
          >
            {SCENARIO_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
          <Button
            type="button"
            size="sm"
            disabled={createMutation.isPending || isBusyApplying}
            onClick={() => void handleSaveSlot()}
          >
            <Save className="h-3.5 w-3.5" />
            {createMutation.isPending
              ? "采集中..."
              : `采集保存 ${selectedSlot} 号槽`}
          </Button>
        </div>
      </SlotWrapper>

      {/* 2. Saved Cloud Lineups + C1 Preview & Readback */}
      <ListWrapper className={listCardClass}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3 text-[13px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[var(--ink-primary)]">
              已保存云端阵容 ({savedLineups.length})
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={cloudQuery.isFetching || isBusyApplying}
              onClick={() => void cloudQuery.refetch()}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${cloudQuery.isFetching ? "animate-spin" : ""}`}
              />
              刷新列表
            </Button>
          </div>
          <span className="text-[11px] text-[var(--ink-muted)]">
            {CLOUD_LINEUP_RESTORE_NOTE}
          </span>
        </div>

        {/* Preview Loading */}
        {reviewState.phase === "previewing" && (
          <div className="border-b border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-4 py-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <span className="font-semibold text-[var(--ink-primary)]">
                正在读取游戏卡槽并核验「{reviewState.selectedLineupName}」差异...
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => controllerRef.current?.cancelPreview()}
              >
                取消预览
              </Button>
            </div>
            <p className="text-[11px] text-[var(--ink-muted)]">
              只读取实时卡槽与角色资料，不切换卡槽、不上阵、不装配；请稍候。
            </p>
          </div>
        )}

        {/* Preview / Apply Error */}
        {(reviewState.phase === "preview_error" ||
          reviewState.phase === "apply_error") &&
          reviewState.error && (
            <div className="border-b border-[var(--border-subtle)] px-4 py-3 space-y-2">
              <Alert
                tone="danger"
                title={
                  reviewState.phase === "apply_error"
                    ? "云端阵容应用未完成"
                    : "云端阵容预览未完成"
                }
              >
                {reviewState.error}
              </Alert>
              <div className="flex flex-wrap items-center gap-2">
                {reviewState.phase === "preview_error" &&
                  selectedLineupInList?.snapshot && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => handleRequestPreview(selectedLineupInList)}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      手动重新预览
                    </Button>
                  )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={isSlotSyncing || isBusyApplying}
                  onClick={() => void handleManualSyncSlots()}
                >
                  同步游戏卡槽
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => controllerRef.current?.cancelPreview()}
                >
                  关闭提示
                </Button>
              </div>
            </div>
          )}

        {/* Applying in-progress */}
        {reviewState.phase === "applying" && (
          <div className="border-b border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-4 py-4 space-y-1.5">
            <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--ink-primary)]">
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-[var(--accent-primary)]" />
              <span>
                正在应用云端阵容「{reviewState.selectedLineupName}」并回读核验...
              </span>
            </div>
            <p className="text-[11px] text-[var(--ink-muted)]">
              应用期间禁止重复提交；若关闭窗口或切换角色，已发出的游戏指令可能已部分生效，稍后请先同步卡槽核对。
            </p>
          </div>
        )}

        {/* Active Preview Panel */}
        {matchedPreview && (
          <div className="border-b border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-4 py-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Eye className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
                <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
                  应用前差异预览 · {reviewState.selectedLineupName}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {selectedLineupInList?.snapshot && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => handleRequestPreview(selectedLineupInList)}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    重新预览
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => controllerRef.current?.cancelPreview()}
                >
                  取消
                </Button>
              </div>
            </div>

            {!matchedPreview.canApply && (
              <Alert tone="danger" title="当前禁止应用该阵容">
                检测到目标武将缺失或无法核实换阵条件（canApply=false），已禁用确认应用；请先在游戏内核对武将拥有状态后重新预览。
              </Alert>
            )}

            <ReviewDetailBody
              review={matchedPreview}
              mode="preview"
              compact={compact}
            />

            {/* Planned Operations + Explicit Restore Checkbox */}
            <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3 space-y-2.5">
              <div className="text-[11px] text-[var(--ink-secondary)]">
                {plannedOps && plannedOps.totalCount > 0 ? (
                  <span>
                    勾选下方装配选项后，预计执行{" "}
                    <strong className="font-semibold text-[var(--ink-primary)]">
                      {plannedOps.totalCount} 次
                    </strong>{" "}
                    资产操作：{plannedOps.descriptions.join("；")}（鱼灵与鱼珠成对装配合并计 1 次）。
                  </span>
                ) : (
                  <span>
                    当前没有可自动执行的资产装配项（不勾选仅切换卡槽与调整站位；装备、赐福、科技仅比对，被占用/未拥有/无法核实项不会自动拆卸或变更）。
                  </span>
                )}
              </div>

              <label
                htmlFor={restoreCheckboxId}
                className={`flex min-h-[44px] items-start gap-2.5 rounded-[8px] px-2 py-1.5 text-[12px] transition-colors ${
                  matchedPreview.canApply
                    ? "cursor-pointer hover:bg-[var(--surface-fill)]/50 text-[var(--ink-primary)]"
                    : "cursor-not-allowed opacity-60 text-[var(--ink-muted)]"
                }`}
              >
                <input
                  id={restoreCheckboxId}
                  type="checkbox"
                  checked={reviewState.restoreAssets}
                  disabled={!matchedPreview.canApply}
                  onChange={(e) =>
                    controllerRef.current?.setRestoreAssets(e.target.checked)
                  }
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent-primary)] cursor-pointer disabled:cursor-not-allowed"
                />
                <span className="leading-5">
                  同时装配已核验的可选资产（默认关闭；仅切换已拥有玩具及空闲鱼灵/鱼珠，不自动拆卸占用资产、不重置装备/赐福/科技）
                </span>
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-[var(--ink-muted)]">
                  将提交本次预览的实时卡槽与摘要指纹；若游戏状态变化则返回 409 并要求重新预览。
                </span>
                <Button
                  type="button"
                  size="sm"
                  disabled={!matchedPreview.canApply || isBusyApplying || isSlotSyncing}
                  onClick={handleConfirmApply}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {reviewState.restoreAssets
                    ? "确认应用（含可选装配）"
                    : "确认应用（仅站位）"}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Post-Apply Readback Panel */}
        {matchedApplyResult && applyOutcome && (
          <div className="border-b border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-4 py-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {applyOutcome.hasReadbackFailureOrStop ||
                matchedApplyResult.reviewMissing ? (
                  <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--status-warn)]" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--status-ok)]" />
                )}
                <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
                  应用回读核验 · {matchedApplyResult.lineupName}
                </span>
                <Badge tone="neutral">
                  {matchedApplyResult.restoreAssetsRequested
                    ? "本次已勾选可选装配"
                    : "本次未勾选资产装配"}
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={isSlotSyncing || isBusyApplying}
                  onClick={() => void handleManualSyncSlots()}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isSlotSyncing ? "animate-spin" : ""}`}
                  />
                  同步游戏卡槽
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => controllerRef.current?.dismissApplyResult()}
                >
                  收起回读
                </Button>
              </div>
            </div>

            <Alert tone={applyOutcome.tone} title={applyOutcome.title}>
              {applyOutcome.message}
            </Alert>

            <p className="text-[11px] text-[var(--ink-muted)]">
              说明：HTTP 200 仅确认站位已回读；资产行中的「已尝试发送命令」仅代表发起过写入，不能作为成功依据。
            </p>

            {matchedApplyResult.review && (
              <ReviewDetailBody
                review={matchedApplyResult.review}
                mode="readback"
                compact={compact}
              />
            )}
          </div>
        )}

        {/* Saved Cloud Lineups List */}
        {cloudQuery.isPending ? (
          <div className="p-6 text-center text-xs text-[var(--ink-muted)]">
            正在读取服务端云端阵容...
          </div>
        ) : savedLineups.length === 0 ? (
          <div className="p-6 text-center text-xs text-[var(--ink-secondary)]">
            暂无云端阵容，请在上方选择卡槽并点击「采集保存」。
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {savedLineups.map((item) => {
              const isSelected = reviewState.selectedLineupId === item.id;
              const isPreviewingThis =
                reviewState.phase === "previewing" && isSelected;
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    {renamingId === item.id ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Input
                          value={renameText}
                          onChange={(e) => setRenameText(e.target.value)}
                          className="h-8 w-44 text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          disabled={renameMutation.isPending}
                          onClick={() => void handleRename(item.id)}
                        >
                          确定
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setRenamingId(null)}
                        >
                          取消
                        </Button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[13px] font-semibold text-[var(--ink-primary)] break-all">
                          {item.name}
                        </span>
                        <Badge tone="accent">{item.scenario}</Badge>
                        {item.snapshot ? (
                          <Badge tone="ok">
                            {item.snapshot.teamId} 号槽快照
                          </Badge>
                        ) : (
                          <Badge tone="neutral">手工草稿（不可应用）</Badge>
                        )}
                      </div>
                    )}
                    <div className="font-mono text-[11px] text-[var(--ink-muted)]">
                      {item.snapshot
                        ? `武将 ${item.snapshot.heroes.length} 名 · 更新于 ${formatShanghaiDateTime(item.updatedAt)}`
                        : `槽位 ${item.slots.length} 项（无游戏快照） · 更新于 ${formatShanghaiDateTime(item.updatedAt)}`}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    {confirmDeleteId === item.id ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          取消
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          disabled={deleteMutation.isPending}
                          onClick={() => void handleDelete(item)}
                        >
                          确认删除
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant={isSelected ? "primary" : "secondary"}
                          disabled={
                            !item.snapshot ||
                            isBusyApplying ||
                            isPreviewingThis ||
                            isSlotSyncing
                          }
                          onClick={() => handleRequestPreview(item)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          {!item.snapshot
                            ? "不可应用"
                            : isPreviewingThis
                              ? "预览中..."
                              : "预览差异"}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          aria-label="重命名"
                          disabled={isBusyApplying}
                          onClick={() => {
                            setRenamingId(item.id);
                            setRenameText(item.name);
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          aria-label="删除"
                          disabled={deleteMutation.isPending || isBusyApplying}
                          onClick={() => setConfirmDeleteId(item.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[var(--status-danger)]" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </ListWrapper>

      {onClose && (
        <div className="flex justify-end border-t border-[var(--border-subtle)] pt-3">
          <Button type="button" variant="secondary" onClick={onClose}>
            完成
          </Button>
        </div>
      )}
    </div>
  );
}

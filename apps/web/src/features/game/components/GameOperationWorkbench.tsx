import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  RefreshCw,
  SearchCheck,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import type { GameOperationKind, RoleSummary } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { Tabs } from "@/components/ui/Tabs";
import { queryKeys } from "@/lib/query-keys";
import { useAuthStore } from "@/stores/auth.store";
import { fetchRolesList } from "@/features/tokens/api";
import {
  executeGameOperationRaw,
  fetchGameOperationOptionsRaw,
  fetchGameOperationReceiptRaw,
  fetchGameOperationsListRaw,
  previewGameOperationRaw,
  verifyGameOperationRaw,
} from "@/features/game/api";
import {
  canConfirmGameOperation,
  createGameOperationController,
  createInitialGameOperationState,
  formatOperationCostLine,
  formatOperationExpectedValue,
  formatOperationTargetSummary,
  GAME_OPERATION_BLOCKED_REASON_LABELS,
  GAME_OPERATION_GROUP_META,
  GAME_OPERATION_RECEIPT_REASON_META,
  GAME_OPERATION_RECEIPT_STATUS_META,
  GAME_OPERATION_RISK_META,
  getGameOperationDescriptor,
  getPreviewRemainingSeconds,
  hasVerifiedGameRoleId,
  isPreviewExpired,
  resolveWorkbenchRoleIdentity,
  type GameOperationController,
  type GameOperationGroupId,
  type GameOperationViewState,
  type RefreshedRoleIdentity,
} from "@/features/game/gameOperations";
import { GameOperationForm } from "@/features/game/components/GameOperationForms";
import {
  matchesLineupResearchQuote,
  type LineupResearchCandidate,
} from "@/features/game/lineupResearch";
import { formatShanghaiDateTime } from "@/features/game/warAnalytics";
import { OperationLogsSection } from "@/features/task-control/components/OperationLogsSection";

export interface GameOperationWorkbenchProps {
  role: RoleSummary;
  /** Restrict visible operation groups (defaults to all groups). */
  allowedGroups?: readonly GameOperationGroupId[];
  /** Default selected operation kind on mount. */
  defaultKind?: GameOperationKind;
  lineupResearch?: LineupResearchCandidate;
  title?: string;
  compact?: boolean;
  /** Optional preloaded state for SSR / unit tests. */
  initialState?: GameOperationViewState;
}

const ALL_GROUPS: readonly GameOperationGroupId[] = [
  "heroes",
  "equipment_pearls",
  "research_camp",
  "tower_merge",
];
const RESEARCH_GROUP: readonly GameOperationGroupId[] = ["research_camp"];
const RESEARCH_UPGRADE: readonly GameOperationKind[] = ["research.upgrade"];

export function GameOperationWorkbench({
  role,
  allowedGroups = ALL_GROUPS,
  defaultKind,
  lineupResearch,
  title = "角色手动操作工作台（预览 → 确认 → 回执 → 复查）",
  compact = false,
  initialState,
}: GameOperationWorkbenchProps) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id ?? "anonymous");

  const effectiveGroups = lineupResearch
    ? RESEARCH_GROUP
    : allowedGroups.length > 0
      ? allowedGroups
      : ALL_GROUPS;
  const initialGroup: GameOperationGroupId = useMemo(() => {
    if (defaultKind) {
      const desc = getGameOperationDescriptor(defaultKind);
      if (effectiveGroups.includes(desc.group)) return desc.group;
    }
    return effectiveGroups[0]!;
  }, [defaultKind, effectiveGroups]);

  const [activeGroup, setActiveGroup] =
    useState<GameOperationGroupId>(initialGroup);
  const [selectedKind, setSelectedKind] = useState<GameOperationKind>(
    () => defaultKind ?? GAME_OPERATION_GROUP_META[initialGroup].kinds[0]!
  );
  const [linkedBatchId, setLinkedBatchId] = useState("");
  const [logsRefreshToken, setLogsRefreshToken] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [refreshedIdentity, setRefreshedIdentity] =
    useState<RefreshedRoleIdentity | null>(null);
  const [refreshingProfile, setRefreshingProfile] = useState(false);
  const [profileRefreshMessage, setProfileRefreshMessage] = useState<{
    tone: "info" | "warn" | "danger";
    text: string;
  } | null>(null);
  const latestContextRef = useRef({
    userId,
    roleId: role.id,
    baseGameRoleId: role.gameRoleId ?? null,
  });
  latestContextRef.current = {
    userId,
    roleId: role.id,
    baseGameRoleId: role.gameRoleId ?? null,
  };

  useEffect(() => {
    setRefreshedIdentity(null);
    setProfileRefreshMessage(null);
  }, [userId, role.id]);

  const {
    verifiedGameRoleId: roleVerifiedGameId,
    effectiveExpectedGameRoleId,
  } = resolveWorkbenchRoleIdentity({
    accountId: userId,
    roleId: role.id,
    roleGameRoleId: role.gameRoleId,
    refreshedIdentity,
  });

  const [viewState, setViewState] = useState<GameOperationViewState>(
    () =>
      initialState ??
      createInitialGameOperationState(
        userId,
        role.id,
        effectiveExpectedGameRoleId
      )
  );
  const controllerRef = useRef<GameOperationController | null>(null);

  useEffect(() => {
    if (initialState) return;
    const ctrl = createGameOperationController({
      accountId: userId,
      roleId: role.id,
      expectedGameRoleId: effectiveExpectedGameRoleId,
      fetchOptions: fetchGameOperationOptionsRaw,
      previewOperation: previewGameOperationRaw,
      executeOperation: executeGameOperationRaw,
      fetchList: fetchGameOperationsListRaw,
      fetchReceipt: fetchGameOperationReceiptRaw,
      verifyOperation: verifyGameOperationRaw,
      onStateChange: setViewState,
      onTerminalReceipt: (receipt) => {
        // Invalidate affected role resources, lineups & logs caches; live reads remain user-triggered
        void queryClient.invalidateQueries({
          queryKey: queryKeys.gameResources(receipt.preview.roleId),
          refetchType: "none",
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.gameCurrentLineups(receipt.preview.roleId),
          refetchType: "none",
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.gameOperationsList(receipt.preview.roleId),
          refetchType: "none",
        });
        setLinkedBatchId(receipt.preview.requestId);
        setLogsRefreshToken((n) => n + 1);
      },
    });
    controllerRef.current = ctrl;
    setViewState(ctrl.getState());
    // Reopening panel checks local recent receipts first (zero game server connection)
    if (role.id) {
      void ctrl.loadRecentReceipts();
    }
    return () => {
      ctrl.dispose();
      if (controllerRef.current === ctrl) {
        controllerRef.current = null;
      }
    };
  }, [userId, role.id, effectiveExpectedGameRoleId, queryClient, initialState]);

  // Countdown tick only while a ready preview is open
  const readyExpiresAt =
    viewState.preview?.status === "ready" ? viewState.preview.expiresAt : null;
  useEffect(() => {
    if (!readyExpiresAt) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [readyExpiresAt]);

  const groupKinds = lineupResearch
    ? RESEARCH_UPGRADE
    : GAME_OPERATION_GROUP_META[activeGroup].kinds;
  const effectiveKind = groupKinds.includes(selectedKind)
    ? selectedKind
    : groupKinds[0]!;

  const handleGroupChange = (nextGroup: GameOperationGroupId) => {
    setActiveGroup(nextGroup);
    const firstKind = GAME_OPERATION_GROUP_META[nextGroup].kinds[0]!;
    setSelectedKind(firstKind);
    controllerRef.current?.setDraftOperation(null);
  };

  const handleKindChange = (nextKind: GameOperationKind) => {
    setSelectedKind(nextKind);
    controllerRef.current?.setDraftOperation(null);
  };

  const handleRefreshRoleProfile = async () => {
    if (refreshingProfile) return;
    setRefreshingProfile(true);
    setProfileRefreshMessage(null);
    const reqUserId = userId;
    const reqRoleId = role.id;
    const previousMismatchActualId =
      viewState.identityMismatch?.actualGameRoleId ??
      (previewIdentityMismatch && preview?.status === "ready"
        ? preview.gameRoleId
        : null);
    try {
      const data = await queryClient.fetchQuery({
        queryKey: queryKeys.roles,
        queryFn: ({ signal }) => fetchRolesList(signal),
        staleTime: 0,
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.roleDetail(reqRoleId),
      });
      if (
        latestContextRef.current.userId !== reqUserId ||
        latestContextRef.current.roleId !== reqRoleId
      ) {
        return;
      }
      // Never retain or restore any old preview confirmation after a profile refresh
      if (controllerRef.current?.getState().preview !== null) {
        controllerRef.current?.clearPreview();
      }
      const matched = data.items.find((item) => item.id === reqRoleId);
      const nextGameRoleId = matched?.gameRoleId ?? null;
      setRefreshedIdentity({
        accountId: reqUserId,
        roleId: reqRoleId,
        baseGameRoleId: latestContextRef.current.baseGameRoleId,
        gameRoleId: nextGameRoleId,
      });
      if (matched && hasVerifiedGameRoleId(matched.gameRoleId)) {
        if (
          previousMismatchActualId &&
          matched.gameRoleId !== previousMismatchActualId
        ) {
          setProfileRefreshMessage({
            tone: "warn",
            text: `已刷新角色资料，当前角色游戏 ID 为 ${matched.gameRoleId}，仍与上次服务端响应（${previousMismatchActualId}）不一致，已继续拦截确认，请核对角色绑定或重新预览。`,
          });
        } else {
          setProfileRefreshMessage({
            tone: "info",
            text: `已核实当前角色游戏 ID（${matched.gameRoleId}），请重新生成操作预览后再确认执行。`,
          });
        }
      } else {
        setProfileRefreshMessage({
          tone: "warn",
          text: "已刷新角色资料，但该角色仍缺少有效的游戏角色 ID（请先在角色卡片刷新资源或核对绑定后再试）。",
        });
      }
    } catch {
      if (
        latestContextRef.current.userId !== reqUserId ||
        latestContextRef.current.roleId !== reqRoleId
      ) {
        return;
      }
      setProfileRefreshMessage({
        tone: "danger",
        text: "刷新角色资料失败，请稍后重试。",
      });
    } finally {
      if (
        latestContextRef.current.userId === reqUserId &&
        latestContextRef.current.roleId === reqRoleId
      ) {
        setRefreshingProfile(false);
      }
    }
  };

  const renderRefreshProfileButton = () => (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      disabled={refreshingProfile}
      onClick={() => void handleRefreshRoleProfile()}
    >
      <RefreshCw
        className={`h-3.5 w-3.5 ${refreshingProfile ? "animate-spin" : ""}`}
      />
      {refreshingProfile ? "刷新资料中..." : "刷新角色资料"}
    </Button>
  );

  const preview =
    viewState.roleId === role.id ? viewState.preview : null;
  const previewRemainingSec = getPreviewRemainingSeconds(preview, nowMs);
  const previewExpired =
    preview?.status === "ready" && isPreviewExpired(preview, nowMs);
  const previewIdentityMismatch =
    preview?.status === "ready" &&
    roleVerifiedGameId !== null &&
    preview.gameRoleId !== roleVerifiedGameId;
  const lineupResearchChanged =
    lineupResearch !== undefined &&
    preview?.status === "ready" &&
    !matchesLineupResearchQuote(preview, lineupResearch);
  const canConfirm =
    !lineupResearchChanged &&
    roleVerifiedGameId !== null &&
    viewState.expectedGameRoleId === roleVerifiedGameId &&
    canConfirmGameOperation(viewState, nowMs);
  const activeReceipt =
    viewState.roleId === role.id ? viewState.activeReceipt : null;
  const activeVerification = activeReceipt
    ? viewState.verificationsByRequestId[activeReceipt.preview.requestId] ?? null
    : null;

  const Wrapper = compact ? "section" : Panel;
  const wrapperClass = compact
    ? "min-w-0 max-w-full space-y-4 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5"
    : "min-w-0 max-w-full space-y-4 p-4";

  return (
    <Wrapper className={wrapperClass} aria-label={title}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Wrench
            className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
            aria-hidden="true"
          />
          <h3 className="text-[15px] font-semibold text-[var(--ink-primary)]">
            {title}
          </h3>
          <Badge tone="accent">
            {role.name} · {role.server}
          </Badge>
          {roleVerifiedGameId ? (
            <Badge tone="ok" className="font-mono text-[10px]">
              游戏 ID {roleVerifiedGameId}
            </Badge>
          ) : (
            <Badge tone="warn" className="text-[10px]">
              游戏 ID 未核实
            </Badge>
          )}
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={viewState.listLoading}
          onClick={() => void controllerRef.current?.loadRecentReceipts()}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${viewState.listLoading ? "animate-spin" : ""}`}
          />
          刷新最近回执
        </Button>
      </div>

      {/* Unverified gameRoleId guardrail */}
      {!roleVerifiedGameId && (
        <Alert tone="warn" title="当前角色缺少已核实的游戏角色 ID">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              确认执行前必须先核实当前角色的游戏角色 ID 并与预览结果一致；请先刷新角色资料，核实身份后再重新预览，禁止仅凭昵称猜测目标角色。
            </span>
            {renderRefreshProfileButton()}
          </div>
        </Alert>
      )}
      {profileRefreshMessage && (
        <Alert tone={profileRefreshMessage.tone}>
          {profileRefreshMessage.text}
        </Alert>
      )}

      {/* Pending recovery lock banner */}
      {viewState.pendingExecution && (
        <div
          role="alert"
          className="rounded-[12px] border border-[var(--status-warn)]/45 bg-[var(--status-warn-soft)]/50 p-3.5 space-y-2 text-[12px]"
        >
          <div className="flex items-start gap-2 font-semibold text-[var(--status-warn)]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              存在待核对的原提交记录（请求号 #
              {viewState.pendingExecution.requestId.slice(0, 8)}），已锁定重复提交
            </span>
          </div>
          <p className="text-[11px] leading-relaxed text-[var(--ink-secondary)]">
            原操作：
            <strong className="text-[var(--ink-primary)]">
              {getGameOperationDescriptor(
                viewState.pendingExecution.operation.kind
              ).title}
            </strong>{" "}
            （{formatOperationTargetSummary(viewState.pendingExecution.operation)}
            ）。关闭或离开页面不能视为取消成功；请先按原请求号查询本站回执，切勿重新预览消费。
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={viewState.recovering}
              onClick={() =>
                void controllerRef.current?.lookupReceiptByRequestId(
                  viewState.pendingExecution?.requestId
                )
              }
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${viewState.recovering ? "animate-spin" : ""}`}
              />
              {viewState.recovering ? "查询中..." : "按原请求号查询回执"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setLinkedBatchId(viewState.pendingExecution?.requestId ?? "");
                setLogsRefreshToken((n) => n + 1);
              }}
            >
              <ClipboardList className="h-3.5 w-3.5" />
              查关联操作日志
            </Button>
            {viewState.pendingExecution.notFoundOnce &&
              !viewState.pendingExecution.serverAcknowledged && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={viewState.recovering}
                  onClick={() =>
                    controllerRef.current?.dismissPendingExecution()
                  }
                >
                  已核实未受理，解除锁定
                </Button>
              )}
          </div>
        </div>
      )}

      {viewState.notice && (
        <div role="status" aria-live="polite">
          <Alert tone={viewState.notice.tone}>{viewState.notice.message}</Alert>
        </div>
      )}
      {viewState.optionsError && (
        <Alert
          tone="danger"
          title={
            viewState.optionsErrorReason === "identity_mismatch"
              ? "候选列表与当前角色游戏 ID 不一致"
              : undefined
          }
        >
          {viewState.optionsErrorReason === "identity_mismatch" ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{viewState.optionsError}</span>
              {renderRefreshProfileButton()}
            </div>
          ) : (
            viewState.optionsError
          )}
        </Alert>
      )}
      {viewState.previewError && (
        <Alert
          tone="danger"
          title={
            viewState.previewErrorReason === "identity_mismatch"
              ? "角色游戏 ID 与预览结果不一致"
              : undefined
          }
        >
          {viewState.previewErrorReason === "identity_mismatch" ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{viewState.previewError}</span>
              {renderRefreshProfileButton()}
            </div>
          ) : (
            viewState.previewError
          )}
        </Alert>
      )}
      {viewState.executeError && (
        <Alert
          tone="danger"
          title={
            viewState.executeErrorReason === "identity_mismatch"
              ? "角色游戏 ID 与预览结果不一致"
              : undefined
          }
        >
          {viewState.executeErrorReason === "identity_mismatch" ||
          viewState.executeErrorReason === "unverified_identity" ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{viewState.executeError}</span>
              {renderRefreshProfileButton()}
            </div>
          ) : (
            viewState.executeError
          )}
        </Alert>
      )}

      {/* Group Tabs (when multiple groups are visible) */}
      {effectiveGroups.length > 1 && (
        <Tabs<GameOperationGroupId>
          value={activeGroup}
          onValueChange={handleGroupChange}
          items={effectiveGroups.map((groupId) => ({
            value: groupId,
            label: GAME_OPERATION_GROUP_META[groupId].shortLabel,
            count: GAME_OPERATION_GROUP_META[groupId].kinds.length,
          }))}
        />
      )}

      <p className="text-[12px] text-[var(--ink-secondary)]">
        {lineupResearch
          ? "按实时等级和费用预览此项研究。"
          : GAME_OPERATION_GROUP_META[activeGroup].description}
      </p>

      {/* Operation Kind Selector */}
      <div
        role="radiogroup"
        aria-label="选择手动操作项"
        className="flex flex-wrap gap-1.5"
      >
        {groupKinds.map((kind) => {
          const desc = getGameOperationDescriptor(kind);
          const riskMeta = GAME_OPERATION_RISK_META[desc.risk];
          const active = effectiveKind === kind;
          return (
            <button
              key={kind}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => handleKindChange(kind)}
              className={`inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-medium transition-colors ${
                active
                  ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white"
                  : "border-[var(--border-subtle)] bg-[var(--surface-fill)]/55 text-[var(--ink-primary)] hover:bg-[var(--surface-fill)]"
              }`}
            >
              <span>{desc.title}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                  active
                    ? "bg-white/20 text-white"
                    : riskMeta.badgeTone === "danger"
                      ? "bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                      : riskMeta.badgeTone === "warn"
                        ? "bg-[var(--status-warn-soft)] text-[var(--status-warn)]"
                        : "bg-[var(--surface-panel)] text-[var(--ink-secondary)]"
                }`}
              >
                {riskMeta.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Form for the selected kind */}
      <GameOperationForm
        key={`${role.id}:${effectiveKind}`}
        kind={effectiveKind}
        lineupResearch={lineupResearch}
        options={viewState.options}
        optionsLoading={viewState.optionsLoading}
        previewLoading={viewState.previewLoading}
        disabled={
          viewState.executing ||
          viewState.recovering ||
          viewState.pendingExecution !== null
        }
        onLoadOptions={(section) =>
          void controllerRef.current?.loadOptions(section)
        }
        onDraftChange={(op) => controllerRef.current?.setDraftOperation(op)}
        onRequestPreview={(op) => {
          setProfileRefreshMessage(null);
          void controllerRef.current?.requestPreview(op);
        }}
      />

      {/* Preview & Confirmation Region */}
      {preview && (
        <div
          role="region"
          aria-label="操作预览与确认"
          className={`rounded-[14px] border p-4 space-y-3.5 ${
            preview.status === "blocked"
              ? "border-[var(--status-warn)]/45 bg-[var(--status-warn-soft)]/30"
              : preview.risk === "reset"
                ? "border-[var(--status-danger)]/50 bg-[var(--status-danger-soft)]/25"
                : "border-[var(--accent-primary)]/45 bg-[var(--accent-soft)]/25"
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h4 className="text-[14px] font-semibold text-[var(--ink-primary)]">
                  {preview.title}
                </h4>
                <Badge tone={GAME_OPERATION_RISK_META[preview.risk].badgeTone}>
                  {GAME_OPERATION_RISK_META[preview.risk].label}
                </Badge>
                {preview.status === "blocked" ? (
                  <Badge tone="warn">
                    已阻止 · {GAME_OPERATION_BLOCKED_REASON_LABELS[preview.reason]}
                  </Badge>
                ) : previewExpired ? (
                  <Badge tone="danger">预览已过期（需重新预览）</Badge>
                ) : (
                  <Badge tone="ok" className="font-mono tabular-nums">
                    <Clock className="mr-1 inline h-3 w-3" />
                    剩余 {previewRemainingSec} 秒
                  </Badge>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--ink-secondary)]">
                <span>
                  角色：<strong className="text-[var(--ink-primary)]">{role.name}</strong> ({role.server})
                </span>
                <span className="font-mono">
                  游戏 ID：<strong className="text-[var(--ink-primary)]">{preview.gameRoleId}</strong>
                </span>
                <span>目标：{formatOperationTargetSummary(preview.operation)}</span>
              </div>
            </div>
            {preview.status === "ready" && (
              <span className="font-mono text-[10px] text-[var(--ink-muted)]">
                确认号 #{preview.requestId.slice(0, 8)}
              </span>
            )}
          </div>

          <p className="text-[12px] leading-5 text-[var(--ink-secondary)]">
            {preview.notice}
          </p>

          {preview.status === "blocked" ? (
            <Alert tone="warn" title="当前不可执行（预览已阻止）">
              {preview.message}
            </Alert>
          ) : (
            <>
              {/* Costs */}
              <div className="space-y-1.5">
                <div className="text-[12px] font-semibold text-[var(--ink-primary)]">
                  费用与余额核对
                </div>
                {preview.costs.length === 0 ? (
                  <div className="rounded-[10px] bg-[var(--surface-panel)] px-3 py-2 text-[12px] text-[var(--ink-secondary)]">
                    本次操作无报价费用（无费用不代表可回滚，请确认前后状态）。
                  </div>
                ) : (
                  <ul className="space-y-1.5">
                    {preview.costs.map((cost, idx) => (
                      <li
                        key={`${cost.currency}-${cost.itemId ?? "none"}-${idx}`}
                        className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-2 font-mono text-[12px] tabular-nums text-[var(--ink-primary)]"
                      >
                        {formatOperationCostLine(cost)}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Changes table */}
              <div className="space-y-1.5">
                <div className="text-[12px] font-semibold text-[var(--ink-primary)]">
                  预期变化明细（共 {preview.changes.length} 项）
                </div>
                <div
                  role="region"
                  tabIndex={0}
                  aria-label="操作预期变化明细表"
                  className="max-w-full overflow-x-auto rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-panel)]"
                >
                  <table className="w-full min-w-[320px] border-collapse text-left text-[12px]">
                    <thead>
                      <tr className="border-b border-[var(--border-subtle)] bg-[var(--surface-fill)]/45 text-[11px] text-[var(--ink-secondary)]">
                        <th className="px-3 py-1.5 font-medium">变更项</th>
                        <th className="px-3 py-1.5 font-medium">当前值</th>
                        <th className="px-3 py-1.5 font-medium">预期值</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)] font-mono tabular-nums">
                      {preview.changes.map((change) => (
                        <tr key={change.key}>
                          <td className="px-3 py-2 font-sans font-medium text-[var(--ink-primary)]">
                            {change.label}
                          </td>
                          <td className="px-3 py-2 text-[var(--ink-secondary)]">
                            {change.before}
                          </td>
                          <td className="px-3 py-2 font-semibold text-[var(--ink-primary)]">
                            {formatOperationExpectedValue(change)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Reset explicit non-default acknowledgment */}
              {preview.risk === "reset" && (
                <div className="rounded-[10px] border border-[var(--status-danger)]/45 bg-[var(--surface-panel)] p-3 space-y-1.5">
                  <div className="flex items-start gap-1.5 text-[12px] font-semibold text-[var(--status-danger)]">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>高风险重置确认</span>
                  </div>
                  <p className="text-[11px] leading-5 text-[var(--ink-secondary)]">
                    {GAME_OPERATION_RISK_META.reset.warning}
                  </p>
                  <label className="inline-flex min-h-[32px] cursor-pointer items-center gap-2 text-[12px] font-medium text-[var(--ink-primary)]">
                    <input
                      type="checkbox"
                      checked={viewState.resetAcknowledged}
                      disabled={viewState.executing || previewExpired}
                      onChange={(e) =>
                        controllerRef.current?.setResetAcknowledged(
                          e.target.checked
                        )
                      }
                      className="h-4 w-4 accent-[var(--status-danger)]"
                    />
                    <span>
                      我已核对角色（{role.name} / 游戏 ID {preview.gameRoleId}
                      ）及全部变化与风险，确认仅执行此项重置操作
                    </span>
                  </label>
                </div>
              )}

              {!roleVerifiedGameId && (
                <Alert tone="warn" title="未核实当前角色游戏 ID，禁止确认执行">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      当前角色列表缺少可信的游戏角色 ID，无法与本次预览（游戏 ID{" "}
                      <strong className="font-mono">{preview.gameRoleId}</strong>
                      ）核对一致。请先刷新角色资料，身份更新后再重新预览。
                    </span>
                    {renderRefreshProfileButton()}
                  </div>
                </Alert>
              )}

              {previewIdentityMismatch && (
                <Alert tone="danger" title="角色游戏 ID 与预览结果不一致">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      当前角色记录的游戏 ID（
                      <strong className="font-mono">{roleVerifiedGameId}</strong>
                      ）与本次预览结果（
                      <strong className="font-mono">{preview.gameRoleId}</strong>
                      ）不一致，已禁止确认执行，请刷新角色资料后重新预览。
                    </span>
                    {renderRefreshProfileButton()}
                  </div>
                </Alert>
              )}

              {lineupResearchChanged && (
                <Alert tone="warn">
                  实时研究目标与阵容预览已不一致，请重新预览云阵容后再选择。
                </Alert>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-[var(--ink-muted)]">
                  单角色仅最新预览有效，跨上海日或活动结束可提前失效；一次确认仅执行一项。
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={viewState.executing}
                    onClick={() => controllerRef.current?.clearPreview()}
                  >
                    取消
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={preview.risk === "reset" ? "danger" : "primary"}
                    disabled={!canConfirm}
                    onClick={() => {
                      if (canConfirm) void controllerRef.current?.confirmAndExecute();
                    }}
                  >
                    {viewState.executing
                      ? "正在提交执行..."
                      : previewExpired
                        ? "预览已过期"
                        : "确认执行"}
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Active Receipt & Standalone Verification */}
      {activeReceipt && (
        <div
          role="region"
          aria-label="当前操作回执详情"
          className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-[var(--accent-primary)]" />
              <h4 className="text-[14px] font-semibold text-[var(--ink-primary)]">
                操作回执 · {activeReceipt.preview.title}
              </h4>
              <Badge
                tone={GAME_OPERATION_RECEIPT_STATUS_META[activeReceipt.status].tone}
              >
                {GAME_OPERATION_RECEIPT_STATUS_META[activeReceipt.status].label}
              </Badge>
              <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                请求号 #{activeReceipt.preview.requestId.slice(0, 8)}
              </span>
            </div>
            <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
              提交于 {formatShanghaiDateTime(activeReceipt.submittedAt)}
              {activeReceipt.finishedAt
                ? ` · 结束于 ${formatShanghaiDateTime(activeReceipt.finishedAt)}`
                : ""}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[var(--ink-secondary)]">
            <span>
              游戏 ID：
              <strong className="font-mono text-[var(--ink-primary)]">
                {activeReceipt.preview.gameRoleId}
              </strong>
            </span>
            <span>
              目标：{formatOperationTargetSummary(activeReceipt.preview.operation)}
            </span>
          </div>

          {activeReceipt.status === "unconfirmed" && activeReceipt.reason && (
            <Alert
              tone="warn"
              title={`待核对原因：${GAME_OPERATION_RECEIPT_REASON_META[activeReceipt.reason].label}`}
            >
              {GAME_OPERATION_RECEIPT_REASON_META[activeReceipt.reason].detail}
            </Alert>
          )}

          {/* Evidence aligned by index with preview.changes & preview.costs */}
          {activeReceipt.evidence && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1 text-[12px]">
                <span className="font-semibold text-[var(--ink-primary)]">
                  回执核对证据（按原预览下标一一对应）
                </span>
                <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                  核对时间：{formatShanghaiDateTime(activeReceipt.evidence.checkedAt)} ·{" "}
                  {activeReceipt.evidence.matches ? "全部匹配" : "存在差异"}
                </span>
              </div>

              <div className="overflow-x-auto rounded-[10px] border border-[var(--border-subtle)]">
                <table className="w-full min-w-[340px] border-collapse text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--surface-fill)]/45 text-[11px] text-[var(--ink-secondary)]">
                      <th className="px-3 py-1.5 font-medium">项目</th>
                      <th className="px-3 py-1.5 font-medium">操作前</th>
                      <th className="px-3 py-1.5 font-medium">预期值</th>
                      <th className="px-3 py-1.5 font-medium">回读观测值</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] font-mono tabular-nums">
                    {activeReceipt.preview.changes.map((change, idx) => (
                      <tr key={change.key}>
                        <td className="px-3 py-1.5 font-sans font-medium text-[var(--ink-primary)]">
                          {change.label}
                        </td>
                        <td className="px-3 py-1.5 text-[var(--ink-secondary)]">
                          {change.before}
                        </td>
                        <td className="px-3 py-1.5 text-[var(--ink-secondary)]">
                          {formatOperationExpectedValue(change)}
                        </td>
                        <td className="px-3 py-1.5 font-semibold text-[var(--ink-primary)]">
                          {activeReceipt.evidence!.values[idx] ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {activeReceipt.preview.costs.length > 0 && (
                <div className="grid gap-1.5 sm:grid-cols-2 font-mono text-[11px] tabular-nums">
                  {activeReceipt.preview.costs.map((cost, idx) => (
                    <div
                      key={`${cost.currency}-${cost.itemId ?? "none"}-${idx}`}
                      className="rounded-[8px] bg-[var(--surface-fill)]/50 px-2.5 py-1.5"
                    >
                      {formatOperationCostLine(cost)} → 回读余额{" "}
                      <strong>
                        {activeReceipt.evidence!.balances[idx]?.toLocaleString() ?? "—"}
                      </strong>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Actions on receipt */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {activeReceipt.status === "pending" ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={viewState.recovering}
                onClick={() =>
                  void controllerRef.current?.lookupReceiptByRequestId(
                    activeReceipt.preview.requestId
                  )
                }
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${viewState.recovering ? "animate-spin" : ""}`}
                />
                本地查询原请求号状态
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={
                  viewState.verifyingRequestId === activeReceipt.preview.requestId
                }
                onClick={() =>
                  void controllerRef.current?.verifyReceipt(
                    activeReceipt.preview.requestId
                  )
                }
              >
                <SearchCheck className="h-3.5 w-3.5" />
                {viewState.verifyingRequestId === activeReceipt.preview.requestId
                  ? "主动复查中..."
                  : "主动复查当前状态"}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setLinkedBatchId(activeReceipt.preview.requestId);
                setLogsRefreshToken((n) => n + 1);
              }}
            >
              <ClipboardList className="h-3.5 w-3.5" />
              按此请求号查操作日志
            </Button>
          </div>

          {viewState.verifyError && (
            <Alert tone="danger">{viewState.verifyError}</Alert>
          )}

          {/* Standalone verification observation (never mutates historical receipt) */}
          {activeVerification && (
            <div
              role="region"
              aria-label="本次主动复查独立观测结果"
              className="rounded-[12px] border border-[var(--accent-primary)]/35 bg-[var(--surface-canvas)] p-3 space-y-2 text-[12px]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-[var(--ink-primary)]">
                  <Badge
                    tone={activeVerification.evidence.matches ? "ok" : "warn"}
                  >
                    {activeVerification.evidence.matches
                      ? "本次观测与原预期一致"
                      : "本次观测与原预期不符"}
                  </Badge>
                  <span>独立复查结果（不改写历史回执状态）</span>
                </div>
                <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                  复查时间：{formatShanghaiDateTime(activeVerification.evidence.checkedAt)}
                </span>
              </div>
              <div className="grid gap-1.5 sm:grid-cols-2 font-mono text-[11px] tabular-nums">
                {activeReceipt.preview.changes.map((change, idx) => (
                  <div
                    key={change.key}
                    className="rounded-[8px] bg-[var(--surface-panel)] px-2.5 py-1.5 flex items-center justify-between gap-2"
                  >
                    <span className="font-sans text-[var(--ink-secondary)]">
                      {change.label}
                    </span>
                    <strong className="text-[var(--ink-primary)]">
                      {activeVerification.evidence.values[idx] ?? "—"}
                    </strong>
                  </div>
                ))}
                {activeReceipt.preview.costs.map((cost, idx) => (
                  <div
                    key={`verify-cost-${idx}`}
                    className="rounded-[8px] bg-[var(--surface-panel)] px-2.5 py-1.5 flex items-center justify-between gap-2"
                  >
                    <span className="font-sans text-[var(--ink-secondary)]">
                      余额核对（{formatOperationCostLine(cost).split("：")[0]}）
                    </span>
                    <strong className="text-[var(--ink-primary)]">
                      {activeVerification.evidence.balances[idx]?.toLocaleString() ??
                        "—"}
                    </strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Recent 20 Local Receipts List */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
            本角色最近已提交操作（最多 20 条，仅读本站）
          </span>
          <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
            共 {viewState.recentReceipts.length} 条
          </span>
        </div>

        {viewState.listError && <Alert tone="danger">{viewState.listError}</Alert>}

        {viewState.listLoading && viewState.recentReceipts.length === 0 ? (
          <div className="rounded-[10px] bg-[var(--surface-fill)]/45 p-3 text-center text-[12px] text-[var(--ink-muted)]">
            正在读取本站最近操作记录...
          </div>
        ) : viewState.recentReceipts.length === 0 ? (
          <div className="rounded-[10px] bg-[var(--surface-fill)]/45 p-3 text-center text-[12px] text-[var(--ink-secondary)]">
            当前角色暂无已提交的手工操作记录。
          </div>
        ) : (
          <div className="max-h-56 overflow-y-auto divide-y divide-[var(--border-subtle)] rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[12px]">
            {viewState.recentReceipts.map((receipt) => {
              const selected =
                activeReceipt?.preview.requestId === receipt.preview.requestId;
              const statusMeta = GAME_OPERATION_RECEIPT_STATUS_META[receipt.status];
              return (
                <button
                  key={receipt.preview.requestId}
                  type="button"
                  onClick={() => controllerRef.current?.selectReceipt(receipt)}
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left transition-colors ${
                    selected
                      ? "bg-[var(--accent-primary-soft)]/45"
                      : "hover:bg-[var(--surface-fill)]/45"
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-[var(--ink-primary)]">
                        {receipt.preview.title}
                      </span>
                      <Badge tone={statusMeta.tone} className="text-[10px]">
                        {statusMeta.label}
                      </Badge>
                      <span className="font-mono text-[10px] text-[var(--ink-muted)]">
                        #{receipt.preview.requestId.slice(0, 8)}
                      </span>
                    </div>
                    <div className="truncate text-[11px] text-[var(--ink-secondary)]">
                      {formatOperationTargetSummary(receipt.preview.operation)}
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
                    {formatShanghaiDateTime(receipt.submittedAt)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Linked Operation Logs (queryable by requestId as batchId) */}
      {linkedBatchId && (
        <OperationLogsSection
          roleId={role.id}
          batchIdFilter={linkedBatchId}
          refreshToken={logsRefreshToken}
          onClearExternalFilter={() => setLinkedBatchId("")}
          compact
          title="关联指令回执日志（responded 仅代表收到回包，请以上方核对回执为准）"
        />
      )}
    </Wrapper>
  );
}

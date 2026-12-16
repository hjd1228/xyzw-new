import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import {
  CheckCircle2,
  Clock,
  Play,
  RefreshCw,
  Search,
  Square,
} from "lucide-react";
import type {
  ResourceKey,
  RoleSummary,
  TaskLogEntry,
  TaskRunSummary,
} from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Tabs } from "@/components/ui/Tabs";
import { ApiClientError } from "@/lib/api-client";
import { useWorkspaceStore } from "@/stores/workspace.store";
import {
  usePushStatusQuery,
  useRoleActionMutation,
  useRoleServersQuery,
  useSwitchRoleServerMutation,
  type ActionResponse,
} from "@/features/game/api";
import {
  CloudLineupWorkspace,
  type CloudLineupWorkspaceProps,
} from "@/features/game/components/CloudLineupWorkspace";
import { PushLineupsCard } from "@/features/game/components/PushLineupsCard";
import { PushLogsCard } from "@/features/game/components/PushLogsCard";
import {
  ResourceBatchCard,
  useResourceBatchController,
} from "@/features/game/components/ResourceBatchCard";
import { isResourceBatchStartLocked } from "@/features/game/resourceBatches";
import {
  extractPushLogsRunSnapshot,
  getPushLogsSyncKey,
} from "@/features/game/pushSpecial";
import { useRoleResourceRefresh } from "@/features/game/useRoleResourceRefresh";
import { formatResourceNumber } from "@/features/tokens/resourceRefreshDiff";
import {
  fetchTaskRunLogsPageRaw,
  fetchTaskRunsPageRaw,
  useStopTaskRunMutation,
  useTaskConfigsQuery,
  useTriggerTaskRunMutation,
} from "@/features/task-control/api";
import {
  createInitialTaskRunLogsState,
  createInitialTaskRunsState,
  createTaskRunLogsController,
  createTaskRunsController,
  resolveSyncedRunSelection,
  type TaskRunLogsController,
  type TaskRunLogsViewState,
  type TaskRunsController,
  type TaskRunsViewState,
} from "@/features/task-control/taskRunsPagination";
import { OperationLogsSection } from "@/features/task-control/components/OperationLogsSection";
import { ResourceLogsSection } from "@/features/game/components/ResourceLogsSection";
import { DailyTaskStatusCard } from "@/features/role-settings/components/DailyTaskStatusCard";
import { getTodayShanghaiDate } from "@/features/game/reportCanvasExport";
import { formatShanghaiDateTime } from "@/features/game/warAnalytics";
import { realtimeWsClient } from "@/lib/ws-client";
import { GAME_MODULE_SHORT_LABELS } from "@/features/task-control/components/ScheduleEditorDialog";

interface ActionProps {
  role: RoleSummary;
  onClose: () => void;
}

/* ================= 1. 云端阵容 ================= */
export function CloudLineupContent({
  role,
  onClose,
  initialReviewState,
}: ActionProps & {
  initialReviewState?: CloudLineupWorkspaceProps["initialReviewState"];
}) {
  return (
    <CloudLineupWorkspace
      role={role}
      compact
      onClose={onClose}
      initialReviewState={initialReviewState}
    />
  );
}

/* ================= 2. 推图 ================= */
export function PushStageContent({ role, onClose }: ActionProps) {
  const pushQuery = usePushStatusQuery(role.id, true);
  const actionMutation = useRoleActionMutation(role.id);
  const [logsRefreshToken, setLogsRefreshToken] = useState(0);
  const [notice, setNotice] = useState<{
    tone: "ok" | "info" | "danger";
    message: string;
  } | null>(null);

  const status = pushQuery.data;

  const runAction = async (
    actionId: "level" | "push.start" | "push.stop" | "push.logs"
  ) => {
    setNotice(null);
    try {
      const res = await actionMutation.mutateAsync({ actionId });
      if (actionId === "push.logs") {
        void pushQuery.refetch();
        setLogsRefreshToken((n) => n + 1);
      }
      if (actionId === "level") {
        setNotice({
          tone: "ok",
          message: `已同步最新关卡：第 ${res.level ?? "未知"} 关。`,
        });
      } else if (actionId === "push.start") {
        setNotice({
          tone: "ok",
          message:
            "后台推图任务已启动（单次最多推进 100 关，关闭弹窗不影响后台执行）。",
        });
      } else if (actionId === "push.stop") {
        setNotice({
          tone: "info",
          message:
            "已下发停止推图指令；任务停止后请手动核对角色当前卡槽，不承诺已自动恢复。",
        });
      } else {
        setNotice({ tone: "info", message: "已刷新推图日志。" });
      }
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "推图操作失败",
      });
    }
  };

  return (
    <div className="min-w-0 max-w-full space-y-4">
      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}
      {pushQuery.isError && (
        <Alert tone="danger">
          {pushQuery.error instanceof ApiClientError
            ? pushQuery.error.message
            : "加载推图状态失败"}
        </Alert>
      )}

      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-[12px] bg-[var(--surface-fill)]/65 px-3 py-2.5 text-center">
          <div className="text-[11px] text-[var(--ink-muted)]">推图状态</div>
          <div className="mt-1">
            <Badge tone={status?.running ? "accent" : "neutral"}>
              {status?.running ? "推进中" : "已停止"}
            </Badge>
          </div>
        </div>
        <div className="rounded-[12px] bg-[var(--surface-fill)]/65 px-3 py-2.5 text-center">
          <div className="text-[11px] text-[var(--ink-muted)]">最近确认关卡</div>
          <div className="mt-0.5 font-mono text-[15px] font-semibold text-[var(--ink-primary)] tabular-nums">
            {status?.level !== null && status?.level !== undefined
              ? `第 ${status.level} 关`
              : "未同步"}
          </div>
        </div>
        <div className="rounded-[12px] bg-[var(--surface-fill)]/65 px-3 py-2.5 text-center">
          <div className="text-[11px] text-[var(--ink-muted)]">最近运行状态</div>
          <div className="mt-0.5 text-[13px] font-medium text-[var(--ink-primary)]">
            {status?.run
              ? ROLE_RUN_STATUS_META[status.run.status].label
              : "暂无"}
          </div>
        </div>
      </div>

      {status?.run?.status === "failed" && (
        <Alert tone="danger" title="最近一次推图异常停止">
          {status.run.summary}（请手动核对当前卡槽，不承诺已自动恢复）
        </Alert>
      )}

      <Alert tone="info">
        推图卡槽默认关闭，启用后按已核实的对手匹配。自动火把未开放。「通用阵容设置」中的默认阵容仍仅用于「阵容检查」调度模块，点击跳转不会启动推图、切换卡槽或消耗资源。关闭弹窗不会停止后台任务；切换失败、等待期间配置或阵容变化、断线及主动停止均请手动核对当前卡槽。
      </Alert>

      <div className="flex flex-wrap items-center gap-2">
        {status?.running ? (
          <Button
            size="sm"
            variant="danger"
            disabled={actionMutation.isPending}
            onClick={() => void runAction("push.stop")}
          >
            <Square className="h-3.5 w-3.5" />
            停止推图
          </Button>
        ) : (
          <Button
            size="sm"
            disabled={actionMutation.isPending}
            onClick={() => void runAction("push.start")}
          >
            <Play className="h-3.5 w-3.5" />
            开始后台推图
          </Button>
        )}
        <Button
          size="sm"
          variant="secondary"
          disabled={actionMutation.isPending}
          onClick={() => void runAction("level")}
        >
          同步当前关卡
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={pushQuery.isFetching}
          onClick={() => {
            const prevSyncKey = getPushLogsSyncKey(
              extractPushLogsRunSnapshot(role.id, status)
            );
            void pushQuery.refetch().then((result) => {
              const nextSyncKey = getPushLogsSyncKey(
                extractPushLogsRunSnapshot(role.id, result.data)
              );
              if (!nextSyncKey || nextSyncKey === prevSyncKey) {
                setLogsRefreshToken((n) => n + 1);
              }
            });
          }}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${pushQuery.isFetching ? "animate-spin" : ""}`}
          />
          刷新状态
        </Button>
        <Button size="sm" variant="ghost" asChild>
          <Link
            to={`/workspace/settings/${encodeURIComponent(role.id)}?cat=login`}
            className="no-underline"
            onClick={onClose}
          >
            防顶号/重连设置
          </Link>
        </Button>
        <Button size="sm" variant="ghost" asChild>
          <Link
            to={`/workspace/settings/${encodeURIComponent(role.id)}?cat=lineup`}
            className="no-underline"
            onClick={onClose}
          >
            通用阵容设置
          </Link>
        </Button>
      </div>

      <PushLineupsCard
        roleId={role.id}
        roleName={role.name}
        pushRunning={Boolean(status?.running)}
        compact
      />

      <PushLogsCard
        roleId={role.id}
        roleName={role.name}
        compact
        refreshToken={logsRefreshToken}
        runSnapshot={extractPushLogsRunSnapshot(role.id, status)}
      />

      <div className="flex justify-end border-t border-[var(--border-subtle)] pt-3">
        <Button variant="secondary" onClick={onClose}>
          关闭
        </Button>
      </div>
    </div>
  );
}

/* ================= 3. 月度任务 ================= */
function parseQuickStrictInt(
  raw: string,
  min: number,
  max: number
): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n < min || n > max) return null;
  return n;
}

export function MonthlyTaskContent({ role, onClose }: ActionProps) {
  const actionMutation = useRoleActionMutation(role.id);
  const [result, setResult] = useState<ActionResponse | null>(null);
  const [fishTarget, setFishTarget] = useState("10");
  const [arenaTarget, setArenaTarget] = useState("10");
  const [teamId, setTeamId] = useState("");
  const [activeBatchId, setActiveBatchId] = useState("");
  const [clearDateToken, setClearDateToken] = useState(0);
  const [opLogsRefreshToken, setOpLogsRefreshToken] = useState(0);
  const [notice, setNotice] = useState<{
    tone: "ok" | "warn" | "danger";
    message: string;
  } | null>(null);
  const batchCardRef = useRef<HTMLDivElement | null>(null);
  const opLogsRef = useRef<HTMLDivElement | null>(null);

  const { viewState: batchState, controllerRef: batchControllerRef } =
    useResourceBatchController({
      roleId: role.id,
      onBatchStarted: (batch) => {
        setActiveBatchId(batch.batchId);
        setClearDateToken((n) => n + 1);
        setOpLogsRefreshToken((n) => n + 1);
      },
      onBatchTerminal: (batch) => {
        setActiveBatchId((prev) => prev || batch.batchId);
        setOpLogsRefreshToken((n) => n + 1);
      },
    });
  const batchStartLocked = isResourceBatchStartLocked(batchState);

  const handleQuery = async () => {
    setNotice(null);
    try {
      const res = await actionMutation.mutateAsync({ actionId: "monthly" });
      setResult(res);
      setNotice({
        tone: "ok",
        message: `已查询本月进度（${res.period?.date ?? "上海时间"}）。`,
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "查询月度任务失败",
      });
    }
  };

  const handleRequestFill = () => {
    setNotice(null);
    const fish = parseQuickStrictInt(fishTarget, 0, 320);
    if (fish === null) {
      setNotice({
        tone: "danger",
        message: "月度钓鱼补齐次数无效：请输入 0 至 320 的整数。",
      });
      return;
    }
    const arena =
      result?.period?.arenaOpen === false
        ? 0
        : parseQuickStrictInt(arenaTarget, 0, 240);
    if (arena === null) {
      setNotice({
        tone: "danger",
        message: "月度竞技场补齐次数无效：请输入 0 至 240 的整数。",
      });
      return;
    }
    if (fish === 0 && arena === 0) {
      setNotice({
        tone: "warn",
        message:
          result?.period?.arenaOpen === false
            ? "当前竞技场已休赛且钓鱼补齐次数为 0，无需执行。"
            : "钓鱼与竞技场补齐次数不能同时为 0。",
      });
      return;
    }
    const parsedTeamId = teamId ? parseQuickStrictInt(teamId, 1, 6) : undefined;
    if (teamId && parsedTeamId === null) {
      setNotice({
        tone: "danger",
        message: "卡槽编号无效，请选择 1 至 6 号槽或不切换。",
      });
      return;
    }
    const ok =
      batchControllerRef.current?.requestConfirmation({
        actionId: "monthly.fill",
        fish,
        arena,
        ...(typeof parsedTeamId === "number" ? { teamId: parsedTeamId } : {}),
      }) ?? false;
    if (ok) {
      batchCardRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  };

  const handleViewBatchReceipts = (batchId: string) => {
    setActiveBatchId(batchId);
    setClearDateToken((n) => n + 1);
    setOpLogsRefreshToken((n) => n + 1);
    opLogsRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
    });
  };

  const fishProgress = result?.progress?.fish ?? null;
  const arenaProgress = result?.progress?.arena ?? null;
  const fishRemaining =
    fishProgress !== null ? Math.max(0, 320 - fishProgress) : null;
  const arenaRemaining =
    arenaProgress !== null ? Math.max(0, 240 - arenaProgress) : null;

  return (
    <div className="min-w-0 max-w-full space-y-4">
      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--ink-secondary)]">
          {result?.period ? (
            <>
              <Badge tone="neutral" className="font-mono">
                {result.period.date}（第 {result.period.day}/{result.period.days} 天）
              </Badge>
              <Badge tone={result.period.arenaOpen ? "ok" : "warn"}>
                {result.period.arenaOpen ? "竞技场开放中" : "竞技场已休赛"}
              </Badge>
            </>
          ) : (
            <span>点击右侧「查询进度」从游戏服读取本月钓鱼与竞技场统计</span>
          )}
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={actionMutation.isPending}
          onClick={() => void handleQuery()}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${actionMutation.isPending ? "animate-spin" : ""}`}
          />
          查询进度
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 space-y-2">
          <div className="flex items-center justify-between text-[13px]">
            <span className="font-semibold text-[var(--ink-primary)]">
              月度钓鱼（普通鱼竿 · 目标 320）
            </span>
            <span className="font-mono font-semibold text-[var(--accent-primary)] tabular-nums">
              {fishProgress !== null ? `${fishProgress} / 320` : "— / 320"}
            </span>
          </div>
          {fishRemaining !== null && (
            <div className="flex items-center justify-between text-[11px] text-[var(--ink-secondary)]">
              <span>本月剩余 {fishRemaining} 次</span>
              {fishRemaining > 0 && (
                <button
                  type="button"
                  onClick={() => setFishTarget(String(fishRemaining))}
                  className="cursor-pointer font-medium text-[var(--accent-primary)] hover:underline"
                >
                  填入剩余
                </button>
              )}
            </div>
          )}
          <div className="space-y-1">
            <label className="text-[11px] text-[var(--ink-secondary)]">
              本次最多补齐次数（0–320）
            </label>
            <Input
              type="number"
              min={0}
              max={320}
              value={fishTarget}
              onChange={(e) => setFishTarget(e.target.value)}
              className="font-mono"
            />
          </div>
        </div>

        <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 space-y-2">
          <div className="flex items-center justify-between text-[13px]">
            <span className="font-semibold text-[var(--ink-primary)]">
              月度竞技场（挑战券 · 目标 240）
            </span>
            <span className="font-mono font-semibold text-[var(--accent-primary)] tabular-nums">
              {arenaProgress !== null ? `${arenaProgress} / 240` : "— / 240"}
            </span>
          </div>
          {arenaRemaining !== null && (
            <div className="flex items-center justify-between text-[11px] text-[var(--ink-secondary)]">
              <span>
                {result?.period?.arenaOpen === false
                  ? "休赛期自动跳过竞技场"
                  : `本月剩余 ${arenaRemaining} 次`}
              </span>
              {arenaRemaining > 0 && result?.period?.arenaOpen !== false && (
                <button
                  type="button"
                  onClick={() => setArenaTarget(String(arenaRemaining))}
                  className="cursor-pointer font-medium text-[var(--accent-primary)] hover:underline"
                >
                  填入剩余
                </button>
              )}
            </div>
          )}
          <div className="space-y-1">
            <label className="text-[11px] text-[var(--ink-secondary)]">
              本次最多补齐次数（0–240）
            </label>
            <Input
              type="number"
              min={0}
              max={240}
              disabled={result?.period?.arenaOpen === false}
              value={arenaTarget}
              onChange={(e) => setArenaTarget(e.target.value)}
              className="font-mono"
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] bg-[var(--surface-fill)]/55 px-3.5 py-2.5 text-[12px]">
        <span className="text-[var(--ink-secondary)]">
          竞技场切换卡槽（可选，结束后自动尝试恢复）
        </span>
        <select
          aria-label="月度补齐卡槽"
          value={teamId}
          onChange={(e) => setTeamId(e.target.value)}
          className="h-8 rounded-[8px] bg-[var(--surface-panel)] px-2.5 text-xs text-[var(--ink-primary)]"
        >
          <option value="">不切换卡槽</option>
          {[1, 2, 3, 4, 5, 6].map((slot) => (
            <option key={slot} value={String(slot)}>
              {slot} 号槽
            </option>
          ))}
        </select>
      </div>

      <div ref={batchCardRef}>
        <ResourceBatchCard
          roleId={role.id}
          roleName={`${role.name} · ${role.server}`}
          state={batchState}
          compact
          onRefreshLatest={() => {
            const current = batchControllerRef.current?.getState().batch;
            if (
              current &&
              (current.status === "running" || current.status === "stopping")
            ) {
              void batchControllerRef.current?.pollNow();
            } else {
              void batchControllerRef.current?.loadLatest();
            }
          }}
          onConfirmStart={() => void batchControllerRef.current?.confirmStart()}
          onCancelConfirmation={() => batchControllerRef.current?.cancelConfirmation()}
          onRecoverPendingStart={() =>
            void batchControllerRef.current?.recoverPendingStart()
          }
          onDismissPendingStart={() =>
            batchControllerRef.current?.dismissPendingStart()
          }
          onStopBatch={() => void batchControllerRef.current?.stopCurrentBatch()}
          onVerifyBatch={() => void batchControllerRef.current?.verifyCurrentBatch()}
          onViewReceipts={handleViewBatchReceipts}
        />
      </div>

      <div ref={opLogsRef}>
        <OperationLogsSection
          roleId={role.id}
          batchIdFilter={activeBatchId}
          clearDateToken={clearDateToken}
          onClearExternalFilter={() => setActiveBatchId("")}
          refreshToken={opLogsRefreshToken}
          compact
          title="操作回执与奖励/消耗"
        />
      </div>

      <div className="flex justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
        <Button variant="secondary" onClick={onClose}>
          关闭
        </Button>
        <Button disabled={batchStartLocked} onClick={handleRequestFill}>
          <Play className="h-4 w-4" />
          发起受控补齐
        </Button>
      </div>
    </div>
  );
}

/* ================= 4. 资源消耗 ================= */
const CHEST_OPTIONS: ReadonlyArray<{
  itemId: number;
  label: string;
  resourceKey: ResourceKey;
}> = [
  { itemId: 2001, label: "木宝箱", resourceKey: "wooden-chest" },
  { itemId: 2002, label: "青铜宝箱", resourceKey: "bronze-chest" },
  { itemId: 2003, label: "黄金宝箱", resourceKey: "golden-chest" },
  { itemId: 2004, label: "铂金宝箱", resourceKey: "platinum-chest" },
  { itemId: 2005, label: "钻石宝箱", resourceKey: "diamond-chest" },
];

export function ResourceConsumeContent({ role, onClose }: ActionProps) {
  const actionMutation = useRoleActionMutation(role.id);
  const { effectiveResources, isRefreshing, handleRefresh } =
    useRoleResourceRefresh({ role });
  const [kind, setKind] = useState<"chest" | "fish" | "recruit" | "arena">(
    "chest"
  );
  const [chestItemId, setChestItemId] = useState<number>(2001);
  const [fishType, setFishType] = useState<1 | 2>(1);
  const [count, setCount] = useState("10");
  const [arenaLogs, setArenaLogs] = useState<
    Array<{ id: number; time: string; text: string; batchId?: string }>
  >([]);
  const [activeBatchId, setActiveBatchId] = useState("");
  const [clearDateToken, setClearDateToken] = useState(0);
  const [opLogsRefreshToken, setOpLogsRefreshToken] = useState(0);
  const [notice, setNotice] = useState<{
    tone: "ok" | "danger";
    message: string;
  } | null>(null);
  const batchCardRef = useRef<HTMLDivElement | null>(null);
  const opLogsRef = useRef<HTMLDivElement | null>(null);

  const { viewState: batchState, controllerRef: batchControllerRef } =
    useResourceBatchController({
      roleId: role.id,
      onBatchStarted: (batch) => {
        setActiveBatchId(batch.batchId);
        setClearDateToken((n) => n + 1);
        setOpLogsRefreshToken((n) => n + 1);
      },
      onBatchTerminal: (batch) => {
        setActiveBatchId((prev) => prev || batch.batchId);
        setOpLogsRefreshToken((n) => n + 1);
      },
    });
  const batchStartLocked = isResourceBatchStartLocked(batchState);

  const resourceMap = useMemo(() => {
    const map = new Map<ResourceKey, number | null>();
    for (const item of effectiveResources?.items ?? []) {
      map.set(item.key, item.value);
    }
    return map;
  }, [effectiveResources]);

  const currentStockKey: ResourceKey =
    kind === "chest"
      ? (CHEST_OPTIONS.find((c) => c.itemId === chestItemId)?.resourceKey ??
        "wooden-chest")
      : kind === "fish"
        ? fishType === 1
          ? "normal-fishing-rod"
          : "gold-fishing-rod"
        : kind === "recruit"
          ? "recruit-token"
          : "arena-ticket";
  const currentStock = resourceMap.get(currentStockKey) ?? null;

  const handleViewBatchReceipts = (batchId: string) => {
    setActiveBatchId(batchId);
    setClearDateToken((n) => n + 1);
    setOpLogsRefreshToken((n) => n + 1);
    opLogsRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
    });
  };

  const handleExecute = async () => {
    setNotice(null);
    const parsedCount = parseQuickStrictInt(count, 1, 100);
    if (parsedCount === null) {
      setNotice({
        tone: "danger",
        message: "执行次数无效：请输入 1 至 100 的整数。",
      });
      return;
    }

    if (kind !== "arena") {
      const action =
        kind === "chest"
          ? ({
              actionId: "chest",
              itemId: chestItemId,
              count: parsedCount,
            } as const)
          : kind === "fish"
            ? ({
                actionId: "fish",
                type: fishType,
                count: parsedCount,
              } as const)
            : ({
                actionId: "recruit",
                count: parsedCount,
              } as const);
      const ok = batchControllerRef.current?.requestConfirmation(action) ?? false;
      if (ok) {
        batchCardRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });
      }
      return;
    }

    // Arena single-shot action (not part of C3 ResourceActionSchema)
    try {
      const res = await actionMutation.mutateAsync({
        actionId: "arena",
        count: parsedCount,
      });
      const doneCount = res.count ?? parsedCount;
      const timeStr = new Date(res.executedAt).toLocaleTimeString();
      if (res.batchId) {
        setActiveBatchId(res.batchId);
        setClearDateToken((n) => n + 1);
      }
      setOpLogsRefreshToken((n) => n + 1);
      setArenaLogs((prev) => [
        {
          id: Date.now(),
          time: timeStr,
          text: `竞技场门票 × ${doneCount}`,
          batchId: res.batchId,
        },
        ...prev.slice(0, 9),
      ]);
      setNotice({
        tone: "ok",
        message: res.batchId
          ? `竞技场挑战已完成：实际提交确认 ${doneCount} 次（批次 #${res.batchId.slice(0, 8)}，${timeStr}）。`
          : `竞技场挑战已完成：实际提交确认 ${doneCount} 次（${timeStr}）。`,
      });
    } catch (error) {
      setActiveBatchId("");
      setOpLogsRefreshToken((n) => n + 1);
      setNotice({
        tone: "danger",
        message: `${
          error instanceof ApiClientError ? error.message : "竞技场消耗执行失败"
        }（已发出的指令可能已部分生效，请查看下方操作回执核对，切勿自动重发）`,
      });
    }
  };

  return (
    <div className="min-w-0 max-w-full space-y-4">
      <Alert tone="info">
        开箱、钓鱼、招募走持久化长批次接口（1–100 次，确认后发起，离开弹窗仍继续执行，可随时停止与回读核对）；异常时不自动重发。
      </Alert>
      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

      <Tabs
        value={kind}
        onValueChange={(v) => setKind(v as typeof kind)}
        items={[
          { value: "chest", label: "开宝箱" },
          { value: "fish", label: "钓鱼" },
          { value: "recruit", label: "招募" },
          { value: "arena", label: "竞技场" },
        ]}
      />

      <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 space-y-3">
        {kind === "chest" && (
          <div className="space-y-1.5">
            <label className="text-[12px] font-medium text-[var(--ink-primary)]">
              宝箱类型
            </label>
            <div className="flex flex-wrap gap-1.5">
              {CHEST_OPTIONS.map((opt) => (
                <button
                  key={opt.itemId}
                  type="button"
                  onClick={() => setChestItemId(opt.itemId)}
                  className={`rounded-full px-3 py-1 text-[12px] font-medium transition-colors cursor-pointer ${
                    chestItemId === opt.itemId
                      ? "bg-[var(--accent-primary)] text-white"
                      : "bg-[var(--surface-fill)] text-[var(--ink-primary)]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {kind === "fish" && (
          <div className="space-y-1.5">
            <label className="text-[12px] font-medium text-[var(--ink-primary)]">
              鱼竿类型
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setFishType(1)}
                className={`rounded-full px-3 py-1 text-[12px] font-medium cursor-pointer ${
                  fishType === 1
                    ? "bg-[var(--accent-primary)] text-white"
                    : "bg-[var(--surface-fill)] text-[var(--ink-primary)]"
                }`}
              >
                普通鱼竿
              </button>
              <button
                type="button"
                onClick={() => setFishType(2)}
                className={`rounded-full px-3 py-1 text-[12px] font-medium cursor-pointer ${
                  fishType === 2
                    ? "bg-[var(--accent-primary)] text-white"
                    : "bg-[var(--surface-fill)] text-[var(--ink-primary)]"
                }`}
              >
                黄金鱼竿
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-[var(--surface-fill)]/55 px-3 py-2 text-[12px]">
          <span className="text-[var(--ink-secondary)]">
            当前库存：
            <strong className="ml-1 font-mono text-[var(--ink-primary)] tabular-nums">
              {currentStock !== null
                ? formatResourceNumber(currentStock).exact
                : "未同步"}
            </strong>
          </span>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={isRefreshing}
            onClick={() => void handleRefresh()}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`}
            />
            刷新库存
          </Button>
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-[12px] font-medium text-[var(--ink-primary)]">
              执行次数（1–100）
            </label>
            <div className="flex items-center gap-1">
              {[10, 20, 50, 100].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setCount(String(preset))}
                  className={`cursor-pointer rounded-full px-2 py-0.5 font-mono text-[11px] ${
                    count === String(preset)
                      ? "bg-[var(--accent-primary)] text-white"
                      : "bg-[var(--surface-fill)] text-[var(--ink-secondary)]"
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
          <Input
            type="number"
            min={1}
            max={100}
            value={count}
            onChange={(e) => setCount(e.target.value)}
            className="max-w-[160px] font-mono"
          />
          {kind === "chest" && (Number(count) || 0) % 10 !== 0 && (
            <p className="text-[11px] text-[var(--status-warn)]">
              提示：游戏开箱按 10 个一组提交，非 10 倍数将拆分为最后一组补足余数。
            </p>
          )}
        </div>
      </div>

      <div ref={batchCardRef}>
        <ResourceBatchCard
          roleId={role.id}
          roleName={`${role.name} · ${role.server}`}
          state={batchState}
          compact
          onRefreshLatest={() => {
            const current = batchControllerRef.current?.getState().batch;
            if (
              current &&
              (current.status === "running" || current.status === "stopping")
            ) {
              void batchControllerRef.current?.pollNow();
            } else {
              void batchControllerRef.current?.loadLatest();
            }
          }}
          onConfirmStart={() => void batchControllerRef.current?.confirmStart()}
          onCancelConfirmation={() => batchControllerRef.current?.cancelConfirmation()}
          onRecoverPendingStart={() =>
            void batchControllerRef.current?.recoverPendingStart()
          }
          onDismissPendingStart={() =>
            batchControllerRef.current?.dismissPendingStart()
          }
          onStopBatch={() => void batchControllerRef.current?.stopCurrentBatch()}
          onVerifyBatch={() => void batchControllerRef.current?.verifyCurrentBatch()}
          onViewReceipts={handleViewBatchReceipts}
        />
      </div>

      {arenaLogs.length > 0 && (
        <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] overflow-hidden text-[11px]">
          <div className="border-b border-[var(--border-subtle)] bg-[var(--surface-fill)]/45 px-3 py-1.5 font-semibold text-[var(--ink-secondary)]">
            竞技场消耗记录 ({arenaLogs.length})
          </div>
          <div className="max-h-24 overflow-y-auto divide-y divide-[var(--border-subtle)] font-mono tabular-nums">
            {arenaLogs.map((row) => (
              <div
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5"
              >
                <span className="text-[var(--ink-primary)]">{row.text}</span>
                <div className="flex items-center gap-2">
                  {row.batchId && (
                    <button
                      type="button"
                      onClick={() => handleViewBatchReceipts(row.batchId!)}
                      className="cursor-pointer text-[var(--accent-primary)] hover:underline"
                    >
                      批次 #{row.batchId.slice(0, 8)}
                    </button>
                  )}
                  <span className="text-[var(--ink-muted)]">{row.time}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div ref={opLogsRef}>
        <OperationLogsSection
          roleId={role.id}
          batchIdFilter={activeBatchId}
          clearDateToken={clearDateToken}
          onClearExternalFilter={() => setActiveBatchId("")}
          refreshToken={opLogsRefreshToken}
          compact
          title="操作回执与奖励/消耗"
        />
      </div>

      <div className="flex justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
        <Button variant="secondary" onClick={onClose}>
          关闭
        </Button>
        <Button
          disabled={kind === "arena" ? actionMutation.isPending : batchStartLocked}
          onClick={() => void handleExecute()}
        >
          <Play className="h-4 w-4" />
          {kind === "arena"
            ? actionMutation.isPending
              ? "执行中..."
              : "确认竞技场消耗"
            : "发起批次消耗"}
        </Button>
      </div>
    </div>
  );
}

/* ================= 5. 切换区服 ================= */
export function SwitchServerContent({ role, onClose }: ActionProps) {
  const setActiveRole = useWorkspaceStore((s) => s.setActiveRole);
  const serversQuery = useRoleServersQuery(role.id, false);
  const switchMutation = useSwitchRoleServerMutation(role.id);
  const [selectedId, setSelectedId] = useState("");
  const [serverKeyword, setServerKeyword] = useState("");
  const [notice, setNotice] = useState<{
    tone: "ok" | "danger";
    message: string;
  } | null>(null);

  const items = serversQuery.data?.items ?? [];
  const filteredItems = useMemo(() => {
    const q = serverKeyword.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (srv) =>
        srv.name.toLowerCase().includes(q) ||
        srv.server.toLowerCase().includes(q) ||
        srv.id.toLowerCase().includes(q)
    );
  }, [items, serverKeyword]);

  const handleSwitch = async () => {
    if (!selectedId) return;
    setNotice(null);
    try {
      const switched = await switchMutation.mutateAsync(selectedId);
      setActiveRole({
        id: switched.id,
        name: switched.name,
        server: switched.server,
        connectionState: switched.connectionState,
      });
      setNotice({
        tone: "ok",
        message: `已切换至「${switched.name} · ${switched.server}」，原角色与设置已保留。`,
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "切换区服失败",
      });
    }
  };

  return (
    <div className="space-y-4">
      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}
      {serversQuery.isError && (
        <Alert tone="danger">
          {serversQuery.error instanceof ApiClientError
            ? serversQuery.error.message
            : "查询区服列表失败，请确认该角色已绑定授权账号且外部授权服务已配置。"}
        </Alert>
      )}

      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] text-[var(--ink-secondary)]">
          当前区服：<strong className="font-mono text-[var(--ink-primary)]">{role.server}</strong>
        </span>
        <Button
          size="sm"
          variant="secondary"
          disabled={serversQuery.isFetching}
          onClick={() => void serversQuery.refetch()}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${serversQuery.isFetching ? "animate-spin" : ""}`}
          />
          拉取同账号区服
        </Button>
      </div>

      <Alert tone="info">
        支持外部授权角色及同账号已核验的微信直连扫码角色直接切换；若目标为尚未导入的新区服，请先在同一登录会话中重新微信扫码授权后再拉取区服列表。切区保留原角色与现有配置，无扣费、无重置。
      </Alert>

      {items.length > 0 && (
        <div className="space-y-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
            <Input
              value={serverKeyword}
              onChange={(e) => setServerKeyword(e.target.value)}
              placeholder="搜索目标区服或角色名..."
              className="h-8 pl-8 text-[12px]"
            />
          </div>
          <div className="max-h-56 overflow-y-auto divide-y divide-[var(--border-subtle)] rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)]">
            {filteredItems.map((srv) => (
              <label
                key={srv.id}
                className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-[13px] cursor-pointer hover:bg-[var(--surface-fill)]/50"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="target-server"
                    checked={selectedId === srv.id}
                    onChange={() => setSelectedId(srv.id)}
                    className="accent-[var(--accent-primary)]"
                  />
                  <span className="font-medium text-[var(--ink-primary)]">
                    {srv.name}
                  </span>
                </div>
                <Badge tone="neutral" className="font-mono">
                  {srv.server}
                </Badge>
              </label>
            ))}
          </div>
        </div>
      )}

      <div className="flex justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
        <Button variant="secondary" onClick={onClose}>
          关闭
        </Button>
        <Button
          disabled={!selectedId || switchMutation.isPending}
          onClick={() => void handleSwitch()}
        >
          {switchMutation.isPending ? "切换中..." : "确认切区"}
        </Button>
      </div>
    </div>
  );
}

/* ================= 6. 日志 ================= */
const ROLE_RUN_STATUS_META: Record<
  TaskRunSummary["status"],
  { label: string; tone: "neutral" | "accent" | "ok" | "danger" | "warn" }
> = {
  queued: { label: "排队中", tone: "neutral" },
  running: { label: "执行中", tone: "accent" },
  succeeded: { label: "成功", tone: "ok" },
  failed: { label: "失败", tone: "danger" },
  cancelled: { label: "已取消", tone: "warn" },
};

const ROLE_LOG_LEVEL_TONE: Record<
  TaskLogEntry["level"],
  "neutral" | "warn" | "danger"
> = {
  info: "neutral",
  warn: "warn",
  error: "danger",
};

export function RoleLogsContent({
  role,
  onClose,
  initialTab = "records",
}: ActionProps & {
  initialTab?: "records" | "receipts" | "inventory" | "daily";
}) {
  const todayShanghai = getTodayShanghaiDate();
  const [tab, setTab] = useState<"records" | "receipts" | "inventory" | "daily">(
    initialTab
  );
  const [runDateFilter, setRunDateFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | TaskRunSummary["status"]
  >("all");
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [receiptRunIdFilter, setReceiptRunIdFilter] = useState<string>("");
  const [receiptDateFilter, setReceiptDateFilter] = useState<string>("");
  const [receiptsRefreshToken, setReceiptsRefreshToken] = useState(0);
  const [inventoryRefreshToken, setInventoryRefreshToken] = useState(0);
  const [notice, setNotice] = useState<{
    tone: "ok" | "info" | "danger";
    message: string;
  } | null>(null);

  const configsQuery = useTaskConfigsQuery();
  const triggerRunMutation = useTriggerTaskRunMutation();
  const stopRunMutation = useStopTaskRunMutation();

  const [runsState, setRunsState] = useState<TaskRunsViewState>(() =>
    createInitialTaskRunsState(role.id, 10)
  );
  const runsControllerRef = useRef<TaskRunsController | null>(null);

  const [runLogsState, setRunLogsState] = useState<TaskRunLogsViewState>(() =>
    createInitialTaskRunLogsState(null, role.id, 20)
  );
  const runLogsControllerRef = useRef<TaskRunLogsController | null>(null);

  useEffect(() => {
    const controller = createTaskRunsController({
      initialRoleId: role.id,
      pageSize: 10,
      fetchPage: fetchTaskRunsPageRaw,
      onStateChange: setRunsState,
    });
    runsControllerRef.current = controller;
    setRunDateFilter("");
    setStatusFilter("all");
    setSelectedRunId(null);
    setReceiptRunIdFilter("");
    setReceiptDateFilter("");
    void controller.refresh();
    return () => {
      controller.dispose();
      if (runsControllerRef.current === controller) {
        runsControllerRef.current = null;
      }
    };
  }, [role.id]);

  useEffect(() => {
    const controller = createTaskRunLogsController({
      pageSize: 20,
      fetchPage: fetchTaskRunLogsPageRaw,
      onStateChange: setRunLogsState,
    });
    runLogsControllerRef.current = controller;
    return () => {
      controller.dispose();
      if (runLogsControllerRef.current === controller) {
        runLogsControllerRef.current = null;
      }
    };
  }, [role.id]);

  useEffect(() => {
    return realtimeWsClient.subscribe((event) => {
      if (event.type === "task.log.appended") {
        runLogsControllerRef.current?.appendWsEntry(event.payload);
      }
    });
  }, []);

  const runs = runsState.roleId === role.id ? runsState.items : [];
  const schedule = (configsQuery.data?.items ?? []).find(
    (c) => c.roleId === role.id
  );
  const activeRun = runs.find(
    (r) => r.status === "queued" || r.status === "running"
  );
  const latestRun = runs[0] ?? null;

  const {
    filteredRuns,
    selectedRun,
    effectiveReceiptRunId,
  } = useMemo(
    () =>
      resolveSyncedRunSelection({
        runs,
        statusFilter,
        selectedRunId,
        receiptRunIdFilter,
      }),
    [runs, statusFilter, selectedRunId, receiptRunIdFilter]
  );

  useEffect(() => {
    if (runsState.loading) return;
    if (filteredRuns.length === 0) {
      if (selectedRunId !== null) setSelectedRunId(null);
      if (receiptRunIdFilter) setReceiptRunIdFilter("");
      return;
    }
    const nextId =
      selectedRunId && filteredRuns.some((r) => r.id === selectedRunId)
        ? selectedRunId
        : filteredRuns[0]!.id;
    if (nextId !== selectedRunId) {
      setSelectedRunId(nextId);
    }
    if (receiptRunIdFilter && receiptRunIdFilter !== nextId) {
      setReceiptRunIdFilter(nextId);
    }
  }, [filteredRuns, runsState.loading, selectedRunId, receiptRunIdFilter]);

  useEffect(() => {
    void runLogsControllerRef.current?.setTarget(
      selectedRun?.id ?? null,
      role.id,
      ""
    );
  }, [selectedRun?.id, role.id]);

  const handleSelectRun = (run: TaskRunSummary) => {
    setSelectedRunId(run.id);
    setReceiptRunIdFilter((prev) => (prev ? run.id : ""));
  };

  const handleInspectRunReceipts = (run: TaskRunSummary) => {
    setSelectedRunId(run.id);
    setReceiptRunIdFilter(run.id);
    setReceiptDateFilter("");
    setTab("receipts");
  };

  const handleRunDateChange = (nextDate: string) => {
    setRunDateFilter(nextDate);
    setSelectedRunId(null);
    setReceiptRunIdFilter("");
    setReceiptDateFilter(nextDate);
    void runsControllerRef.current?.setFilters({ date: nextDate });
  };

  const handleStatusFilterChange = (
    nextStatus: "all" | TaskRunSummary["status"]
  ) => {
    setStatusFilter(nextStatus);
    const nextFiltered =
      nextStatus === "all" ? runs : runs.filter((r) => r.status === nextStatus);
    const nextSelected =
      nextFiltered.find((r) => r.id === selectedRunId) ??
      nextFiltered[0] ??
      null;
    setSelectedRunId(nextSelected?.id ?? null);
    setReceiptRunIdFilter((prev) =>
      prev && nextSelected ? nextSelected.id : ""
    );
  };

  const handleRefresh = () => {
    setNotice(null);
    void configsQuery.refetch();
    void runsControllerRef.current?.refresh();
    if (selectedRun) {
      void runLogsControllerRef.current?.refresh();
    }
    if (tab === "receipts") {
      setReceiptsRefreshToken((n) => n + 1);
    } else if (tab === "inventory") {
      setInventoryRefreshToken((n) => n + 1);
    }
  };

  const handleTrigger = async () => {
    setNotice(null);
    const modules =
      schedule && schedule.enabledModules.length > 0
        ? schedule.enabledModules
        : (["daily-tasks"] as const);
    try {
      const created = await triggerRunMutation.mutateAsync({
        roleId: role.id,
        payload: { modules: [...modules] },
      });
      setSelectedRunId(created.id);
      setReceiptRunIdFilter(created.id);
      setReceiptDateFilter("");
      setTab("records");
      void runsControllerRef.current?.refresh();
      setNotice({
        tone: "ok",
        message: `已触发「${role.name}」执行任务，状态：${ROLE_RUN_STATUS_META[created.status].label}。`,
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "触发运行失败",
      });
    }
  };

  const handleStop = async () => {
    setNotice(null);
    try {
      const res = await stopRunMutation.mutateAsync(role.id);
      void runsControllerRef.current?.refresh();
      setNotice({
        tone: res.stopped ? "ok" : "info",
        message: res.stopped
          ? `已请求停止「${role.name}」当前任务。`
          : "当前无正在运行的任务。",
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "停止任务失败",
      });
    }
  };

  return (
    <div className="min-w-0 max-w-full space-y-4">
      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

      {runsState.error && tab === "records" && (
        <Alert tone="danger" title="加载运行日志失败">
          {runsState.error}
        </Alert>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs
          value={tab}
          onValueChange={(v) =>
            setTab(v as "records" | "receipts" | "inventory" | "daily")
          }
          items={[
            {
              value: "records",
              label: "运行日志",
              count: runsState.pagination?.total ?? runs.length,
            },
            { value: "receipts", label: "操作回执" },
            { value: "inventory", label: "库存变动" },
            { value: "daily", label: "日常与排程" },
          ]}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {activeRun ? (
            <Button
              size="sm"
              variant="danger"
              disabled={stopRunMutation.isPending}
              onClick={() => void handleStop()}
            >
              <Square className="h-3.5 w-3.5" />
              停止运行
            </Button>
          ) : (
            <Button
              size="sm"
              disabled={triggerRunMutation.isPending}
              onClick={() => void handleTrigger()}
            >
              <Play className="h-3.5 w-3.5" />
              {triggerRunMutation.isPending ? "提交中..." : "立即执行"}
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={handleRefresh}>
            <RefreshCw
              className={`h-3.5 w-3.5 ${
                runsState.loading || runLogsState.loading ? "animate-spin" : ""
              }`}
            />
            刷新
          </Button>
        </div>
      </div>

      {tab === "daily" ? (
        <div className="min-w-0 max-w-full space-y-3">
          <DailyTaskStatusCard roleId={role.id} compact />

          <div className="grid grid-cols-2 gap-2">
            {[
              {
                label: "定时策略",
                value: schedule?.enabled
                  ? schedule.cronExpression
                  : "已暂停",
              },
              {
                label: "最近状态",
                value: latestRun
                  ? ROLE_RUN_STATUS_META[latestRun.status].label
                  : "暂无记录",
              },
              {
                label: "总运行记录",
                value: String(runsState.pagination?.total ?? runs.length),
              },
              {
                label: "最近触发",
                value: latestRun
                  ? formatShanghaiDateTime(latestRun.startedAt)
                  : "—",
              },
            ].map((k) => (
              <div
                key={k.label}
                className="rounded-[12px] bg-[var(--surface-fill)]/65 px-3 py-2 text-center"
              >
                <div className="text-[11px] text-[var(--ink-muted)]">{k.label}</div>
                <div className="mt-0.5 truncate font-mono text-[12px] font-semibold text-[var(--ink-primary)] tabular-nums">
                  {k.value}
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5 space-y-2">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-semibold text-[var(--ink-primary)]">
                已配置的调度模块
              </span>
              <Badge tone={schedule?.enabled ? "ok" : "neutral"}>
                {schedule?.enabled ? "Cron 已启用" : "Cron 未启用"}
              </Badge>
            </div>
            {(schedule?.enabledModules.length ?? 0) === 0 ? (
              <div className="text-[12px] text-[var(--ink-muted)]">
                尚未自定义模块，手动触发默认执行「日常任务」。
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {schedule!.enabledModules.map((mod) => (
                  <Badge key={mod} tone="accent">
                    {GAME_MODULE_SHORT_LABELS[mod] ?? mod}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : tab === "receipts" ? (
        <OperationLogsSection
          roleId={role.id}
          dateFilter={effectiveReceiptRunId ? "" : receiptDateFilter}
          runIdFilter={effectiveReceiptRunId}
          onClearExternalFilter={() => {
            setReceiptRunIdFilter("");
            setReceiptDateFilter("");
          }}
          refreshToken={receiptsRefreshToken}
          compact
        />
      ) : tab === "inventory" ? (
        <ResourceLogsSection
          roleId={role.id}
          refreshToken={inventoryRefreshToken}
          compact
        />
      ) : (
        <div className="min-w-0 max-w-full space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="date"
                aria-label="按开始时间上海日期筛选执行记录"
                value={runDateFilter}
                max={todayShanghai}
                onChange={(e) => handleRunDateChange(e.target.value)}
                className="h-8 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-fill)] px-2 font-mono text-[11px] text-[var(--ink-primary)]"
              />
              {runDateFilter ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => handleRunDateChange("")}
                >
                  全部日期
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => handleRunDateChange(todayShanghai)}
                >
                  今天
                </Button>
              )}
            </div>
            <select
              aria-label="按状态筛选执行记录"
              value={statusFilter}
              onChange={(e) =>
                handleStatusFilterChange(
                  e.target.value as "all" | TaskRunSummary["status"]
                )
              }
              className="h-8 rounded-[8px] bg-[var(--surface-fill)] px-2 text-[11px] text-[var(--ink-primary)]"
            >
              <option value="all">全部状态 ({filteredRuns.length})</option>
              <option value="succeeded">成功</option>
              <option value="failed">失败</option>
              <option value="running">执行中</option>
              <option value="cancelled">已取消</option>
            </select>
          </div>

          {runsState.loading ? (
            <div className="rounded-[14px] border border-[var(--border-subtle)] p-6 text-center text-[13px] text-[var(--ink-muted)]">
              正在加载运行记录...
            </div>
          ) : runs.length === 0 ? (
            <div className="rounded-[14px] border border-[var(--border-subtle)] p-6 text-center space-y-2">
              <Clock className="mx-auto h-5 w-5 text-[var(--ink-muted)]" />
              <div className="text-[13px] font-medium text-[var(--ink-primary)]">
                「{role.name}」当前筛选下暂无执行记录
              </div>
              <p className="text-[12px] text-[var(--ink-secondary)]">
                查看历史与翻页仅查站内记录，不会触发任务；如需运行可点击右上角「立即执行」。
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-hidden rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)]">
                <div className="max-h-52 overflow-y-auto divide-y divide-[var(--border-subtle)]">
                  {filteredRuns.length === 0 ? (
                    <div className="p-5 text-center text-[12px] text-[var(--ink-muted)]">
                      {runsState.pagination?.hasMore
                        ? `当前已加载页（${runs.length} / ${runsState.pagination.total} 条）中暂无「${
                            statusFilter !== "all"
                              ? ROLE_RUN_STATUS_META[statusFilter].label
                              : "匹配"
                          }」记录；状态筛选仅作用于已加载页，请点击下方「加载更多」继续查找。`
                        : "当前状态筛选条件下无执行记录。"}
                    </div>
                  ) : (
                    filteredRuns.map((run) => {
                      const meta = ROLE_RUN_STATUS_META[run.status];
                      const isSelected = run.id === selectedRun?.id;
                      return (
                        <div
                          key={run.id}
                          onClick={() => handleSelectRun(run)}
                          className={`flex w-full flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                            isSelected
                              ? "bg-[var(--accent-primary-soft)]/45"
                              : "hover:bg-[var(--surface-fill)]/50"
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge tone={meta.tone}>{meta.label}</Badge>
                              <Badge tone="neutral">
                                {run.trigger === "schedule" ? "定时" : "手动"}
                              </Badge>
                              <span className="truncate text-[12px] font-medium text-[var(--ink-primary)]">
                                {run.summary}
                              </span>
                            </div>
                            <div className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                              {formatShanghaiDateTime(run.startedAt)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleInspectRunReceipts(run);
                            }}
                            className="shrink-0 cursor-pointer text-[11px] font-medium text-[var(--accent-primary)] hover:underline"
                          >
                            回执
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>

                {runsState.pagination && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-fill)]/35 px-3.5 py-2 text-[11px]">
                    <span className="font-mono text-[var(--ink-muted)] tabular-nums">
                      第 {runsState.pagination.page} 页 · {runs.length} /{" "}
                      {runsState.pagination.total} 条
                    </span>
                    {runsState.pagination.hasMore ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={runsState.loadingMore}
                        onClick={() => void runsControllerRef.current?.loadMore()}
                      >
                        {runsState.loadingMore ? "加载中..." : "加载更多"}
                      </Button>
                    ) : (
                      <span className="text-[var(--ink-muted)]">已加载全部</span>
                    )}
                  </div>
                )}
              </div>

              {selectedRun && (
                <div className="overflow-hidden rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)]">
                  <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--border-subtle)] bg-[var(--surface-fill)]/45 px-3.5 py-2 text-[12px]">
                    <span className="font-semibold text-[var(--ink-primary)]">
                      批次明细日志
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        type="date"
                        aria-label="按行时间上海日期筛选明细日志"
                        value={runLogsState.date}
                        max={todayShanghai}
                        onChange={(e) =>
                          void runLogsControllerRef.current?.setDate(
                            e.target.value
                          )
                        }
                        className="h-7 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-1.5 font-mono text-[10px] text-[var(--ink-primary)]"
                      />
                      {runLogsState.date && (
                        <button
                          type="button"
                          onClick={() =>
                            void runLogsControllerRef.current?.clearDate()
                          }
                          className="cursor-pointer text-[10px] font-medium text-[var(--accent-primary)] hover:underline"
                        >
                          不限日期
                        </button>
                      )}
                    </div>
                  </div>
                  {runLogsState.error && (
                    <div className="border-b border-[var(--border-subtle)] px-3.5 py-2">
                      <Alert tone="danger">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>{runLogsState.error}</span>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              void runLogsControllerRef.current?.refresh()
                            }
                          >
                            重试
                          </Button>
                        </div>
                      </Alert>
                    </div>
                  )}
                  <div className="max-h-52 overflow-y-auto divide-y divide-[var(--border-subtle)] font-mono text-[12px]">
                    {runLogsState.loading ? (
                      <div className="p-4 text-center text-[var(--ink-muted)]">
                        正在加载日志明细...
                      </div>
                    ) : runLogsState.items.length === 0 ? (
                      <div className="p-4 text-center text-[var(--ink-muted)]">
                        {runLogsState.error
                          ? "分页参数或响应异常，已清空旧明细，请点击上方「重试」重新加载。"
                          : runLogsState.date
                            ? `上海日期 ${runLogsState.date} 暂无日志明细（跨日批次可切回不限日期）。`
                            : "本次执行暂无日志条目"}
                      </div>
                    ) : (
                      <>
                        {runLogsState.pagedItems.map((entry) => (
                          <div
                            key={entry.id}
                            className="flex items-start justify-between gap-2 px-3.5 py-2"
                          >
                            <div className="flex min-w-0 items-start gap-2">
                              <Badge tone={ROLE_LOG_LEVEL_TONE[entry.level]}>
                                {entry.level.toUpperCase()}
                              </Badge>
                              <span className="break-all text-[var(--ink-primary)]">
                                {entry.message}
                              </span>
                            </div>
                            <span className="shrink-0 text-[10px] text-[var(--ink-muted)] tabular-nums">
                              {formatShanghaiDateTime(entry.createdAt)}
                            </span>
                          </div>
                        ))}
                        {runLogsState.liveItems.length > 0 && (
                          <>
                            {runLogsState.pagination?.hasMore && (
                              <div className="bg-[var(--surface-fill)]/55 px-3.5 py-1.5 text-[10px] text-[var(--ink-secondary)]">
                                实时推送（尚未落入当前已加载页 ·{" "}
                                {runLogsState.liveItems.length} 条）
                              </div>
                            )}
                            {runLogsState.liveItems.map((entry) => (
                              <div
                                key={entry.id}
                                className="flex items-start justify-between gap-2 bg-[var(--accent-primary-soft)]/20 px-3.5 py-2"
                              >
                                <div className="flex min-w-0 items-start gap-2">
                                  <Badge tone={ROLE_LOG_LEVEL_TONE[entry.level]}>
                                    {entry.level.toUpperCase()}
                                  </Badge>
                                  <Badge tone="accent" className="text-[10px]">
                                    实时
                                  </Badge>
                                  <span className="break-all text-[var(--ink-primary)]">
                                    {entry.message}
                                  </span>
                                </div>
                                <span className="shrink-0 text-[10px] text-[var(--ink-muted)] tabular-nums">
                                  {formatShanghaiDateTime(entry.createdAt)}
                                </span>
                              </div>
                            ))}
                          </>
                        )}
                      </>
                    )}
                  </div>
                  {runLogsState.pagination && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-fill)]/35 px-3.5 py-2 text-[11px]">
                      <span className="font-mono text-[var(--ink-muted)] tabular-nums">
                        第 {runLogsState.pagination.page} 页 ·{" "}
                        {runLogsState.pagedItems.length} /{" "}
                        {runLogsState.pagination.total} 条
                        {runLogsState.liveItems.length > 0
                          ? `（含 ${runLogsState.liveItems.length} 条实时）`
                          : ""}
                      </span>
                      {runLogsState.pagination.hasMore ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={runLogsState.loadingMore}
                          onClick={() =>
                            void runLogsControllerRef.current?.loadMore()
                          }
                        >
                          {runLogsState.loadingMore ? "加载中..." : "加载更多明细"}
                        </Button>
                      ) : (
                        <span className="text-[var(--ink-muted)]">已加载全部</span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      <div className="flex justify-end border-t border-[var(--border-subtle)] pt-3">
        <Button variant="secondary" onClick={onClose}>
          <CheckCircle2 className="h-4 w-4" />
          完成
        </Button>
      </div>
    </div>
  );
}

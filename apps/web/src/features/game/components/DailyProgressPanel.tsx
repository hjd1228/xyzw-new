import { useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import {
  Calendar,
  CheckCircle2,
  Clock,
  Coins,
  Flame,
  Gift,
  PlayCircle,
  PlusCircle,
  RefreshCw,
  Settings,
} from "lucide-react";
import type { ResourceKey, RoleSummary } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Panel } from "@/components/ui/Panel";
import { ApiClientError } from "@/lib/api-client";
import {
  useRoleActionMutation,
  type ActionResponse,
} from "@/features/game/api";
import { useRoleResourceRefresh } from "@/features/game/useRoleResourceRefresh";
import { ResourceLogsSection } from "@/features/game/components/ResourceLogsSection";
import {
  ResourceBatchCard,
  ResourceBatchReceiptsSlot,
  useResourceBatchController,
} from "@/features/game/components/ResourceBatchCard";
import { isResourceBatchStartLocked } from "@/features/game/resourceBatches";
import {
  CORE_ASSET_METRICS,
  GROWTH_MATERIAL_METRICS,
} from "@/features/tokens/constants/resourceIcons";
import {
  formatResourceNumber,
  formatResourceSampleId,
  formatResourceUnknownLabel,
  formatSignedResourceDelta,
  getResourceSourceMeta,
  RESOURCE_VERIFICATION_NOTE,
} from "@/features/tokens/resourceRefreshDiff";
import {
  ExactResourceNumber,
  ResourceRefreshSummaryBar,
} from "@/features/tokens/components/ResourceRefreshSummaryBar";
import { DailyTaskStatusCard } from "@/features/role-settings/components/DailyTaskStatusCard";

const FISH_TARGET = 320;
const ARENA_TARGET = 240;

function formatDurationSec(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h} 小时 ${String(m).padStart(2, "0")} 分`;
  if (m > 0) return `${m} 分 ${String(sec).padStart(2, "0")} 秒`;
  return `${sec} 秒`;
}

function parseDailyStrictInt(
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

interface DailyProgressPanelProps {
  role: RoleSummary;
}

export function DailyProgressPanel({ role }: DailyProgressPanelProps) {
  const [resourceLogsRefreshToken, setResourceLogsRefreshToken] = useState(0);
  const {
    effectiveResources,
    isRefreshing,
    refreshDiff,
    refreshError,
    handleRefresh: handleSyncResources,
  } = useRoleResourceRefresh({
    role,
    onSuccessAfterDiff: async () => {
      setResourceLogsRefreshToken((n) => n + 1);
    },
  });
  const actionMutation = useRoleActionMutation(role.id);

  const [monthlyRes, setMonthlyRes] = useState<ActionResponse | null>(null);
  const [hangupState, setHangupState] = useState<ActionResponse["hangup"] | null>(
    null
  );
  const [consumptionList, setConsumptionList] = useState<
    NonNullable<ActionResponse["consumption"]> | null
  >(null);
  const [fishFill, setFishFill] = useState("10");
  const [arenaFill, setArenaFill] = useState("10");
  const [teamId, setTeamId] = useState("");
  const [notice, setNotice] = useState<{
    tone: "ok" | "warn" | "danger";
    message: string;
  } | null>(null);
  const [showReceipts, setShowReceipts] = useState(false);
  const batchCardRef = useRef<HTMLDivElement | null>(null);
  const opLogsRef = useRef<HTMLDivElement | null>(null);

  const {
    viewState: batchState,
    controllerRef: batchControllerRef,
    receipts,
    bindReceipts,
    clearReceiptsFilter,
  } = useResourceBatchController({
    roleId: role.id,
    onBatchStarted: () => {
      setShowReceipts(true);
    },
  });
  const batchStartLocked = isResourceBatchStartLocked(batchState);

  const resourceMap = useMemo(() => {
    const map = new Map<ResourceKey, { value: number | null; delta: number | null }>();
    for (const item of effectiveResources?.items ?? []) {
      map.set(item.key, { value: item.value, delta: item.delta });
    }
    return map;
  }, [effectiveResources]);

  const fishProgress = monthlyRes?.progress?.fish ?? null;
  const arenaProgress = monthlyRes?.progress?.arena ?? null;
  const fishRemaining =
    fishProgress !== null ? Math.max(0, FISH_TARGET - fishProgress) : null;
  const arenaRemaining =
    arenaProgress !== null ? Math.max(0, ARENA_TARGET - arenaProgress) : null;
  const fishPct =
    fishProgress !== null
      ? Math.min(100, Math.round((fishProgress / FISH_TARGET) * 100))
      : 0;
  const arenaPct =
    arenaProgress !== null
      ? Math.min(100, Math.round((arenaProgress / ARENA_TARGET) * 100))
      : 0;

  const monthPeriod = useMemo(() => {
    if (monthlyRes?.period) {
      return {
        day: monthlyRes.period.day,
        days: monthlyRes.period.days,
        remainingDays: Math.max(0, monthlyRes.period.days - monthlyRes.period.day),
      };
    }
    const now = new Date();
    const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const day = now.getDate();
    return { day, days, remainingDays: Math.max(0, days - day) };
  }, [monthlyRes?.period]);

  const handleOneClickFullMonthly = (kind: "fish" | "arena") => {
    setNotice(null);
    if (kind === "fish") {
      const targetCount =
        fishRemaining !== null && fishRemaining > 0
          ? fishRemaining
          : parseDailyStrictInt(fishFill, 1, 320);
      if (targetCount === null || targetCount <= 0) {
        setNotice({
          tone: "warn",
          message:
            fishRemaining === 0
              ? "本月钓鱼任务已满额（320 / 320）。"
              : "请输入有效的钓鱼补齐次数（1–320）。",
        });
        return;
      }
      setFishFill(String(targetCount));
      const ok =
        batchControllerRef.current?.requestConfirmation({
          actionId: "monthly.fill",
          fish: targetCount,
          arena: 0,
        }) ?? false;
      if (ok) {
        batchCardRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });
      }
      return;
    }

    if (monthlyRes?.period?.arenaOpen === false) {
      setNotice({
        tone: "warn",
        message: "当前处于竞技场休赛时段（每日 06:00–22:00 开放）。",
      });
      return;
    }
    const targetCount =
      arenaRemaining !== null && arenaRemaining > 0
        ? arenaRemaining
        : parseDailyStrictInt(arenaFill, 1, 240);
    if (targetCount === null || targetCount <= 0) {
      setNotice({
        tone: "warn",
        message:
          arenaRemaining === 0
            ? "本月竞技场任务已满额（240 / 240）。"
            : "请输入有效的竞技场补齐次数（1–240）。",
      });
      return;
    }
    const parsedTeamId = teamId ? parseDailyStrictInt(teamId, 1, 6) : undefined;
    setArenaFill(String(targetCount));
    const ok =
      batchControllerRef.current?.requestConfirmation({
        actionId: "monthly.fill",
        fish: 0,
        arena: targetCount,
        ...(typeof parsedTeamId === "number" ? { teamId: parsedTeamId } : {}),
      }) ?? false;
    if (ok) {
      batchCardRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  };

  const hangupPct =
    hangupState && hangupState.hangUpTime > 0
      ? Math.min(
          100,
          Math.round((hangupState.elapsed / hangupState.hangUpTime) * 100)
        )
      : 0;

  const handleQueryMonthly = async () => {
    setNotice(null);
    try {
      const res = await actionMutation.mutateAsync({ actionId: "monthly" });
      setMonthlyRes(res);
      setNotice({
        tone: "ok",
        message: `已同步月度任务进度（${res.period?.date ?? "上海时间"}）。`,
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "查询月度进度失败",
      });
    }
  };

  const handleRequestFillMonthly = (kind: "fish" | "arena" | "both") => {
    setNotice(null);
    const fish =
      kind === "arena" ? 0 : parseDailyStrictInt(fishFill, kind === "both" ? 0 : 1, 320);
    if (fish === null) {
      setNotice({
        tone: "danger",
        message: "月度钓鱼补齐次数无效：请输入合法的整数（0–320）。",
      });
      return;
    }
    const arena =
      kind === "fish" || monthlyRes?.period?.arenaOpen === false
        ? 0
        : parseDailyStrictInt(arenaFill, kind === "both" ? 0 : 1, 240);
    if (arena === null) {
      setNotice({
        tone: "danger",
        message: "月度竞技场补齐次数无效：请输入合法的整数（0–240）。",
      });
      return;
    }
    if (fish === 0 && arena === 0) {
      setNotice({
        tone: "warn",
        message: "钓鱼与竞技场补齐次数不能同时为 0。",
      });
      return;
    }
    const parsedTeamId =
      arena > 0 && teamId ? parseDailyStrictInt(teamId, 1, 6) : undefined;
    if (arena > 0 && teamId && parsedTeamId === null) {
      setNotice({
        tone: "danger",
        message: "卡槽编号无效，请选择 1 至 6 号槽或原卡槽。",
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
    bindReceipts(batchId);
    setShowReceipts(true);
    setTimeout(() => {
      opLogsRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }, 0);
  };

  const handleHangupAction = async (
    actionId: "hangup.status" | "hangup.extend" | "hangup.claim"
  ) => {
    setNotice(null);
    const label =
      actionId === "hangup.status"
        ? "查询挂机状态"
        : actionId === "hangup.extend"
          ? "挂机加钟"
          : "领取挂机收益";
    try {
      const res = await actionMutation.mutateAsync({ actionId });
      if (res.hangup) {
        setHangupState(res.hangup);
      }
      setNotice({
        tone: "ok",
        message: res.hangup
          ? `${label}成功：已挂机 ${formatDurationSec(res.hangup.elapsed)}，剩余上限 ${formatDurationSec(res.hangup.remaining)}。`
          : `${label}已完成。`,
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : `${label}失败`,
      });
    }
  };

  const handleQueryConsumption = async () => {
    setNotice(null);
    try {
      const res = await actionMutation.mutateAsync({ actionId: "consumption" });
      const items = res.consumption ?? [];
      setConsumptionList(items);
      setNotice({
        tone: "ok",
        message:
          items.length > 0
            ? `已同步 ${items.length} 项含金砖任务的活动消费进度。`
            : "当前没有进行中的金砖消费活动。",
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "查询活动消费进度失败",
      });
    }
  };

  return (
    <div className="space-y-5">
      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

      <DailyTaskStatusCard roleId={role.id} compact />

      {/* 1. 月度任务（怪兽脚本风格：本月进度概览 + 01 钓鱼 + 02 竞技场 + 执行日志） */}
      <div className="space-y-4">
        {/* Card 1: 任务概览 / 本月进度 */}
        <Panel className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="text-[12px] font-semibold text-[var(--accent-primary)]">
                任务概览
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2">
                <h3 className="text-[18px] font-bold tracking-tight text-[var(--ink-primary)]">
                  本月进度
                </h3>
                {monthlyRes?.period && (
                  <Badge tone={monthlyRes.period.arenaOpen ? "ok" : "warn"}>
                    {monthlyRes.period.arenaOpen ? "竞技场开放" : "竞技场休赛"}
                  </Badge>
                )}
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              disabled={actionMutation.isPending}
              onClick={() => void handleQueryMonthly()}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[var(--accent-primary)] ${
                  actionMutation.isPending ? "animate-spin" : ""
                }`}
              />
              刷新
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-[12px] text-[var(--ink-muted)]">
                <Calendar className="h-3.5 w-3.5" />
                <span>本月进度</span>
              </div>
              <div className="font-mono text-[22px] font-bold tracking-tight text-[var(--ink-primary)] tabular-nums">
                {monthPeriod.day} / {monthPeriod.days}
                <span className="ml-1 text-[12px] font-normal text-[var(--ink-muted)]">
                  天
                </span>
              </div>
              <div className="text-[12px] font-medium text-[var(--accent-primary)]">
                剩余 {monthPeriod.remainingDays} 天
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-[12px] text-[var(--ink-muted)]">钓鱼任务</div>
              <div className="font-mono text-[22px] font-bold tracking-tight text-[var(--ink-primary)] tabular-nums">
                {fishProgress !== null ? `${fishProgress} / ${FISH_TARGET}` : `— / ${FISH_TARGET}`}
              </div>
              <div className="text-[12px] text-[var(--ink-muted)]">
                {fishProgress !== null ? `${fishPct}% 已完成` : "点击刷新同步"}
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-[12px] text-[var(--ink-muted)]">竞技场任务</div>
              <div className="font-mono text-[22px] font-bold tracking-tight text-[var(--ink-primary)] tabular-nums">
                {arenaProgress !== null
                  ? `${arenaProgress} / ${ARENA_TARGET}`
                  : `— / ${ARENA_TARGET}`}
              </div>
              <div className="text-[12px] text-[var(--ink-muted)]">
                {arenaProgress !== null ? `${arenaPct}% 已完成` : "点击刷新同步"}
              </div>
            </div>
          </div>
        </Panel>

        {/* Card 2 & 3: 01 月度钓鱼 + 02 月度竞技场 */}
        <div className="grid gap-4 lg:grid-cols-2">
          {/* 01 月度钓鱼 */}
          <Panel className="flex flex-col justify-between p-4 sm:p-5 gap-4">
            <div className="space-y-3.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-sky-500/12 font-mono text-[13px] font-bold text-sky-700 dark:text-sky-300">
                    01
                  </span>
                  <div>
                    <div className="text-[15px] font-semibold text-[var(--ink-primary)]">
                      月度钓鱼
                    </div>
                    <div className="text-[12px] text-[var(--ink-muted)]">
                      目标 {FISH_TARGET} 次，可一键补齐
                    </div>
                  </div>
                </div>
                <span className="rounded-full bg-sky-500/12 px-2.5 py-0.5 font-mono text-[12px] font-semibold text-sky-700 tabular-nums dark:text-sky-300">
                  {fishPct}%
                </span>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                <div
                  className="h-full rounded-full bg-sky-600 transition-[width] duration-300 dark:bg-sky-400"
                  style={{ width: `${fishPct}%` }}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-[10px] bg-[var(--surface-tinted)] px-3 py-2.5 dark:bg-[var(--surface-canvas)]">
                  <div className="text-[11px] text-[var(--ink-muted)]">当前进度</div>
                  <div className="mt-1 font-mono text-[16px] font-bold text-[var(--ink-primary)] tabular-nums">
                    {fishProgress !== null ? `${fishProgress} / ${FISH_TARGET}` : `— / ${FISH_TARGET}`}
                  </div>
                </div>
                <div className="rounded-[10px] bg-[var(--surface-tinted)] px-3 py-2.5 dark:bg-[var(--surface-canvas)]">
                  <div className="text-[11px] text-[var(--ink-muted)]">剩余次数</div>
                  <div className="mt-1 font-mono text-[16px] font-bold text-[var(--ink-primary)] tabular-nums">
                    {fishRemaining !== null ? fishRemaining : "—"}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={1}
                  max={320}
                  value={fishFill}
                  onChange={(e) => setFishFill(e.target.value)}
                  aria-label="本次钓鱼补齐上限"
                  className="h-9 flex-1 font-mono text-xs"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={batchStartLocked}
                  onClick={() => handleRequestFillMonthly("fish")}
                >
                  自定义补齐
                </Button>
              </div>
            </div>

            <Button
              size="lg"
              variant="primary"
              className="w-full"
              disabled={batchStartLocked || fishRemaining === 0}
              onClick={() => handleOneClickFullMonthly("fish")}
            >
              <PlayCircle className="h-4 w-4" />
              {fishRemaining === 0 ? "本月钓鱼已满额" : "一键满额"}
            </Button>
          </Panel>

          {/* 02 月度竞技场 */}
          <Panel className="flex flex-col justify-between p-4 sm:p-5 gap-4">
            <div className="space-y-3.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-amber-500/14 font-mono text-[13px] font-bold text-amber-700 dark:text-amber-300">
                    02
                  </span>
                  <div>
                    <div className="text-[15px] font-semibold text-[var(--ink-primary)]">
                      月度竞技场
                    </div>
                    <div className="text-[12px] text-[var(--ink-muted)]">
                      每日 06:00-22:00 开放
                    </div>
                  </div>
                </div>
                <span className="rounded-full bg-amber-500/14 px-2.5 py-0.5 font-mono text-[12px] font-semibold text-amber-700 tabular-nums dark:text-amber-300">
                  {arenaPct}%
                </span>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                <div
                  className="h-full rounded-full bg-amber-600 transition-[width] duration-300 dark:bg-amber-400"
                  style={{ width: `${arenaPct}%` }}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-[10px] bg-[var(--surface-tinted)] px-3 py-2.5 dark:bg-[var(--surface-canvas)]">
                  <div className="text-[11px] text-[var(--ink-muted)]">当前进度</div>
                  <div className="mt-1 font-mono text-[16px] font-bold text-[var(--ink-primary)] tabular-nums">
                    {arenaProgress !== null
                      ? `${arenaProgress} / ${ARENA_TARGET}`
                      : `— / ${ARENA_TARGET}`}
                  </div>
                </div>
                <div className="rounded-[10px] bg-[var(--surface-tinted)] px-3 py-2.5 dark:bg-[var(--surface-canvas)]">
                  <div className="text-[11px] text-[var(--ink-muted)]">剩余次数</div>
                  <div className="mt-1 font-mono text-[16px] font-bold text-[var(--ink-primary)] tabular-nums">
                    {arenaRemaining !== null ? arenaRemaining : "—"}
                  </div>
                </div>
              </div>

              {/* 切换主线阵容 */}
              <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] p-3 space-y-2.5 dark:bg-[var(--surface-canvas)]">
                <div>
                  <div className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                    切换主线阵容
                  </div>
                  <div className="text-[11px] text-[var(--ink-muted)]">
                    {teamId
                      ? `当前使用 ${teamId} 号阵容进行竞技场 PK`
                      : "当前保持原激活阵容进行竞技场 PK"}
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
                  {[
                    { value: "", label: "原槽" },
                    { value: "1", label: "1号" },
                    { value: "2", label: "2号" },
                    { value: "3", label: "3号" },
                    { value: "4", label: "4号" },
                    { value: "5", label: "5号" },
                    { value: "6", label: "6号" },
                  ].map((opt) => {
                    const active = teamId === opt.value;
                    return (
                      <button
                        key={opt.value || "default"}
                        type="button"
                        disabled={monthlyRes?.period?.arenaOpen === false}
                        onClick={() => setTeamId(opt.value)}
                        className={`flex h-9 items-center justify-center gap-1 rounded-[8px] border text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-45 ${
                          active
                            ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white"
                            : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--ink-primary)] hover:bg-[var(--surface-fill)]"
                        }`}
                      >
                        {active && <CheckCircle2 className="h-3.5 w-3.5" />}
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={1}
                  max={240}
                  disabled={monthlyRes?.period?.arenaOpen === false}
                  value={arenaFill}
                  onChange={(e) => setArenaFill(e.target.value)}
                  aria-label="本次竞技场补齐上限"
                  className="h-9 flex-1 font-mono text-xs"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={
                    batchStartLocked || monthlyRes?.period?.arenaOpen === false
                  }
                  onClick={() => handleRequestFillMonthly("arena")}
                >
                  自定义补齐
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={batchStartLocked}
                  onClick={() => handleRequestFillMonthly("both")}
                >
                  联合补齐
                </Button>
              </div>
            </div>

            <Button
              size="lg"
              variant="primary"
              className="w-full"
              disabled={
                batchStartLocked ||
                monthlyRes?.period?.arenaOpen === false ||
                arenaRemaining === 0
              }
              onClick={() => handleOneClickFullMonthly("arena")}
            >
              <PlayCircle className="h-4 w-4" />
              {monthlyRes?.period?.arenaOpen === false
                ? "竞技场休赛中"
                : arenaRemaining === 0
                  ? "本月竞技场已满额"
                  : "一键满额"}
            </Button>
          </Panel>
        </div>

        {/* Card 4: 执行日志 & 长批次确认回执 */}
        <Panel className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[14px] font-semibold text-[var(--ink-primary)]">
              执行日志
            </span>
            <span className="rounded-full bg-[var(--surface-canvas)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
              {batchState.batch ? "活跃批次" : "0 条"}
            </span>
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
              onConfirmStart={() =>
                void batchControllerRef.current?.confirmStart()
              }
              onCancelConfirmation={() =>
                batchControllerRef.current?.cancelConfirmation()
              }
              onRecoverPendingStart={() =>
                void batchControllerRef.current?.recoverPendingStart()
              }
              onDismissPendingStart={() =>
                batchControllerRef.current?.dismissPendingStart()
              }
              onStopBatch={() =>
                void batchControllerRef.current?.stopCurrentBatch()
              }
              onVerifyBatch={() =>
                void batchControllerRef.current?.verifyCurrentBatch()
              }
              onViewReceipts={handleViewBatchReceipts}
            />
          </div>
          {!batchState.batch && !batchState.confirmation && !showReceipts && (
            <div className="py-4 text-center text-[12px] text-[var(--ink-muted)]">
              暂无执行日志，可先刷新进度或发起补齐
            </div>
          )}
          {(showReceipts || receipts.suspended) && (
            <div ref={opLogsRef}>
              <ResourceBatchReceiptsSlot
                roleId={role.id}
                receipts={receipts}
                onClearExternalFilter={clearReceiptsFilter}
                compact
                title="月度补齐操作回执"
              />
            </div>
          )}
        </Panel>
      </div>

      {/* 2. 挂机状态、加钟与领取 */}
      <div className="grid gap-4 lg:grid-cols-1">
        <Panel className="flex flex-col justify-between p-4 gap-3.5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[15px] font-semibold text-[var(--ink-primary)]">
                <Clock className="h-4 w-4 text-[var(--accent-primary)]" />
                <span>挂机收益与加钟</span>
              </div>
              <Badge
                tone={
                  hangupState
                    ? hangupState.remaining === 0
                      ? "warn"
                      : "ok"
                    : "neutral"
                }
                className="tabular-nums"
              >
                {hangupState ? `${hangupPct}%` : "未同步"}
              </Badge>
            </div>

            {hangupState ? (
              <div className="space-y-2.5">
                <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-fill)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent-primary)] transition-[width] duration-300"
                    style={{ width: `${hangupPct}%` }}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums">
                  <div className="rounded-[8px] bg-[var(--surface-fill)]/55 px-2.5 py-1.5">
                    <div className="text-[10px] text-[var(--ink-muted)]">已累计</div>
                    <div className="font-semibold text-[var(--ink-primary)]">
                      {formatDurationSec(hangupState.elapsed)}
                    </div>
                  </div>
                  <div className="rounded-[8px] bg-[var(--surface-fill)]/55 px-2.5 py-1.5">
                    <div className="text-[10px] text-[var(--ink-muted)]">剩余上限</div>
                    <div className="font-semibold text-[var(--ink-primary)]">
                      {formatDurationSec(hangupState.remaining)}
                    </div>
                  </div>
                </div>
                <div className="text-[11px] text-[var(--ink-muted)] font-mono tabular-nums">
                  上限 {formatDurationSec(hangupState.hangUpTime)} · 上次领取{" "}
                  {hangupState.lastTime > 0
                    ? new Date(hangupState.lastTime * 1000).toLocaleString()
                    : "—"}
                </div>
              </div>
            ) : (
              <p className="text-[12px] leading-5 text-[var(--ink-secondary)]">
                实时查询当前挂机累计时长与剩余上限，支持一键加钟（最多 4 次，无增长即停）与领取挂机收益。
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              disabled={actionMutation.isPending}
              onClick={() => void handleHangupAction("hangup.status")}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              查状态
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={actionMutation.isPending}
              onClick={() => void handleHangupAction("hangup.extend")}
            >
              <PlusCircle className="h-3.5 w-3.5" />
              加钟
            </Button>
            <Button
              size="sm"
              disabled={actionMutation.isPending}
              onClick={() => void handleHangupAction("hangup.claim")}
            >
              <Gift className="h-3.5 w-3.5" />
              领取
            </Button>
            <Button variant="ghost" size="sm" asChild>
              <Link
                to={`/workspace/settings/${encodeURIComponent(role.id)}?cat=daily`}
                className="no-underline"
              >
                <Settings className="h-3.5 w-3.5" />
                开关
              </Link>
            </Button>
          </div>
        </Panel>
      </div>

      {/* 2.5 金砖消费活动进度 */}
      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--ink-primary)]">
            <Flame className="h-4 w-4 text-[var(--accent-primary)]" />
            <span>金砖与活动消费进度</span>
            {consumptionList && (
              <Badge tone="neutral" className="tabular-nums">
                {consumptionList.length} 项活动
              </Badge>
            )}
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={actionMutation.isPending}
            onClick={() => void handleQueryConsumption()}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${actionMutation.isPending ? "animate-spin" : ""}`}
            />
            查询消费进度
          </Button>
        </div>
        <div className="p-4">
          {consumptionList === null ? (
            <div className="text-center text-xs text-[var(--ink-muted)] py-2">
              点击右上角「查询消费进度」读取当前含金砖任务的活动进度（金砖消耗、招募、宝箱、钓鱼与盐罐）。
            </div>
          ) : consumptionList.length === 0 ? (
            <div className="text-center text-xs text-[var(--ink-secondary)] py-2">
              当前没有进行中的金砖消费任务活动。
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {consumptionList.map((act) => (
                <div
                  key={act.activityId}
                  className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-fill)]/40 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[12px] font-semibold text-[var(--ink-primary)]">
                      活动 #{act.activityId}
                    </span>
                    <Badge tone="accent" className="font-mono tabular-nums">
                      金砖 {act.gold.toLocaleString()}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px] tabular-nums">
                    <div className="rounded-[8px] bg-[var(--surface-panel)] px-2 py-1">
                      <span className="text-[var(--ink-muted)]">招募：</span>
                      <span className="font-semibold text-[var(--ink-primary)]">
                        {act.recruit !== null ? act.recruit.toLocaleString() : "—"}
                      </span>
                    </div>
                    <div className="rounded-[8px] bg-[var(--surface-panel)] px-2 py-1">
                      <span className="text-[var(--ink-muted)]">宝箱：</span>
                      <span className="font-semibold text-[var(--ink-primary)]">
                        {act.chest !== null ? act.chest.toLocaleString() : "—"}
                      </span>
                    </div>
                    <div className="rounded-[8px] bg-[var(--surface-panel)] px-2 py-1">
                      <span className="text-[var(--ink-muted)]">钓鱼：</span>
                      <span className="font-semibold text-[var(--ink-primary)]">
                        {act.catch !== null ? act.catch.toLocaleString() : "—"}
                      </span>
                    </div>
                    <div className="rounded-[8px] bg-[var(--surface-panel)] px-2 py-1">
                      <span className="text-[var(--ink-muted)]">盐罐：</span>
                      <span className="font-semibold text-[var(--ink-primary)]">
                        {act.jar !== null ? act.jar.toLocaleString() : "—"}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Panel>

      {/* 3. 核心资源实时快照 + 最近资源变动日志 */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-[var(--ink-primary)]">
              <Coins className="h-4 w-4 text-[var(--accent-primary)]" />
              <span>核心资源与核实项快照</span>
              {effectiveResources && (
                <span className="font-mono text-[11px] font-normal text-[var(--ink-muted)] tabular-nums">
                  {new Date(effectiveResources.sampledAt).toLocaleString()}
                  {formatResourceSampleId(effectiveResources.sampleId)
                    ? ` · 采样 #${formatResourceSampleId(effectiveResources.sampleId)}`
                    : ""}
                </span>
              )}
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isRefreshing}
              onClick={() => void handleSyncResources()}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`}
              />
              {isRefreshing ? "同步中..." : "同步 23 项资源"}
            </Button>
          </div>
          <ResourceRefreshSummaryBar
            diff={refreshDiff}
            errorMessage={refreshError}
            expandable={true}
            className="mx-4 mt-3"
          />
          {effectiveResources && (
            <p className="mx-4 mt-2 text-[11px] text-[var(--ink-muted)]">
              {RESOURCE_VERIFICATION_NOTE}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2.5 p-4 sm:grid-cols-3">
            {[
              ...CORE_ASSET_METRICS,
              ...GROWTH_MATERIAL_METRICS.filter(
                (m) =>
                  m.key === "spirit-shell" ||
                  m.key === "fish-pearl" ||
                  m.key === "pearl"
              ),
            ].map((metric) => {
              const key = metric.key as ResourceKey;
              const live = resourceMap.get(key);
              const sourceMeta = getResourceSourceMeta(
                key,
                effectiveResources?.sources
              );
              const change = refreshDiff?.byKey.get(key);
              const refreshFmt = change
                ? formatSignedResourceDelta(change.diff)
                : null;
              const cumulativeFmt =
                live && live.delta !== null
                  ? formatSignedResourceDelta(live.delta)
                  : null;
              return (
                <div
                  key={metric.key}
                  title={sourceMeta?.detail ?? metric.label}
                  className="flex items-start gap-2 rounded-[10px] bg-[var(--surface-fill)]/55 px-3 py-2"
                >
                  <img
                    src={metric.icon}
                    alt={metric.label}
                    className="mt-0.5 h-5 w-5 shrink-0 object-contain"
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1 text-[11px] text-[var(--ink-muted)]">
                      <span>{metric.label}</span>
                      {sourceMeta && (
                        <span
                          className={`text-[10px] ${
                            sourceMeta.tone === "danger"
                              ? "text-[var(--status-danger)]"
                              : sourceMeta.tone === "warn"
                                ? "text-[var(--status-warn)]"
                                : "text-[var(--ink-muted)]"
                          }`}
                        >
                          · {sourceMeta.label}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-[13px]">
                      {live && live.value !== null ? (
                        <ExactResourceNumber
                          formatted={formatResourceNumber(live.value)}
                          label={metric.label}
                          className="font-semibold text-[var(--ink-primary)]"
                        />
                      ) : effectiveResources ? (
                        <span
                          className={`font-mono text-[12px] font-semibold ${
                            sourceMeta?.source === "conflict"
                              ? "text-[var(--status-danger)]"
                              : "text-[var(--status-warn)]"
                          }`}
                        >
                          {formatResourceUnknownLabel(
                            key,
                            effectiveResources.sources
                          )}
                        </span>
                      ) : (
                        <span className="font-mono font-semibold text-[var(--ink-primary)] tabular-nums">
                          —
                        </span>
                      )}
                      {refreshFmt && change && (
                        <ExactResourceNumber
                          formatted={refreshFmt}
                          label={`${metric.label}本次刷新变动`}
                          prefix="本次 "
                          className={`text-[11px] font-semibold ${
                            change.diff < 0
                              ? "text-[var(--status-danger)]"
                              : "text-[var(--status-ok)]"
                          }`}
                        />
                      )}
                    </div>
                    {cumulativeFmt && live && live.delta !== null && (
                      <div className="text-[10px]">
                        <ExactResourceNumber
                          formatted={cumulativeFmt}
                          label={`${metric.label}累计差值`}
                          prefix="累计 "
                          className={
                            live.delta < 0
                              ? "text-[var(--status-danger)]"
                              : "text-[var(--status-ok)]"
                          }
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>

        <ResourceLogsSection
          roleId={role.id}
          refreshToken={resourceLogsRefreshToken}
        />
      </div>
    </div>
  );
}

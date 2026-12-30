import { useMemo, useRef, useState } from "react";
import { Calendar, CheckCircle2, Play, PlayCircle, RefreshCw } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ApiClientError } from "@/lib/api-client";
import { useAutoFetch } from "@/lib/useAutoFetch";
import {
  useRoleActionMutation,
  type ActionResponse,
} from "@/features/game/api";
import {
  ResourceBatchCard,
  ResourceBatchReceiptsSlot,
  useResourceBatchController,
} from "@/features/game/components/ResourceBatchCard";
import { isResourceBatchStartLocked } from "@/features/game/resourceBatches";
import {
  parseQuickStrictInt,
  type QuickActionProps,
} from "./quickActionShared";

export function MonthlyTaskContent({ role, onClose }: QuickActionProps) {
  const actionMutation = useRoleActionMutation(role.id);
  const [result, setResult] = useState<ActionResponse | null>(null);
  const [teamId, setTeamId] = useState("");
  const [notice, setNotice] = useState<{
    tone: "ok" | "warn" | "danger";
    message: string;
  } | null>(null);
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
  });
  const batchStartLocked = isResourceBatchStartLocked(batchState);

  const handleQuery = async (silentSuccess = false) => {
    setNotice(null);
    try {
      const res = await actionMutation.mutateAsync({ actionId: "monthly" });
      setResult(res);
      if (!silentSuccess) {
        setNotice({
          tone: "ok",
          message: `已查询本月进度（${res.period?.date ?? "上海时间"}）。`,
        });
      }
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "查询月度任务失败",
      });
    }
  };

  useAutoFetch(role.id, () => handleQuery(true));

  const ensureProgress = async (): Promise<ActionResponse | null> => {
    if (result?.progress) return result;
    try {
      const res = await actionMutation.mutateAsync({ actionId: "monthly" });
      setResult(res);
      return res;
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError
            ? error.message
            : "查询月度任务进度失败，无法计算剩余次数。",
      });
      return null;
    }
  };

  const handleRequestFill = async () => {
    setNotice(null);
    const snapshot = await ensureProgress();
    if (!snapshot?.progress) {
      setNotice({
        tone: "warn",
        message: "尚未读取到本月实际进度，请先点击刷新后再发起联合补齐。",
      });
      return;
    }
    const fish = Math.max(0, 320 - snapshot.progress.fish);
    const arena =
      snapshot.period?.arenaOpen === false
        ? 0
        : Math.max(0, 240 - snapshot.progress.arena);
    if (fish === 0 && arena === 0) {
      setNotice({
        tone: "warn",
        message:
          snapshot.period?.arenaOpen === false
            ? "本月钓鱼已满额，且当前竞技场已休赛，无需执行。"
            : "本月钓鱼与竞技场任务均已满额，无需执行。",
      });
      return;
    }
    const parsedTeamId =
      arena > 0 && teamId ? parseQuickStrictInt(teamId, 1, 6) : undefined;
    if (arena > 0 && teamId && parsedTeamId === null) {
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
    bindReceipts(batchId);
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
  const fishPct =
    fishProgress !== null
      ? Math.min(100, Math.round((fishProgress / 320) * 100))
      : 0;
  const arenaPct =
    arenaProgress !== null
      ? Math.min(100, Math.round((arenaProgress / 240) * 100))
      : 0;
  const monthPeriod = useMemo(() => {
    if (result?.period) {
      return {
        day: result.period.day,
        days: result.period.days,
        remainingDays: Math.max(0, result.period.days - result.period.day),
      };
    }
    const now = new Date();
    const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const day = now.getDate();
    return { day, days, remainingDays: Math.max(0, days - day) };
  }, [result?.period]);

  const handleOneClickFull = async (kind: "fish" | "arena") => {
    setNotice(null);
    const snapshot = await ensureProgress();
    if (!snapshot?.progress) {
      setNotice({
        tone: "warn",
        message: "尚未读取到本月实际进度，请先点击刷新后再一键满额。",
      });
      return;
    }
    if (kind === "fish") {
      const target = Math.max(0, 320 - snapshot.progress.fish);
      if (target <= 0) {
        setNotice({
          tone: "warn",
          message: "本月钓鱼任务已满额（320 / 320）。",
        });
        return;
      }
      const ok =
        batchControllerRef.current?.requestConfirmation({
          actionId: "monthly.fill",
          fish: target,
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

    if (snapshot.period?.arenaOpen === false) {
      setNotice({
        tone: "warn",
        message: "当前处于竞技场休赛时段（每日 06:00–22:00 开放）。",
      });
      return;
    }
    const target = Math.max(0, 240 - snapshot.progress.arena);
    if (target <= 0) {
      setNotice({
        tone: "warn",
        message: "本月竞技场任务已满额（240 / 240）。",
      });
      return;
    }
    const parsedTeamId = teamId ? parseQuickStrictInt(teamId, 1, 6) : undefined;
    const ok =
      batchControllerRef.current?.requestConfirmation({
        actionId: "monthly.fill",
        fish: 0,
        arena: target,
        ...(typeof parsedTeamId === "number" ? { teamId: parsedTeamId } : {}),
      }) ?? false;
    if (ok) {
      batchCardRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  };

  return (
    <div className="min-w-0 max-w-full space-y-[12px] rounded-[14px] bg-[var(--surface-canvas)] p-[12px] text-[var(--ink-primary)] dark:bg-[var(--surface-canvas)] dark:text-[var(--ink-primary)]">
      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

      {/* Card 1: 任务概览 / 本月进度 */}
      <section className="rounded-[14px] border border-[var(--border-subtle)] bg-white p-[14px] space-y-3.5 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)]">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11px] font-semibold text-[var(--accent-primary)]">任务概览</div>
            <h3 className="m-0 mt-0.5 text-[17px] font-bold text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
              本月进度
            </h3>
          </div>
          <button
            type="button"
            disabled={actionMutation.isPending}
            onClick={() => void handleQuery()}
            className="inline-flex h-[32px] items-center gap-1.5 rounded-[8px] border border-[var(--border-strong)] bg-white px-3 text-[12px] font-medium text-[var(--accent-primary)] transition-colors hover:bg-[var(--accent-primary-soft)] disabled:opacity-45 cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${actionMutation.isPending ? "animate-spin" : ""}`}
            />
            <span>刷新</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1 text-[11px] text-[var(--ink-secondary)]">
              <Calendar className="h-3 w-3" />
              <span>本月进度</span>
            </div>
            <div className="font-mono text-[18px] font-bold text-[var(--ink-primary)] tabular-nums dark:text-[var(--ink-primary)]">
              {monthPeriod.day} / {monthPeriod.days}
              <span className="ml-0.5 text-[11px] font-normal text-[var(--ink-secondary)]">天</span>
            </div>
            <div className="text-[11px] font-semibold text-[var(--accent-primary)]">
              剩余 {monthPeriod.remainingDays} 天
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-[11px] text-[var(--ink-secondary)]">钓鱼任务</div>
            <div className="font-mono text-[18px] font-bold text-[var(--ink-primary)] tabular-nums dark:text-[var(--ink-primary)]">
              {fishProgress !== null ? `${fishProgress} / 320` : "— / 320"}
            </div>
            <div className="text-[11px] text-[var(--ink-secondary)]">{fishPct}% 已完成</div>
          </div>

          <div className="space-y-0.5">
            <div className="text-[11px] text-[var(--ink-secondary)]">竞技场任务</div>
            <div className="font-mono text-[18px] font-bold text-[var(--ink-primary)] tabular-nums dark:text-[var(--ink-primary)]">
              {arenaProgress !== null ? `${arenaProgress} / 240` : "— / 240"}
            </div>
            <div className="text-[11px] text-[var(--ink-secondary)]">{arenaPct}% 已完成</div>
          </div>
        </div>
      </section>

      {/* Card 2: 01 月度钓鱼 */}
      <section className="rounded-[14px] border border-[var(--border-subtle)] bg-white p-[14px] space-y-3 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)]">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--status-info-soft)] font-mono text-[12px] font-bold text-[var(--status-info)]">
              01
            </span>
            <div>
              <div className="text-[15px] font-bold text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
                月度钓鱼
              </div>
              <div className="text-[11px] text-[var(--ink-secondary)]">
                目标 320 次，可一键补齐
              </div>
            </div>
          </div>
          <span className="rounded-full bg-[var(--status-info-soft)] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[var(--status-info)] tabular-nums">
            {fishPct}%
          </span>
        </div>

        <div className="h-[5px] w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
          <div
            className="h-full rounded-full bg-[var(--status-info)] transition-[width] duration-300"
            style={{ width: `${fishPct}%` }}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-[10px] bg-[var(--surface-canvas)] px-3 py-2 dark:bg-[var(--surface-canvas)]">
            <div className="text-[11px] text-[var(--ink-secondary)]">当前进度</div>
            <div className="mt-0.5 font-mono text-[15px] font-bold text-[var(--ink-primary)] tabular-nums dark:text-[var(--ink-primary)]">
              {fishProgress !== null ? `${fishProgress} / 320` : "— / 320"}
            </div>
          </div>
          <div className="rounded-[10px] bg-[var(--surface-canvas)] px-3 py-2 dark:bg-[var(--surface-canvas)]">
            <div className="text-[11px] text-[var(--ink-secondary)]">剩余次数</div>
            <div className="mt-0.5 font-mono text-[15px] font-bold text-[var(--ink-primary)] tabular-nums dark:text-[var(--ink-primary)]">
              {fishRemaining !== null ? fishRemaining : "—"}
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={batchStartLocked || actionMutation.isPending || fishRemaining === 0}
          onClick={() => void handleOneClickFull("fish")}
          className="flex h-[40px] w-full items-center justify-center gap-1.5 rounded-[10px] bg-[var(--accent-primary)] text-[13px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-45 cursor-pointer"
        >
          <PlayCircle className="h-4 w-4" />
          <span>
            {fishRemaining === 0
              ? "本月钓鱼已满额"
              : fishRemaining === null
                ? "查询并一键满额"
                : `一键满额（补 ${fishRemaining} 次）`}
          </span>
        </button>
      </section>

      {/* Card 3: 02 月度竞技场 */}
      <section className="rounded-[14px] border border-[var(--border-subtle)] bg-white p-[14px] space-y-3 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)]">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--status-warn-soft)] font-mono text-[12px] font-bold text-[var(--status-warn)]">
              02
            </span>
            <div>
              <div className="text-[15px] font-bold text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
                月度竞技场
              </div>
              <div className="text-[11px] text-[var(--ink-secondary)]">
                每日 06:00-22:00 开放
              </div>
            </div>
          </div>
          <span className="rounded-full bg-[var(--status-warn-soft)] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[var(--status-warn)] tabular-nums">
            {arenaPct}%
          </span>
        </div>

        <div className="h-[5px] w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
          <div
            className="h-full rounded-full bg-[var(--status-warn)] transition-[width] duration-300"
            style={{ width: `${arenaPct}%` }}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-[10px] bg-[var(--surface-canvas)] px-3 py-2 dark:bg-[var(--surface-canvas)]">
            <div className="text-[11px] text-[var(--ink-secondary)]">当前进度</div>
            <div className="mt-0.5 font-mono text-[15px] font-bold text-[var(--ink-primary)] tabular-nums dark:text-[var(--ink-primary)]">
              {arenaProgress !== null ? `${arenaProgress} / 240` : "— / 240"}
            </div>
          </div>
          <div className="rounded-[10px] bg-[var(--surface-canvas)] px-3 py-2 dark:bg-[var(--surface-canvas)]">
            <div className="text-[11px] text-[var(--ink-secondary)]">剩余进度</div>
            <div className="mt-0.5 font-mono text-[15px] font-bold text-[var(--ink-primary)] tabular-nums dark:text-[var(--ink-primary)]">
              {arenaRemaining !== null ? arenaRemaining : "—"}
            </div>
          </div>
        </div>

        {/* 切换主线阵容 */}
        <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] p-3 space-y-2 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-canvas)]">
          <div>
            <div className="text-[12px] font-bold text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
              切换主线阵容
            </div>
            <div className="text-[11px] text-[var(--ink-secondary)]">
              {teamId
                ? `当前使用 ${teamId} 号阵容进行竞技场 PK`
                : "当前保持原激活阵容进行竞技场 PK"}
            </div>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {[
              { value: "1", label: "1号" },
              { value: "2", label: "2号" },
              { value: "3", label: "3号" },
              { value: "4", label: "4号" },
            ].map((slot) => {
              const active = teamId === slot.value;
              return (
                <button
                  key={slot.value}
                  type="button"
                  disabled={result?.period?.arenaOpen === false}
                  onClick={() => setTeamId(active ? "" : slot.value)}
                  className={`inline-flex h-[34px] items-center justify-center gap-1 rounded-[8px] border text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-45 ${
                    active
                      ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white"
                      : "border-[var(--border-strong)] bg-white text-[var(--ink-primary)] hover:bg-[var(--surface-tinted)]"
                  }`}
                >
                  {active && <CheckCircle2 className="h-3.5 w-3.5" />}
                  <span>{slot.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          disabled={
            batchStartLocked ||
            actionMutation.isPending ||
            result?.period?.arenaOpen === false ||
            arenaRemaining === 0
          }
          onClick={() => void handleOneClickFull("arena")}
          className="flex h-[40px] w-full items-center justify-center gap-1.5 rounded-[10px] bg-[var(--accent-primary)] text-[13px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-45 cursor-pointer"
        >
          <PlayCircle className="h-4 w-4" />
          <span>
            {result?.period?.arenaOpen === false
              ? "竞技场休赛中"
              : arenaRemaining === 0
                ? "本月竞技场已满额"
                : arenaRemaining === null
                  ? "查询并一键满额"
                  : `一键满额（差 ${arenaRemaining} 点进度）`}
          </span>
        </button>
      </section>

      {/* Card 4: 执行日志 & 批次确认 */}
      <section className="rounded-[14px] border border-[var(--border-subtle)] bg-white p-[14px] space-y-2.5 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)]">
        <div className="flex items-center justify-between">
          <span className="text-[14px] font-bold text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
            执行日志
          </span>
          <span className="rounded-full bg-[var(--surface-subtle)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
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

        {!batchState.batch && !batchState.confirmation && (
          <div className="py-3 text-center text-[12px] text-[var(--ink-muted)]">
            暂无执行日志，可先刷新进度或发起补齐
          </div>
        )}

        <div ref={opLogsRef}>
          <ResourceBatchReceiptsSlot
            roleId={role.id}
            receipts={receipts}
            onClearExternalFilter={clearReceiptsFilter}
            compact
            title="操作回执与奖励/消耗"
          />
        </div>
      </section>

      <div className="flex justify-end gap-2 pt-1">
        <Button variant="secondary" size="sm" onClick={onClose}>
          关闭
        </Button>
        <Button
          size="sm"
          disabled={batchStartLocked || actionMutation.isPending}
          onClick={() => void handleRequestFill()}
        >
          <Play className="h-3.5 w-3.5" />
          联合补齐
        </Button>
      </div>
    </div>
  );
}

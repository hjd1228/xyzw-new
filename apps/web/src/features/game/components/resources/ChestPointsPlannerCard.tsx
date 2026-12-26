import { useMemo, useRef, useState } from "react";
import { Box, CheckCircle2, Play, Square, Sparkles } from "lucide-react";
import {
  planChestsByPoints,
  type ChestPointPlanStep,
  type ResourceKey,
} from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { ApiClientError } from "@/lib/api-client";
import { useRoleActionMutation } from "@/features/game/api";

const POINT_PRESETS = [500, 1000, 3000, 5000, 10000] as const;

interface ChestPointsPlannerCardProps {
  roleId: string;
  resourceMap: Map<ResourceKey, number | null>;
  hasSyncedResources: boolean;
  disabled?: boolean;
  onRefreshInventory?: () => Promise<unknown> | void;
}

interface ExecutionState {
  running: boolean;
  totalCount: number;
  completedCount: number;
  currentLabel: string | null;
  done: boolean;
  stopped: boolean;
  error: string | null;
}

function parseNonNegInt(raw: string, fallback: number): number {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return fallback;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n >= 0 ? n : fallback;
}

export function ChestPointsPlannerCard({
  roleId,
  resourceMap,
  hasSyncedResources,
  disabled = false,
  onRefreshInventory,
}: ChestPointsPlannerCardProps) {
  const actionMutation = useRoleActionMutation(roleId);
  const [targetRaw, setTargetRaw] = useState("3000");
  const [reserveRaw, setReserveRaw] = useState("200");
  const [confirming, setConfirming] = useState(false);
  const [execState, setExecState] = useState<ExecutionState | null>(null);
  const stopRef = useRef(false);

  const inventory = useMemo(
    () => ({
      wooden: resourceMap.get("wooden-chest") ?? 0,
      bronze: resourceMap.get("bronze-chest") ?? 0,
      gold: resourceMap.get("golden-chest") ?? 0,
      platinum: resourceMap.get("platinum-chest") ?? 0,
    }),
    [resourceMap],
  );

  const targetPoints = useMemo(() => parseNonNegInt(targetRaw, 0), [targetRaw]);
  const reserveWood = useMemo(() => parseNonNegInt(reserveRaw, 200), [reserveRaw]);

  const plan = useMemo(
    () => planChestsByPoints(inventory, targetPoints, { reserveWood }),
    [inventory, targetPoints, reserveWood],
  );

  const totalBoxesToOpen = useMemo(
    () => plan.steps.reduce((sum, s) => sum + s.count, 0),
    [plan.steps],
  );

  const isRunning = execState?.running ?? false;
  const canExecute =
    hasSyncedResources && plan.feasible && plan.steps.length > 0 && !disabled && !isRunning;

  const handleResetConfirm = () => {
    setConfirming(false);
  };

  const executePlan = async (steps: ChestPointPlanStep[]) => {
    setConfirming(false);
    stopRef.current = false;
    const totalCount = steps.reduce((sum, s) => sum + s.count, 0);
    let completedCount = 0;

    setExecState({
      running: true,
      totalCount,
      completedCount: 0,
      currentLabel: null,
      done: false,
      stopped: false,
      error: null,
    });

    try {
      for (const step of steps) {
        let remaining = step.count;
        while (remaining > 0) {
          if (stopRef.current) {
            setExecState({
              running: false,
              totalCount,
              completedCount,
              currentLabel: null,
              done: false,
              stopped: true,
              error: null,
            });
            await onRefreshInventory?.();
            return;
          }
          const chunk = Math.min(100, remaining);
          setExecState({
            running: true,
            totalCount,
            completedCount,
            currentLabel: `${step.name} × ${chunk}`,
            done: false,
            stopped: false,
            error: null,
          });
          await actionMutation.mutateAsync({
            actionId: "chest",
            itemId: step.itemId,
            count: chunk,
          });
          remaining -= chunk;
          completedCount += chunk;
          setExecState({
            running: true,
            totalCount,
            completedCount,
            currentLabel: `${step.name} × ${chunk}`,
            done: false,
            stopped: false,
            error: null,
          });
        }
      }

      setExecState({
        running: false,
        totalCount,
        completedCount,
        currentLabel: null,
        done: true,
        stopped: false,
        error: null,
      });
      await onRefreshInventory?.();
    } catch (error) {
      const msg =
        error instanceof ApiClientError
          ? error.message
          : error instanceof Error
            ? error.message
            : "开箱执行中断，请先刷新资源核对进度";
      setExecState({
        running: false,
        totalCount,
        completedCount,
        currentLabel: null,
        done: false,
        stopped: false,
        error: msg,
      });
      await onRefreshInventory?.();
    }
  };

  return (
    <div className="space-y-3 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[var(--accent-primary)]" />
          <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
            按积分自动开箱
          </span>
          <Badge tone="neutral">木1 · 铜10 · 金20 · 铂50</Badge>
        </div>
        {hasSyncedResources && (
          <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
            可用总积分 {plan.totalAvailablePoints.toLocaleString()}
          </span>
        )}
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2">
        <label className="space-y-1 text-[11px] text-[var(--ink-secondary)]">
          <span>目标积分</span>
          <Input
            type="number"
            min={1}
            step={100}
            value={targetRaw}
            disabled={isRunning}
            onChange={(e) => {
              setTargetRaw(e.target.value);
              handleResetConfirm();
            }}
            placeholder="例如 3000"
          />
        </label>
        <label className="space-y-1 text-[11px] text-[var(--ink-secondary)]">
          <span>优先保留木箱数量</span>
          <Input
            type="number"
            min={0}
            step={10}
            value={reserveRaw}
            disabled={isRunning}
            onChange={(e) => {
              setReserveRaw(e.target.value);
              handleResetConfirm();
            }}
            placeholder="默认 200"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {POINT_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            disabled={isRunning}
            onClick={() => {
              setTargetRaw(String(preset));
              handleResetConfirm();
            }}
            className="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-fill)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--ink-secondary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--ink-primary)] disabled:opacity-50"
          >
            {preset.toLocaleString()}
          </button>
        ))}
      </div>

      {!hasSyncedResources ? (
        <div className="rounded-[10px] border border-dashed border-[var(--border-subtle)] px-3 py-2 text-[12px] text-[var(--ink-muted)]">
          请先同步角色资源后自动计算最优开箱方案。
        </div>
      ) : !plan.feasible ? (
        <Alert tone="warn">
          {plan.reason === "invalid_target"
            ? "请输入大于 0 的整数目标积分。"
            : `当前宝箱总积分（${plan.totalAvailablePoints.toLocaleString()}）不足以达到目标积分（${plan.targetPoints.toLocaleString()}）。`}
        </Alert>
      ) : (
        <div className="space-y-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-fill)]/70 p-2.5 text-[12px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-[var(--ink-primary)]">
              最优方案（共 {totalBoxesToOpen.toLocaleString()} 箱 · {plan.totalPoints.toLocaleString()} 分）
            </span>
            <div className="flex items-center gap-1.5">
              {plan.waste === 0 ? (
                <Badge tone="ok">精确达标</Badge>
              ) : (
                <Badge tone="warn">超出 +{plan.waste} 分</Badge>
              )}
              {plan.usedReserveWood && (
                <Badge tone="warn">已动用保留木箱</Badge>
              )}
            </div>
          </div>
          <div className="grid gap-1 sm:grid-cols-2">
            {plan.steps.map((step) => (
              <div
                key={step.itemId}
                className="flex items-center justify-between rounded-[8px] bg-[var(--surface-panel)] px-2.5 py-1.5 text-[11px]"
              >
                <span className="flex items-center gap-1.5 text-[var(--ink-primary)]">
                  <Box className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                  {step.name}
                </span>
                <span className="font-mono text-[var(--ink-secondary)] tabular-nums">
                  × {step.count} = {step.points.toLocaleString()} 分
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {execState && (
        <div className="space-y-1.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-fill)] px-3 py-2 text-[12px]">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-medium text-[var(--ink-primary)]">
              {execState.done && (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
              )}
              {execState.running
                ? `正在执行：${execState.currentLabel ?? "准备中…"}`
                : execState.done
                  ? "已按方案完成开箱"
                  : execState.stopped
                    ? "已手动停止"
                    : "执行已中断"}
            </span>
            <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
              {execState.completedCount} / {execState.totalCount} 箱
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
            <div
              className="h-full rounded-full bg-[var(--accent-primary)] transition-transform duration-200 origin-left"
              style={{
                transform: `scaleX(${
                  execState.totalCount > 0
                    ? Math.min(1, execState.completedCount / execState.totalCount)
                    : 0
                })`,
              }}
            />
          </div>
          {execState.error && <Alert tone="danger">{execState.error}</Alert>}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {isRunning ? (
          <Button
            type="button"
            size="sm"
            variant="danger"
            onClick={() => {
              stopRef.current = true;
            }}
          >
            <Square className="h-3.5 w-3.5" />
            停止开箱
          </Button>
        ) : confirming ? (
          <>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={handleResetConfirm}
            >
              取消
            </Button>
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={!canExecute}
              onClick={() => void executePlan(plan.steps)}
            >
              <Play className="h-3.5 w-3.5" />
              确认开启 {totalBoxesToOpen} 箱
            </Button>
          </>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="primary"
            disabled={!canExecute}
            onClick={() => setConfirming(true)}
          >
            <Sparkles className="h-3.5 w-3.5" />
            按方案开箱
          </Button>
        )}
      </div>
    </div>
  );
}

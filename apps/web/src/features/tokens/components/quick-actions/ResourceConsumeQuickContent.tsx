import { useMemo, useRef, useState } from "react";
import { RefreshCw, Wrench } from "lucide-react";
import type { ResourceKey } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ApiClientError } from "@/lib/api-client";
import { useAutoFetch } from "@/lib/useAutoFetch";
import { useRoleActionMutation } from "@/features/game/api";
import { ChestPointsPlannerCard } from "@/features/game/components/resources/ChestPointsPlannerCard";
import {
  ResourceBatchCard,
  ResourceBatchReceiptsSlot,
  useResourceBatchController,
} from "@/features/game/components/ResourceBatchCard";
import { isResourceBatchStartLocked } from "@/features/game/resourceBatches";
import { useRoleResourceRefresh } from "@/features/game/useRoleResourceRefresh";
import { RESOURCE_CONSUMPTION_CHIPS } from "@/features/tokens/constants/resourceIcons";
import {
  parseQuickStrictInt,
  type QuickActionProps,
} from "./quickActionShared";

const CHEST_OPTIONS: ReadonlyArray<{
  itemId: number;
  label: string;
  shortLabel: string;
  points: number;
  resourceKey: ResourceKey;
}> = [
  { itemId: 2001, label: "木宝箱", shortLabel: "木箱", points: 1, resourceKey: "wooden-chest" },
  { itemId: 2002, label: "青铜宝箱", shortLabel: "青铜箱", points: 10, resourceKey: "bronze-chest" },
  { itemId: 2003, label: "黄金宝箱", shortLabel: "黄金箱", points: 20, resourceKey: "golden-chest" },
  { itemId: 2004, label: "铂金宝箱", shortLabel: "铂金箱", points: 50, resourceKey: "platinum-chest" },
  { itemId: 2005, label: "钻石宝箱", shortLabel: "钻石箱", points: 0, resourceKey: "diamond-chest" },
];

export function ResourceConsumeContent({ role, onClose }: QuickActionProps) {
  const actionMutation = useRoleActionMutation(role.id);
  const { effectiveResources, isRefreshing, refreshError, handleRefresh } =
    useRoleResourceRefresh({ role, autoRefresh: true });
  useAutoFetch(role.id, handleRefresh);
  const [chestItemId, setChestItemId] = useState<number>(2001);
  const [chestCount, setChestCount] = useState("10");
  const [fishType, setFishType] = useState<1 | 2>(1);
  const [fishCount, setFishCount] = useState("10");
  const [recruitCount, setRecruitCount] = useState("10");
  const [arenaCount, setArenaCount] = useState("10");
  const [notice, setNotice] = useState<{
    tone: "ok" | "danger";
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

  const resourceMap = useMemo(() => {
    const map = new Map<ResourceKey, number | null>();
    for (const item of effectiveResources?.items ?? []) {
      map.set(item.key, item.value);
    }
    return map;
  }, [effectiveResources]);

  const syncedBoxPoints = useMemo(() => {
    if (!effectiveResources) return null;
    let total = 0;
    for (const opt of CHEST_OPTIONS) {
      const val = resourceMap.get(opt.resourceKey);
      if (typeof val === "number") total += val * opt.points;
    }
    return total;
  }, [effectiveResources, resourceMap]);

  const normalRodStock = resourceMap.get("normal-fishing-rod") ?? null;
  const goldRodStock = resourceMap.get("gold-fishing-rod") ?? null;
  const recruitStock = resourceMap.get("recruit-token") ?? null;
  const arenaStock = resourceMap.get("arena-ticket") ?? null;

  const formatStockExact = (val: number | null) =>
    typeof val === "number" ? String(val) : "—";

  const handleViewBatchReceipts = (batchId: string) => {
    bindReceipts(batchId);
    opLogsRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
    });
  };

  const startBatch = (
    rawCount: string,
    build: (parsed: number) =>
      | { actionId: "chest"; itemId: number; count: number }
      | { actionId: "fish"; type: 1 | 2; count: number }
      | { actionId: "recruit"; count: number }
      | { actionId: "arena"; count: number }
  ) => {
    setNotice(null);
    const parsedCount = parseQuickStrictInt(rawCount, 1, 100);
    if (parsedCount === null) {
      setNotice({ tone: "danger", message: "请输入 1–100 的整数" });
      return;
    }
    const ok =
      batchControllerRef.current?.requestConfirmation(build(parsedCount)) ??
      false;
    if (ok) {
      batchCardRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  };

  const handleClaimChestPoints = async () => {
    setNotice(null);
    try {
      const res = await actionMutation.mutateAsync({ actionId: "chest.claim" });
      setNotice({
        tone: "ok",
        message: `领取积分完成，剩余 ${res.boxPoint ?? "—"} 分`,
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "领取积分失败",
      });
    }
  };

  const fieldControlClass =
    "h-10 w-full rounded-[9px] border border-[var(--border-strong)] bg-white px-3 text-[13px] font-medium text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none dark:border-[var(--border-subtle)] dark:bg-[var(--surface-elevated)] dark:text-[var(--ink-primary)]";

  return (
    <div className="min-w-0 max-w-full space-y-3.5">
      {/* Emerald ROLE UTILITY Hero Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-gradient-to-r from-[var(--accent-primary)] to-[var(--accent-primary-hover)] px-4 py-3.5 text-white shadow-[0_8px_20px_rgba(35,106,77,0.18)]">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-white/15 text-white">
            <Wrench className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-[10px] font-semibold tracking-[0.12em] text-white/75 uppercase">
              ROLE UTILITY
            </div>
            <div className="text-[18px] font-bold leading-tight text-white">
              资源消耗
            </div>
            <div className="mt-0.5 truncate text-[11px] text-white/80">
              {role.name} · 自动化角色资源操作
            </div>
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/25 bg-white/12 px-2.5 py-1 text-[11px] font-medium text-white">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isRefreshing
                ? "animate-pulse bg-[var(--status-warn)]"
                : effectiveResources
                  ? "bg-[var(--status-ok)]"
                  : "bg-white/50"
            }`}
          />
          {isRefreshing ? "连接中" : effectiveResources ? "已连接" : "未连接"}
        </span>
      </div>

      {/* Card 1: 资源概览 / 当前库存 */}
      <div className="overflow-hidden rounded-[14px] border border-[var(--border-subtle)] bg-white dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)]">
        <div className="flex items-end justify-between px-4 py-3">
          <div>
            <div className="text-[11px] font-semibold text-[var(--accent-primary)] dark:text-[var(--accent-primary)]">
              资源概览
            </div>
            <div className="text-[15px] font-bold text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
              当前库存
            </div>
          </div>
          <span className="text-[12px] text-[var(--ink-muted)] tabular-nums">8 项</span>
        </div>
        <div className="grid grid-cols-2 border-t border-[var(--border-subtle)] sm:grid-cols-4 dark:border-[var(--border-subtle)]">
          {RESOURCE_CONSUMPTION_CHIPS.map((chip) => {
            const val = resourceMap.get(chip.key as ResourceKey);
            return (
              <div
                key={chip.key}
                className="flex min-w-0 items-center gap-2.5 border-b border-r border-[var(--border-subtle)] px-3.5 py-2.5 dark:border-[var(--border-subtle)]"
              >
                <img
                  src={chip.icon}
                  alt={chip.label}
                  className="h-7 w-7 shrink-0 object-contain"
                  loading="lazy"
                />
                <div className="min-w-0">
                  <div className="truncate text-[11px] text-[var(--ink-secondary)] dark:text-[var(--ink-muted)]">
                    {chip.label}
                  </div>
                  <div className="font-mono text-[15px] font-bold leading-tight text-[var(--ink-primary)] tabular-nums dark:text-[var(--ink-primary)]">
                    {typeof val === "number" ? val : 0}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {refreshError && <Alert tone="danger">{refreshError}</Alert>}
      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

      <ChestPointsPlannerCard
        roleId={role.id}
        resourceMap={resourceMap}
        hasSyncedResources={Boolean(effectiveResources)}
        disabled={batchStartLocked}
        onRefreshInventory={handleRefresh}
      />

      {/* Card 2: 快捷执行 / 工具操作 */}
      <div className="rounded-[14px] border border-[var(--border-subtle)] bg-white p-4 space-y-3 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)]">
        <div className="flex items-end justify-between">
          <div>
            <div className="text-[11px] font-semibold text-[var(--accent-primary)] dark:text-[var(--accent-primary)]">
              快捷执行
            </div>
            <div className="text-[15px] font-bold text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
              工具操作
            </div>
          </div>
          <span className="text-[12px] text-[var(--ink-muted)]">4 个模块</span>
        </div>

        {/* 1. 宝箱 */}
        <div className="space-y-3 rounded-[12px] border border-[var(--border-subtle)] bg-white p-3.5 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-elevated)]/40">
          <div className="flex items-center gap-2.5">
            <img
              src="/icons/resources/wooden-chest.png"
              alt="宝箱"
              className="h-8 w-8 shrink-0 object-contain"
            />
            <div className="min-w-0">
              <div className="text-[14px] font-bold text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
                宝箱
              </div>
              <div className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                库存折算积分 {syncedBoxPoints !== null ? syncedBoxPoints : "—"}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="block text-[11px] text-[var(--ink-secondary)] dark:text-[var(--ink-muted)]">
                宝箱
              </span>
              <select
                aria-label="选择宝箱"
                value={chestItemId}
                onChange={(e) => setChestItemId(Number(e.target.value))}
                className={fieldControlClass}
              >
                {CHEST_OPTIONS.map((opt) => (
                  <option key={opt.itemId} value={opt.itemId}>
                    {opt.shortLabel}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="block text-[11px] text-[var(--ink-secondary)] dark:text-[var(--ink-muted)]">
                数量
              </span>
              <input
                type="number"
                min={1}
                max={100}
                aria-label="开箱数量"
                value={chestCount}
                onChange={(e) => setChestCount(e.target.value)}
                className={`${fieldControlClass} font-mono tabular-nums`}
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={batchStartLocked}
              onClick={() =>
                startBatch(chestCount, (parsed) => ({
                  actionId: "chest",
                  itemId: chestItemId,
                  count: parsed,
                }))
              }
              className="h-10 cursor-pointer rounded-[9px] bg-[var(--accent-primary)] text-[13px] font-semibold text-white transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
            >
              开始开箱
            </button>
            <button
              type="button"
              disabled={actionMutation.isPending}
              onClick={() => void handleClaimChestPoints()}
              className="h-10 cursor-pointer rounded-[9px] border border-[var(--border-strong)] bg-white text-[13px] font-semibold text-[var(--ink-primary)] transition-colors hover:bg-[var(--surface-canvas)] disabled:opacity-50 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)] dark:text-[var(--ink-primary)]"
            >
              领取积分
            </button>
          </div>
        </div>

        {/* 2. 钓鱼 */}
        <div className="space-y-3 rounded-[12px] border border-[var(--border-subtle)] bg-white p-3.5 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-elevated)]/40">
          <div className="flex items-center gap-2.5">
            <img
              src="/icons/resources/normal-fishing-rod.png"
              alt="钓鱼"
              className="h-8 w-8 shrink-0 object-contain"
            />
            <div className="min-w-0">
              <div className="text-[14px] font-bold text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
                钓鱼
              </div>
              <div className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                普通 {formatStockExact(normalRodStock)} · 黄金 {formatStockExact(goldRodStock)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="block text-[11px] text-[var(--ink-secondary)] dark:text-[var(--ink-muted)]">
                鱼竿
              </span>
              <select
                aria-label="选择鱼竿"
                value={fishType}
                onChange={(e) => setFishType(Number(e.target.value) as 1 | 2)}
                className={fieldControlClass}
              >
                <option value={1}>普通鱼竿</option>
                <option value={2}>黄金鱼竿</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="block text-[11px] text-[var(--ink-secondary)] dark:text-[var(--ink-muted)]">
                数量
              </span>
              <input
                type="number"
                min={1}
                max={100}
                aria-label="钓鱼数量"
                value={fishCount}
                onChange={(e) => setFishCount(e.target.value)}
                className={`${fieldControlClass} font-mono tabular-nums`}
              />
            </label>
          </div>

          <button
            type="button"
            disabled={batchStartLocked}
            onClick={() =>
              startBatch(fishCount, (parsed) => ({
                actionId: "fish",
                type: fishType,
                count: parsed,
              }))
            }
            className="h-10 w-full cursor-pointer rounded-[9px] bg-[var(--accent-primary)] text-[13px] font-semibold text-white transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
          >
            开始钓鱼
          </button>
        </div>

        {/* 3. 招募 */}
        <div className="space-y-3 rounded-[12px] border border-[var(--border-subtle)] bg-white p-3.5 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-elevated)]/40">
          <div className="flex items-center gap-2.5">
            <img
              src="/icons/resources/recruit-token.png"
              alt="招募"
              className="h-8 w-8 shrink-0 object-contain"
            />
            <div className="min-w-0">
              <div className="text-[14px] font-bold text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
                招募
              </div>
              <div className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                招募令 {formatStockExact(recruitStock)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 items-end gap-2.5">
            <label className="space-y-1">
              <span className="block text-[11px] text-[var(--ink-secondary)] dark:text-[var(--ink-muted)]">
                数量
              </span>
              <input
                type="number"
                min={1}
                max={100}
                aria-label="招募数量"
                value={recruitCount}
                onChange={(e) => setRecruitCount(e.target.value)}
                className={`${fieldControlClass} font-mono tabular-nums`}
              />
            </label>
            <button
              type="button"
              disabled={batchStartLocked}
              onClick={() =>
                startBatch(recruitCount, (parsed) => ({
                  actionId: "recruit",
                  count: parsed,
                }))
              }
              className="h-10 cursor-pointer rounded-[9px] bg-[var(--accent-primary)] text-[13px] font-semibold text-white transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
            >
              开始招募
            </button>
          </div>
        </div>

        {/* 4. 竞技场 */}
        <div className="space-y-3 rounded-[12px] border border-[var(--border-subtle)] bg-white p-3.5 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-elevated)]/40">
          <div className="flex items-center gap-2.5">
            <img
              src="/icons/resources/arena-ticket.png"
              alt="竞技场"
              className="h-8 w-8 shrink-0 object-contain"
            />
            <div className="min-w-0">
              <div className="text-[14px] font-bold text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
                竞技场
              </div>
              <div className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                竞技场票 {formatStockExact(arenaStock)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 items-end gap-2.5">
            <label className="space-y-1">
              <span className="block text-[11px] text-[var(--ink-secondary)] dark:text-[var(--ink-muted)]">
                场次
              </span>
              <input
                type="number"
                min={1}
                max={100}
                aria-label="竞技场场次"
                value={arenaCount}
                onChange={(e) => setArenaCount(e.target.value)}
                className={`${fieldControlClass} font-mono tabular-nums`}
              />
            </label>
            <button
              type="button"
              disabled={batchStartLocked || actionMutation.isPending}
              onClick={() =>
                startBatch(arenaCount, (count) => ({ actionId: "arena", count }))
              }
              className="h-10 cursor-pointer rounded-[9px] bg-[var(--accent-primary)] text-[13px] font-semibold text-white transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
            >
              开始战斗
            </button>
          </div>
        </div>
      </div>

      {/* Batch Status / Confirmation */}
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
          onCancelConfirmation={() =>
            batchControllerRef.current?.cancelConfirmation()
          }
          onRecoverPendingStart={() =>
            void batchControllerRef.current?.recoverPendingStart()
          }
          onDismissPendingStart={() =>
            batchControllerRef.current?.dismissPendingStart()
          }
          onStopBatch={() => void batchControllerRef.current?.stopCurrentBatch()}
          onVerifyBatch={() =>
            void batchControllerRef.current?.verifyCurrentBatch()
          }
          onViewReceipts={handleViewBatchReceipts}
        />
      </div>

      {/* Card 3: 执行反馈 / 操作日志 */}
      <div
        ref={opLogsRef}
        className="rounded-[14px] border border-[var(--border-subtle)] bg-white p-4 space-y-2.5 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)]"
      >
        <div className="flex items-end justify-between">
          <div>
            <div className="text-[11px] font-semibold text-[var(--accent-primary)] dark:text-[var(--accent-primary)]">
              执行反馈
            </div>
            <div className="text-[15px] font-bold text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
              操作日志
            </div>
          </div>
        </div>
        <ResourceBatchReceiptsSlot
          roleId={role.id}
          receipts={receipts}
          onClearExternalFilter={clearReceiptsFilter}
          compact
          title="操作日志"
        />
      </div>

      {/* Bottom Connected Status & Refresh Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3 dark:border-[var(--border-subtle)]">
        <div className="flex items-center gap-1.5 text-[12px] text-[var(--ink-secondary)] dark:text-[var(--ink-secondary)]">
          <span
            className={`h-2 w-2 rounded-full ${
              isRefreshing
                ? "animate-pulse bg-[var(--status-warn)]"
                : effectiveResources
                  ? "bg-[var(--accent-primary)]"
                  : "bg-[var(--ink-muted)]"
            }`}
          />
          <span>
            {isRefreshing
              ? "正在连接角色资源"
              : effectiveResources
                ? "角色资源已连接"
                : "角色资源未连接"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isRefreshing}
            onClick={() => void handleRefresh()}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[9px] border border-[var(--accent-primary)] bg-white px-3.5 text-[12px] font-semibold text-[var(--accent-primary)] transition-colors hover:bg-[var(--accent-primary-soft)] disabled:opacity-50 dark:border-[var(--accent-primary)] dark:bg-[var(--surface-panel)] dark:text-[var(--accent-primary)]"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`}
            />
            刷新
          </button>
          <Button variant="secondary" size="sm" onClick={onClose}>
            关闭
          </Button>
        </div>
      </div>
    </div>
  );
}

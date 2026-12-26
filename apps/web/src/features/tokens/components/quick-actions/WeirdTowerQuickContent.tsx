import { useState } from "react";
import { RefreshCw } from "lucide-react";
import {
  GameOperationPreviewSchema,
  GameOperationReceiptSchema,
  type GameOperation,
  type GameOperationReady,
} from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { ApiClientError } from "@/lib/api-client";
import { useAutoFetch } from "@/lib/useAutoFetch";
import {
  executeGameOperationRaw,
  previewGameOperationRaw,
  useRoleActionMutation,
  type ActionResponse,
} from "@/features/game/api";
import { ClubTowerProgressSection } from "@/features/game/components/ClubTowerProgressSection";
import type { QuickActionProps } from "./quickActionShared";
import { ReportListSection } from "./QuickReportListSection";

type TowerTab = "club" | "personal";

const CURRENCY_LABELS: Record<"diamond" | "gold" | "item" | "pearl_skill", string> = {
  diamond: "金砖",
  gold: "金币",
  item: "道具",
  pearl_skill: "鱼珠技能",
};

const TASK_LABELS: Record<1 | 2 | 3, string> = {
  1: "每日 3 次任务",
  2: "每日 6 次任务",
  3: "每日 10 次任务",
};

function getOpTitle(op: GameOperation): string {
  switch (op.kind) {
    case "merge.auto":
      return "一键合成";
    case "merge.claimCost":
      return "领取累计消耗奖励";
    case "tower.claimPrivilege":
      return "领取俱乐部权限";
    case "tower.claimTask":
      return `领取俱乐部奖励（${TASK_LABELS[op.taskId]}）`;
    case "tower.buyEnergy":
      return `购买体力 ×${op.energy}`;
    default:
      return op.kind;
  }
}

export function WeirdTowerContent({ role, onClose }: QuickActionProps) {
  const [tab, setTab] = useState<TowerTab>("club");
  const [towerResult, setTowerResult] = useState<ActionResponse | null>(null);
  const [towerInitialDone, setTowerInitialDone] = useState(false);
  const [buyCountText, setBuyCountText] = useState("1");
  const [selectedTaskId, setSelectedTaskId] = useState<1 | 2 | 3>(1);
  const [opBusy, setOpBusy] = useState(false);
  const [pendingPreview, setPendingPreview] = useState<GameOperationReady | null>(null);
  const [notice, setNotice] = useState<{
    tone: "ok" | "warn" | "danger";
    message: string;
  } | null>(null);
  const actionMutation = useRoleActionMutation(role.id);

  const handleQuery = async (silentSuccess = false) => {
    setNotice(null);
    try {
      const res = await actionMutation.mutateAsync({ actionId: "tower" });
      setTowerResult(res);
      if (!silentSuccess) {
        setNotice({
          tone: "ok",
          message: res.tower
            ? `已刷新怪异塔：${res.tower.chapter}-${res.tower.floor}。`
            : `已同步塔层信息（level: ${res.level ?? "未知"}）。`,
        });
      }
    } catch (error) {
      setNotice({
        tone: "danger",
        message: error instanceof ApiClientError ? error.message : "刷新怪异塔失败",
      });
    } finally {
      setTowerInitialDone(true);
    }
  };

  useAutoFetch(role.id, () => handleQuery(true));

  const handleChallenge = async () => {
    setNotice(null);
    setPendingPreview(null);
    try {
      const res = await actionMutation.mutateAsync({ actionId: "tower.challenge" });
      setNotice({
        tone: "ok",
        message: res.tower
          ? `挑战完成，当前层数：${res.tower.chapter}-${res.tower.floor}`
          : "已发起一次爬塔挑战。",
      });
      void handleQuery(true);
    } catch (error) {
      setNotice({
        tone: "danger",
        message: error instanceof ApiClientError ? error.message : "爬塔挑战失败",
      });
    }
  };

  const handlePreviewOp = async (operation: GameOperation) => {
    setNotice(null);
    setPendingPreview(null);
    setOpBusy(true);
    try {
      const raw = await previewGameOperationRaw(role.id, operation);
      const parsed = GameOperationPreviewSchema.parse(raw);
      if (parsed.status === "blocked") {
        setNotice({ tone: "warn", message: parsed.message });
        return;
      }
      setPendingPreview(parsed);
    } catch (error) {
      setNotice({
        tone: "danger",
        message: error instanceof ApiClientError ? error.message : "操作预检失败",
      });
    } finally {
      setOpBusy(false);
    }
  };

  const handleConfirmExecute = async () => {
    if (!pendingPreview) return;
    setNotice(null);
    setOpBusy(true);
    try {
      const raw = await executeGameOperationRaw(role.id, {
        requestId: pendingPreview.requestId,
        expectedGameRoleId: pendingPreview.gameRoleId,
        operation: pendingPreview.operation,
        confirm: true,
        acceptedRisk: pendingPreview.risk,
        acceptedCosts: pendingPreview.costs.map(
          ({ currency, itemId, amount, allowFree }) => ({
            currency,
            itemId,
            amount,
            allowFree,
          }),
        ),
      });
      const receipt = GameOperationReceiptSchema.parse(raw);
      setPendingPreview(null);
      setNotice({
        tone: receipt.status === "confirmed" ? "ok" : "warn",
        message: `${getOpTitle(receipt.preview.operation)}：${
          receipt.status === "confirmed"
            ? "执行成功"
            : receipt.status === "pending"
              ? "处理中，请稍后刷新"
              : "结果未确认，请刷新核对"
        }`,
      });
      void handleQuery(true);
    } catch (error) {
      setNotice({
        tone: "danger",
        message: error instanceof ApiClientError ? error.message : "执行操作失败",
      });
    } finally {
      setOpBusy(false);
    }
  };

  const handleBuyEnergy = () => {
    const parsed = Number.parseInt(buyCountText.trim(), 10);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 9999) {
      setNotice({ tone: "warn", message: "购买数量请输入 1–9999 的整数。" });
      return;
    }
    void handlePreviewOp({ kind: "tower.buyEnergy", energy: parsed });
  };

  const tower = towerResult?.tower ?? null;
  const busy = actionMutation.isPending || opBusy;

  const metricCards = [
    { label: "当前层数", value: tower ? `${tower.chapter}-${tower.floor}` : "—" },
    { label: "剩余钥匙", value: tower?.energy != null ? String(tower.energy) : "—" },
    {
      label: "俱乐部权限",
      value: tower?.privilegeLevel != null ? `${tower.privilegeLevel} 级` : "—",
    },
    {
      label: "累计消耗",
      value: tower?.mergeCost
        ? tower.mergeCost.nextTarget
          ? `${tower.mergeCost.total}/${tower.mergeCost.nextTarget}`
          : String(tower.mergeCost.total)
        : "—",
    },
  ];

  return (
    <div className="min-w-0 max-w-full space-y-4">
      <div className="flex items-center gap-5 border-b border-[var(--border-subtle)] text-[13px]">
        <button
          type="button"
          onClick={() => setTab("club")}
          className={`relative pb-2 font-medium transition-colors cursor-pointer ${
            tab === "club"
              ? "text-[var(--accent-primary)] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[2px] after:bg-[var(--accent-primary)]"
              : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
          }`}
        >
          俱乐部统计
        </button>
        <button
          type="button"
          onClick={() => setTab("personal")}
          className={`relative pb-2 font-medium transition-colors cursor-pointer ${
            tab === "personal"
              ? "text-[var(--accent-primary)] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[2px] after:bg-[var(--accent-primary)]"
              : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
          }`}
        >
          个人操作
        </button>
      </div>

      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

      {tab === "club" ? (
        <div className="space-y-4">
          <ClubTowerProgressSection roleId={role.id} compact autoLoad={towerInitialDone} />
          <ReportListSection roleId={role.id} mode="tower" emptyText="暂无爬塔战报记录。" />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {metricCards.map((card) => (
              <div
                key={card.label}
                className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3.5 py-3"
              >
                <div className="text-[11px] text-[var(--ink-muted)]">{card.label}</div>
                <div className="mt-1 font-mono text-[20px] font-semibold leading-tight text-[var(--ink-primary)] tabular-nums">
                  {card.value}
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePreviewOp({ kind: "merge.claimCost" })}
              className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--surface-fill)]/70 px-2.5 py-1 font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] disabled:opacity-50 cursor-pointer"
            >
              {tower?.mergeCost
                ? `累计消耗奖励 ${tower.mergeCost.total}${tower.mergeCost.nextTarget ? `/${tower.mergeCost.nextTarget}` : ""}（已领 ${tower.mergeCost.claimed}）`
                : "累计消耗奖励 —"}
            </button>
            {([1, 2, 3] as const).map((tid) => {
              const info = tower?.dailyTasks?.find((t) => t.taskId === tid);
              const target = info?.target ?? (tid === 1 ? 3 : tid === 2 ? 6 : 10);
              const statusText = info
                ? `每日 ${Math.min(info.progress, target)}/${target} · ${
                    info.claimed
                      ? "已领取"
                      : info.progress >= target
                        ? "可领取"
                        : "未完成"
                  }`
                : `每日 —/${target}`;
              const isClaimed = Boolean(info?.claimed);
              const isReady = Boolean(info && !info.claimed && info.progress >= target);
              return (
                <button
                  key={tid}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setSelectedTaskId(tid);
                    void handlePreviewOp({ kind: "tower.claimTask", taskId: tid });
                  }}
                  className={`rounded-[6px] border px-2.5 py-1 font-medium transition-colors disabled:opacity-50 cursor-pointer ${
                    isClaimed
                      ? "border-[var(--status-ok)]/35 bg-[var(--status-ok-soft)]/60 text-[var(--status-ok)]"
                      : isReady || selectedTaskId === tid
                        ? "border-[var(--accent-primary)]/40 bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-fill)]/60 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  {statusText}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void handleQuery()}>
              <RefreshCw className={`h-3.5 w-3.5 ${actionMutation.isPending ? "animate-spin" : ""}`} />
              刷新怪异塔
            </Button>
            <Button size="sm" disabled={busy} onClick={() => void handleChallenge()}>
              开始爬塔
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void handlePreviewOp({ kind: "merge.auto" })}
            >
              一键合成
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void handlePreviewOp({ kind: "tower.claimPrivilege" })}
            >
              领取俱乐部权限
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void handlePreviewOp({ kind: "tower.claimTask", taskId: selectedTaskId })}
            >
              领取俱乐部奖励
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
            <span className="text-[12px] text-[var(--ink-secondary)]">购买数量</span>
            <Input
              type="number"
              min={1}
              max={9999}
              value={buyCountText}
              onChange={(e) => setBuyCountText(e.target.value)}
              className="h-8 w-20 text-[12px] font-mono tabular-nums"
              aria-label="购买体力数量"
            />
            <Button size="sm" variant="secondary" disabled={busy} onClick={handleBuyEnergy}>
              购买体力
            </Button>
          </div>

          {pendingPreview && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--accent-primary)]/35 bg-[var(--accent-primary-soft)]/50 px-3.5 py-2.5 text-[12px]">
              <div className="min-w-0 space-y-0.5">
                <div className="font-semibold text-[var(--ink-primary)]">
                  待确认：{getOpTitle(pendingPreview.operation)}
                </div>
                {pendingPreview.costs.length > 0 && (
                  <div className="font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
                    消耗：
                    {pendingPreview.costs
                      .map((c) => `${CURRENCY_LABELS[c.currency]} ${c.amount}`)
                      .join("，")}
                  </div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button size="sm" variant="secondary" disabled={opBusy} onClick={() => setPendingPreview(null)}>
                  取消
                </Button>
                <Button size="sm" disabled={opBusy} onClick={() => void handleConfirmExecute()}>
                  确认执行
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="flex justify-end border-t border-[var(--border-subtle)] pt-3">
        <Button variant="secondary" onClick={onClose}>
          关闭
        </Button>
      </div>
    </div>
  );
}

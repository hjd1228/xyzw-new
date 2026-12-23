import { useState } from "react";
import { Link } from "react-router";
import {
  Layers,
  Play,
  RefreshCw,
  Settings,
  Shield,
  Skull,
  Swords,
} from "lucide-react";
import type { RoleSummary } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { ApiClientError } from "@/lib/api-client";
import { useRoleActionMutation, type ActionResponse } from "@/features/game/api";
import { useTriggerTaskRunMutation } from "@/features/task-control/api";
import { ClubTowerProgressSection } from "@/features/game/components/ClubTowerProgressSection";
import { GameOperationWorkbench } from "@/features/game/components/GameOperationWorkbench";
import { LineupAssistantPanel } from "@/features/game/components/LineupAssistantPanel";

interface TowerAndLineupPanelProps {
  role: RoleSummary;
}

export function TowerAndLineupPanel({ role }: TowerAndLineupPanelProps) {
  const actionMutation = useRoleActionMutation(role.id);
  const triggerRunMutation = useTriggerTaskRunMutation();

  const [towerRes, setTowerRes] = useState<ActionResponse | null>(null);
  const [normalTowerResult, setNormalTowerResult] = useState<{
    level?: number;
    isWin?: boolean;
  } | null>(null);
  const [bossResult, setBossResult] = useState<{
    level?: number;
    isWin?: boolean;
  } | null>(null);
  const [notice, setNotice] = useState<{
    tone: "ok" | "warn" | "danger";
    message: string;
  } | null>(null);

  const handleQueryWeirdTower = async () => {
    setNotice(null);
    try {
      const res = await actionMutation.mutateAsync({ actionId: "tower" });
      setTowerRes(res);
      setNotice({
        tone: "ok",
        message: res.tower
          ? `已同步怪异塔当前进度：第 ${res.tower.chapter} 章 第 ${res.tower.floor} 层（towerId ${res.tower.towerId}）。`
          : `已同步塔层信息（level: ${res.level ?? "未知"}）。`,
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "查询怪异塔失败",
      });
    }
  };

  const handleSingleChallenge = async (
    actionId: "tower.challenge" | "boss.challenge"
  ) => {
    setNotice(null);
    const label = actionId === "tower.challenge" ? "咸将塔单步挑战" : "Boss 塔单步挑战";
    try {
      const res = await actionMutation.mutateAsync({ actionId });
      const result = { level: res.level, isWin: res.isWin };
      if (actionId === "tower.challenge") {
        setNormalTowerResult(result);
      } else {
        setBossResult(result);
      }
      const outcome =
        res.isWin === true
          ? "挑战胜利"
          : res.isWin === false
            ? "挑战战败"
            : "已回读结果";
      setNotice({
        tone: res.isWin === false ? "warn" : "ok",
        message: `${label}${outcome}，回读层数：${res.level ?? "未知"}。`,
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : `${label}失败`,
      });
    }
  };

  const handleRunDaily = async () => {
    setNotice(null);
    try {
      const run = await triggerRunMutation.mutateAsync({
        roleId: role.id,
        payload: { modules: ["daily-tasks"] },
      });
      setNotice({
        tone: "ok",
        message: `已提交「日常任务」模块执行爬塔与 Boss 开关（Run ${run.id.slice(0, 8)}）。`,
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "提交执行失败",
      });
    }
  };

  return (
    <div className="space-y-6">
      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}

      <div className="grid gap-4 lg:grid-cols-3">
        {/* 1. 怪异塔实时查询 */}
        <Panel className="flex flex-col justify-between p-4 gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[15px] font-semibold text-[var(--ink-primary)]">
                <Shield className="h-4 w-4 text-[var(--accent-primary)]" />
                <span>怪异咸将塔</span>
              </div>
              <Badge tone={towerRes?.tower ? "accent" : "neutral"}>
                {towerRes?.tower
                  ? `${towerRes.tower.chapter}-${towerRes.tower.floor}`
                  : "未同步"}
              </Badge>
            </div>

            {towerRes?.tower ? (
              <div className="grid grid-cols-3 gap-1.5 font-mono text-center text-xs tabular-nums">
                <div className="rounded-[8px] bg-[var(--surface-fill)]/60 py-2">
                  <div className="text-[10px] text-[var(--ink-muted)]">ID</div>
                  <div className="font-semibold text-[var(--ink-primary)]">
                    {towerRes.tower.towerId}
                  </div>
                </div>
                <div className="rounded-[8px] bg-[var(--surface-fill)]/60 py-2">
                  <div className="text-[10px] text-[var(--ink-muted)]">章节</div>
                  <div className="font-semibold text-[var(--ink-primary)]">
                    第 {towerRes.tower.chapter} 章
                  </div>
                </div>
                <div className="rounded-[8px] bg-[var(--surface-fill)]/60 py-2">
                  <div className="text-[10px] text-[var(--ink-muted)]">层数</div>
                  <div className="font-semibold text-[var(--accent-primary)]">
                    第 {towerRes.tower.floor} 层
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-[12px] leading-5 text-[var(--ink-secondary)]">
                支持实时查询当前层数；自动爬塔、领钥匙、战令每日奖励与合成通过「任务设置 → 咸鱼副本」驱动。
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={actionMutation.isPending}
              onClick={() => void handleQueryWeirdTower()}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${actionMutation.isPending ? "animate-spin" : ""}`}
              />
              查询层数
            </Button>
            <Button variant="secondary" size="sm" asChild>
              <Link
                to={`/workspace/settings/${encodeURIComponent(role.id)}?cat=dungeon`}
                className="no-underline"
              >
                <Settings className="h-3.5 w-3.5" />
                怪异塔设置
              </Link>
            </Button>
          </div>
        </Panel>

        {/* 2. 咸将塔单步挑战与日常调度 */}
        <Panel className="flex flex-col justify-between p-4 gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[15px] font-semibold text-[var(--ink-primary)]">
                <Layers className="h-4 w-4 text-[var(--accent-primary)]" />
                <span>咸将塔</span>
              </div>
              {normalTowerResult ? (
                <Badge
                  tone={
                    normalTowerResult.isWin === true
                      ? "ok"
                      : normalTowerResult.isWin === false
                        ? "danger"
                        : "accent"
                  }
                  className="font-mono tabular-nums"
                >
                  层数 {normalTowerResult.level ?? "—"}
                  {normalTowerResult.isWin === true
                    ? " · 胜"
                    : normalTowerResult.isWin === false
                      ? " · 负"
                      : ""}
                </Badge>
              ) : (
                <Badge tone="neutral">支持单步挑战</Badge>
              )}
            </div>
            <p className="text-[12px] leading-5 text-[var(--ink-secondary)]">
              支持单步触发一次咸将塔挑战并回读当前层数；也可在任务设置配置{" "}
              <code className="font-mono">dungeon.climbTower</code> 自动换阵连爬。
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={actionMutation.isPending}
              onClick={() => void handleSingleChallenge("tower.challenge")}
            >
              <Swords className="h-3.5 w-3.5" />
              单步挑战
            </Button>
            <Button variant="secondary" size="sm" asChild>
              <Link
                to={`/workspace/settings/${encodeURIComponent(role.id)}?cat=dungeon`}
                className="no-underline"
              >
                <Settings className="h-3.5 w-3.5" />
                爬塔阵容
              </Link>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={triggerRunMutation.isPending}
              onClick={() => void handleRunDaily()}
            >
              <Play className="h-3.5 w-3.5" />
              日常调度
            </Button>
          </div>
        </Panel>

        {/* 3. Boss 塔单步挑战 / 俱乐部 Boss */}
        <Panel className="flex flex-col justify-between p-4 gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[15px] font-semibold text-[var(--ink-primary)]">
                <Skull className="h-4 w-4 text-[var(--accent-primary)]" />
                <span>Boss 塔 / 咸王考验</span>
              </div>
              {bossResult ? (
                <Badge
                  tone={
                    bossResult.isWin === true
                      ? "ok"
                      : bossResult.isWin === false
                        ? "danger"
                        : "accent"
                  }
                  className="font-mono tabular-nums"
                >
                  层数 {bossResult.level ?? "—"}
                  {bossResult.isWin === true
                    ? " · 胜"
                    : bossResult.isWin === false
                      ? " · 负"
                      : ""}
                </Badge>
              ) : (
                <Badge tone="neutral">支持单步挑战</Badge>
              )}
            </div>
            <p className="text-[12px] leading-5 text-[var(--ink-secondary)]">
              支持单步发起一次 Boss 塔挑战并回读进度；批量补齐每日俱乐部 Boss 与咸王考验可由日常调度自动执行。
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={actionMutation.isPending}
              onClick={() => void handleSingleChallenge("boss.challenge")}
            >
              <Swords className="h-3.5 w-3.5" />
              单步挑战 Boss
            </Button>
            <Button variant="secondary" size="sm" asChild>
              <Link
                to={`/workspace/settings/${encodeURIComponent(role.id)}?cat=club`}
                className="no-underline"
              >
                <Settings className="h-3.5 w-3.5" />
                Boss 参数
              </Link>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={triggerRunMutation.isPending}
              onClick={() => void handleRunDaily()}
            >
              <Play className="h-3.5 w-3.5" />
              日常调度
            </Button>
          </div>
        </Panel>
      </div>

      {/* 4. 本俱乐部怪异塔推进榜 */}
      <ClubTowerProgressSection roleId={role.id} />

      {/* 4.5 角色手动操作：武将图鉴(6) / 装备鱼珠(8) / 怪异塔与合成(5) */}
      <div className="space-y-2">
        <h3 className="px-1 text-[13px] font-semibold text-[var(--ink-secondary)]">
          手动操作工作台（与上方咸将塔 / Boss 塔单步挑战区分，逐项预览确认）
        </h3>
        <GameOperationWorkbench
          role={role}
          allowedGroups={["heroes", "equipment_pearls", "tower_merge"]}
          defaultKind="book.upgrade"
          title="武将图鉴、装备鱼珠与怪异塔合成"
        />
      </div>

      {/* 5. 真实云端阵容与 1-6 号卡槽管理 */}
      <div className="space-y-3">
        <h3 className="px-1 text-[13px] font-semibold text-[var(--ink-secondary)]">
          云端阵容与游戏 1–6 号卡槽
        </h3>
        <LineupAssistantPanel role={role} />
      </div>
    </div>
  );
}

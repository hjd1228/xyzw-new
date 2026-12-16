import { useEffect, useId, useMemo, useState } from "react";
import { Link } from "react-router";
import { Play, Settings } from "lucide-react";
import type { RoleSummary } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { Tabs } from "@/components/ui/Tabs";
import { useWorkspaceStore } from "@/stores/workspace.store";
import { useRolesQuery } from "@/features/tokens/api";
import { focusGameWindow, useH5Window } from "@/features/game/h5Window";
import { DailyProgressPanel } from "@/features/game/components/DailyProgressPanel";
import { ResourceHelpersPanel } from "@/features/game/components/ResourceHelpersPanel";
import { TowerAndLineupPanel } from "@/features/game/components/TowerAndLineupPanel";
import { PvpAndRanksPanel } from "@/features/game/components/PvpAndRanksPanel";
import { BattleReportsPanel } from "@/features/game/components/BattleReportsPanel";
import { ExpeditionPanel } from "@/features/game/components/ExpeditionPanel";

type GameTab =
  | "daily"
  | "helpers"
  | "tower"
  | "pvp"
  | "reports"
  | "expedition";

export function GameHubPage() {
  const roleSelectId = useId();
  const rolesQuery = useRolesQuery();
  const activeRole = useWorkspaceStore((state) => state.activeRole);
  const setActiveRole = useWorkspaceStore((state) => state.setActiveRole);
  const [tab, setTab] = useState<GameTab>("daily");

  const roles = rolesQuery.data?.items ?? [];

  const currentRole: RoleSummary | null = useMemo(() => {
    if (roles.length === 0) return null;
    if (activeRole) {
      const matched = roles.find((r) => r.id === activeRole.id);
      if (matched) return matched;
    }
    return roles[0] ?? null;
  }, [roles, activeRole]);

  const currentH5Session = useH5Window(currentRole?.id ?? "");

  useEffect(() => {
    if (currentRole && activeRole?.id !== currentRole.id) {
      setActiveRole({
        id: currentRole.id,
        name: currentRole.name,
        server: currentRole.server,
        connectionState: currentRole.connectionState,
      });
    }
  }, [currentRole, activeRole?.id, setActiveRole]);

  const handleSelectRole = (nextRoleId: string) => {
    const matched = roles.find((r) => r.id === nextRoleId);
    if (!matched) return;
    setActiveRole({
      id: matched.id,
      name: matched.name,
      server: matched.server,
      connectionState: matched.connectionState,
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
            游戏助手工作台
          </h2>
          {currentRole && (
            <Badge tone="accent">
              {currentRole.name} · {currentRole.server}
            </Badge>
          )}
        </div>

        {roles.length > 0 && currentRole && (
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={roleSelectId} className="sr-only">
              选择当前操作角色
            </label>
            <select
              id={roleSelectId}
              value={currentRole.id}
              onChange={(e) => handleSelectRole(e.target.value)}
              className="h-9 rounded-full border border-transparent bg-[var(--surface-panel)] px-3.5 text-[13px] font-medium text-[var(--ink-primary)] ring-1 ring-[var(--border-subtle)] focus:border-[var(--accent-primary)] focus:outline-none"
            >
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.server})
                </option>
              ))}
            </select>

            <Button variant="secondary" size="sm" asChild>
              <Link
                to={`/workspace/settings/${encodeURIComponent(currentRole.id)}`}
                className="no-underline"
              >
                <Settings className="h-3.5 w-3.5" />
                任务设置
              </Link>
            </Button>
            {currentH5Session?.active ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => focusGameWindow(currentRole.id)}
              >
                <span
                  className={
                    currentH5Session.phase === "ready"
                      ? "h-2 w-2 rounded-full bg-[var(--status-ok-fill)]"
                      : "h-2 w-2 animate-pulse rounded-full bg-[var(--status-warn)]"
                  }
                  aria-hidden="true"
                />
                展开 H5 游戏
              </Button>
            ) : (
              <Button variant="secondary" size="sm" asChild>
                <Link
                  to={`/workspace/game/${encodeURIComponent(currentRole.id)}`}
                  className="no-underline"
                >
                  <Play className="h-3.5 w-3.5" />
                  H5 游戏
                </Link>
              </Button>
            )}
          </div>
        )}
      </div>

      <Alert tone="warn" title="实验阶段 · 实服未验收">
        本页所有操作均直连真实后端契约接口，不含模拟演示数据；新增游戏动作已通过离线测试，尚待真实游戏服验收。
      </Alert>

      {rolesQuery.isPending ? (
        <Panel className="p-8 text-center text-[13px] text-[var(--ink-muted)]">
          正在加载角色列表...
        </Panel>
      ) : !currentRole ? (
        <Panel className="p-8 text-center space-y-3">
          <div className="text-[15px] font-semibold text-[var(--ink-primary)]">
            还没有绑定游戏角色
          </div>
          <p className="text-[13px] text-[var(--ink-secondary)]">
            请先前往「角色与 Token」添加或扫码导入游戏角色，即可使用游戏助手工作台。
          </p>
          <Button size="sm" asChild>
            <Link to="/workspace/tokens" className="no-underline">
              前往角色管理
            </Link>
          </Button>
        </Panel>
      ) : (
        <>
          <Tabs<GameTab>
            value={tab}
            onValueChange={setTab}
            items={[
              { value: "daily", label: "日常与进度" },
              { value: "helpers", label: "资源助手" },
              { value: "tower", label: "三塔与阵容" },
              { value: "pvp", label: "竞技与榜单" },
              { value: "reports", label: "战报分析" },
              { value: "expedition", label: "盐场推图与盐山" },
            ]}
          />

          {tab === "daily" && (
            <DailyProgressPanel key={currentRole.id} role={currentRole} />
          )}
          {tab === "helpers" && (
            <ResourceHelpersPanel key={currentRole.id} role={currentRole} />
          )}
          {tab === "tower" && (
            <TowerAndLineupPanel key={currentRole.id} role={currentRole} />
          )}
          {tab === "pvp" && (
            <PvpAndRanksPanel key={currentRole.id} role={currentRole} />
          )}
          {tab === "reports" && (
            <BattleReportsPanel
              key={currentRole.id}
              role={currentRole}
              roles={roles}
              onSelectRole={handleSelectRole}
            />
          )}
          {tab === "expedition" && (
            <ExpeditionPanel key={currentRole.id} role={currentRole} />
          )}
        </>
      )}
    </div>
  );
}

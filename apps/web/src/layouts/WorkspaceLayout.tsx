import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Bot,
  ChevronLeft,
  ChevronRight,
  Gamepad2,
  KeyRound,
  LogOut,
  Menu,
  Radio,
  Shield,
  UserCog,
  Wrench,
  X,
} from "lucide-react";
import type { RoleSummary, TaskLogEntry } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { BrandMark } from "@/components/ui/BrandMark";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { queryKeys } from "@/lib/query-keys";
import {
  useMaintenanceQuery,
  useProtocolStatusQuery,
} from "@/lib/system-api";
import {
  realtimeWsClient,
  type WsConnectionStatus,
} from "@/lib/ws-client";
import { useAuthStore } from "@/stores/auth.store";
import { useWorkspaceStore } from "@/stores/workspace.store";
import { useLogoutMutation } from "@/features/auth/api";
import { H5GameHost } from "@/features/game/components/H5GameHost";

interface NavItem {
  to: string;
  label: string;
  shortLabel: string;
  icon: typeof KeyRound;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: "工作台",
    items: [
      {
        to: "/workspace/tokens",
        label: "角色与 Token",
        shortLabel: "角色",
        icon: KeyRound,
      },
      {
        to: "/workspace/game",
        label: "游戏助手",
        shortLabel: "助手",
        icon: Gamepad2,
      },
      {
        to: "/workspace/task-control",
        label: "任务调度",
        shortLabel: "调度",
        icon: Bot,
      },
    ],
  },
  {
    title: "账户与系统",
    items: [
      {
        to: "/workspace/account",
        label: "个人与安全",
        shortLabel: "设置",
        icon: UserCog,
      },
      {
        to: "/workspace/admin",
        label: "系统后台",
        shortLabel: "后台",
        icon: Shield,
      },
    ],
  },
];

const MOBILE_BOTTOM_TABS: NavItem[] = [
  NAV_GROUPS[0]!.items[0]!,
  NAV_GROUPS[0]!.items[1]!,
  NAV_GROUPS[0]!.items[2]!,
  NAV_GROUPS[1]!.items[0]!,
];

const ROUTE_TITLES: Record<string, string> = {
  "/workspace/tokens": "角色与 Token",
  "/workspace/game": "游戏助手",
  "/workspace/task-control": "任务调度",
  "/workspace/account": "个人与安全",
  "/workspace/admin": "系统后台",
};

const WS_STATUS_META: Record<
  WsConnectionStatus,
  { label: string; tone: "ok" | "warn" | "neutral" }
> = {
  connected: { label: "已连接", tone: "ok" },
  connecting: { label: "连接中", tone: "warn" },
  disconnected: { label: "未连接", tone: "neutral" },
};

export function WorkspaceLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const logoutMutation = useLogoutMutation();
  const {
    sidebarCollapsed,
    toggleSidebar,
    mobileMenuOpen,
    setMobileMenuOpen,
    setActiveRole,
  } = useWorkspaceStore();

  const maintenanceQuery = useMaintenanceQuery();
  const protocolStatusQuery = useProtocolStatusQuery(Boolean(user));
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>(() =>
    realtimeWsClient.getStatus()
  );

  const pageTitle = location.pathname.startsWith("/workspace/settings/")
    ? "任务设置"
    : location.pathname.startsWith("/workspace/game/")
      ? "H5 游戏"
      : (ROUTE_TITLES[location.pathname] ?? "工作台");

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [location.pathname]);

  // Real-time authenticated WebSocket bridge (/ws)
  useEffect(() => {
    if (!user) return;
    const unsubStatus = realtimeWsClient.subscribeStatus(setWsStatus);
    const unsubEvents = realtimeWsClient.subscribe((event) => {
      if (event.type === "system.maintenance.changed") {
        void queryClient.invalidateQueries({ queryKey: queryKeys.maintenance });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.systemHealth,
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.adminMaintenance,
        });
        return;
      }

      if (event.type === "role.connection.changed") {
        const { roleId, state, reconnectAfter } = event.payload;
        queryClient.setQueryData<{ items: RoleSummary[] }>(
          queryKeys.roles,
          (prev) => {
            if (!prev) return prev;
            return {
              items: prev.items.map((role) =>
                role.id === roleId ? { ...role, connectionState: state } : role
              ),
            };
          }
        );
        const currentActive = useWorkspaceStore.getState().activeRole;
        if (currentActive && currentActive.id === roleId) {
          setActiveRole({ ...currentActive, connectionState: state });
        }
        if (reconnectAfter) {
          void queryClient.invalidateQueries({
            queryKey: queryKeys.roleSettings(roleId),
          });
        }
        return;
      }

      if (event.type === "task.run.updated") {
        void queryClient.invalidateQueries({ queryKey: ["tasks", "runs"] });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.taskRunLogs(event.payload.runId),
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.gamePushStatus(event.payload.roleId),
        });
        return;
      }

      if (event.type === "task.log.appended") {
        const { runId, roleId, id, level, message, createdAt } = event.payload;
        queryClient.setQueryData<{ items: TaskLogEntry[] }>(
          queryKeys.taskRunLogs(runId),
          (prev) => {
            const entry: TaskLogEntry = { id, runId, level, message, createdAt };
            if (!prev) return { items: [entry] };
            if (prev.items.some((item) => item.id === id)) return prev;
            return { items: [...prev.items, entry] };
          }
        );
        void queryClient.invalidateQueries({
          queryKey: queryKeys.gamePushStatus(roleId),
        });
        return;
      }

      if (event.type === "notification.created") {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.notifications,
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.announcements,
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.changelogs,
        });
      }
    });

    return () => {
      unsubStatus();
      unsubEvents();
    };
  }, [user, queryClient, setActiveRole]);

  // Redirect non-admin users to /maintenance while global maintenance is active
  const maintenance = maintenanceQuery.data;
  useEffect(() => {
    if (
      maintenance?.enabled &&
      user &&
      user.role !== "admin" &&
      location.pathname !== "/maintenance"
    ) {
      navigate("/maintenance", { replace: true });
    }
  }, [maintenance?.enabled, user, location.pathname, navigate]);

  const protocolReady = protocolStatusQuery.data?.status === "ready";
  const wsMeta = WS_STATUS_META[wsStatus];

  const renderSidebarBody = (compact: boolean) => (
    <div className="flex h-full flex-col">
      <div
        className={cn(
          "flex h-14 shrink-0 items-center px-3.5",
          compact ? "justify-center" : "justify-between"
        )}
      >
        <Link
          to="/"
          className="flex items-center gap-2.5 text-[15px] font-semibold tracking-[-0.015em] text-[var(--ink-primary)] no-underline"
        >
          <BrandMark size="sm" />
          {!compact && <span>XYZW</span>}
        </Link>
        {!compact && (
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleSidebar}
            className="hidden lg:inline-flex"
            aria-label="收起侧边栏"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
        )}
      </div>

      <nav
        className="flex-1 space-y-5 overflow-y-auto overscroll-contain px-2.5 py-2"
        aria-label="主导航"
      >
        {NAV_GROUPS.map((group) => (
          <div key={group.title}>
            {!compact && (
              <div className="mb-1.5 px-3 text-[11px] font-semibold text-[var(--ink-muted)]">
                {group.title}
              </div>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        "flex min-h-11 items-center gap-2.5 rounded-[10px] px-3 text-[14px] transition-[background-color,color,transform] duration-150 active:scale-[0.98] no-underline lg:min-h-9 lg:text-[13.5px]",
                        compact && "justify-center px-0",
                        isActive
                          ? "bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary)]"
                          : "font-medium text-[var(--ink-secondary)] hover:bg-[var(--surface-fill)] hover:text-[var(--ink-primary)]"
                      )
                    }
                    title={compact ? item.label : undefined}
                  >
                    <Icon className="h-[17px] w-[17px] shrink-0" />
                    {!compact && <span className="truncate">{item.label}</span>}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Non-critical status footer only (sidebars.md › Desktop: avoid critical actions at bottom) */}
      <div className="p-3 pb-safe">
        {compact ? (
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleSidebar}
            className="mx-auto flex"
            aria-label="展开侧边栏"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        ) : (
          <div className="space-y-1.5 rounded-[11px] bg-[var(--surface-fill)] px-3 py-2 text-[12px]">
            <div className="flex items-center justify-between">
              <span className="text-[var(--ink-secondary)]">协议适配</span>
              <Badge tone={protocolReady ? "ok" : "neutral"}>
                {protocolStatusQuery.isPending
                  ? "检测中"
                  : protocolReady
                    ? "配置就绪"
                    : "未配置"}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1 text-[var(--ink-secondary)]">
                <Radio className="h-3 w-3" />
                实时通道
              </span>
              <Badge tone={wsMeta.tone}>{wsMeta.label}</Badge>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-dvh bg-[var(--surface-canvas)] text-[var(--ink-primary)]">
      {/* Desktop Floating Liquid Glass Sidebar */}
      <aside
        className={cn(
          "hidden shrink-0 p-3 pr-0 transition-[width] duration-200 ease-out lg:block",
          sidebarCollapsed ? "w-[84px]" : "w-[252px]"
        )}
      >
        <div className="liquid-glass sticky top-3 h-[calc(100dvh-1.5rem)] overflow-hidden rounded-[20px]">
          {renderSidebarBody(sidebarCollapsed)}
        </div>
      </aside>

      {/* Mobile Full Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/35 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="liquid-glass pt-safe relative z-10 m-2 flex h-[calc(100dvh-1rem)] w-[280px] max-w-[82vw] flex-col overflow-hidden rounded-[24px]">
            <div className="absolute right-3 top-3 pt-safe">
              <Button
                variant="secondary"
                size="icon"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="关闭导航抽屉"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            {renderSidebarBody(false)}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Liquid Glass Top Navigation Toolbar */}
        <header className="liquid-glass-bar pt-safe sticky top-0 z-30">
          <div className="flex h-14 items-center justify-between gap-2 px-3 sm:px-5 lg:px-7">
            <div className="flex min-w-0 items-center gap-2.5">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setMobileMenuOpen(true)}
                className="min-h-11 min-w-11 lg:hidden"
                aria-label="打开完整目录"
              >
                <Menu className="h-5 w-5" />
              </Button>
              <Link
                to="/workspace/tokens"
                className="flex shrink-0 items-center lg:hidden"
                aria-label="XYZW 控制台"
              >
                <BrandMark size="sm" />
              </Link>
              <h1 className="truncate text-[17px] font-semibold tracking-[-0.015em] text-[var(--ink-primary)]">
                {pageTitle}
              </h1>
            </div>

            <div className="flex items-center gap-2">
              {user && (
                <Link
                  to="/workspace/account"
                  className="hidden items-center gap-1.5 rounded-full bg-[var(--surface-fill)] px-3 py-1.5 text-[12px] no-underline transition-colors hover:bg-[var(--surface-fill-hover)] md:flex"
                >
                  <span className="font-medium text-[var(--ink-primary)]">
                    {user.username}
                  </span>
                  <span className="text-[var(--ink-muted)]">{user.role}</span>
                </Link>
              )}

              <Button
                variant="ghost"
                size="sm"
                disabled={logoutMutation.isPending}
                aria-label="退出登录"
                onClick={() => {
                  logoutMutation.mutate(undefined, {
                    onSettled: () => navigate("/login"),
                  });
                }}
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">退出</span>
              </Button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 pb-28 sm:px-6 lg:px-8 lg:pb-10">
          {maintenance?.enabled && user?.role === "admin" && (
            <div className="mb-4">
              <Alert tone="warn" title={`全局维护模式已开启 · ${maintenance.title}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{maintenance.message}（普通业务接口当前返回 503，仅管理员后台可用）</span>
                  {location.pathname !== "/workspace/admin" && (
                    <Button variant="secondary" size="sm" asChild>
                      <Link to="/workspace/admin" className="no-underline">
                        <Wrench className="h-3.5 w-3.5" />
                        前往关闭维护
                      </Link>
                    </Button>
                  )}
                </div>
              </Alert>
            </div>
          )}
          <Outlet />
        </main>

        {/* Mobile Floating Liquid Glass Capsule Tab Bar (tab-bars.md › Phone iOS) */}
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] lg:hidden">
          <nav
            aria-label="移动端快捷导航"
            className="liquid-glass pointer-events-auto mx-auto grid max-w-[380px] grid-cols-4 rounded-full p-1.5"
          >
            {MOBILE_BOTTOM_TABS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    cn(
                      "flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-full text-[11px] font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.95] no-underline",
                      isActive
                        ? "bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary)]"
                        : "text-[var(--ink-secondary)]"
                    )
                  }
                >
                  <Icon className="h-[19px] w-[19px]" />
                  <span>{item.shortLabel}</span>
                </NavLink>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Persistent in-workbench H5 embedded game viewport & minimized pill */}
      <H5GameHost />
    </div>
  );
}

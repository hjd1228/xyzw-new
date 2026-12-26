import {
  Clock,
  Database,
  FileText,
  Gamepad2,
  KeyRound,
  Megaphone,
  Shield,
  Ticket,
  UserCog,
  Users,
} from "lucide-react";

export interface TopNavItem {
  id: string;
  to: string;
  label: string;
  shortLabel: string;
  icon: typeof KeyRound;
  match: (pathname: string, searchParams: URLSearchParams) => boolean;
}

export interface MobileMoreItem {
  to: string;
  label: string;
  icon: typeof KeyRound;
}

export function buildTopNavItems(isAdmin: boolean): TopNavItem[] {
  const items: TopNavItem[] = [];
  if (isAdmin) {
    items.push({
      id: "admin-users",
      to: "/workspace/admin?tab=users",
      label: "用户管理",
      shortLabel: "用户",
      icon: Users,
      match: (p, sp) =>
        p === "/workspace/admin" && (!sp.get("tab") || sp.get("tab") === "users"),
    });
  }
  items.push({
    id: "roles",
    to: "/workspace/tokens",
    label: "角色管理",
    shortLabel: "角色管理",
    icon: KeyRound,
    match: (p) =>
      p === "/workspace/tokens" || p.startsWith("/workspace/settings/"),
  });
  if (isAdmin) {
    items.push(
      {
        id: "admin-ops",
        to: "/workspace/admin?tab=ops",
        label: "公告模块",
        shortLabel: "公告",
        icon: Megaphone,
        match: (p, sp) =>
          p === "/workspace/admin" && sp.get("tab") === "ops",
      },
      {
        id: "admin-codes",
        to: "/workspace/admin?tab=codes",
        label: "卡密系统",
        shortLabel: "卡密",
        icon: Ticket,
        match: (p, sp) =>
          p === "/workspace/admin" && sp.get("tab") === "codes",
      },
      {
        id: "admin-schedules",
        to: "/workspace/admin?tab=schedules",
        label: "任务调度",
        shortLabel: "调度",
        icon: Clock,
        match: (p, sp) =>
          p === "/workspace/admin" && sp.get("tab") === "schedules",
      },
      {
        id: "admin-assets",
        to: "/workspace/admin?tab=assets",
        label: "共享资源",
        shortLabel: "资源",
        icon: Database,
        match: (p, sp) =>
          p === "/workspace/admin" && sp.get("tab") === "assets",
      },
      {
        id: "admin-logs",
        to: "/workspace/admin?tab=logs",
        label: "操作日志",
        shortLabel: "日志",
        icon: FileText,
        match: (p, sp) =>
          p === "/workspace/admin" && sp.get("tab") === "logs",
      },
    );
  }
  items.push({
    id: "game",
    to: "/workspace/game",
    label: "游戏助手",
    shortLabel: "游戏助手",
    icon: Gamepad2,
    match: (p) =>
      p === "/workspace/game" || p.startsWith("/workspace/game/"),
  });
  return items;
}

export function buildMobileMoreItems(isAdmin: boolean): MobileMoreItem[] {
  const items: MobileMoreItem[] = [
    {
      to: "/workspace/account",
      label: "个人中心",
      icon: UserCog,
    },
  ];
  if (isAdmin) {
    items.push(
      {
        to: "/workspace/admin?tab=assets",
        label: "共享资源",
        icon: Database,
      },
      {
        to: "/workspace/admin?tab=ops",
        label: "公告模块",
        icon: Megaphone,
      },
      {
        to: "/workspace/admin?tab=codes",
        label: "卡密系统",
        icon: Ticket,
      },
      {
        to: "/workspace/admin?tab=logs",
        label: "操作日志",
        icon: FileText,
      },
      {
        to: "/workspace/admin?tab=system",
        label: "系统状态",
        icon: Shield,
      },
    );
  }
  return items;
}

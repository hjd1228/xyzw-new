import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, Navigate } from "react-router";
import { PublicLayout } from "@/layouts/PublicLayout";
import { AuthLayout } from "@/layouts/AuthLayout";
import { WorkspaceLayout } from "@/layouts/WorkspaceLayout";
import {
  GuestOnly,
  RequireAuth,
} from "@/features/auth/components/RouteGuards";

const HomePage = lazy(() =>
  import("@/features/public/pages/HomePage").then((m) => ({
    default: m.HomePage,
  }))
);
const PricingPage = lazy(() =>
  import("@/features/public/pages/PricingPage").then((m) => ({
    default: m.PricingPage,
  }))
);
const ChangelogPage = lazy(() =>
  import("@/features/public/pages/ChangelogPage").then((m) => ({
    default: m.ChangelogPage,
  }))
);
const ReferralLandingPage = lazy(() =>
  import("@/features/public/pages/ReferralLandingPage").then((m) => ({
    default: m.ReferralLandingPage,
  }))
);
const WechatContactPage = lazy(() =>
  import("@/features/public/pages/WechatContactPage").then((m) => ({
    default: m.WechatContactPage,
  }))
);
const LoginPage = lazy(() =>
  import("@/features/auth/pages/LoginPage").then((m) => ({
    default: m.LoginPage,
  }))
);
const RegisterPage = lazy(() =>
  import("@/features/auth/pages/RegisterPage").then((m) => ({
    default: m.RegisterPage,
  }))
);
const ForgotPasswordPage = lazy(() =>
  import("@/features/auth/pages/ForgotPasswordPage").then((m) => ({
    default: m.ForgotPasswordPage,
  }))
);
const MfaResetPage = lazy(() =>
  import("@/features/auth/pages/MfaResetPage").then((m) => ({
    default: m.MfaResetPage,
  }))
);
const MaintenancePage = lazy(() =>
  import("@/features/auth/pages/MaintenancePage").then((m) => ({
    default: m.MaintenancePage,
  }))
);
const TokensPage = lazy(() =>
  import("@/features/tokens/pages/TokensPage").then((m) => ({
    default: m.TokensPage,
  }))
);
const GamePlayerPage = lazy(() =>
  import("@/features/game/pages/GamePlayerPage").then((m) => ({
    default: m.GamePlayerPage,
  }))
);
const GameHubPage = lazy(() =>
  import("@/features/game/pages/GameHubPage").then((m) => ({
    default: m.GameHubPage,
  }))
);
const RoleSettingsPage = lazy(() =>
  import("@/features/role-settings/pages/RoleSettingsPage").then((m) => ({
    default: m.RoleSettingsPage,
  }))
);
const TaskControlPage = lazy(() =>
  import("@/features/task-control/pages/TaskControlPage").then((m) => ({
    default: m.TaskControlPage,
  }))
);
const AccountPage = lazy(() =>
  import("@/features/account/pages/AccountPage").then((m) => ({
    default: m.AccountPage,
  }))
);
const AdminOverviewPage = lazy(() =>
  import("@/features/admin/pages/AdminOverviewPage").then((m) => ({
    default: m.AdminOverviewPage,
  }))
);

function withSuspense(node: ReactNode) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[240px] items-center justify-center text-xs text-[var(--ink-muted)]">
          正在加载页面...
        </div>
      }
    >
      {node}
    </Suspense>
  );
}

export const router = createBrowserRouter([
  {
    element: <PublicLayout />,
    children: [
      { path: "/", element: withSuspense(<HomePage />) },
      { path: "/pricing", element: withSuspense(<PricingPage />) },
      { path: "/changelog", element: withSuspense(<ChangelogPage />) },
      { path: "/r/:code", element: withSuspense(<ReferralLandingPage />) },
      { path: "/wx/:slug", element: withSuspense(<WechatContactPage />) },
    ],
  },
  {
    element: <AuthLayout />,
    children: [
      {
        element: <GuestOnly />,
        children: [
          { path: "/login", element: withSuspense(<LoginPage />) },
          { path: "/register", element: withSuspense(<RegisterPage />) },
        ],
      },
      { path: "/forgot-password", element: withSuspense(<ForgotPasswordPage />) },
      { path: "/mfa-reset", element: withSuspense(<MfaResetPage />) },
      { path: "/maintenance", element: withSuspense(<MaintenancePage />) },
    ],
  },
  {
    path: "/workspace",
    element: <RequireAuth />,
    children: [
      {
        element: <WorkspaceLayout />,
        children: [
          { index: true, element: <Navigate to="/workspace/tokens" replace /> },
          { path: "tokens", element: withSuspense(<TokensPage />) },
          { path: "game", element: withSuspense(<GameHubPage />) },
          { path: "game/:roleId", element: withSuspense(<GamePlayerPage />) },
          { path: "settings/:roleId", element: withSuspense(<RoleSettingsPage />) },
          { path: "task-control", element: withSuspense(<TaskControlPage />) },
          { path: "account", element: withSuspense(<AccountPage />) },
          { path: "admin", element: withSuspense(<AdminOverviewPage />) },
        ],
      },
    ],
  },
  {
    path: "*",
    element: <Navigate to="/" replace />,
  },
]);

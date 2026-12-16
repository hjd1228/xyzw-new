import { Navigate, Outlet, useLocation } from "react-router";
import { useCurrentUserQuery } from "@/features/auth/api";
import { useAuthStore } from "@/stores/auth.store";

export function RequireAuth() {
  const location = useLocation();
  const storeUser = useAuthStore((state) => state.user);
  const meQuery = useCurrentUserQuery();

  const user = storeUser ?? meQuery.data ?? null;

  if (meQuery.isPending && !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--surface-canvas)] text-xs text-[var(--ink-secondary)]">
        正在核验登录会话...
      </div>
    );
  }

  if (!user) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }

  return <Outlet />;
}

export function GuestOnly() {
  const storeUser = useAuthStore((state) => state.user);
  const meQuery = useCurrentUserQuery();
  const user = storeUser ?? meQuery.data ?? null;

  if (user) {
    return <Navigate to="/workspace/tokens" replace />;
  }

  return <Outlet />;
}

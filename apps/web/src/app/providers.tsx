import { useEffect, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  refreshSessionSingleFlight,
  registerSessionHooks,
} from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import { realtimeWsClient } from "@/lib/ws-client";
import { useAuthStore } from "@/stores/auth.store";
import { useThemeStore } from "@/stores/theme.store";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export function AppProviders({ children }: { children: ReactNode }) {
  const hydrateTheme = useThemeStore((state) => state.hydrate);
  const setUser = useAuthStore((state) => state.setUser);
  const clearSession = useAuthStore((state) => state.clearSession);

  useEffect(() => {
    hydrateTheme();
  }, [hydrateTheme]);

  useEffect(() => {
    registerSessionHooks({
      onUserRefreshed: (user) => {
        setUser(user);
        queryClient.setQueryData(queryKeys.authMe, user);
      },
      onSessionExpired: () => {
        realtimeWsClient.disconnect();
        clearSession();
        queryClient.setQueryData(queryKeys.authMe, null);
      },
      onMaintenanceMode: () => {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.maintenance,
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.systemHealth,
        });
      },
    });

    realtimeWsClient.setReconnectAuthHandler(async () => {
      const refreshed = await refreshSessionSingleFlight();
      return Boolean(refreshed);
    });

    return () => {
      realtimeWsClient.setReconnectAuthHandler(null);
    };
  }, [setUser, clearSession]);

  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

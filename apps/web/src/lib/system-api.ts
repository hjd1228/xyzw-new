import { useQuery } from "@tanstack/react-query";
import {
  SystemSchedulesSchema,
  type ChangelogEntry,
  type MaintenanceConfig,
  type SystemHealth,
} from "@xyzw/contracts";
import { apiFetch } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";

export interface ProtocolStatus {
  status: "unconfigured" | "ready";
  adapterName: string;
}

export function useSystemHealthQuery() {
  return useQuery({
    queryKey: queryKeys.systemHealth,
    queryFn: () => apiFetch<SystemHealth>("/api/v1/system/health"),
    staleTime: 30_000,
    retry: false,
  });
}

export function useMaintenanceQuery() {
  return useQuery({
    queryKey: queryKeys.maintenance,
    queryFn: () => apiFetch<MaintenanceConfig>("/api/v1/system/maintenance"),
    staleTime: 15_000,
    retry: false,
  });
}

export function useProtocolStatusQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.protocolStatus,
    queryFn: () => apiFetch<ProtocolStatus>("/api/v1/game/protocol/status"),
    enabled,
    staleTime: 60_000,
    retry: false,
  });
}

export function useAnnouncementsQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.announcements,
    queryFn: () =>
      apiFetch<{ items: ChangelogEntry[] }>("/api/v1/system/announcements"),
    enabled,
    staleTime: 60_000,
    retry: false,
  });
}

export function useChangelogsQuery() {
  return useQuery({
    queryKey: queryKeys.changelogs,
    queryFn: () =>
      apiFetch<{ items: ChangelogEntry[] }>("/api/v1/system/changelogs"),
    staleTime: 60_000,
    retry: false,
  });
}

export function useSystemTaskSchedulesQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.systemTaskSchedules,
    queryFn: async () => {
      const raw = await apiFetch<unknown>("/api/v1/system/task-schedules", {
        cache: "no-store",
      });
      return SystemSchedulesSchema.parse(raw);
    },
    enabled,
    staleTime: 60_000,
    retry: false,
  });
}

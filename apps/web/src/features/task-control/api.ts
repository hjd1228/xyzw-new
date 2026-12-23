import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DailyStatusQuerySchema,
  DailyStatusRefreshRequestSchema,
  DailyStatusSchema,
  OperationLogsQuerySchema,
  OperationLogsSchema,
  TaskLogListSchema,
  TaskLogsQuerySchema,
  TaskRunListSchema,
  TaskRunsQuerySchema,
  type CreateTaskTemplate,
  type OperationLogs,
  type OperationLogsQuery,
  type RoleTaskTemplate,
  type TaskLogEntry,
  type TaskRunSummary,
  type TaskScheduleConfig,
  type TriggerTaskRunRequest,
  type UpdateTaskScheduleRequest,
  type UpdateTaskTemplate,
} from "@xyzw/contracts";
import type { z } from "zod";
import { apiFetch } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import { buildDailyStatusQuery, validateDailyStatusResponse } from "./dailyStatus";
import { getTodayShanghaiDate } from "@/features/game/reportCanvasExport";

export type DailyStatusQuery = z.infer<typeof DailyStatusQuerySchema>;
export type DailyStatusResponse = z.infer<typeof DailyStatusSchema>;
export type DailyStatusItem = DailyStatusResponse["items"][number];
export type TaskRunsQuery = z.infer<typeof TaskRunsQuerySchema>;
export type TaskRunListResponse = z.infer<typeof TaskRunListSchema>;
export type TaskLogsQuery = z.infer<typeof TaskLogsQuerySchema>;
export type TaskLogListResponse = z.infer<typeof TaskLogListSchema>;
export type { OperationLogs, OperationLogsQuery };

export function useTaskConfigsQuery() {
  return useQuery({
    queryKey: queryKeys.taskConfigs,
    queryFn: () =>
      apiFetch<{ items: TaskScheduleConfig[] }>("/api/v1/tasks/configs"),
    retry: false,
  });
}

export function useUpdateTaskConfigMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      roleId,
      payload,
    }: {
      roleId: string;
      payload: UpdateTaskScheduleRequest;
    }) =>
      apiFetch<TaskScheduleConfig>(
        `/api/v1/tasks/configs/${encodeURIComponent(roleId)}`,
        {
          method: "PUT",
          body: JSON.stringify(payload),
        }
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.taskConfigs });
      void queryClient.invalidateQueries({ queryKey: queryKeys.roles });
    },
  });
}

export function useTriggerTaskRunMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      roleId,
      payload,
    }: {
      roleId: string;
      payload?: TriggerTaskRunRequest;
    }) =>
      apiFetch<TaskRunSummary>(
        `/api/v1/tasks/${encodeURIComponent(roleId)}/run`,
        {
          method: "POST",
          body: JSON.stringify(payload ?? {}),
        }
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks", "runs"] });
    },
  });
}

export function useStopTaskRunMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (roleId: string) =>
      apiFetch<{ stopped: boolean }>(
        `/api/v1/tasks/${encodeURIComponent(roleId)}/stop`,
        {
          method: "POST",
        }
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks", "runs"] });
    },
  });
}

export async function fetchTaskRunsPageRaw(
  query?: TaskRunsQuery,
  signal?: AbortSignal
): Promise<unknown> {
  const parsedQuery = TaskRunsQuerySchema.parse(query ?? {});
  const qs = new URLSearchParams();
  if (parsedQuery.roleId) qs.set("roleId", parsedQuery.roleId);
  if (parsedQuery.date) qs.set("date", parsedQuery.date);
  if (parsedQuery.status) qs.set("status", parsedQuery.status);
  if (parsedQuery.page) qs.set("page", parsedQuery.page);
  if (parsedQuery.pageSize) qs.set("pageSize", parsedQuery.pageSize);
  const suffix = qs.size > 0 ? `?${qs.toString()}` : "";
  return apiFetch<unknown>(`/api/v1/tasks/runs${suffix}`, {
    signal,
    cache: "no-store",
  });
}

export async function fetchTaskRunsPage(
  query?: TaskRunsQuery,
  signal?: AbortSignal
): Promise<TaskRunListResponse> {
  return TaskRunListSchema.parse(await fetchTaskRunsPageRaw(query, signal));
}

export async function fetchTaskRunLogsPageRaw(
  runId: string,
  query?: TaskLogsQuery,
  signal?: AbortSignal
): Promise<unknown> {
  const parsedQuery = TaskLogsQuerySchema.parse(query ?? {});
  const qs = new URLSearchParams();
  if (parsedQuery.roleId) qs.set("roleId", parsedQuery.roleId);
  if (parsedQuery.date) qs.set("date", parsedQuery.date);
  if (parsedQuery.page) qs.set("page", parsedQuery.page);
  if (parsedQuery.pageSize) qs.set("pageSize", parsedQuery.pageSize);
  const suffix = qs.size > 0 ? `?${qs.toString()}` : "";
  return apiFetch<unknown>(
    `/api/v1/tasks/runs/${encodeURIComponent(runId)}/logs${suffix}`,
    {
      signal,
      cache: "no-store",
    }
  );
}

export async function fetchTaskRunLogsPage(
  runId: string,
  query?: TaskLogsQuery,
  signal?: AbortSignal
): Promise<TaskLogListResponse> {
  return TaskLogListSchema.parse(
    await fetchTaskRunLogsPageRaw(runId, query, signal)
  );
}

export async function fetchOperationLogsPageRaw(
  roleId: string,
  query?: OperationLogsQuery,
  signal?: AbortSignal
): Promise<unknown> {
  const parsedQuery = OperationLogsQuerySchema.parse(query ?? {});
  const qs = new URLSearchParams();
  if (parsedQuery.date) qs.set("date", parsedQuery.date);
  if (parsedQuery.runId) qs.set("runId", parsedQuery.runId);
  if (parsedQuery.batchId) qs.set("batchId", parsedQuery.batchId);
  if (parsedQuery.page) qs.set("page", parsedQuery.page);
  if (parsedQuery.pageSize) qs.set("pageSize", parsedQuery.pageSize);
  if (parsedQuery.anchor) qs.set("anchor", parsedQuery.anchor);
  const suffix = qs.size > 0 ? `?${qs.toString()}` : "";
  return apiFetch<unknown>(
    `/api/v1/tasks/roles/${encodeURIComponent(roleId)}/operation-logs${suffix}`,
    {
      signal,
      cache: "no-store",
    }
  );
}

export async function fetchOperationLogsPage(
  roleId: string,
  query?: OperationLogsQuery,
  signal?: AbortSignal
): Promise<OperationLogs> {
  return OperationLogsSchema.parse(
    await fetchOperationLogsPageRaw(roleId, query, signal)
  );
}

export function useTaskRunsQuery(roleId?: string) {
  return useQuery({
    queryKey: queryKeys.taskRuns(roleId),
    queryFn: ({ signal }) =>
      fetchTaskRunsPage(roleId ? { roleId } : undefined, signal),
    retry: false,
  });
}

export function useTaskRunLogsQuery(runId: string | null) {
  return useQuery({
    queryKey: queryKeys.taskRunLogs(runId ?? ""),
    queryFn: ({ signal }) =>
      fetchTaskRunLogsPage(runId!, undefined, signal),
    enabled: Boolean(runId),
    retry: false,
  });
}

export function useTaskTemplatesQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.taskTemplates,
    queryFn: () =>
      apiFetch<{ items: RoleTaskTemplate[] }>("/api/v1/tasks/templates"),
    enabled,
    retry: false,
  });
}

export function useCreateTaskTemplateMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateTaskTemplate) =>
      apiFetch<RoleTaskTemplate>("/api/v1/tasks/templates", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.taskTemplates });
    },
  });
}

export function useUpdateTaskTemplateMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdateTaskTemplate }) =>
      apiFetch<RoleTaskTemplate>(
        `/api/v1/tasks/templates/${encodeURIComponent(id)}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        }
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.taskTemplates });
    },
  });
}

export function useDeleteTaskTemplateMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ deleted: true }>(
        `/api/v1/tasks/templates/${encodeURIComponent(id)}`,
        {
          method: "DELETE",
        }
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.taskTemplates });
    },
  });
}

export async function fetchRoleDailyStatusRaw(
  roleId: string,
  query: DailyStatusQuery,
  signal?: AbortSignal
): Promise<unknown> {
  const parsed = DailyStatusQuerySchema.parse(query);
  const path = `/api/v1/tasks/roles/${encodeURIComponent(roleId)}/daily-status`;
  if (parsed.refresh === "true") {
    const payload = DailyStatusRefreshRequestSchema.parse({
      date: parsed.date,
      verifyRewards: parsed.verifyRewards === "true",
    });
    return apiFetch<unknown>(`${path}/refresh`, {
      method: "POST",
      body: JSON.stringify(payload),
      signal,
      cache: "no-store",
    });
  }
  const qs = new URLSearchParams();
  if (parsed.date) qs.set("date", parsed.date);
  const suffix = qs.size > 0 ? `?${qs.toString()}` : "";
  return apiFetch<unknown>(`${path}${suffix}`, { signal, cache: "no-store" });
}

export async function fetchRoleDailyStatus(
  roleId: string,
  options?: {
    date?: string;
    refresh?: boolean;
    verifyRewards?: boolean;
    signal?: AbortSignal;
  }
): Promise<DailyStatusResponse> {
  const requestToday = getTodayShanghaiDate();
  const expectedDate = options?.refresh
    ? requestToday
    : options?.date?.trim() || requestToday;
  const query = buildDailyStatusQuery({
    date: options?.date,
    refresh: options?.refresh,
    verifyRewards: options?.verifyRewards,
    todayShanghai: requestToday,
  });
  const raw = await fetchRoleDailyStatusRaw(roleId, query, options?.signal);
  const validated = validateDailyStatusResponse(raw, {
    roleId,
    date: expectedDate,
  });
  if (!validated.ok) {
    throw new Error(validated.error);
  }
  return validated.data;
}

export function useRoleDailyStatusQuery(
  roleId: string | null,
  date?: string,
  enabled = true
) {
  return useQuery({
    queryKey: queryKeys.roleDailyStatus(roleId ?? "", date),
    queryFn: ({ signal }) =>
      fetchRoleDailyStatus(roleId!, { date, refresh: false, signal }),
    enabled: Boolean(roleId) && enabled,
    retry: false,
  });
}

export function useRefreshRoleDailyStatusMutation(roleId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (options?: { date?: string; verifyRewards?: boolean }) =>
      fetchRoleDailyStatus(roleId, {
        date: options?.date,
        refresh: true,
        verifyRewards: options?.verifyRewards ?? true,
      }),
    onSuccess: (data, options) => {
      queryClient.setQueryData(
        queryKeys.roleDailyStatus(roleId, options?.date),
        data
      );
      queryClient.setQueryData(
        queryKeys.roleDailyStatus(roleId, data.date),
        data
      );
      if (!options?.date) {
        queryClient.setQueryData(queryKeys.roleDailyStatus(roleId), data);
      }
    },
  });
}

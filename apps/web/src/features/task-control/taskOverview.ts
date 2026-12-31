import { useQuery } from "@tanstack/react-query";
import { TaskOverviewInspectionSchema, TaskOverviewSchema, type TaskOverview, type TaskOverviewInspection } from "@xyzw/contracts";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";

export function parseRoleTaskOverview(raw: unknown, roleId: string, date: string): TaskOverview {
  const parsed = TaskOverviewSchema.safeParse(raw);
  if (!parsed.success || parsed.data.roleId !== roleId || parsed.data.date !== date)
    throw new Error("任务总览响应无效或与当前角色、日期不匹配，未展示。");
  return parsed.data;
}

export function useRoleTaskOverview(roleId: string, date: string, today: string) {
  return useQuery({
    queryKey: queryKeys.roleTaskOverview(roleId, date),
    enabled: !!roleId && date <= today,
    queryFn: async ({ signal }) => {
      const query = new URLSearchParams({ date });
      const raw = await apiFetch<unknown>(
        "/api/v1/tasks/roles/" + encodeURIComponent(roleId) + "/overview?" + query.toString(),
        { signal, cache: "no-store" },
      );
      return parseRoleTaskOverview(raw, roleId, date);
    },
    retry: false,
    refetchInterval: date === today ? 60000 : false,
  });
}

export function parseRoleTaskOverviewInspection(raw: unknown, roleId: string, date: string): TaskOverviewInspection {
  const parsed = TaskOverviewInspectionSchema.safeParse(raw);
  if (!parsed.success || parsed.data.roleId !== roleId || parsed.data.date !== date)
    throw new Error("进度查询响应无效或与当前角色、日期不匹配，未展示。");
  return parsed.data;
}

export async function inspectRoleTaskOverview(roleId: string, date: string, signal: AbortSignal) {
  const raw = await apiFetch<unknown>(
    "/api/v1/tasks/roles/" + encodeURIComponent(roleId) + "/overview/inspect",
    { method: "POST", body: JSON.stringify({ date }), signal, cache: "no-store" },
  );
  return parseRoleTaskOverviewInspection(raw, roleId, date);
}

export function formatTaskOverviewInspectionError(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.status === 409) return error.message === "当前状态不允许此操作"
      ? "角色可能正在运行任务或已暂停，请在空闲后重新查询。"
      : error.message;
    if (error.status === 429) return "查询过于频繁，请稍后重试。";
    if (error.status === 502) return "无法从游戏服读取进度：" + error.message;
  }
  return error instanceof Error ? error.message : "查询失败，请稍后重试。";
}

import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  SettingsConflictSchema,
  SettingsPreviewSchema,
  type RoleSettingValues,
  type UpdateRoleSettingsRequest,
} from "@xyzw/contracts";
import type { z } from "zod";
import { apiFetch, ApiClientError } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";

export type SettingsConflictItem = z.infer<typeof SettingsConflictSchema>;
export type SettingsPreviewResponse = z.infer<typeof SettingsPreviewSchema>;

export function parseSettingsConflicts(error: unknown): SettingsConflictItem[] {
  if (
    !(error instanceof ApiClientError) ||
    error.status !== 409 ||
    !Array.isArray(error.details)
  ) {
    return [];
  }
  const parsed: SettingsConflictItem[] = [];
  for (const item of error.details) {
    const res = SettingsConflictSchema.safeParse(item);
    if (res.success) {
      parsed.push(res.data);
    }
  }
  return parsed;
}

export interface RoleSettingsResponse {
  values: RoleSettingValues;
  pausedUntil: string | null;
  reconnectAfter: string | null;
  groupLabel: string | null;
  updatedAt: string;
}

export interface BatchRoleSettingsItem extends RoleSettingsResponse {
  roleId: string;
}

export function useRoleSettingsQuery(roleId: string | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.roleSettings(roleId ?? ""),
    queryFn: ({ signal }) =>
      apiFetch<RoleSettingsResponse>(
        `/api/v1/roles/${encodeURIComponent(roleId!)}/settings`,
        { signal }
      ),
    enabled: Boolean(roleId) && enabled,
    retry: false,
  });
}

export function useRolesSettingsQueries(roleIds: string[]) {
  return useQueries({
    queries: roleIds.map((roleId) => ({
      queryKey: queryKeys.roleSettings(roleId),
      queryFn: ({ signal }) =>
        apiFetch<RoleSettingsResponse>(
          `/api/v1/roles/${encodeURIComponent(roleId)}/settings`,
          { signal }
        ),
      staleTime: 30_000,
      retry: false,
    })),
  });
}

export type VersionedUpdateRoleSettingsRequest = Omit<
  UpdateRoleSettingsRequest,
  "expectedUpdatedAt"
> & {
  expectedUpdatedAt: string;
};

export function useUpdateRoleSettingsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      roleId,
      payload,
    }: {
      roleId: string;
      payload: VersionedUpdateRoleSettingsRequest;
    }) =>
      apiFetch<RoleSettingsResponse>(
        `/api/v1/roles/${encodeURIComponent(roleId)}/settings`,
        {
          method: "PUT",
          body: JSON.stringify(payload),
        }
      ),
    onSuccess: (data, variables) => {
      queryClient.setQueryData(queryKeys.roleSettings(variables.roleId), data);
    },
  });
}

export interface BatchRoleSettingsPayload
  extends Omit<UpdateRoleSettingsRequest, "expectedUpdatedAt"> {
  expectedUpdatedAt: Record<string, string>;
}

export function useBatchUpdateRoleSettingsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      roleIds,
      payload,
    }: {
      roleIds: string[];
      payload: BatchRoleSettingsPayload;
    }) =>
      apiFetch<{ items: BatchRoleSettingsItem[] }>(
        "/api/v1/roles/settings/batch",
        {
          method: "PUT",
          body: JSON.stringify({ roleIds, ...payload }),
        }
      ),
    onSuccess: (data) => {
      for (const item of data.items) {
        const { roleId, ...record } = item;
        queryClient.setQueryData(queryKeys.roleSettings(roleId), record);
      }
    },
  });
}

export async function fetchBatchSettingsPreview(
  roleIds: string[],
  patch: Partial<RoleSettingValues>,
  signal?: AbortSignal
): Promise<SettingsPreviewResponse> {
  return SettingsPreviewSchema.parse(
    await apiFetch<unknown>("/api/v1/roles/settings/batch/preview", {
      method: "POST",
      body: JSON.stringify({ roleIds, patch }),
      signal,
    })
  );
}

export function useBatchSettingsPreviewMutation() {
  return useMutation({
    mutationFn: ({
      roleIds,
      patch,
    }: {
      roleIds: string[];
      patch: Partial<RoleSettingValues>;
    }): Promise<SettingsPreviewResponse> =>
      fetchBatchSettingsPreview(roleIds, patch),
  });
}

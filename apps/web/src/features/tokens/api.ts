import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BinImportPreviewSchema,
  BinListSchema,
  RoleOrderSchema,
  RoleTrashSchema,
  type BatchImportRolesRequest,
  type BatchImportRolesResponse,
  type BinFileSummary,
  type CreateRoleRequest,
  type RoleSummary,
  type UpdateBinRole,
  type UpdateRoleRequest,
} from "@xyzw/contracts";
import type { z } from "zod";
import { apiFetch } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import { removeCachedRoleResources } from "@/features/tokens/roleResourceCache";

export type RoleOrderResponse = z.infer<typeof RoleOrderSchema>;
export type RoleTrashItem = z.infer<typeof RoleTrashSchema>["items"][number];
export type BinImportPreviewResponse = z.infer<typeof BinImportPreviewSchema>;

export function useRolesQuery() {
  return useQuery({
    queryKey: queryKeys.roles,
    queryFn: () => apiFetch<{ items: RoleSummary[] }>("/api/v1/roles"),
    retry: false,
  });
}

export function useCreateRoleMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateRoleRequest) =>
      apiFetch<RoleSummary>("/api/v1/roles", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.roles });
      void queryClient.invalidateQueries({ queryKey: queryKeys.bins });
    },
  });
}

export function useUpdateRoleMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      roleId,
      payload,
    }: {
      roleId: string;
      payload: UpdateRoleRequest;
    }) =>
      apiFetch<RoleSummary>(`/api/v1/roles/${encodeURIComponent(roleId)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.roles });
      void queryClient.invalidateQueries({ queryKey: queryKeys.bins });
    },
  });
}

export function useDeleteRoleMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (roleId: string) =>
      apiFetch<{ deleted: boolean }>(
        `/api/v1/roles/${encodeURIComponent(roleId)}`,
        {
          method: "DELETE",
        }
      ),
    onSuccess: async (_, roleId) => {
      removeCachedRoleResources(roleId);
      await queryClient.cancelQueries({ queryKey: queryKeys.roleDetail(roleId) });
      queryClient.setQueryData<{ items: RoleSummary[] }>(queryKeys.roles, (current) =>
        current && { items: current.items.filter((role) => role.id !== roleId) }
      );
      queryClient.removeQueries({ queryKey: queryKeys.roleDetail(roleId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.roles, exact: true });
      void queryClient.invalidateQueries({ queryKey: queryKeys.roleOrder });
      void queryClient.invalidateQueries({ queryKey: queryKeys.roleTrash });
      void queryClient.invalidateQueries({ queryKey: queryKeys.taskConfigs });
      void queryClient.invalidateQueries({ queryKey: queryKeys.bins });
    },
  });
}

export function useRoleOrderQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.roleOrder,
    queryFn: async ({ signal }) =>
      RoleOrderSchema.parse(
        await apiFetch<unknown>("/api/v1/roles/order", { signal })
      ),
    enabled,
    retry: false,
  });
}

export function useSaveRoleOrderMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (roleIds: string[]) =>
      RoleOrderSchema.parse(
        await apiFetch<unknown>("/api/v1/roles/order", {
          method: "PUT",
          body: JSON.stringify({ roleIds }),
        })
      ),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.roleOrder, saved);
      void queryClient.invalidateQueries({ queryKey: queryKeys.roles, exact: true });
    },
  });
}

export function useRoleTrashQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.roleTrash,
    queryFn: async ({ signal }) =>
      RoleTrashSchema.parse(
        await apiFetch<unknown>("/api/v1/roles/trash", {
          signal,
          cache: "no-store",
        })
      ),
    enabled,
    retry: false,
  });
}

export function useRestoreRoleMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (roleId: string) =>
      apiFetch<RoleSummary>(
        `/api/v1/roles/${encodeURIComponent(roleId)}/restore`,
        {
          method: "POST",
        }
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.roles });
      void queryClient.invalidateQueries({ queryKey: queryKeys.roleOrder });
      void queryClient.invalidateQueries({ queryKey: queryKeys.roleTrash });
      void queryClient.invalidateQueries({ queryKey: queryKeys.taskConfigs });
      void queryClient.invalidateQueries({ queryKey: queryKeys.bins });
    },
  });
}

export function usePermanentDeleteRoleMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (roleId: string) =>
      apiFetch<{ deleted: boolean }>(
        `/api/v1/roles/${encodeURIComponent(roleId)}/permanent`,
        {
          method: "DELETE",
        }
      ),
    onSuccess: (_, roleId) => {
      removeCachedRoleResources(roleId);
      void queryClient.invalidateQueries({ queryKey: queryKeys.roleTrash });
      void queryClient.invalidateQueries({ queryKey: queryKeys.bins });
    },
  });
}

export function useBinImportPreviewMutation() {
  return useMutation({
    mutationFn: async (file: File): Promise<BinImportPreviewResponse> => {
      const formData = new FormData();
      formData.append("file", file);
      return BinImportPreviewSchema.parse(
        await apiFetch<unknown>("/api/v1/roles/import-bin/preview", {
          method: "POST",
          body: formData,
        })
      );
    },
  });
}

export function useConfirmBinImportMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      uploadToken: string;
      ids: string[];
      template?: string;
    }) =>
      apiFetch<BatchImportRolesResponse>("/api/v1/roles/import-bin", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.roles });
      void queryClient.invalidateQueries({ queryKey: queryKeys.roleOrder });
      void queryClient.invalidateQueries({ queryKey: queryKeys.bins });
      void queryClient.invalidateQueries({ queryKey: ["game"] });
    },
  });
}

export function useBatchImportRolesMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: BatchImportRolesRequest) =>
      apiFetch<BatchImportRolesResponse>("/api/v1/roles/import", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.roles });
      void queryClient.invalidateQueries({ queryKey: queryKeys.bins });
    },
  });
}

export function useBinFilesQuery() {
  return useQuery({
    queryKey: queryKeys.bins,
    queryFn: async ({ signal }) => BinListSchema.parse(
      await apiFetch<unknown>("/api/v1/bins", { signal, cache: "no-store" })
    ),
    staleTime: 0,
    retry: false,
  });
}

export function useUploadBinMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ file, roleId }: { file: File; roleId?: string }) => {
      const formData = new FormData();
      formData.append("file", file);
      if (roleId) {
        formData.append("roleId", roleId);
      }
      return apiFetch<BinFileSummary>("/api/v1/bins/upload", {
        method: "POST",
        body: formData,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.bins });
      void queryClient.invalidateQueries({ queryKey: ["game"] });
    },
  });
}

export function useUpdateBinRoleMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ binId, roleId, requireH5Match }: { binId: string } & UpdateBinRole) =>
      apiFetch<BinFileSummary>(`/api/v1/bins/${encodeURIComponent(binId)}`, {
        method: "PATCH",
        body: JSON.stringify({ roleId, requireH5Match }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.bins });
      void queryClient.invalidateQueries({ queryKey: ["game"] });
    },
  });
}

export function useDeleteBinMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (binId: string) =>
      apiFetch<{ deleted: boolean }>(
        `/api/v1/bins/${encodeURIComponent(binId)}`,
        {
          method: "DELETE",
        }
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.bins });
      void queryClient.invalidateQueries({ queryKey: ["game"] });
    },
  });
}

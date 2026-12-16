import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import type {
  AccessCodeItem,
  AdminSystemStatusSchema,
  AdminTaskLogsSchema,
  AdminUserSummary,
  BroadcastRequestSchema,
  ChangelogEntry,
  CodeBatchType,
  ContactSchema,
  FeedbackTicket,
  GenerateAccessCodesRequest,
  MaintenanceConfig,
  ReplyFeedbackRequest,
  UpdateAdminUserRequest,
} from "@xyzw/contracts";
import { apiFetch } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";

export interface UpdateMaintenancePayload {
  enabled: boolean;
  title: string;
  message: string;
  estimatedEndAt: string | null;
}

export type BroadcastPayload = z.infer<typeof BroadcastRequestSchema>;
export type WechatContact = z.infer<typeof ContactSchema>;
export type AdminTaskLogItem = z.infer<
  typeof AdminTaskLogsSchema
>["items"][number];
export type AdminSystemStatus = z.infer<typeof AdminSystemStatusSchema>;

export function useAdminUsersQuery(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.adminUsers,
    queryFn: () =>
      apiFetch<{ items: AdminUserSummary[] }>("/api/v1/admin/users"),
    enabled,
    retry: false,
  });
}

export function useUpdateAdminUserMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      userId,
      payload,
    }: {
      userId: string;
      payload: UpdateAdminUserRequest;
    }) =>
      apiFetch<AdminUserSummary>(
        `/api/v1/admin/users/${encodeURIComponent(userId)}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        }
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminUsers });
    },
  });
}

export function useAdminInvitesQuery(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.adminInvites,
    queryFn: () =>
      apiFetch<{ items: AccessCodeItem[] }>("/api/v1/admin/invites"),
    enabled,
    retry: false,
  });
}

export function useAdminActivationCodesQuery(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.adminActivationCodes,
    queryFn: () =>
      apiFetch<{ items: AccessCodeItem[] }>("/api/v1/admin/activation-codes"),
    enabled,
    retry: false,
  });
}

export function useGenerateAccessCodesMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: GenerateAccessCodesRequest) => {
      const endpoint =
        payload.type === "invite"
          ? "/api/v1/admin/invites"
          : "/api/v1/admin/activation-codes";
      return apiFetch<{ items: AccessCodeItem[] }>(endpoint, {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({
        queryKey:
          variables.type === "invite"
            ? queryKeys.adminInvites
            : queryKeys.adminActivationCodes,
      });
    },
  });
}

export function useRevokeAccessCodeMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      codeId,
      type,
    }: {
      codeId: string;
      type: CodeBatchType;
    }) => {
      const base =
        type === "invite"
          ? "/api/v1/admin/invites"
          : "/api/v1/admin/activation-codes";
      return apiFetch<AccessCodeItem>(
        `${base}/${encodeURIComponent(codeId)}/revoke`,
        {
          method: "POST",
        }
      );
    },
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({
        queryKey:
          variables.type === "invite"
            ? queryKeys.adminInvites
            : queryKeys.adminActivationCodes,
      });
    },
  });
}

export function useAdminFeedbackQuery(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.adminFeedback,
    queryFn: () =>
      apiFetch<{ items: FeedbackTicket[] }>("/api/v1/admin/feedback"),
    enabled,
    retry: false,
  });
}

export function useReplyFeedbackMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      ticketId,
      payload,
    }: {
      ticketId: string;
      payload: ReplyFeedbackRequest;
    }) =>
      apiFetch<FeedbackTicket>(
        `/api/v1/admin/feedback/${encodeURIComponent(ticketId)}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        }
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminFeedback });
      void queryClient.invalidateQueries({ queryKey: queryKeys.myFeedback });
    },
  });
}

export function useAdminMaintenanceQuery(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.adminMaintenance,
    queryFn: () => apiFetch<MaintenanceConfig>("/api/v1/admin/maintenance"),
    enabled,
    retry: false,
  });
}

export function useUpdateMaintenanceMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: UpdateMaintenancePayload) =>
      apiFetch<MaintenanceConfig>("/api/v1/admin/maintenance", {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.adminMaintenance,
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.maintenance });
      void queryClient.invalidateQueries({ queryKey: queryKeys.systemHealth });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.adminSystemStatus,
      });
    },
  });
}

export function useBroadcastChangelogMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: BroadcastPayload) =>
      apiFetch<ChangelogEntry>("/api/v1/admin/changelog/broadcast", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.announcements });
      void queryClient.invalidateQueries({ queryKey: queryKeys.changelogs });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
    },
  });
}

export function useAdminWechatContactsQuery(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.adminWechatContacts,
    queryFn: () =>
      apiFetch<{ items: WechatContact[] }>("/api/v1/admin/wechat-contacts"),
    enabled,
    retry: false,
  });
}

export function useSaveWechatContactsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (items: WechatContact[]) =>
      apiFetch<{ items: WechatContact[] }>("/api/v1/admin/wechat-contacts", {
        method: "PUT",
        body: JSON.stringify({ items }),
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.adminWechatContacts, data);
    },
  });
}

export function useAdminTaskLogsQuery(enabled: boolean, roleId?: string) {
  const qs = roleId ? `?roleId=${encodeURIComponent(roleId)}` : "";
  return useQuery({
    queryKey: queryKeys.adminTaskLogs(roleId),
    queryFn: () =>
      apiFetch<{ items: AdminTaskLogItem[] }>(`/api/v1/admin/task-logs${qs}`),
    enabled,
    retry: false,
  });
}

export function useAdminSystemStatusQuery(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.adminSystemStatus,
    queryFn: () => apiFetch<AdminSystemStatus>("/api/v1/admin/system-status"),
    enabled,
    retry: false,
  });
}

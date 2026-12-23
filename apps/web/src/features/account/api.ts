import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import {
  ReleaseVersionSchema,
  type CreateFeedbackRequest,
  type FeedbackTicket,
  type NotificationSchema,
  type ProfileSchema,
  type ReferralSummarySchema,
  type SecurityEventsSchema,
  type UpdateProfileSchema,
} from "@xyzw/contracts";
import { apiFetch } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";

export type AccountProfile = z.infer<typeof ProfileSchema>;
export type UpdateProfilePayload = z.infer<typeof UpdateProfileSchema>;
export type SecurityEventItem = z.infer<
  typeof SecurityEventsSchema
>["items"][number];
export type AccountNotification = z.infer<typeof NotificationSchema>;
export type ReferralSummary = z.infer<typeof ReferralSummarySchema>;

export function useAccountProfileQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.accountProfile,
    queryFn: () => apiFetch<AccountProfile>("/api/v1/account/profile"),
    retry: false,
    enabled,
  });
}

export function useUpdateProfileMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: UpdateProfilePayload) =>
      apiFetch<AccountProfile>("/api/v1/account/profile", {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.accountProfile, data);
    },
  });
}

export function useSecurityEventsQuery() {
  return useQuery({
    queryKey: queryKeys.securityEvents,
    queryFn: () =>
      apiFetch<{ items: SecurityEventItem[] }>(
        "/api/v1/account/security-events"
      ),
    retry: false,
  });
}

export function useNotificationsQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.notifications,
    queryFn: () =>
      apiFetch<{ items: AccountNotification[] }>(
        "/api/v1/account/notifications"
      ),
    enabled,
    retry: false,
  });
}

export function useMarkNotificationReadMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<AccountNotification>(
        `/api/v1/account/notifications/${encodeURIComponent(id)}/read`,
        { method: "POST" }
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
    },
  });
}

export function useConfirmNotificationMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      expectedUpdatedAt,
    }: {
      id: string;
      expectedUpdatedAt: string;
    }) => {
      const body = ReleaseVersionSchema.parse({ expectedUpdatedAt });
      return apiFetch<AccountNotification>(
        `/api/v1/account/notifications/${encodeURIComponent(id)}/confirm`,
        {
          method: "POST",
          body: JSON.stringify(body),
          cache: "no-store",
        }
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
      void queryClient.invalidateQueries({ queryKey: queryKeys.announcements });
    },
  });
}

export function useReferralSummaryQuery() {
  return useQuery({
    queryKey: queryKeys.referralSummary,
    queryFn: () => apiFetch<ReferralSummary>("/api/v1/referrals/summary"),
    retry: false,
  });
}

export function useMyFeedbackQuery() {
  return useQuery({
    queryKey: queryKeys.myFeedback,
    queryFn: () => apiFetch<{ items: FeedbackTicket[] }>("/api/v1/feedback"),
    retry: false,
  });
}

export function useCreateFeedbackMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateFeedbackRequest) =>
      apiFetch<FeedbackTicket>("/api/v1/feedback", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.myFeedback });
    },
  });
}

export function useRedeemActivationMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code: string) =>
      apiFetch<{ activated: true; expiresAt: string }>(
        "/api/v1/account/activate",
        {
          method: "POST",
          body: JSON.stringify({ code }),
        }
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.authMe });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.accountProfile,
      });
    },
  });
}

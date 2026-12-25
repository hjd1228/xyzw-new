import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AuthUser,
  LoginRequest,
  LoginResponse,
  MfaConfirmSetupRequest,
  MfaConfirmSetupResponse,
  MfaDisableRequest,
  MfaResetRequest,
  MfaSetupResponse,
  MfaVerifyLoginRequest,
  PasswordResetConfirm,
  PasswordResetRequest,
  RegisterRequest,
  RegisterResponse,
} from "@xyzw/contracts";
import { apiFetch, clearCsrfTokenCache } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import { realtimeWsClient } from "@/lib/ws-client";
import { useAuthStore } from "@/stores/auth.store";

export function useCurrentUserQuery() {
  const setUser = useAuthStore((state) => state.setUser);
  const clearSession = useAuthStore((state) => state.clearSession);

  return useQuery({
    queryKey: queryKeys.authMe,
    queryFn: async () => {
      try {
        const user = await apiFetch<AuthUser>("/api/v1/auth/me");
        setUser(user);
        return user;
      } catch {
        clearSession();
        return null;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}

export function useLoginMutation() {
  const queryClient = useQueryClient();
  const setUser = useAuthStore((state) => state.setUser);
  const setPendingMfa = useAuthStore((state) => state.setPendingMfa);

  return useMutation({
    mutationFn: (payload: LoginRequest) =>
      apiFetch<LoginResponse>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (data, variables) => {
      if (data.status === "authenticated") {
        setUser(data.user);
        queryClient.setQueryData(queryKeys.authMe, data.user);
      } else {
        setPendingMfa({
          mfaChallengeToken: data.mfaChallengeToken,
          methods: data.methods,
          expiresAt: data.expiresAt,
          identifier: variables.identifier,
        });
      }
    },
  });
}

export function useVerifyMfaLoginMutation(options?: {
  deferSessionCommit?: boolean;
}) {
  const queryClient = useQueryClient();
  const setUser = useAuthStore((state) => state.setUser);
  const deferSessionCommit = options?.deferSessionCommit ?? false;

  const commitSession = (user: AuthUser) => {
    setUser(user);
    queryClient.setQueryData(queryKeys.authMe, user);
  };

  const mutation = useMutation({
    mutationFn: (payload: MfaVerifyLoginRequest) =>
      apiFetch<{ user: AuthUser }>("/api/v1/auth/mfa/verify-login", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (data) => {
      if (!deferSessionCommit) {
        commitSession(data.user);
      }
    },
  });

  return Object.assign(mutation, { commitSession });
}

export function useRegisterMutation() {
  const queryClient = useQueryClient();
  const setUser = useAuthStore((state) => state.setUser);

  return useMutation({
    mutationFn: (payload: RegisterRequest) =>
      apiFetch<RegisterResponse>("/api/v1/auth/register", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (data) => {
      setUser(data.user);
      queryClient.setQueryData(queryKeys.authMe, data.user);
    },
  });
}

export function useLogoutMutation() {
  const queryClient = useQueryClient();
  const clearSession = useAuthStore((state) => state.clearSession);

  return useMutation({
    mutationFn: () =>
      apiFetch<{ loggedOut: boolean }>("/api/v1/auth/logout", {
        method: "POST",
      }),
    onSettled: () => {
      realtimeWsClient.disconnect();
      clearCsrfTokenCache();
      clearSession();
      queryClient.clear();
      queryClient.setQueryData(queryKeys.authMe, null);
    },
  });
}

export function useLogoutAllMutation() {
  const queryClient = useQueryClient();
  const clearSession = useAuthStore((state) => state.clearSession);

  return useMutation({
    mutationFn: () =>
      apiFetch<{ loggedOut: boolean }>("/api/v1/auth/logout-all", {
        method: "POST",
      }),
    onSettled: () => {
      realtimeWsClient.disconnect();
      clearCsrfTokenCache();
      clearSession();
      queryClient.clear();
      queryClient.setQueryData(queryKeys.authMe, null);
    },
  });
}

export function usePasswordResetRequestMutation() {
  return useMutation({
    mutationFn: (payload: PasswordResetRequest) =>
      apiFetch<{ sent: boolean }>("/api/v1/auth/password/reset-request", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  });
}

export function usePasswordResetConfirmMutation() {
  return useMutation({
    mutationFn: (payload: PasswordResetConfirm) =>
      apiFetch<{ reset: boolean }>("/api/v1/auth/password/reset-confirm", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  });
}

export function useMfaSetupMutation() {
  return useMutation({
    mutationFn: () =>
      apiFetch<MfaSetupResponse>("/api/v1/auth/mfa/setup", {
        method: "POST",
      }),
  });
}

export function useMfaConfirmSetupMutation() {
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);

  return useMutation({
    mutationFn: (payload: MfaConfirmSetupRequest) =>
      apiFetch<MfaConfirmSetupResponse>("/api/v1/auth/mfa/confirm", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      if (user) {
        const updated = { ...user, mfaEnabled: true };
        setUser(updated);
        queryClient.setQueryData(queryKeys.authMe, updated);
      }
    },
  });
}

export function useMfaDisableMutation() {
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);

  return useMutation({
    mutationFn: (payload: MfaDisableRequest) =>
      apiFetch<{ enabled: false }>("/api/v1/auth/mfa/disable", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      if (user) {
        const updated = { ...user, mfaEnabled: false };
        setUser(updated);
        queryClient.setQueryData(queryKeys.authMe, updated);
      }
    },
  });
}

export function useMfaResetMutation() {
  return useMutation({
    mutationFn: (payload: MfaResetRequest) =>
      apiFetch<{ reset: boolean }>("/api/v1/auth/mfa/reset", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  });
}

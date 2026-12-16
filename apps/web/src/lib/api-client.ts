import type {
  ApiErrorBody,
  AuthUser,
  CsrfTokenResponse,
} from "@xyzw/contracts";

/**
 * Client-side only error code (never sent by the server): the HTTP status was
 * received but the body was empty, truncated, not JSON, or missing the
 * `{ ok, data | error }` envelope. For 2xx responses this means the server
 * most likely processed the request, yet the outcome cannot be confirmed —
 * callers performing non-idempotent writes must re-check by their own request
 * id instead of treating it as a definitive failure.
 */
export const API_CLIENT_UNREADABLE_RESPONSE = "CLIENT_UNREADABLE_RESPONSE";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readErrorEnvelope(payload: unknown): ApiErrorBody | null {
  if (!isRecord(payload) || payload.ok !== false) return null;
  const error = payload.error;
  if (
    !isRecord(error) ||
    typeof error.code !== "string" ||
    typeof error.message !== "string"
  ) {
    return null;
  }
  return payload as unknown as ApiErrorBody;
}

export function isUnreadableSuccessResponseError(error: unknown): boolean {
  return (
    error instanceof ApiClientError &&
    error.code === API_CLIENT_UNREADABLE_RESPONSE &&
    error.status >= 200 &&
    error.status < 300
  );
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly details?: unknown[];

  constructor(
    message: string,
    options: {
      status: number;
      code: string;
      requestId?: string;
      details?: unknown[];
    }
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = options.status;
    this.code = options.code;
    this.requestId = options.requestId;
    this.details = options.details;
  }
}

interface SessionHooks {
  onUserRefreshed?: (user: AuthUser) => void;
  onSessionExpired?: () => void;
  onMaintenanceMode?: (message: string) => void;
}

let sessionHooks: SessionHooks = {};

export function registerSessionHooks(hooks: SessionHooks) {
  sessionHooks = hooks;
}

let cachedCsrfToken: string | null = null;
let inflightCsrf: Promise<string> | null = null;

async function ensureCsrfToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedCsrfToken) {
    return cachedCsrfToken;
  }
  if (!forceRefresh && inflightCsrf) {
    return inflightCsrf;
  }

  inflightCsrf = (async () => {
    const res = await fetch("/api/v1/auth/csrf", {
      method: "GET",
      credentials: "include",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) {
      throw new ApiClientError("无法获取 CSRF 令牌", {
        status: res.status,
        code: "CSRF_INVALID",
      });
    }
    const body = (await res.json()) as { ok: true; data: CsrfTokenResponse };
    cachedCsrfToken = body.data.csrfToken;
    return cachedCsrfToken;
  })().finally(() => {
    inflightCsrf = null;
  });

  return inflightCsrf;
}

export function clearCsrfTokenCache() {
  cachedCsrfToken = null;
}

/**
 * Single-flight refresh mutex.
 * Critical for Refresh Token Rotation: prevents concurrent 401s from sending
 * duplicate refresh requests with the same token (which would trigger family revocation).
 */
let inflightRefresh: Promise<AuthUser | null> | null = null;

export async function refreshSessionSingleFlight(): Promise<AuthUser | null> {
  if (inflightRefresh) {
    return inflightRefresh;
  }

  inflightRefresh = (async () => {
    try {
      const csrfToken = await ensureCsrfToken();
      let res = await fetch("/api/v1/auth/refresh", {
        method: "POST",
        credentials: "include",
        headers: {
          Accept: "application/json",
          "X-CSRF-Token": csrfToken,
        },
      });

      // Retry once if CSRF cookie rotated/expired
      if (res.status === 403) {
        const freshCsrf = await ensureCsrfToken(true);
        res = await fetch("/api/v1/auth/refresh", {
          method: "POST",
          credentials: "include",
          headers: {
            Accept: "application/json",
            "X-CSRF-Token": freshCsrf,
          },
        });
      }

      if (!res.ok) {
        sessionHooks.onSessionExpired?.();
        return null;
      }

      const body = (await res.json()) as {
        ok: true;
        data: { user: AuthUser };
      };
      if (body.ok && body.data?.user) {
        sessionHooks.onUserRefreshed?.(body.data.user);
        return body.data.user;
      }
      sessionHooks.onSessionExpired?.();
      return null;
    } catch {
      sessionHooks.onSessionExpired?.();
      return null;
    }
  })().finally(() => {
    inflightRefresh = null;
  });

  return inflightRefresh;
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const NO_AUTO_REFRESH_PATHS = new Set([
  "/api/v1/auth/login",
  "/api/v1/auth/register",
  "/api/v1/auth/refresh",
  "/api/v1/auth/logout",
  "/api/v1/auth/mfa/verify-login",
  "/api/v1/auth/mfa/reset",
  "/api/v1/auth/password/reset-request",
  "/api/v1/auth/password/reset-confirm",
  "/api/v1/auth/csrf",
]);

export interface ApiFetchOptions extends RequestInit {
  skipAutoRefresh?: boolean;
}

async function executeRequest<TData>(
  path: string,
  init: ApiFetchOptions,
  attempt: { refreshedAuth: boolean; refreshedCsrf: boolean }
): Promise<TData> {
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");

  if (
    init.body &&
    !headers.has("Content-Type") &&
    !(init.body instanceof FormData)
  ) {
    headers.set("Content-Type", "application/json");
  }

  if (MUTATING_METHODS.has(method)) {
    const csrfToken = await ensureCsrfToken(attempt.refreshedCsrf);
    headers.set("X-CSRF-Token", csrfToken);
  }

  const response = await fetch(path, {
    ...init,
    method,
    credentials: "include",
    headers,
  });

  const payload: unknown = await response.json().catch(() => null);

  if (response.ok && isRecord(payload) && payload.ok === true && "data" in payload) {
    return payload.data as TData;
  }

  const errorBody = readErrorEnvelope(payload);

  if (response.ok && !errorBody) {
    // 2xx but empty / truncated / non-envelope body: the server likely
    // processed the request, so this must never look like a clean failure.
    throw new ApiClientError(
      "服务端已返回成功状态，但响应正文缺失或不完整，无法确认处理结果",
      {
        status: response.status,
        code: API_CLIENT_UNREADABLE_RESPONSE,
      }
    );
  }

  const errorCode = errorBody ? errorBody.error.code : "INTERNAL_ERROR";

  // Auto-recover stale CSRF token once on mutating requests
  if (
    response.status === 403 &&
    errorCode === "CSRF_INVALID" &&
    MUTATING_METHODS.has(method) &&
    !attempt.refreshedCsrf
  ) {
    clearCsrfTokenCache();
    return executeRequest<TData>(path, init, {
      ...attempt,
      refreshedCsrf: true,
    });
  }

  // Single-flight auto-refresh on 401 expired access token
  const pathname = path.split("?")[0] ?? path;
  if (
    response.status === 401 &&
    !init.skipAutoRefresh &&
    !attempt.refreshedAuth &&
    !NO_AUTO_REFRESH_PATHS.has(pathname)
  ) {
    const refreshedUser = await refreshSessionSingleFlight();
    if (refreshedUser) {
      return executeRequest<TData>(path, init, {
        ...attempt,
        refreshedAuth: true,
      });
    }
  }

  if (response.status === 503 && errorCode === "MAINTENANCE_MODE") {
    const maintenanceMsg = errorBody
      ? errorBody.error.message
      : "系统正在维护中，请稍后再试";
    sessionHooks.onMaintenanceMode?.(maintenanceMsg);
  }

  throw new ApiClientError(
    errorBody ? errorBody.error.message : "请求失败，请稍后重试",
    {
      status: response.status,
      code: errorCode,
      requestId: errorBody?.meta?.requestId,
      details: errorBody?.error.details,
    }
  );
}

export function apiFetch<TData>(
  path: string,
  init: ApiFetchOptions = {}
): Promise<TData> {
  return executeRequest<TData>(path, init, {
    refreshedAuth: false,
    refreshedCsrf: false,
  });
}

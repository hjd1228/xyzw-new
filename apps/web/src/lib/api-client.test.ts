import test from "node:test";
import assert from "node:assert/strict";
import {
  API_CLIENT_UNREADABLE_RESPONSE,
  ApiClientError,
  apiFetch,
  clearCsrfTokenCache,
  registerSessionHooks,
} from "@/lib/api-client";
import { parseSettingsConflicts } from "@/features/role-settings/api";
import { createDefaultRoleSettingsValues } from "@/features/role-settings/catalog";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("apiFetch injects X-CSRF-Token on mutating requests and recovers once on CSRF_INVALID", async () => {
  const originalFetch = globalThis.fetch;
  clearCsrfTokenCache();
  registerSessionHooks({});

  const calls: Array<{ url: string; method: string; csrf: string | null }> = [];
  let csrfIssued = 0;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    const headers = new Headers(init?.headers);
    calls.push({ url, method, csrf: headers.get("X-CSRF-Token") });

    if (url === "/api/v1/auth/csrf") {
      csrfIssued += 1;
      return jsonResponse({ ok: true, data: { csrfToken: `tok_${csrfIssued}` } });
    }
    if (url === "/api/v1/tasks/templates" && headers.get("X-CSRF-Token") === "tok_1") {
      return jsonResponse(
        {
          ok: false,
          error: { code: "CSRF_INVALID", message: "CSRF 已过期" },
          meta: { requestId: "req_1", timestamp: new Date().toISOString() },
        },
        403
      );
    }
    return jsonResponse({ ok: true, data: { id: "tpl_server" } });
  }) as typeof fetch;

  try {
    const result = await apiFetch<{ id: string }>("/api/v1/tasks/templates", {
      method: "POST",
      body: JSON.stringify({ name: "t" }),
    });
    assert.deepEqual(result, { id: "tpl_server" });
    assert.equal(csrfIssued, 2);
    assert.equal(calls[1]?.csrf, "tok_1");
    assert.equal(calls[3]?.csrf, "tok_2");
  } finally {
    clearCsrfTokenCache();
    globalThis.fetch = originalFetch;
  }
});

test("apiFetch runs single-flight refresh on concurrent 401s and triggers maintenance hook on 503", async () => {
  const originalFetch = globalThis.fetch;
  clearCsrfTokenCache();

  let refreshCount = 0;
  let refreshedUserName = "";
  let maintenanceMessage = "";
  registerSessionHooks({
    onUserRefreshed: (user) => {
      refreshedUserName = user.username;
    },
    onMaintenanceMode: (msg) => {
      maintenanceMessage = msg;
    },
  });

  const attempts = new Map<string, number>();

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/v1/auth/csrf") {
      return jsonResponse({ ok: true, data: { csrfToken: "csrf_ok" } });
    }
    if (url === "/api/v1/auth/refresh") {
      refreshCount += 1;
      await new Promise((r) => setTimeout(r, 15));
      return jsonResponse({
        ok: true,
        data: {
          user: {
            id: "u1",
            username: "tester",
            email: "t@example.com",
            role: "user",
            mfaEnabled: false,
            vipExpiresAt: null,
            createdAt: new Date().toISOString(),
          },
        },
      });
    }
    if (url === "/api/v1/roles/maint") {
      return jsonResponse(
        {
          ok: false,
          error: { code: "MAINTENANCE_MODE", message: "维护中" },
          meta: { requestId: "req_m", timestamp: new Date().toISOString() },
        },
        503
      );
    }

    const n = (attempts.get(url) ?? 0) + 1;
    attempts.set(url, n);
    if (n === 1) {
      return jsonResponse(
        {
          ok: false,
          error: { code: "AUTH_UNAUTHORIZED", message: "令牌过期" },
          meta: { requestId: "req_401", timestamp: new Date().toISOString() },
        },
        401
      );
    }
    return jsonResponse({ ok: true, data: { url } });
  }) as typeof fetch;

  try {
    const [r1, r2] = await Promise.all([
      apiFetch<{ url: string }>("/api/v1/roles"),
      apiFetch<{ url: string }>("/api/v1/bins"),
    ]);
    assert.equal(r1.url, "/api/v1/roles");
    assert.equal(r2.url, "/api/v1/bins");
    assert.equal(refreshCount, 1);
    assert.equal(refreshedUserName, "tester");

    await assert.rejects(
      () => apiFetch("/api/v1/roles/maint"),
      (err: unknown) =>
        err instanceof ApiClientError &&
        err.status === 503 &&
        err.code === "MAINTENANCE_MODE" &&
        err.requestId === "req_m"
    );
    assert.equal(maintenanceMessage, "维护中");
  } finally {
    clearCsrfTokenCache();
    registerSessionHooks({});
    globalThis.fetch = originalFetch;
  }
});

test("ApiClientError preserves error.details on 409 conflict and parseSettingsConflicts extracts valid conflicts (BE-09)", async () => {
  const originalFetch = globalThis.fetch;
  clearCsrfTokenCache();
  registerSessionHooks({});

  const roleId = "11111111-1111-4111-8111-111111111111";
  const latestUpdatedAt = "2026-12-14T15:00:00.000Z";
  const conflictDetail = {
    roleId,
    latest: {
      values: createDefaultRoleSettingsValues(),
      pausedUntil: null,
      reconnectAfter: null,
      groupLabel: null,
      updatedAt: latestUpdatedAt,
    },
    conflictKeys: ["daily.claimHangup"],
  };

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/v1/auth/csrf") {
      return jsonResponse({ ok: true, data: { csrfToken: "csrf_409_test_token" } });
    }
    return jsonResponse(
      {
        ok: false,
        error: {
          code: "CONFLICT",
          message: "配置版本冲突",
          details: [conflictDetail, { invalid: true }],
        },
        meta: { requestId: "req_409", timestamp: latestUpdatedAt },
      },
      409
    );
  }) as typeof fetch;

  try {
    let caught: unknown;
    try {
      await apiFetch(`/api/v1/roles/${roleId}/settings`, {
        method: "PUT",
        body: JSON.stringify({
          values: { "daily.claimHangup": false },
          expectedUpdatedAt: "2026-12-14T14:00:00.000Z",
        }),
      });
    } catch (err) {
      caught = err;
    }

    assert.ok(caught instanceof ApiClientError);
    assert.equal(caught.status, 409);
    assert.equal(caught.code, "CONFLICT");
    assert.equal(caught.details?.length, 2);

    const parsed = parseSettingsConflicts(caught);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0]?.roleId, roleId);
    assert.equal(parsed[0]?.latest.updatedAt, latestUpdatedAt);
    assert.deepEqual(parsed[0]?.conflictKeys, ["daily.claimHangup"]);
  } finally {
    clearCsrfTokenCache();
    globalThis.fetch = originalFetch;
  }
});

test("C3-01: apiFetch throws API_CLIENT_UNREADABLE_RESPONSE on HTTP 200 truncated/non-JSON body instead of returning undefined", async () => {
  const originalFetch = globalThis.fetch;
  clearCsrfTokenCache();
  registerSessionHooks({});

  globalThis.fetch = (async () =>
    new Response('{"ok": true, "data": {', {
      status: 200,
      headers: { "content-type": "application/json" },
    })) as typeof fetch;

  try {
    await assert.rejects(
      () => apiFetch("/api/v1/roles/demo/resource-batches"),
      (err: unknown) =>
        err instanceof ApiClientError &&
        err.status === 200 &&
        err.code === API_CLIENT_UNREADABLE_RESPONSE
    );
  } finally {
    clearCsrfTokenCache();
    globalThis.fetch = originalFetch;
  }
});

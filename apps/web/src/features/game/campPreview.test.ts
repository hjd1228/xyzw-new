import test from "node:test";
import assert from "node:assert/strict";
import { CampPreviewSchema, type CampPreview } from "@xyzw/contracts";
import { ApiClientError, clearCsrfTokenCache } from "@/lib/api-client";
import { fetchCampPreview } from "./api";
import {
  CAMP_PREVIEW_STATUS_META,
  CAMP_TARGET_REASON_META,
  createCampPreviewController,
  formatCampCount,
  formatCampPreviewError,
  formatCampWindowSource,
  parseCampReserveCountInput,
  type CampPreviewState,
} from "./campPreview";

const ROLE_A = "10000000-0000-4000-8000-000000000001";
const ROLE_B = "10000000-0000-4000-8000-000000000002";

const OFFLINE_FIXTURES: Record<CampPreview["status"], CampPreview> = {
  ready: {
    roleId: ROLE_A,
    date: "2026-12-15",
    checkedAt: "2026-12-15T04:00:00.000Z",
    windowSource: "estimated",
    status: "ready",
    reserveCount: 1,
    used: 4,
    remaining: 6,
    plannedCount: 3,
    targets: [
      { nodeId: 1, targetId: 101, reason: "defeated" },
      { nodeId: 2, targetId: 102, reason: "candidate" },
      { nodeId: 3, targetId: 102, reason: "duplicate" },
      { nodeId: 4, targetId: 103, reason: "candidate" },
      { nodeId: 5, targetId: 104, reason: "candidate" },
      { nodeId: 6, targetId: 105, reason: "limit" },
    ],
  },
  outside_window: {
    roleId: ROLE_A,
    date: "2026-12-15",
    checkedAt: "2026-12-15T01:00:00.000Z",
    windowSource: "estimated",
    status: "outside_window",
    reserveCount: 0,
    used: null,
    remaining: null,
    plannedCount: 0,
    targets: [],
  },
  incomplete: {
    roleId: ROLE_A,
    date: "2026-12-15",
    checkedAt: "2026-12-15T04:00:00.000Z",
    windowSource: "estimated",
    status: "incomplete",
    reserveCount: 0,
    used: null,
    remaining: null,
    plannedCount: 0,
    targets: [],
  },
  stale: {
    roleId: ROLE_A,
    date: "2026-12-15",
    checkedAt: "2026-12-15T04:00:00.000Z",
    windowSource: "estimated",
    status: "stale",
    reserveCount: 0,
    used: null,
    remaining: null,
    plannedCount: 0,
    targets: [],
  },
  reserved: {
    roleId: ROLE_A,
    date: "2026-12-15",
    checkedAt: "2026-12-15T04:00:00.000Z",
    windowSource: "estimated",
    status: "reserved",
    reserveCount: 2,
    used: 8,
    remaining: 2,
    plannedCount: 0,
    targets: [
      { nodeId: 1, targetId: 101, reason: "defeated" },
      { nodeId: 2, targetId: 102, reason: "reserved" },
    ],
  },
  exhausted: {
    roleId: ROLE_A,
    date: "2026-12-15",
    checkedAt: "2026-12-15T04:00:00.000Z",
    windowSource: "estimated",
    status: "exhausted",
    reserveCount: 0,
    used: 10,
    remaining: 0,
    plannedCount: 0,
    targets: [
      { nodeId: 1, targetId: 101, reason: "defeated" },
      { nodeId: 2, targetId: 102, reason: "exhausted" },
    ],
  },
  no_target: {
    roleId: ROLE_A,
    date: "2026-12-15",
    checkedAt: "2026-12-15T04:00:00.000Z",
    windowSource: "estimated",
    status: "no_target",
    reserveCount: 0,
    used: 3,
    remaining: 7,
    plannedCount: 0,
    targets: [],
  },
};

test("all 7 camp preview statuses and 6 target reasons validate against contract and map cleanly", () => {
  for (const [status, fixture] of Object.entries(OFFLINE_FIXTURES)) {
    const parsed = CampPreviewSchema.parse(fixture);
    assert.equal(parsed.status, status);
    const meta = CAMP_PREVIEW_STATUS_META[parsed.status];
    assert.ok(meta.label.length > 0);
    assert.ok(formatCampWindowSource(parsed.windowSource).includes("预计"));
    for (const target of parsed.targets) {
      assert.ok(CAMP_TARGET_REASON_META[target.reason].label.length > 0);
    }
  }

  // Nullable counts must render "未知", while valid 0 must render "0"
  assert.equal(formatCampCount(null), "未知");
  assert.equal(formatCampCount(0), "0");
  assert.equal(formatCampCount(10), "10");

  // All 6 reasons have distinct Chinese labels
  assert.equal(CAMP_TARGET_REASON_META.candidate.label, "候选");
  assert.equal(CAMP_TARGET_REASON_META.defeated.label, "已击破");
  assert.equal(CAMP_TARGET_REASON_META.duplicate.label, "重复目标");
  assert.equal(CAMP_TARGET_REASON_META.limit.label, "超出本轮上限");
  assert.equal(CAMP_TARGET_REASON_META.reserved.label, "保留次数");
  assert.equal(CAMP_TARGET_REASON_META.exhausted.label, "次数用尽");
});

test("parseCampReserveCountInput validates integer range 0-10 and builds contract body", () => {
  assert.deepEqual(parseCampReserveCountInput(""), {
    ok: true,
    request: {},
    reserveCount: 0,
  });
  assert.deepEqual(parseCampReserveCountInput("0"), {
    ok: true,
    request: {},
    reserveCount: 0,
  });
  assert.deepEqual(parseCampReserveCountInput("2"), {
    ok: true,
    request: { reserveCount: 2 },
    reserveCount: 2,
  });
  assert.deepEqual(parseCampReserveCountInput("10"), {
    ok: true,
    request: { reserveCount: 10 },
    reserveCount: 10,
  });

  for (const bad of ["1e", "1e2", "-", "-1", "11", "1.5", "+1", "abc", "2a"]) {
    const res = parseCampReserveCountInput(bad);
    assert.equal(res.ok, false, bad);
  }
});

test("formatCampPreviewError maps 409, 429, 502, and 503 distinctly", () => {
  const err409 = formatCampPreviewError(
    new ApiClientError("角色已暂停", { status: 409, code: "CONFLICT" })
  );
  assert.ok(err409.includes("占用或暂停") && err409.includes("409"));

  const err429 = formatCampPreviewError(
    new ApiClientError("频率受限", { status: 429, code: "RATE_LIMITED" })
  );
  assert.ok(err429.includes("429") && err429.includes("稍后再试"));

  const err502 = formatCampPreviewError(
    new ApiClientError("上游异常", { status: 502, code: "PROTOCOL_ERROR" })
  );
  assert.ok(err502.includes("502"));

  const err503 = formatCampPreviewError(
    new ApiClientError("协议未配置", { status: 503, code: "SERVICE_UNAVAILABLE" })
  );
  assert.ok(err503.includes("503"));
});

test("CampPreviewController deduplicates rapid clicks, aborts on role switch/close, rejects mismatched roleId, and allows manual retry", async () => {
  const states: CampPreviewState[] = [];
  let calls = 0;
  let lastSignal: AbortSignal | null = null;
  let resolveSlow: ((value: CampPreview) => void) | null = null;

  const ctrl = createCampPreviewController({
    initialRoleId: ROLE_A,
    fetcher: (_roleId, _req, signal) => {
      calls += 1;
      lastSignal = signal;
      return new Promise<CampPreview>((resolve) => {
        resolveSlow = resolve;
      });
    },
    onStateChange: (s) => states.push(s),
  });

  // 1. Never auto-runs on initialization
  assert.equal(calls, 0);
  assert.equal(ctrl.getState().loading, false);

  // 2. Duplicate click while in flight is ignored
  const p1 = ctrl.run({ reserveCount: 1 });
  const p2 = ctrl.run({ reserveCount: 2 });
  assert.equal(calls, 1);
  assert.equal(await p2, false);
  assert.equal(ctrl.getState().loading, true);

  // 3. Switching roles aborts in-flight request and clears state; late resolution must NOT overwrite ROLE_B
  const signalBeforeSwitch = lastSignal!;
  ctrl.setRole(ROLE_B);
  assert.equal(signalBeforeSwitch.aborted, true);
  assert.equal(ctrl.getState().loading, false);
  assert.equal(ctrl.getState().data, null);

  resolveSlow!(OFFLINE_FIXTURES.ready);
  assert.equal(await p1, false);
  assert.equal(ctrl.getState().data, null);

  // 4. Mismatched roleId response for ROLE_B is rejected
  const pMismatch = ctrl.run({});
  assert.equal(calls, 2);
  resolveSlow!(OFFLINE_FIXTURES.ready); // roleId is ROLE_A, not ROLE_B
  assert.equal(await pMismatch, false);
  assert.equal(ctrl.getState().data, null);
  assert.ok(ctrl.getState().error?.includes("不匹配"));

  // 5. Close dialog (dispose) aborts in-flight request without emitting stale state
  const stateCountBeforeClose = states.length;
  const pClose = ctrl.run({});
  assert.equal(calls, 3);
  const signalBeforeClose = lastSignal!;
  ctrl.dispose();
  assert.equal(signalBeforeClose.aborted, true);
  resolveSlow!({ ...OFFLINE_FIXTURES.ready, roleId: ROLE_B });
  assert.equal(await pClose, false);
  // Only the loading=true emit happened before dispose; no stale data emit after dispose
  assert.equal(states.length, stateCountBeforeClose + 1);

  // 6. Error does not auto-retry, and manual retry recovers cleanly
  let retryCalls = 0;
  const retryCtrl = createCampPreviewController({
    initialRoleId: ROLE_A,
    fetcher: async () => {
      retryCalls += 1;
      if (retryCalls === 1) {
        throw new ApiClientError("连接失败", {
          status: 502,
          code: "PROTOCOL_ERROR",
        });
      }
      return OFFLINE_FIXTURES.exhausted;
    },
    onStateChange: () => {},
  });

  assert.equal(await retryCtrl.run({}), false);
  assert.equal(retryCalls, 1);
  assert.ok(retryCtrl.getState().error?.includes("502"));
  assert.equal(retryCtrl.getState().loading, false);

  assert.equal(await retryCtrl.run({}), true);
  assert.equal(retryCalls, 2);
  assert.equal(retryCtrl.getState().error, null);
  assert.equal(retryCtrl.getState().data?.status, "exhausted");
  assert.equal(retryCtrl.getState().data?.remaining, 0);
});

test("A3-02: re-preview clears previous candidates while loading, on input change, on 502 failure, and on mismatched roleId error", async () => {
  const snapshots: CampPreviewState[] = [];
  let attempt = 0;

  const ctrl = createCampPreviewController({
    initialRoleId: ROLE_A,
    fetcher: async () => {
      attempt += 1;
      if (attempt === 1) {
        return OFFLINE_FIXTURES.ready;
      }
      if (attempt === 2) {
        throw new ApiClientError("上游异常", {
          status: 502,
          code: "PROTOCOL_ERROR",
        });
      }
      if (attempt === 3) {
        return {
          ...OFFLINE_FIXTURES.reserved,
          reserveCount: 10,
          plannedCount: 0,
        };
      }
      throw new Error("营地预览响应与当前角色不一致，已忽略过期结果。");
    },
    onStateChange: (s) => snapshots.push(s),
  });

  // 1. First query succeeds with 3 candidates
  assert.equal(await ctrl.run({}), true);
  assert.equal(ctrl.getState().data?.plannedCount, 3);

  // 2. Changing input clears old result immediately
  ctrl.clearResult();
  assert.equal(ctrl.getState().data, null);
  assert.equal(ctrl.getState().error, null);

  // 3. Re-query succeeds again (simulated by resetting attempt=0? No, test direct success->502 without clearResult too!)
  // Re-run on fresh controller: success (reserve 0 -> 3 candidates), then immediate retry hits 502
  const directSnapshots: CampPreviewState[] = [];
  let directAttempt = 0;
  const directCtrl = createCampPreviewController({
    initialRoleId: ROLE_A,
    fetcher: async () => {
      directAttempt += 1;
      if (directAttempt === 1) return OFFLINE_FIXTURES.ready;
      if (directAttempt === 2) {
        throw new ApiClientError("上游异常", {
          status: 502,
          code: "PROTOCOL_ERROR",
        });
      }
      if (directAttempt === 3) {
        return {
          ...OFFLINE_FIXTURES.reserved,
          reserveCount: 10,
          plannedCount: 0,
        };
      }
      throw new Error("营地预览响应与当前角色不一致，已忽略过期结果。");
    },
    onStateChange: (s) => directSnapshots.push(s),
  });

  assert.equal(await directCtrl.run({}), true);
  assert.equal(directCtrl.getState().data?.plannedCount, 3);

  // Trigger retry -> 502: loading state MUST clear old candidates and 502 error MUST NOT retain old candidates
  assert.equal(await directCtrl.run({ reserveCount: 10 }), false);
  const loadingSnapshot = directSnapshots[directSnapshots.length - 2];
  assert.equal(loadingSnapshot?.loading, true);
  assert.equal(loadingSnapshot?.data, null);
  assert.equal(directCtrl.getState().loading, false);
  assert.equal(directCtrl.getState().data, null);
  assert.ok(directCtrl.getState().error?.includes("502"));
  assert.equal(directAttempt, 2); // no auto-retry

  // Manual retry succeeds -> only new result is shown
  assert.equal(await directCtrl.run({ reserveCount: 10 }), true);
  assert.equal(directCtrl.getState().error, null);
  assert.equal(directCtrl.getState().data?.reserveCount, 10);
  assert.equal(directCtrl.getState().data?.plannedCount, 0);

  // Thrown mismatched-roleId error also clears previous data
  assert.equal(await directCtrl.run({ reserveCount: 10 }), false);
  assert.equal(directCtrl.getState().data, null);
  assert.ok(directCtrl.getState().error?.includes("不一致"));
});

test("fetchCampPreview sends POST with CSRF token, validates contract, and rejects mismatched roleId", async () => {
  const originalFetch = globalThis.fetch;
  clearCsrfTokenCache();
  const requests: Array<{ url: string; method: string; body?: string; csrf?: string | null }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url === "/api/v1/auth/csrf") {
      return new Response(
        JSON.stringify({ ok: true, data: { csrfToken: "csrf_camp_preview" } }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    const headers = new Headers(init?.headers);
    requests.push({
      url,
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? init.body : undefined,
      csrf: headers.get("X-CSRF-Token"),
    });
    const responseData =
      requests.length === 1
        ? OFFLINE_FIXTURES.reserved
        : { ...OFFLINE_FIXTURES.ready, roleId: ROLE_B };
    return new Response(
      JSON.stringify({
        ok: true,
        data: responseData,
        meta: { requestId: "req_camp", timestamp: "2026-12-15T04:00:00.000Z" },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const result = await fetchCampPreview(ROLE_A, { reserveCount: 2 });
    assert.equal(result.status, "reserved");
    assert.equal(result.remaining, 2);
    assert.equal(requests.length, 1);
    assert.equal(requests[0]?.url, `/api/v1/game/roles/${ROLE_A}/camp/preview`);
    assert.equal(requests[0]?.method, "POST");
    assert.equal(requests[0]?.body, JSON.stringify({ reserveCount: 2 }));
    assert.equal(requests[0]?.csrf, "csrf_camp_preview");

    await assert.rejects(
      () => fetchCampPreview(ROLE_A, {}),
      /不一致/
    );
  } finally {
    globalThis.fetch = originalFetch;
    clearCsrfTokenCache();
  }
});

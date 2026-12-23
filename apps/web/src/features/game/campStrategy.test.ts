import test from "node:test";
import assert from "node:assert/strict";
import {
  CampStrategyPreviewSchema,
  CampStrategyRecordSchema,
  type CampStrategy,
  type CampStrategyPreview,
  type CampStrategyRecord,
} from "@xyzw/contracts";
import { ApiClientError, clearCsrfTokenCache } from "@/lib/api-client";
import { ROLE_TASK_SETTINGS_CATALOG } from "@/features/role-settings/catalog";
import {
  fetchCampStrategy,
  fetchCampStrategyPreview,
  saveCampStrategy,
} from "./api";
import {
  CAMP_STRATEGY_REASON_META,
  CAMP_STRATEGY_STATUS_META,
  campStrategyEquals,
  createCampStrategyController,
  diffCampStrategyDraftWithServer,
  extractCampStrategyConflict,
  formatCampDifficulty,
  formatCampEstimatedCampfire,
  formatCampLane,
  formatCampRank,
  formatCampStrategyError,
  formatCampTargetLineupsSummary,
  formatCampTeamPower,
  formatCampWins,
  isCampStrategyDraftDirty,
  parseCampStrategyReserveInput,
  parseCampTargetLineupsInput,
  strategyToDraft,
  validateCampStrategyDraft,
  type CampStrategyState,
} from "./campStrategy";
import { formatCampCount, formatCampWindowSource } from "./campPreview";

const ROLE_A = "20000000-0000-4000-8000-000000000001";
const ROLE_B = "20000000-0000-4000-8000-000000000002";

const INITIAL_STRATEGY: CampStrategy = {
  enabled: false,
  difficulties: ["easy", "hard", "inferno"],
  ranks: ["commander", "general", "vanguard"],
  lanes: ["top", "middle", "bottom"],
  reserveCount: 0,
  targetLineups: [],
  order: "node",
  petFallback: false,
};

const SAVED_STRATEGY: CampStrategy = {
  enabled: true,
  difficulties: ["easy", "hard", "inferno"],
  ranks: ["commander", "general", "vanguard"],
  lanes: ["top", "middle", "bottom"],
  reserveCount: 2,
  targetLineups: [
    [102, 117],
    [109, 117],
  ],
  order: "lowest_power",
  petFallback: false,
};

// Mirroring all 10 offline Fastify fixtures from xyzw-b1-handoff/camp-strategy-fixtures.json
// with synthetic role UUIDs substituted (including 409 details[0].roleId).
const FIXTURE_INITIAL: CampStrategyRecord = {
  roleId: ROLE_A,
  strategy: INITIAL_STRATEGY,
  updatedAt: "2026-12-15T04:00:04.737Z",
};

const FIXTURE_SAVED: CampStrategyRecord = {
  roleId: ROLE_A,
  strategy: SAVED_STRATEGY,
  updatedAt: "2026-12-15T04:00:04.750Z",
};

const FIXTURE_SAVED_V3: CampStrategyRecord = {
  roleId: ROLE_A,
  strategy: {
    ...SAVED_STRATEGY,
    reserveCount: 3,
    order: "highest_campfire",
  },
  updatedAt: "2026-12-15T04:00:09.900Z",
};

const FIXTURE_PREVIEWS: Record<CampStrategyPreview["status"], CampStrategyPreview> = {
  ready: {
    roleId: ROLE_A,
    date: "2026-12-15",
    checkedAt: "2026-12-15T04:00:04.760Z",
    windowSource: "estimated",
    status: "ready",
    reserveCount: 2,
    used: 6,
    remaining: 4,
    plannedCount: 2,
    targets: [
      {
        nodeId: 23,
        targetId: 105,
        reason: "candidate",
        difficulty: "hard",
        rank: "commander",
        lane: "bottom",
        wins: 3,
        teamPower: "9007199254741388",
        estimatedCampfire: 5,
      },
      {
        nodeId: 3,
        targetId: 103,
        reason: "candidate",
        difficulty: "easy",
        rank: "commander",
        lane: "top",
        wins: 0,
        teamPower: "9007199254741390",
        estimatedCampfire: 4,
      },
      {
        nodeId: 2,
        targetId: 102,
        reason: "reserved",
        difficulty: "hard",
        rank: "general",
        lane: "top",
        wins: 3,
        teamPower: "9007199254741391",
        estimatedCampfire: 4,
      },
      {
        nodeId: 24,
        targetId: 102,
        reason: "reserved",
        difficulty: "easy",
        rank: "general",
        lane: "bottom",
        wins: 0,
        teamPower: "9007199254741391",
        estimatedCampfire: 3,
      },
      {
        nodeId: 1,
        targetId: 101,
        reason: "reserved",
        difficulty: "inferno",
        rank: "vanguard",
        lane: "top",
        wins: 4,
        teamPower: "9007199254741392",
        estimatedCampfire: 4,
      },
      {
        nodeId: 4,
        targetId: 104,
        reason: "defeated",
        difficulty: null,
        rank: "general",
        lane: "top",
        wins: 5,
        teamPower: null,
        estimatedCampfire: null,
      },
    ],
    strategy: SAVED_STRATEGY,
  },
  no_target: {
    roleId: ROLE_A,
    date: "2026-12-15",
    checkedAt: "2026-12-15T04:00:04.765Z",
    windowSource: "estimated",
    status: "no_target",
    reserveCount: 2,
    used: 6,
    remaining: 4,
    plannedCount: 0,
    targets: [
      {
        nodeId: 1,
        targetId: 101,
        reason: "lane",
        difficulty: "inferno",
        rank: "vanguard",
        lane: "top",
        wins: 4,
        teamPower: null,
        estimatedCampfire: 4,
      },
      {
        nodeId: 2,
        targetId: 102,
        reason: "difficulty",
        difficulty: "hard",
        rank: "general",
        lane: "top",
        wins: 3,
        teamPower: null,
        estimatedCampfire: 4,
      },
      {
        nodeId: 3,
        targetId: 103,
        reason: "rank",
        difficulty: "easy",
        rank: "commander",
        lane: "top",
        wins: 0,
        teamPower: null,
        estimatedCampfire: 4,
      },
      {
        nodeId: 4,
        targetId: 104,
        reason: "lineup",
        difficulty: "easy",
        rank: "general",
        lane: "top",
        wins: 1,
        teamPower: "0",
        estimatedCampfire: 0,
      },
      {
        nodeId: 23,
        targetId: 105,
        reason: "unknown",
        difficulty: null,
        rank: null,
        lane: null,
        wins: null,
        teamPower: null,
        estimatedCampfire: null,
      },
    ],
    strategy: { ...SAVED_STRATEGY, lanes: ["middle"] },
  },
  reserved: {
    roleId: ROLE_A,
    date: "2026-12-15",
    checkedAt: "2026-12-15T04:00:04.766Z",
    windowSource: "estimated",
    status: "reserved",
    reserveCount: 4,
    used: 6,
    remaining: 4,
    plannedCount: 0,
    targets: [
      {
        nodeId: 1,
        targetId: 101,
        reason: "reserved",
        difficulty: "inferno",
        rank: "vanguard",
        lane: "top",
        wins: 4,
        teamPower: null,
        estimatedCampfire: 4,
      },
    ],
    strategy: { ...SAVED_STRATEGY, reserveCount: 4 },
  },
  exhausted: {
    roleId: ROLE_A,
    date: "2026-12-15",
    checkedAt: "2026-12-15T04:00:04.768Z",
    windowSource: "estimated",
    status: "exhausted",
    reserveCount: 2,
    used: 10,
    remaining: 0,
    plannedCount: 0,
    targets: [
      {
        nodeId: 1,
        targetId: 101,
        reason: "exhausted",
        difficulty: "inferno",
        rank: "vanguard",
        lane: "top",
        wins: 4,
        teamPower: null,
        estimatedCampfire: 4,
      },
    ],
    strategy: SAVED_STRATEGY,
  },
  incomplete: {
    roleId: ROLE_A,
    date: "2026-12-15",
    checkedAt: "2026-12-15T04:00:04.770Z",
    windowSource: "estimated",
    status: "incomplete",
    reserveCount: 2,
    used: null,
    remaining: null,
    plannedCount: 0,
    targets: [],
    strategy: SAVED_STRATEGY,
  },
  stale: {
    roleId: ROLE_A,
    date: "2026-12-15",
    checkedAt: "2026-12-15T04:00:04.772Z",
    windowSource: "estimated",
    status: "stale",
    reserveCount: 2,
    used: null,
    remaining: null,
    plannedCount: 0,
    targets: [],
    strategy: SAVED_STRATEGY,
  },
  outside_window: {
    roleId: ROLE_A,
    date: "2026-12-15",
    checkedAt: "2026-12-15T01:00:04.773Z",
    windowSource: "estimated",
    status: "outside_window",
    reserveCount: 2,
    used: null,
    remaining: null,
    plannedCount: 0,
    targets: [],
    strategy: SAVED_STRATEGY,
  },
};

test("all 10 B1 fixtures validate against contracts, preserve server order, map all 7 statuses & 11 reasons, and format BigInt teamPower losslessly", () => {
  assert.equal(CampStrategyRecordSchema.parse(FIXTURE_INITIAL).roleId, ROLE_A);
  assert.equal(CampStrategyRecordSchema.parse(FIXTURE_SAVED).roleId, ROLE_A);

  for (const [status, fixture] of Object.entries(FIXTURE_PREVIEWS)) {
    const parsed = CampStrategyPreviewSchema.parse(fixture);
    assert.equal(parsed.status, status);
    assert.ok(CAMP_STRATEGY_STATUS_META[parsed.status].label.length > 0);
    assert.ok(formatCampWindowSource(parsed.windowSource).includes("预计"));
    for (const target of parsed.targets) {
      assert.ok(CAMP_STRATEGY_REASON_META[target.reason].label.length > 0);
    }
  }

  // Server order preserved (NOT re-sorted by nodeId)
  assert.deepEqual(
    FIXTURE_PREVIEWS.ready.targets.map((t) => t.nodeId),
    [23, 3, 2, 24, 1, 4]
  );

  // All 11 target reasons have distinct labels
  const expectedReasons: Record<
    keyof typeof CAMP_STRATEGY_REASON_META,
    string
  > = {
    candidate: "候选",
    defeated: "已击破",
    duplicate: "重复目标",
    limit: "超出本轮上限",
    reserved: "保留次数",
    exhausted: "次数用尽",
    difficulty: "难度不符",
    rank: "级别不符",
    lane: "分路不符",
    lineup: "阵容不符",
    unknown: "资料不足",
  };
  for (const [reason, label] of Object.entries(expectedReasons)) {
    assert.equal(
      CAMP_STRATEGY_REASON_META[
        reason as keyof typeof CAMP_STRATEGY_REASON_META
      ].label,
      label
    );
  }

  // BigInt teamPower beyond Number.MAX_SAFE_INTEGER (9007199254740991) MUST stay exact
  assert.equal(
    formatCampTeamPower("9007199254741388"),
    "9,007,199,254,741,388"
  );
  assert.equal(
    formatCampTeamPower("9007199254741391"),
    "9,007,199,254,741,391"
  );
  assert.equal(
    formatCampTeamPower("9007199254741392"),
    "9,007,199,254,741,392"
  );
  assert.equal(
    formatCampTeamPower("123456789012345678901234567890123456789012"),
    "123,456,789,012,345,678,901,234,567,890,123,456,789,012"
  );

  // Separate 0 vs null ("未知") across all nullable metrics
  assert.equal(formatCampTeamPower("0"), "0");
  assert.equal(formatCampTeamPower(null), "未知");
  assert.equal(formatCampCount(0), "0");
  assert.equal(formatCampCount(null), "未知");
  assert.equal(formatCampWins(0), "0 胜");
  assert.equal(formatCampWins(null), "未知");
  assert.equal(formatCampEstimatedCampfire(0), "0");
  assert.equal(formatCampEstimatedCampfire(null), "未知");
  assert.equal(formatCampDifficulty(null), "未知");
  assert.equal(formatCampRank(null), "未知");
  assert.equal(formatCampLane(null), "未知");
});

test("B1 draft validation strictly rejects invalid reserve counts, empty multi-selects, and lineup parse errors without ever downgrading to []", () => {
  // Reserve count 0-10 strict integer check
  assert.deepEqual(parseCampStrategyReserveInput("0"), { ok: true, value: 0 });
  assert.deepEqual(parseCampStrategyReserveInput("10"), { ok: true, value: 10 });
  for (const bad of ["", "  ", "1e", "1e2", "-", "--", "-1", "1.5", "11", "+1", "abc"]) {
    assert.equal(parseCampStrategyReserveInput(bad).ok, false, `reserve=${bad}`);
  }

  // Target lineups: explicit "any" -> []
  assert.deepEqual(parseCampTargetLineupsInput("any", "吕布"), {
    ok: true,
    value: [],
  });

  // Target lineups: "custom" valid combinations
  assert.deepEqual(parseCampTargetLineupsInput("custom", "102, 117\n109 117"), {
    ok: true,
    value: [
      [102, 117],
      [109, 117],
    ],
  });

  // Target lineups: "custom" NEVER degrades errors or empty text to []
  for (const bad of [
    "",
    "   \n  ",
    "吕布",
    "核爆, 102",
    "0, 102",
    "-1, 102",
    "+102, 117",
    "1e2, 117",
    "1.5, 117",
    "0102, 117",
    "102, 102", // duplicate in group
    "101, 102, 103, 104, 105, 106", // >5 heroes in group
    Array.from({ length: 17 }, (_, i) => String(100 + i)).join("\n"), // >16 groups
  ]) {
    const res = parseCampTargetLineupsInput("custom", bad);
    assert.equal(res.ok, false, `lineups=${bad}`);
  }

  // Empty difficulties / ranks / lanes rejected
  const baseDraft = strategyToDraft(INITIAL_STRATEGY);
  assert.equal(
    validateCampStrategyDraft({ ...baseDraft, difficulties: [] }).ok,
    false
  );
  assert.equal(
    validateCampStrategyDraft({ ...baseDraft, ranks: [] }).ok,
    false
  );
  assert.equal(
    validateCampStrategyDraft({ ...baseDraft, lanes: [] }).ok,
    false
  );

  // Valid draft always sets petFallback: false
  const okRes = validateCampStrategyDraft(baseDraft);
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.strategy.petFallback, false);
    assert.equal(campStrategyEquals(okRes.strategy, INITIAL_STRATEGY), true);
  }
  assert.equal(isCampStrategyDraftDirty(baseDraft, INITIAL_STRATEGY), false);
  assert.equal(
    isCampStrategyDraftDirty({ ...baseDraft, reserveInput: "3" }, INITIAL_STRATEGY),
    true
  );
});

test("B1 API helpers send exact paths, CSRF headers, {strategy} / {strategy, expectedUpdatedAt}, and reject mismatched roleId", async () => {
  const originalFetch = globalThis.fetch;
  clearCsrfTokenCache();
  const calls: Array<{
    url: string;
    method: string;
    body?: string;
    csrf?: string | null;
  }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url === "/api/v1/auth/csrf") {
      return new Response(
        JSON.stringify({ ok: true, data: { csrfToken: "csrf_b1_token" } }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    const headers = new Headers(init?.headers);
    calls.push({
      url,
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? init.body : undefined,
      csrf: headers.get("X-CSRF-Token"),
    });

    if (calls.length === 1) {
      return new Response(
        JSON.stringify({ ok: true, data: FIXTURE_INITIAL }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (calls.length === 2) {
      return new Response(
        JSON.stringify({ ok: true, data: FIXTURE_SAVED }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (calls.length === 3) {
      return new Response(
        JSON.stringify({ ok: true, data: FIXTURE_PREVIEWS.ready }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    // 4th call returns wrong roleId
    return new Response(
      JSON.stringify({
        ok: true,
        data: { ...FIXTURE_PREVIEWS.ready, roleId: ROLE_B },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const loaded = await fetchCampStrategy(ROLE_A);
    assert.equal(loaded.updatedAt, FIXTURE_INITIAL.updatedAt);
    assert.equal(calls[0]?.method, "GET");
    assert.equal(calls[0]?.url, `/api/v1/game/roles/${ROLE_A}/camp/strategy`);

    const saved = await saveCampStrategy(ROLE_A, {
      strategy: SAVED_STRATEGY,
      expectedUpdatedAt: FIXTURE_INITIAL.updatedAt,
    });
    assert.equal(saved.updatedAt, FIXTURE_SAVED.updatedAt);
    assert.equal(calls[1]?.method, "PUT");
    assert.equal(calls[1]?.url, `/api/v1/game/roles/${ROLE_A}/camp/strategy`);
    assert.equal(calls[1]?.csrf, "csrf_b1_token");
    assert.equal(
      calls[1]?.body,
      JSON.stringify({
        strategy: SAVED_STRATEGY,
        expectedUpdatedAt: FIXTURE_INITIAL.updatedAt,
      })
    );

    const preview = await fetchCampStrategyPreview(ROLE_A, {
      strategy: SAVED_STRATEGY,
    });
    assert.equal(preview.status, "ready");
    assert.equal(calls[2]?.method, "POST");
    assert.equal(
      calls[2]?.url,
      `/api/v1/game/roles/${ROLE_A}/camp/strategy/preview`
    );
    assert.equal(calls[2]?.csrf, "csrf_b1_token");
    assert.equal(calls[2]?.body, JSON.stringify({ strategy: SAVED_STRATEGY }));

    await assert.rejects(
      () => fetchCampStrategyPreview(ROLE_A, { strategy: SAVED_STRATEGY }),
      /不一致/
    );
  } finally {
    globalThis.fetch = originalFetch;
    clearCsrfTokenCache();
  }
});

test("CampStrategyController blocks defaults on GET failure, isolates roles, handles timeout, and clears preview on edit/loading/error/mismatch/close", async () => {
  let loadCalls = 0;
  let previewCalls = 0;
  let lastPreviewSignal: AbortSignal | null = null;
  let resolveSlowPreview: ((value: CampStrategyPreview) => void) | null = null;

  const states: CampStrategyState[] = [];
  const ctrl = createCampStrategyController({
    initialRoleId: ROLE_A,
    loadStrategy: async (roleId) => {
      loadCalls += 1;
      if (loadCalls === 1) {
        throw new ApiClientError("后端暂时异常", {
          status: 502,
          code: "INTERNAL_ERROR",
        });
      }
      return { ...FIXTURE_INITIAL, roleId };
    },
    saveStrategy: async () => FIXTURE_SAVED,
    previewStrategy: (_roleId, _req, signal) => {
      previewCalls += 1;
      lastPreviewSignal = signal;
      if (previewCalls === 1) {
        // Preview works even when draft.enabled === false!
        return Promise.resolve({
          ...FIXTURE_PREVIEWS.ready,
          strategy: INITIAL_STRATEGY,
        });
      }
      if (previewCalls === 2) {
        return new Promise<CampStrategyPreview>((resolve) => {
          resolveSlowPreview = resolve;
        });
      }
      if (previewCalls === 3) {
        return Promise.reject(
          new ApiClientError("上游异常", {
            status: 502,
            code: "PROTOCOL_ERROR",
          })
        );
      }
      if (previewCalls === 4) {
        // Mismatched echoed strategy
        return Promise.resolve({
          ...FIXTURE_PREVIEWS.ready,
          strategy: SAVED_STRATEGY,
        });
      }
      return Promise.resolve({
        ...FIXTURE_PREVIEWS.incomplete,
        roleId: _roleId,
        strategy: _req.strategy,
      });
    },
    onStateChange: (s) => states.push(s),
  });

  // 1. Initial GET failure MUST NOT populate defaults; save & preview blocked with 0 calls
  assert.equal(await ctrl.load(), false);
  assert.equal(ctrl.getState().loadStatus, "error");
  assert.equal(ctrl.getState().draft, null);
  assert.equal(ctrl.getState().serverRecord, null);
  assert.equal(await ctrl.save(), false);
  assert.equal(await ctrl.preview(), false);
  assert.equal(previewCalls, 0);

  // 2. Manual reload succeeds; preview does NOT auto-run
  assert.equal(await ctrl.load(), true);
  assert.equal(ctrl.getState().loadStatus, "ready");
  assert.equal(ctrl.getState().draft?.enabled, false);
  assert.equal(previewCalls, 0);

  // 3. Invalid input blocks preview with zero network requests
  ctrl.updateDraft((d) => ({ ...d, reserveInput: "1e2" }));
  assert.equal(await ctrl.preview(), false);
  assert.equal(previewCalls, 0);
  assert.ok(ctrl.getState().validationErrors.reserveInput);
  ctrl.updateDraft((d) => ({ ...d, reserveInput: "0" }));

  // 4. Preview succeeds even while strategy is disabled (enabled=false)
  assert.equal(await ctrl.preview(), true);
  assert.equal(previewCalls, 1);
  assert.equal(ctrl.getState().previewData?.plannedCount, 2);

  // 5. Editing draft immediately clears old candidates
  ctrl.updateDraft((d) => ({ ...d, reserveInput: "1" }));
  assert.equal(ctrl.getState().previewData, null);
  ctrl.updateDraft((d) => ({ ...d, reserveInput: "0" }));

  // 6. Slow preview deduplicates double click, and editing mid-flight aborts it & ignores late response
  const pSlow = ctrl.preview();
  const pDup = ctrl.preview();
  assert.equal(previewCalls, 2);
  assert.equal(await pDup, false);
  const slowSignal = lastPreviewSignal!;
  assert.equal(slowSignal.aborted, false);

  ctrl.updateDraft((d) => ({ ...d, reserveInput: "2" }));
  assert.equal(slowSignal.aborted, true);
  resolveSlowPreview!({ ...FIXTURE_PREVIEWS.ready, strategy: INITIAL_STRATEGY });
  assert.equal(await pSlow, false);
  assert.equal(ctrl.getState().previewData, null);

  // 7. 502 error clears old candidates and does not auto-retry
  assert.equal(await ctrl.preview(), false);
  assert.equal(previewCalls, 3);
  assert.equal(ctrl.getState().previewData, null);
  assert.ok(ctrl.getState().previewError?.includes("502"));

  // 8. Mismatched echoed strategy is rejected and clears preview
  assert.equal(await ctrl.preview(), false);
  assert.equal(previewCalls, 4);
  assert.equal(ctrl.getState().previewData, null);
  assert.ok(ctrl.getState().previewError?.includes("草稿不匹配"));

  // 9. Manual retry succeeds with incomplete status
  assert.equal(await ctrl.preview(), true);
  assert.equal(previewCalls, 5);
  assert.equal(ctrl.getState().previewData?.status, "incomplete");
  assert.equal(ctrl.getState().previewData?.used, null);

  // 10. Role switch clears draft, version, and preview completely
  ctrl.setRole(ROLE_B);
  assert.equal(ctrl.getRoleId(), ROLE_B);
  assert.equal(ctrl.getState().draft, null);
  assert.equal(ctrl.getState().serverRecord, null);
  assert.equal(ctrl.getState().previewData, null);
  assert.equal(ctrl.getState().loadStatus, "idle");

  // 11. Close/dispose suppresses further emits
  const countBeforeDispose = states.length;
  ctrl.dispose();
  assert.equal(await ctrl.load(), false);
  assert.equal(states.length, countBeforeDispose);
});

test("CampStrategyController handles preview timeout without auto-retry and recovers on manual retry", async () => {
  let attempt = 0;
  const ctrl = createCampStrategyController({
    initialRoleId: ROLE_A,
    previewTimeoutMs: 25,
    loadStrategy: async () => FIXTURE_INITIAL,
    saveStrategy: async () => FIXTURE_SAVED,
    previewStrategy: (_roleId, req, signal) => {
      attempt += 1;
      if (attempt === 1) {
        return new Promise<CampStrategyPreview>((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      }
      return Promise.resolve({
        ...FIXTURE_PREVIEWS.outside_window,
        strategy: req.strategy,
      });
    },
    onStateChange: () => {},
  });

  await ctrl.load();
  assert.equal(await ctrl.preview(), false);
  assert.equal(attempt, 1);
  assert.equal(ctrl.getState().previewData, null);
  assert.ok(ctrl.getState().previewError?.includes("超时"));

  // Manual retry succeeds
  assert.equal(await ctrl.preview(), true);
  assert.equal(attempt, 2);
  assert.equal(ctrl.getState().previewData?.status, "outside_window");
  ctrl.dispose();
});

test("CampStrategyController handles 409 conflicts, consecutive 409s, invalid 409 details, adopt latest, and explicit retry without auto-overwriting", async () => {
  let saveCalls = 0;
  const sentExpectedVersions: string[] = [];

  const ctrl = createCampStrategyController({
    initialRoleId: ROLE_A,
    loadStrategy: async () => FIXTURE_INITIAL,
    saveStrategy: async (_roleId, payload) => {
      saveCalls += 1;
      sentExpectedVersions.push(payload.expectedUpdatedAt);
      if (saveCalls === 1) {
        // 1st 409 with valid server record (FIXTURE_SAVED)
        throw new ApiClientError("营地策略已更新，请重新核对", {
          status: 409,
          code: "CONFLICT",
          details: [FIXTURE_SAVED],
        });
      }
      if (saveCalls === 2) {
        // Consecutive 409 with newer server record (FIXTURE_SAVED_V3)
        throw new ApiClientError("营地策略再次被更新，请重新核对", {
          status: 409,
          code: "CONFLICT",
          details: [FIXTURE_SAVED_V3],
        });
      }
      if (saveCalls === 3) {
        // 409 with mismatched roleId in details[0] -> must be rejected as invalidDetails
        throw new ApiClientError("版本冲突", {
          status: 409,
          code: "CONFLICT",
          details: [{ ...FIXTURE_SAVED_V3, roleId: ROLE_B }],
        });
      }
      // 4th call succeeds with updated version
      return {
        roleId: ROLE_A,
        strategy: payload.strategy,
        updatedAt: "2026-12-15T04:01:00.000Z",
      };
    },
    previewStrategy: async () => FIXTURE_PREVIEWS.ready,
    onStateChange: () => {},
  });

  await ctrl.load();

  // User edits draft locally
  ctrl.updateDraft((d) => ({
    ...d,
    enabled: true,
    reserveInput: "5",
    lineupMode: "custom",
    lineupsText: "102, 117\n109, 117",
    order: "closest_break",
  }));

  // 1st save hits 409 -> draft MUST remain untouched, latestRecord parsed & roleId matched
  assert.equal(await ctrl.save(), false);
  assert.equal(saveCalls, 1);
  assert.equal(sentExpectedVersions[0], FIXTURE_INITIAL.updatedAt);
  assert.equal(ctrl.getState().draft?.reserveInput, "5");
  assert.equal(ctrl.getState().draft?.order, "closest_break");
  assert.equal(
    ctrl.getState().conflict?.latestRecord?.updatedAt,
    FIXTURE_SAVED.updatedAt
  );
  assert.equal(ctrl.getState().conflict?.invalidDetails, false);

  // Explicit retry against 1st conflict version hits consecutive 409!
  assert.equal(
    await ctrl.save({
      expectedUpdatedAt: ctrl.getState().conflict?.latestRecord?.updatedAt,
    }),
    false
  );
  assert.equal(saveCalls, 2);
  assert.equal(sentExpectedVersions[1], FIXTURE_SAVED.updatedAt);
  // Draft STILL untouched, conflict upgraded to v3!
  assert.equal(ctrl.getState().draft?.reserveInput, "5");
  assert.equal(
    ctrl.getState().conflict?.latestRecord?.updatedAt,
    FIXTURE_SAVED_V3.updatedAt
  );

  // Next retry hits 409 with wrong roleId in details[0] -> invalidDetails=true, latestRecord=null, draft preserved
  assert.equal(
    await ctrl.save({
      expectedUpdatedAt: ctrl.getState().conflict?.latestRecord?.updatedAt,
    }),
    false
  );
  assert.equal(saveCalls, 3);
  assert.equal(ctrl.getState().draft?.reserveInput, "5");
  assert.equal(ctrl.getState().conflict?.latestRecord, null);
  assert.equal(ctrl.getState().conflict?.invalidDetails, true);

  // Explicit retry with known latest version succeeds and updates serverRecord.updatedAt
  assert.equal(
    await ctrl.save({ expectedUpdatedAt: FIXTURE_SAVED_V3.updatedAt }),
    true
  );
  assert.equal(saveCalls, 4);
  assert.equal(ctrl.getState().conflict, null);
  assert.equal(
    ctrl.getState().serverRecord?.updatedAt,
    "2026-12-15T04:01:00.000Z"
  );
  assert.equal(ctrl.getState().serverRecord?.strategy.reserveCount, 5);
  assert.equal(ctrl.getState().serverRecord?.strategy.order, "closest_break");

  // Also test adoptConflictRecord() helper path directly
  const validConflict = extractCampStrategyConflict(
    new ApiClientError("已更新", {
      status: 409,
      code: "CONFLICT",
      details: [FIXTURE_SAVED],
    }),
    ROLE_A
  );
  assert.equal(validConflict?.latestRecord?.updatedAt, FIXTURE_SAVED.updatedAt);

  const invalidConflict = extractCampStrategyConflict(
    new ApiClientError("已更新", {
      status: 409,
      code: "CONFLICT",
      details: [{ broken: true }],
    }),
    ROLE_A
  );
  assert.equal(invalidConflict?.latestRecord, null);
  assert.equal(invalidConflict?.invalidDetails, true);

  ctrl.dispose();
});

test("CampStrategyController adoptConflictRecord replaces draft and serverRecord cleanly with validated latestRecord", async () => {
  const ctrl = createCampStrategyController({
    initialRoleId: ROLE_A,
    loadStrategy: async () => FIXTURE_INITIAL,
    saveStrategy: async () => {
      throw new ApiClientError("营地策略已更新，请重新核对", {
        status: 409,
        code: "CONFLICT",
        details: [FIXTURE_SAVED],
      });
    },
    previewStrategy: async () => FIXTURE_PREVIEWS.ready,
    onStateChange: () => {},
  });

  await ctrl.load();
  ctrl.updateDraft((d) => ({ ...d, enabled: true, reserveInput: "9" }));
  assert.equal(await ctrl.save(), false);
  assert.equal(ctrl.getState().draft?.reserveInput, "9");
  assert.equal(
    ctrl.getState().conflict?.latestRecord?.updatedAt,
    FIXTURE_SAVED.updatedAt
  );

  ctrl.adoptConflictRecord();
  assert.equal(ctrl.getState().conflict, null);
  assert.equal(ctrl.getState().serverRecord?.updatedAt, FIXTURE_SAVED.updatedAt);
  assert.equal(ctrl.getState().draft?.reserveInput, "2");
  assert.equal(ctrl.getState().draft?.lineupMode, "custom");
  assert.equal(ctrl.getState().draft?.lineupsText, "102, 117\n109, 117");
  assert.equal(ctrl.getState().draft?.order, "lowest_power");
  ctrl.dispose();
});

test("B1 camp strategy remains independent from the 155 role-settings catalog", () => {
  assert.equal(ROLE_TASK_SETTINGS_CATALOG.length, 155);
  assert.equal(
    ROLE_TASK_SETTINGS_CATALOG.some((item) => item.key.includes("campStrategy")),
    false
  );
});

test("B1-01: resetDraftToServer handles normal reset, 409 conflict reset (including consecutive 409), and invalid 409 details safely without stale rollback or writes", async () => {
  let loadCalls = 0;
  let saveCalls = 0;
  const sentVersions: string[] = [];

  const remoteV2: CampStrategyRecord = {
    roleId: ROLE_A,
    strategy: {
      enabled: true,
      difficulties: ["hard"],
      ranks: ["general"],
      lanes: ["bottom"],
      reserveCount: 8,
      targetLineups: [[109, 117]],
      order: "highest_campfire",
      petFallback: false,
    },
    updatedAt: "2026-12-15T04:05:00.000Z",
  };

  const remoteV3: CampStrategyRecord = {
    roleId: ROLE_A,
    strategy: {
      ...remoteV2.strategy,
      reserveCount: 6,
      lanes: ["top"],
    },
    updatedAt: "2026-12-15T04:06:00.000Z",
  };

  const ctrl = createCampStrategyController({
    initialRoleId: ROLE_A,
    loadStrategy: async () => {
      loadCalls += 1;
      return FIXTURE_INITIAL;
    },
    saveStrategy: async (_roleId, payload) => {
      saveCalls += 1;
      sentVersions.push(payload.expectedUpdatedAt);
      if (saveCalls === 1) {
        throw new ApiClientError("营地策略已更新，请重新核对", {
          status: 409,
          code: "CONFLICT",
          details: [remoteV2],
        });
      }
      if (saveCalls === 2) {
        throw new ApiClientError("营地策略再次更新，请重新核对", {
          status: 409,
          code: "CONFLICT",
          details: [remoteV3],
        });
      }
      return {
        roleId: ROLE_A,
        strategy: payload.strategy,
        updatedAt: "2026-12-15T04:07:00.000Z",
      };
    },
    previewStrategy: async () => FIXTURE_PREVIEWS.ready,
    onStateChange: () => {},
  });

  await ctrl.load();
  assert.equal(loadCalls, 1);

  // 1. Normal reset (no conflict): resets to serverRecord with zero writes/reads
  ctrl.updateDraft((d) => ({ ...d, reserveInput: "3" }));
  ctrl.resetDraftToServer();
  assert.equal(ctrl.getState().draft?.reserveInput, "0");
  assert.equal(loadCalls, 1);
  assert.equal(saveCalls, 0);

  // 2. Conflict (409) -> resetDraftToServer MUST adopt remoteV2 (NOT stale FIXTURE_INITIAL!), zero writes
  ctrl.updateDraft((d) => ({ ...d, reserveInput: "3" }));
  assert.equal(await ctrl.save(), false);
  assert.equal(saveCalls, 1);
  assert.equal(ctrl.getState().conflict?.latestRecord?.updatedAt, remoteV2.updatedAt);

  // Consecutive 409 -> upgrades conflict to remoteV3
  assert.equal(
    await ctrl.save({ expectedUpdatedAt: remoteV2.updatedAt }),
    false
  );
  assert.equal(saveCalls, 2);
  assert.equal(ctrl.getState().conflict?.latestRecord?.updatedAt, remoteV3.updatedAt);

  // Calling resetDraftToServer during conflict adopts remoteV3 atomically, with zero writes/reads
  ctrl.resetDraftToServer();
  assert.equal(loadCalls, 1);
  assert.equal(saveCalls, 2);
  assert.equal(ctrl.getState().conflict, null);
  assert.equal(ctrl.getState().serverRecord?.updatedAt, remoteV3.updatedAt);
  assert.equal(ctrl.getState().draft?.enabled, true);
  assert.equal(ctrl.getState().draft?.reserveInput, "6");
  assert.deepEqual(ctrl.getState().draft?.lanes, ["top"]);

  // Subsequent explicit save uses the adopted remoteV3.updatedAt!
  ctrl.updateDraft((d) => ({ ...d, reserveInput: "4" }));
  assert.equal(await ctrl.save(), true);
  assert.equal(saveCalls, 3);
  assert.equal(sentVersions[2], remoteV3.updatedAt);

  // 3. Invalid 409 details: resetDraftToServer MUST keep conflict & NOT revert to stale record
  const invalidCtrl = createCampStrategyController({
    initialRoleId: ROLE_A,
    loadStrategy: async () => FIXTURE_INITIAL,
    saveStrategy: async () => {
      throw new ApiClientError("版本冲突", {
        status: 409,
        code: "CONFLICT",
        details: [{ ...remoteV2, roleId: ROLE_B }],
      });
    },
    previewStrategy: async () => FIXTURE_PREVIEWS.ready,
    onStateChange: () => {},
  });

  await invalidCtrl.load();
  invalidCtrl.updateDraft((d) => ({ ...d, reserveInput: "3" }));
  assert.equal(await invalidCtrl.save(), false);
  assert.equal(invalidCtrl.getState().conflict?.invalidDetails, true);

  invalidCtrl.resetDraftToServer();
  // Conflict stays active, draft NOT silently reverted to stale 0
  assert.ok(invalidCtrl.getState().conflict !== null);
  assert.equal(invalidCtrl.getState().draft?.reserveInput, "3");
  assert.ok(invalidCtrl.getState().saveError?.includes("重新读取"));

  // Role switch clears conflict cleanly
  invalidCtrl.setRole(ROLE_B);
  assert.equal(invalidCtrl.getState().conflict, null);
  assert.equal(invalidCtrl.getState().draft, null);

  ctrl.dispose();
  invalidCtrl.dispose();
});

test("B1-02: diffCampStrategyDraftWithServer exposes full filter diffs including same-count lineups, permutations, and full vs partial selections", () => {
  const localDraft = strategyToDraft({
    enabled: false,
    difficulties: ["easy", "hard", "inferno"],
    ranks: ["commander", "general", "vanguard"],
    lanes: ["top", "middle", "bottom"],
    reserveCount: 3,
    targetLineups: [[101, 117]],
    order: "node",
    petFallback: false,
  });

  const serverLatest: CampStrategy = {
    enabled: false,
    difficulties: ["inferno"],
    ranks: ["commander"],
    lanes: ["bottom"],
    reserveCount: 0,
    targetLineups: [[109, 117]],
    order: "node",
    petFallback: false,
  };

  const diffs = diffCampStrategyDraftWithServer(localDraft, serverLatest);
  const byKey = new Map(diffs.map((item) => [item.key, item]));

  assert.equal(byKey.get("enabled")?.changed, false);
  assert.equal(byKey.get("order")?.changed, false);
  assert.equal(byKey.get("difficulties")?.changed, true);
  assert.ok(byKey.get("difficulties")?.localValue.includes("全部"));
  assert.equal(byKey.get("difficulties")?.serverValue, "炼狱");

  assert.equal(byKey.get("ranks")?.changed, true);
  assert.equal(byKey.get("ranks")?.serverValue, "统帅");

  assert.equal(byKey.get("lanes")?.changed, true);
  assert.equal(byKey.get("lanes")?.serverValue, "下路");

  assert.equal(byKey.get("reserveCount")?.changed, true);
  assert.equal(byKey.get("reserveCount")?.localValue, "3 次");
  assert.equal(byKey.get("reserveCount")?.serverValue, "0 次");

  // Same group count (1 group), different hero IDs MUST be flagged as changed and display exact IDs!
  assert.equal(byKey.get("targetLineups")?.changed, true);
  assert.ok(byKey.get("targetLineups")?.localValue.includes("101 + 117"));
  assert.ok(byKey.get("targetLineups")?.serverValue.includes("109 + 117"));

  // Same hero IDs in different permutation -> semantically identical (changed: false)
  const permutedDraft = strategyToDraft({
    ...SAVED_STRATEGY,
    targetLineups: [
      [117, 109],
      [117, 102],
    ],
  });
  const permutedDiffs = diffCampStrategyDraftWithServer(
    permutedDraft,
    SAVED_STRATEGY
  );
  assert.equal(
    permutedDiffs.find((d) => d.key === "targetLineups")?.changed,
    false
  );

  // Long 5-hero safe integer combination (B1-03 data check) parses & formats intact
  const longLineupInput =
    "1234567890123456, 1234567890123457, 1234567890123458, 1234567890123459, 1234567890123460";
  const parsedLong = parseCampTargetLineupsInput("custom", longLineupInput);
  assert.equal(parsedLong.ok, true);
  if (parsedLong.ok) {
    const formatted = formatCampTargetLineupsSummary(parsedLong.value);
    assert.ok(formatted.includes("1234567890123456"));
    assert.ok(formatted.includes("1234567890123460"));
  }
});

test("B1-04: malformed HTTP 200 responses and Zod errors map to concise Chinese messages without leaking raw Zod JSON", async () => {
  const originalFetch = globalThis.fetch;
  clearCsrfTokenCache();
  let mode: "load" | "save" | "preview" = "preview";

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url === "/api/v1/auth/csrf") {
      return new Response(
        JSON.stringify({ ok: true, data: { csrfToken: "csrf_b1_bad" } }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (mode === "preview") {
      return new Response(
        JSON.stringify({
          ok: true,
          data: {
            ...FIXTURE_PREVIEWS.ready,
            targets: [
              { ...FIXTURE_PREVIEWS.ready.targets[0], nodeId: -1 },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (mode === "save") {
      return new Response(
        JSON.stringify({
          ok: true,
          data: { roleId: ROLE_A, strategy: { broken: true }, updatedAt: "bad" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response(
      JSON.stringify({
        ok: true,
        data: { roleId: "not-a-uuid", strategy: null },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    // 1. Preview malformed response (targets[0].nodeId = -1)
    mode = "preview";
    await assert.rejects(
      () => fetchCampStrategyPreview(ROLE_A, { strategy: SAVED_STRATEGY }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.ok(err.message.includes("格式异常"));
        assert.equal(err.message.includes("too_small"), false);
        assert.equal(err.message.includes('"code"'), false);
        return true;
      }
    );

    // 2. Save malformed response -> prompts user to reload first, no raw Zod JSON
    mode = "save";
    await assert.rejects(
      () =>
        saveCampStrategy(ROLE_A, {
          strategy: SAVED_STRATEGY,
          expectedUpdatedAt: FIXTURE_INITIAL.updatedAt,
        }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.ok(err.message.includes("重读配置"));
        assert.equal(err.message.includes('"code"'), false);
        return true;
      }
    );

    // 3. Load malformed response -> concise Chinese error
    mode = "load";
    await assert.rejects(
      () => fetchCampStrategy(ROLE_A),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.ok(err.message.includes("格式异常"));
        assert.equal(err.message.includes('"code"'), false);
        return true;
      }
    );

    // 4. Direct ZodError fallback in formatCampStrategyError
    const fakeZodError = new Error(
      '[{"origin":"number","code":"too_small","path":["targets",0,"nodeId"],"message":"Too small"}]'
    );
    fakeZodError.name = "ZodError";
    const previewMsg = formatCampStrategyError(fakeZodError, "preview");
    const saveMsg = formatCampStrategyError(fakeZodError, "save");
    const loadMsg = formatCampStrategyError(fakeZodError, "load");
    assert.ok(previewMsg.includes("格式异常") && !previewMsg.includes("too_small"));
    assert.ok(saveMsg.includes("重读配置") && !saveMsg.includes("too_small"));
    assert.ok(loadMsg.includes("格式异常") && !loadMsg.includes("too_small"));
  } finally {
    globalThis.fetch = originalFetch;
    clearCsrfTokenCache();
  }
});

test("camp petFallback requires enabled=true, resets cleanly when disabled, and appears in conflict diff", () => {
  const enabledDraft = strategyToDraft({
    ...SAVED_STRATEGY,
    enabled: true,
    petFallback: true,
  });
  const okRes = validateCampStrategyDraft(enabledDraft);
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.strategy.petFallback, true);
  }

  // When strategy enabled is false, petFallback is normalized to false
  const disabledDraft = {
    ...enabledDraft,
    enabled: false,
    petFallback: true,
  };
  const disabledRes = validateCampStrategyDraft(disabledDraft);
  assert.equal(disabledRes.ok, true);
  if (disabledRes.ok) {
    assert.equal(disabledRes.strategy.petFallback, false);
  }

  // Conflict diff detects petFallback difference
  const diffs = diffCampStrategyDraftWithServer(enabledDraft, SAVED_STRATEGY);
  assert.ok(diffs.some((d) => d.key === "petFallback"));
});

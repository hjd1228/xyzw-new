import test from "node:test";
import assert from "node:assert/strict";
import {
  PUSH_LOG_CATEGORY_LABELS,
  PushLineupPreviewSchema,
  PushLineupRecordSchema,
  PushLogsSchema,
  type PushLineupPreview,
  type PushLineupRecord,
  type PushLineups,
  type PushLogs,
} from "@xyzw/contracts";
import { ApiClientError, clearCsrfTokenCache } from "@/lib/api-client";
import { ROLE_TASK_SETTINGS_CATALOG } from "@/features/role-settings/catalog";
import {
  fetchPushLineupPreview,
  fetchPushLineups,
  fetchPushLogs,
  savePushLineups,
} from "./api";
import {
  PUSH_LOG_CATEGORY_META,
  PUSH_LOG_CATEGORY_OPTIONS,
  PUSH_PREVIEW_STATUS_META,
  PUSH_SLOT_STATUS_META,
  buildPushLogsCsvFilename,
  buildPushLogsQuery,
  canExportPushLogsCsv,
  createPushLineupsController,
  createPushLogsController,
  diffPushLineupsDraftWithServer,
  doesLogsCoverTerminalSnapshot,
  extractPushLogsRunSnapshot,
  formatPushBoss,
  formatPushError,
  formatPushHeroCount,
  formatPushLevel,
  formatPushLogStage,
  getPushLogsSyncKey,
  parsePushSlotInput,
  pushLineupsEquals,
  pushLineupsToDraft,
  resolvePushLogsViewState,
  validatePushLineupsDraft,
  type PushLineupsState,
} from "./pushSpecial";

const ROLE_A = "30000000-0000-4000-8000-000000000001";
const ROLE_B = "30000000-0000-4000-8000-000000000002";
const RUN_ID = "64989cb6-abfe-45e7-9003-2008dd6f57f3";

const INITIAL_LINEUPS: PushLineups = {
  enabled: false,
  main: null,
  huatuo: null,
  dongzhuo: null,
  weiweiyu: null,
};

const SAVED_LINEUPS: PushLineups = {
  enabled: true,
  main: 1,
  huatuo: 2,
  dongzhuo: 3,
  weiweiyu: null,
};

const SAVED_LINEUPS_V3: PushLineups = {
  enabled: true,
  main: 1,
  huatuo: 2,
  dongzhuo: 4,
  weiweiyu: 6,
};

// Mirroring all 11 offline Fastify fixtures from xyzw-b2-handoff/push-fixtures.json
// with synthetic role UUIDs substituted (including 409 details[0].roleId).
const FIXTURE_INITIAL: PushLineupRecord = {
  roleId: ROLE_A,
  lineups: INITIAL_LINEUPS,
  updatedAt: "2026-12-15T03:41:24.171Z",
};

const FIXTURE_SAVED: PushLineupRecord = {
  roleId: ROLE_A,
  lineups: SAVED_LINEUPS,
  updatedAt: "2026-12-15T03:41:24.177Z",
};

const FIXTURE_SAVED_V3: PushLineupRecord = {
  roleId: ROLE_A,
  lineups: SAVED_LINEUPS_V3,
  updatedAt: "2026-12-15T03:42:00.000Z",
};

const SAMPLE_SLOTS: PushLineupPreview["slots"] = [
  { teamId: 1, status: "usable", heroCount: 1 },
  { teamId: 2, status: "usable", heroCount: 1 },
  { teamId: 3, status: "usable", heroCount: 1 },
  { teamId: 4, status: "unknown", heroCount: 1 },
  { teamId: 5, status: "locked", heroCount: null },
  { teamId: 6, status: "empty", heroCount: 0 },
];

const FIXTURE_PREVIEWS: Record<PushLineupPreview["status"], PushLineupPreview> = {
  keep: {
    roleId: ROLE_A,
    checkedAt: "2026-12-15T03:41:24.188Z",
    lineups: SAVED_LINEUPS,
    level: 290,
    boss: "main",
    active: 1,
    target: 1,
    returnTo: 1,
    status: "keep",
    slots: SAMPLE_SLOTS,
  },
  switch: {
    roleId: ROLE_A,
    checkedAt: "2026-12-15T03:41:24.191Z",
    lineups: SAVED_LINEUPS,
    level: 290,
    boss: "huatuo",
    active: 1,
    target: 2,
    returnTo: 1,
    status: "switch",
    slots: SAMPLE_SLOTS,
  },
  unknown_stage: {
    roleId: ROLE_A,
    checkedAt: "2026-12-15T03:41:24.194Z",
    lineups: SAVED_LINEUPS,
    level: 290,
    boss: null,
    active: 1,
    target: null,
    returnTo: 1,
    status: "unknown_stage",
    slots: SAMPLE_SLOTS,
  },
  unavailable: {
    roleId: ROLE_A,
    checkedAt: "2026-12-15T03:41:24.196Z",
    lineups: { ...SAVED_LINEUPS, huatuo: 5 },
    level: 290,
    boss: "huatuo",
    active: 1,
    target: 5,
    returnTo: 1,
    status: "unavailable",
    slots: SAMPLE_SLOTS,
  },
};

const FIXTURE_NO_LOGS: PushLogs = {
  roleId: ROLE_A,
  runId: null,
  items: [],
  csv: null,
  truncated: false,
};

const FIXTURE_RESULTS_CSV =
  '\uFEFF"序号","时间（UTC）","类别","级别","日志内容","关卡"\r\n' +
  '"1","2026-12-15T03:41:25.207Z","挑战结果","info","通过第 290 关","290"\r\n' +
  '"2","2026-12-15T03:41:26.217Z","挑战结果","error","第 291 关挑战未通过","291"\r\n';

const FIXTURE_RESULTS_LOGS: PushLogs = {
  roleId: ROLE_A,
  runId: RUN_ID,
  items: [
    {
      id: "2c2c7f74-6f34-446a-a89a-acf97a484b63",
      runId: RUN_ID,
      level: "info",
      message: "通过第 290 关",
      createdAt: "2026-12-15T03:41:25.207Z",
      category: "result",
      stage: 290,
    },
    {
      id: "97db934e-9a97-48a2-a9d2-8ebc2be9ac67",
      runId: RUN_ID,
      level: "error",
      message: "第 291 关挑战未通过",
      createdAt: "2026-12-15T03:41:26.217Z",
      category: "result",
      stage: 291,
    },
  ],
  csv: FIXTURE_RESULTS_CSV,
  truncated: false,
};

const FIXTURE_LINEUP_LOGS: PushLogs = {
  roleId: ROLE_A,
  runId: RUN_ID,
  items: [
    {
      id: "e15d8399-75f4-4255-9ae7-995c62347bfd",
      runId: RUN_ID,
      level: "info",
      message: "已确认卡槽 1 及阵容",
      createdAt: "2026-12-15T03:41:25.209Z",
      category: "lineup",
      stage: 290,
    },
  ],
  csv: '\uFEFF"序号","时间（UTC）","类别","级别","日志内容","关卡"\r\n"1","2026-12-15T03:41:25.209Z","阵容切换","info","已确认卡槽 1 及阵容","290"\r\n',
  truncated: true,
};

test("all 11 B2 fixtures validate against contracts and map all 4 preview statuses, 4 slot statuses, 5 log categories, and 0 vs null cleanly", () => {
  assert.equal(PushLineupRecordSchema.parse(FIXTURE_INITIAL).roleId, ROLE_A);
  assert.equal(PushLineupRecordSchema.parse(FIXTURE_SAVED).roleId, ROLE_A);
  assert.equal(PushLogsSchema.parse(FIXTURE_NO_LOGS).runId, null);
  assert.equal(PushLogsSchema.parse(FIXTURE_RESULTS_LOGS).items.length, 2);
  assert.equal(PushLogsSchema.parse(FIXTURE_LINEUP_LOGS).truncated, true);

  for (const [status, fixture] of Object.entries(FIXTURE_PREVIEWS)) {
    const parsed = PushLineupPreviewSchema.parse(fixture);
    assert.equal(parsed.status, status);
    assert.ok(PUSH_PREVIEW_STATUS_META[parsed.status].label.length > 0);
    assert.equal(parsed.slots.length, 6);
    for (const slot of parsed.slots) {
      assert.ok(PUSH_SLOT_STATUS_META[slot.status].label.length > 0);
    }
  }

  // Never treat unknown boss (null) as confirmed main line!
  assert.equal(formatPushBoss(null), "未知");
  assert.equal(formatPushBoss("main"), "主线常规");
  assert.equal(formatPushBoss("huatuo"), "华佗");
  assert.equal(formatPushBoss("dongzhuo"), "董卓");
  assert.equal(formatPushBoss("weiweiyu"), "畏尾鱼");

  // Distinguish valid 0 from null ("未知")
  assert.equal(formatPushHeroCount(0), "0 名");
  assert.equal(formatPushHeroCount(null), "未知");
  assert.equal(formatPushLevel(null), "未知");
  assert.equal(formatPushLevel(290), "第 290 关");
  assert.equal(formatPushLogStage(0), "第 0 关");
  assert.equal(formatPushLogStage(null), "未知");

  // All 5 log categories stay synced with @xyzw/contracts PUSH_LOG_CATEGORY_LABELS
  for (const [key, label] of Object.entries(PUSH_LOG_CATEGORY_LABELS)) {
    assert.equal(
      PUSH_LOG_CATEGORY_META[key as keyof typeof PUSH_LOG_CATEGORY_LABELS].label,
      label
    );
    assert.equal(
      PUSH_LOG_CATEGORY_OPTIONS.find((opt) => opt.value === key)?.label,
      label
    );
  }
});

test("B2 draft validation enforces 1-6 slots, requires at least one slot when enabled, and diffs all 5 fields cleanly", () => {
  // Slot parser accepts "" or 1..6 only
  assert.deepEqual(parsePushSlotInput(""), { ok: true, value: null });
  for (const n of ["1", "2", "3", "4", "5", "6"]) {
    assert.deepEqual(parsePushSlotInput(n), { ok: true, value: Number(n) });
  }
  for (const bad of ["0", "7", "-1", "1.5", "1e2", "abc"]) {
    assert.equal(parsePushSlotInput(bad).ok, false, `slot=${bad}`);
  }

  // Disabled with all nulls is valid
  const baseDraft = pushLineupsToDraft(INITIAL_LINEUPS);
  const okDisabled = validatePushLineupsDraft(baseDraft);
  assert.equal(okDisabled.ok, true);
  if (okDisabled.ok) {
    assert.equal(pushLineupsEquals(okDisabled.lineups, INITIAL_LINEUPS), true);
  }

  // Enabled with all nulls is REJECTED
  const badEnabled = validatePushLineupsDraft({ ...baseDraft, enabled: true });
  assert.equal(badEnabled.ok, false);
  if (!badEnabled.ok) {
    assert.ok(badEnabled.fieldErrors.enabled?.includes("至少"));
  }

  // Enabled with a single special slot (leaving main null) is valid
  const okSingleSpecial = validatePushLineupsDraft({
    ...baseDraft,
    enabled: true,
    huatuo: "2",
  });
  assert.equal(okSingleSpecial.ok, true);

  // Full 5-field conflict diff highlights every changed slot and enabled state
  const diffs = diffPushLineupsDraftWithServer(
    { enabled: true, main: "1", huatuo: "4", dongzhuo: "", weiweiyu: "6" },
    SAVED_LINEUPS
  );
  const byKey = new Map(diffs.map((d) => [d.key, d]));
  assert.equal(byKey.get("enabled")?.changed, false);
  assert.equal(byKey.get("main")?.changed, false);
  assert.equal(byKey.get("huatuo")?.changed, true);
  assert.equal(byKey.get("huatuo")?.localValue, "4 号卡槽");
  assert.equal(byKey.get("huatuo")?.serverValue, "2 号卡槽");
  assert.equal(byKey.get("dongzhuo")?.changed, true);
  assert.equal(byKey.get("dongzhuo")?.localValue, "留空（沿用主线）");
  assert.equal(byKey.get("dongzhuo")?.serverValue, "3 号卡槽");
  assert.equal(byKey.get("weiweiyu")?.changed, true);
  assert.equal(byKey.get("weiweiyu")?.localValue, "6 号卡槽");
  assert.equal(byKey.get("weiweiyu")?.serverValue, "留空（沿用主线）");
});

test("B2 API helpers send exact paths, CSRF headers, query params, reject mismatched roleId, and convert malformed responses to Chinese errors", async () => {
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
        JSON.stringify({ ok: true, data: { csrfToken: "csrf_b2_token" } }),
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
        JSON.stringify({ ok: true, data: FIXTURE_PREVIEWS.switch }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (calls.length === 4) {
      return new Response(
        JSON.stringify({ ok: true, data: FIXTURE_RESULTS_LOGS }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (calls.length === 5) {
      // Malformed preview response (only 1 slot instead of 6) -> friendly Chinese error, NO raw Zod JSON
      return new Response(
        JSON.stringify({
          ok: true,
          data: { ...FIXTURE_PREVIEWS.keep, slots: [SAMPLE_SLOTS[0]] },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (calls.length === 6) {
      // Malformed save response -> instructs user to reload first
      return new Response(
        JSON.stringify({ ok: true, data: { roleId: ROLE_A, broken: true } }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    // Wrong roleId on logs
    return new Response(
      JSON.stringify({
        ok: true,
        data: { ...FIXTURE_RESULTS_LOGS, roleId: ROLE_B },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const loaded = await fetchPushLineups(ROLE_A);
    assert.equal(loaded.updatedAt, FIXTURE_INITIAL.updatedAt);
    assert.equal(calls[0]?.method, "GET");
    assert.equal(calls[0]?.url, `/api/v1/game/roles/${ROLE_A}/push/lineups`);

    const saved = await savePushLineups(ROLE_A, {
      lineups: SAVED_LINEUPS,
      expectedUpdatedAt: FIXTURE_INITIAL.updatedAt,
    });
    assert.equal(saved.updatedAt, FIXTURE_SAVED.updatedAt);
    assert.equal(calls[1]?.method, "PUT");
    assert.equal(calls[1]?.csrf, "csrf_b2_token");
    assert.equal(
      calls[1]?.body,
      JSON.stringify({
        lineups: SAVED_LINEUPS,
        expectedUpdatedAt: FIXTURE_INITIAL.updatedAt,
      })
    );

    const preview = await fetchPushLineupPreview(ROLE_A, {
      lineups: SAVED_LINEUPS,
    });
    assert.equal(preview.status, "switch");
    assert.equal(calls[2]?.method, "POST");
    assert.equal(calls[2]?.csrf, "csrf_b2_token");
    assert.equal(calls[2]?.body, JSON.stringify({ lineups: SAVED_LINEUPS }));

    const logs = await fetchPushLogs(ROLE_A, {
      category: "result",
      order: "asc",
      includeCsv: "true",
    });
    assert.equal(logs.items.length, 2);
    assert.equal(
      calls[3]?.url,
      `/api/v1/game/roles/${ROLE_A}/push/logs?category=result&order=asc&includeCsv=true`
    );

    await assert.rejects(
      () => fetchPushLineupPreview(ROLE_A, { lineups: SAVED_LINEUPS }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.ok(err.message.includes("格式异常"));
        assert.equal(err.message.includes('"code"'), false);
        return true;
      }
    );

    await assert.rejects(
      () =>
        savePushLineups(ROLE_A, {
          lineups: SAVED_LINEUPS,
          expectedUpdatedAt: FIXTURE_INITIAL.updatedAt,
        }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.ok(err.message.includes("重读配置"));
        assert.equal(err.message.includes('"code"'), false);
        return true;
      }
    );

    await assert.rejects(() => fetchPushLogs(ROLE_A, {}), /不一致/);
  } finally {
    globalThis.fetch = originalFetch;
    clearCsrfTokenCache();
  }
});

test("PushLineupsController blocks defaults on GET failure, handles 409/consecutive-409/safe-reset, preview abort/timeout/mismatch, and role isolation", async () => {
  let loadCalls = 0;
  let saveCalls = 0;
  let previewCalls = 0;
  const sentVersions: string[] = [];
  let lastPreviewSignal: AbortSignal | null = null;
  let resolveSlowPreview: ((v: PushLineupPreview) => void) | null = null;
  const states: PushLineupsState[] = [];

  const ctrl = createPushLineupsController({
    initialRoleId: ROLE_A,
    loadLineups: async (roleId) => {
      loadCalls += 1;
      if (loadCalls === 1) {
        throw new ApiClientError("后端异常", { status: 502, code: "INTERNAL_ERROR" });
      }
      return { ...FIXTURE_INITIAL, roleId };
    },
    saveLineups: async (_roleId, payload) => {
      saveCalls += 1;
      sentVersions.push(payload.expectedUpdatedAt);
      if (saveCalls === 1) {
        throw new ApiClientError("推图卡槽已更新，请核对最新配置", {
          status: 409,
          code: "CONFLICT",
          details: [FIXTURE_SAVED],
        });
      }
      if (saveCalls === 2) {
        throw new ApiClientError("推图卡槽再次更新", {
          status: 409,
          code: "CONFLICT",
          details: [FIXTURE_SAVED_V3],
        });
      }
      return {
        roleId: ROLE_A,
        lineups: payload.lineups,
        updatedAt: "2026-12-15T03:45:00.000Z",
      };
    },
    previewLineups: (_roleId, req, signal) => {
      previewCalls += 1;
      lastPreviewSignal = signal;
      if (previewCalls === 1) {
        return Promise.resolve({
          ...FIXTURE_PREVIEWS.unknown_stage,
          lineups: req.lineups,
        });
      }
      if (previewCalls === 2) {
        return new Promise<PushLineupPreview>((resolve) => {
          resolveSlowPreview = resolve;
        });
      }
      if (previewCalls === 3) {
        // Mismatched echoed draft
        return Promise.resolve({
          ...FIXTURE_PREVIEWS.keep,
          lineups: SAVED_LINEUPS_V3,
        });
      }
      return Promise.resolve({
        ...FIXTURE_PREVIEWS.unavailable,
        lineups: req.lineups,
      });
    },
    onStateChange: (s) => states.push(s),
  });

  // 1. GET failure NEVER substitutes defaults; save & preview blocked (0 calls)
  assert.equal(await ctrl.load(), false);
  assert.equal(ctrl.getState().loadStatus, "error");
  assert.equal(ctrl.getState().draft, null);
  assert.equal(await ctrl.save(), false);
  assert.equal(await ctrl.preview(), false);
  assert.equal(saveCalls, 0);
  assert.equal(previewCalls, 0);

  // 2. Manual reload succeeds; preview does NOT auto-run
  assert.equal(await ctrl.load(), true);
  assert.equal(previewCalls, 0);

  // 3. Enabled with all-null slots rejected with 0 requests
  ctrl.updateDraft((d) => ({ ...d, enabled: true }));
  assert.equal(await ctrl.save(), false);
  assert.equal(await ctrl.preview(), false);
  assert.equal(saveCalls, 0);
  assert.equal(previewCalls, 0);

  // 4. Preview works while disabled (enabled=false)
  ctrl.updateDraft((d) => ({ ...d, enabled: false }));
  assert.equal(await ctrl.preview(), true);
  assert.equal(previewCalls, 1);
  assert.equal(ctrl.getState().previewData?.status, "unknown_stage");
  assert.equal(ctrl.getState().previewData?.boss, null);

  // 5. Editing clears old preview immediately; slow preview deduplicates double click & aborts on edit
  ctrl.updateDraft((d) => ({ ...d, enabled: true, main: "1", huatuo: "5" }));
  assert.equal(ctrl.getState().previewData, null);

  const pSlow = ctrl.preview();
  const pDup = ctrl.preview();
  assert.equal(previewCalls, 2);
  assert.equal(await pDup, false);
  const slowSignal = lastPreviewSignal!;
  ctrl.updateDraft((d) => ({ ...d, dongzhuo: "3" }));
  assert.equal(slowSignal.aborted, true);
  resolveSlowPreview!({ ...FIXTURE_PREVIEWS.keep, lineups: SAVED_LINEUPS });
  assert.equal(await pSlow, false);
  assert.equal(ctrl.getState().previewData, null);

  // 6. Mismatched echoed draft is rejected and clears preview
  assert.equal(await ctrl.preview(), false);
  assert.equal(previewCalls, 3);
  assert.equal(ctrl.getState().previewData, null);
  assert.ok(ctrl.getState().previewError?.includes("草稿不匹配"));

  // 7. Manual retry succeeds with unavailable status
  assert.equal(await ctrl.preview(), true);
  assert.equal(previewCalls, 4);
  assert.equal(ctrl.getState().previewData?.status, "unavailable");

  // 8. 409 + consecutive 409 -> preserves draft; resetDraftToServer adopts latest v3 (NOT stale initial!)
  assert.equal(await ctrl.save(), false);
  assert.equal(saveCalls, 1);
  assert.equal(ctrl.getState().draft?.huatuo, "5");
  assert.equal(ctrl.getState().conflict?.latestRecord?.updatedAt, FIXTURE_SAVED.updatedAt);

  assert.equal(
    await ctrl.save({ expectedUpdatedAt: FIXTURE_SAVED.updatedAt }),
    false
  );
  assert.equal(saveCalls, 2);
  assert.equal(ctrl.getState().draft?.huatuo, "5");
  assert.equal(
    ctrl.getState().conflict?.latestRecord?.updatedAt,
    FIXTURE_SAVED_V3.updatedAt
  );

  // Safe reset adopts latest v3 with zero writes; next save uses v3.updatedAt!
  ctrl.resetDraftToServer();
  assert.equal(ctrl.getState().conflict, null);
  assert.equal(ctrl.getState().serverRecord?.updatedAt, FIXTURE_SAVED_V3.updatedAt);
  assert.equal(ctrl.getState().draft?.weiweiyu, "6");

  ctrl.updateDraft((d) => ({ ...d, weiweiyu: "5" }));
  assert.equal(await ctrl.save(), true);
  assert.equal(saveCalls, 3);
  assert.equal(sentVersions[2], FIXTURE_SAVED_V3.updatedAt);

  // 9. Role switch clears everything; dispose suppresses further emits
  ctrl.setRole(ROLE_B);
  assert.equal(ctrl.getState().draft, null);
  assert.equal(ctrl.getState().serverRecord, null);
  assert.equal(ctrl.getState().previewData, null);

  const countBeforeDispose = states.length;
  ctrl.dispose();
  assert.equal(await ctrl.load(), false);
  assert.equal(states.length, countBeforeDispose);
});

test("PushLineupsController handles preview timeout and invalid 409 details safely", async () => {
  let attempt = 0;
  const ctrl = createPushLineupsController({
    initialRoleId: ROLE_A,
    previewTimeoutMs: 25,
    loadLineups: async () => FIXTURE_INITIAL,
    saveLineups: async () => {
      throw new ApiClientError("版本冲突", {
        status: 409,
        code: "CONFLICT",
        details: [{ ...FIXTURE_SAVED, roleId: ROLE_B }],
      });
    },
    previewLineups: (_roleId, req, signal) => {
      attempt += 1;
      if (attempt === 1) {
        return new Promise<PushLineupPreview>((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      }
      return Promise.resolve({
        ...FIXTURE_PREVIEWS.keep,
        lineups: req.lineups,
      });
    },
    onStateChange: () => {},
  });

  await ctrl.load();

  // Timeout clears preview, no auto-retry, manual retry recovers
  assert.equal(await ctrl.preview(), false);
  assert.equal(attempt, 1);
  assert.ok(ctrl.getState().previewError?.includes("超时"));
  assert.equal(await ctrl.preview(), true);
  assert.equal(attempt, 2);

  // Invalid 409 details (wrong roleId): resetDraftToServer keeps conflict & draft untouched
  ctrl.updateDraft((d) => ({ ...d, enabled: true, main: "2" }));
  assert.equal(await ctrl.save(), false);
  assert.equal(ctrl.getState().conflict?.invalidDetails, true);
  assert.equal(ctrl.getState().conflict?.latestRecord, null);
  ctrl.resetDraftToServer();
  assert.ok(ctrl.getState().conflict !== null);
  assert.equal(ctrl.getState().draft?.main, "2");
  assert.ok(ctrl.getState().saveError?.includes("重新读取"));

  // Direct ZodError formatting never leaks raw JSON
  const rawZod = new Error('[{"code":"invalid_type","path":["slots"]}]');
  rawZod.name = "ZodError";
  assert.ok(formatPushError(rawZod, "save").includes("重读配置"));
  assert.equal(formatPushError(rawZod, "preview").includes("invalid_type"), false);

  ctrl.dispose();
});

test("PushLogsController filters, handles truncated/empty states, disables stale CSV export on filter change, and preserves single UTF-8 BOM", async () => {
  const sentQueries: Array<Record<string, unknown>> = [];
  let responseMode: "noLogs" | "results" | "filteredEmpty" | "truncated" = "noLogs";

  const ctrl = createPushLogsController({
    initialRoleId: ROLE_A,
    fetchLogs: async (_roleId, query) => {
      sentQueries.push({ ...query });
      if (responseMode === "noLogs") return FIXTURE_NO_LOGS;
      if (responseMode === "filteredEmpty") {
        return {
          roleId: ROLE_A,
          runId: RUN_ID,
          items: [],
          csv: '\uFEFF"序号","时间（UTC）","类别","级别","日志内容","关卡"\r\n',
          truncated: false,
        };
      }
      if (responseMode === "truncated") return FIXTURE_LINEUP_LOGS;
      return FIXTURE_RESULTS_LOGS;
    },
    onStateChange: () => {},
  });

  // 1. No push runs yet -> runId=null, export disabled
  assert.equal(await ctrl.load(), true);
  assert.equal(ctrl.getState().data?.runId, null);
  assert.equal(canExportPushLogsCsv(ctrl.getState()), false);
  assert.equal(sentQueries[0]?.includeCsv, "true");

  // 2. Results loaded -> export enabled, CSV already starts with single UTF-8 BOM
  responseMode = "results";
  ctrl.updateFilter((f) => ({ ...f, category: "result", order: "asc" }));
  assert.equal(ctrl.getState().filterDirty, true);
  assert.equal(canExportPushLogsCsv(ctrl.getState()), false);

  assert.equal(await ctrl.load(), true);
  assert.equal(ctrl.getState().filterDirty, false);
  assert.equal(canExportPushLogsCsv(ctrl.getState()), true);
  const csv = ctrl.getState().data?.csv ?? "";
  assert.equal(csv.startsWith("\uFEFF"), true);
  assert.equal(csv.startsWith("\uFEFF\uFEFF"), false);
  assert.ok(csv.includes("通过第 290 关"));
  assert.ok(csv.includes("第 291 关挑战未通过"));

  // 3. Changing keyword marks filterDirty=true and immediately disables exporting previous CSV!
  ctrl.updateFilter((f) => ({ ...f, keyword: "不存在的关键词" }));
  assert.equal(canExportPushLogsCsv(ctrl.getState()), false);

  // 4. Filtered empty (runId != null, items=[]) keeps export disabled
  responseMode = "filteredEmpty";
  assert.equal(await ctrl.load(), true);
  assert.equal(ctrl.getState().data?.runId, RUN_ID);
  assert.equal(ctrl.getState().data?.items.length, 0);
  assert.equal(canExportPushLogsCsv(ctrl.getState()), false);

  // 5. Truncated flag preserved
  responseMode = "truncated";
  ctrl.updateFilter((f) => ({ ...f, category: "lineup", keyword: "290" }));
  assert.equal(await ctrl.load(), true);
  assert.equal(ctrl.getState().data?.truncated, true);
  assert.equal(canExportPushLogsCsv(ctrl.getState()), true);

  // 6. Invalid runId or >100-char keyword rejected with 0 requests
  const callsBeforeInvalid = sentQueries.length;
  assert.equal(
    buildPushLogsQuery({
      runId: "not-a-uuid",
      category: "all",
      detail: false,
      keyword: "",
      order: "desc",
    }).ok,
    false
  );
  ctrl.updateFilter((f) => ({ ...f, keyword: "x".repeat(101) }));
  assert.equal(await ctrl.load(), false);
  assert.equal(sentQueries.length, callsBeforeInvalid);
  assert.ok(ctrl.getState().error?.includes("100"));

  // 7. Filename uses sanitized role identifier and Shanghai YYYY-MM-DD date
  const filename = buildPushLogsCsvFilename(
    "主号/测试 1",
    ROLE_A,
    new Date("2026-12-15T04:00:00.000Z")
  );
  assert.equal(filename, "push-logs-主号_测试_1-2026-12-15.csv");

  // 8. Role switch clears logs cleanly
  ctrl.setRole(ROLE_B);
  assert.equal(ctrl.getState().data, null);
  assert.equal(ctrl.getRoleId(), ROLE_B);
  ctrl.dispose();
});

test("B2-01 PushLogsController auto-refreshes once on terminal push run, disables stale CSV while loading, preserves unsubmitted filter drafts, respects pinned historical runId, and isolates role switches", async () => {
  const RUN_OLD = "64989cb6-abfe-45e7-9003-2008dd6f57f1";
  const RUN_NEW = "64989cb6-abfe-45e7-9003-2008dd6f57f2";
  const RUN_FAST = "64989cb6-abfe-45e7-9003-2008dd6f57f4";

  const sentQueries: Array<{ roleId: string; query: Record<string, unknown> }> = [];
  let pendingResolve: ((logs: PushLogs) => void) | null = null;
  let nextResponse: PushLogs | "deferred" = FIXTURE_NO_LOGS;

  const makeLogs = (runId: string, count: number, messagePrefix: string): PushLogs => ({
    roleId: ROLE_A,
    runId,
    items: Array.from({ length: count }, (_, idx) => ({
      id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      runId,
      level: idx === count - 1 ? "error" : "info",
      message: `${messagePrefix}-${idx + 1}`,
      createdAt: "2026-12-15T04:06:12.000Z",
      category: idx === count - 1 ? "result" : "progress",
      stage: 290 + (idx === count - 1 ? 1 : 0),
    })),
    csv: `\uFEFF"序号","时间（UTC）","类别","级别","日志内容","关卡"\r\n"1","2026-12-15T04:06:12.000Z","挑战结果","error","${messagePrefix}-${count}","291"\r\n`,
    truncated: false,
  });

  const ctrl = createPushLogsController({
    initialRoleId: ROLE_A,
    fetchLogs: (roleId, query, signal) => {
      sentQueries.push({ roleId, query: { ...query } });
      if (nextResponse === "deferred") {
        return new Promise<PushLogs>((resolve, reject) => {
          pendingResolve = resolve;
          signal.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      }
      return Promise.resolve(nextResponse);
    },
    onStateChange: () => {},
  });

  // 1. Initial mount with already-finished run: baseline terminal snapshot (whose lastLogId is covered) must NOT trigger a duplicate request
  const oldLogs = makeLogs(RUN_OLD, 6, "old");
  nextResponse = oldLogs;
  assert.equal(await ctrl.load(), true);
  assert.equal(sentQueries.length, 1);
  const oldBaseline = extractPushLogsRunSnapshot(ROLE_A, {
    running: false,
    run: {
      id: RUN_OLD,
      roleId: ROLE_A,
      status: "succeeded",
      finishedAt: "2026-12-15T04:00:00.000Z",
    },
    logs: [{ id: oldLogs.items[oldLogs.items.length - 1]!.id, runId: RUN_OLD }],
  });
  assert.equal(await ctrl.syncRunSnapshot(oldBaseline), false);
  assert.equal(sentQueries.length, 1);

  // 2. Push starts -> single status update (running: true, RUN_NEW) fetches 8 items ONCE;
  //    subsequent running poll does NOT duplicate; terminal failed fetches 14 items ONCE and disables stale CSV while loading!
  nextResponse = makeLogs(RUN_NEW, 8, "mid");
  const runningSnap = extractPushLogsRunSnapshot(ROLE_A, {
    running: true,
    run: {
      id: RUN_NEW,
      roleId: ROLE_A,
      status: "running",
      finishedAt: null,
    },
    logs: [{ id: "00000000-0000-4000-8000-000000000008", runId: RUN_NEW }],
  });
  assert.equal(await ctrl.syncRunSnapshot(runningSnap), true);
  assert.equal(sentQueries.length, 2);
  assert.equal(ctrl.getState().data?.items.length, 8);
  assert.equal(canExportPushLogsCsv(ctrl.getState()), true);

  // Repeated running poll for same RUN_NEW sends 0 extra requests
  assert.equal(await ctrl.syncRunSnapshot(runningSnap), false);
  assert.equal(sentQueries.length, 2);

  nextResponse = "deferred";
  const failedSnap = extractPushLogsRunSnapshot(ROLE_A, {
    running: false,
    run: {
      id: RUN_NEW,
      roleId: ROLE_A,
      status: "failed",
      finishedAt: "2026-12-15T04:06:12.000Z",
    },
    logs: [
      { id: "log-new-8", runId: RUN_NEW },
      { id: "log-new-14", runId: RUN_NEW },
    ],
  });
  const refreshPromise = ctrl.syncRunSnapshot(failedSnap);
  assert.equal(ctrl.getState().loading, true);
  assert.equal(canExportPushLogsCsv(ctrl.getState()), false);
  assert.equal(sentQueries.length, 3);

  pendingResolve!(makeLogs(RUN_NEW, 14, "final"));
  assert.equal(await refreshPromise, true);
  assert.equal(ctrl.getState().data?.items.length, 14);
  assert.equal(canExportPushLogsCsv(ctrl.getState()), true);
  assert.ok(ctrl.getState().data?.csv?.includes("final-14"));

  // Re-receiving identical terminal snapshot must NOT trigger duplicate requests
  assert.equal(await ctrl.syncRunSnapshot(failedSnap), false);
  assert.equal(sentQueries.length, 3);

  // 3. Fast finish (never observed running: true) still refreshes once to pick up final logs
  nextResponse = makeLogs(RUN_FAST, 10, "fast");
  const fastSnap = extractPushLogsRunSnapshot(ROLE_A, {
    running: false,
    run: {
      id: RUN_FAST,
      roleId: ROLE_A,
      status: "cancelled",
      finishedAt: "2026-12-15T04:08:00.000Z",
    },
    logs: [{ id: "log-fast-10", runId: RUN_FAST }],
  });
  assert.equal(await ctrl.syncRunSnapshot(fastSnap), true);
  assert.equal(sentQueries.length, 4);
  assert.equal(ctrl.getState().data?.runId, RUN_FAST);
  assert.equal(ctrl.getState().data?.items.length, 10);

  // 4. Editing unsubmitted filter draft when run finishes:
  //    MUST preserve draft, NOT auto-submit, disable CSV, and set pendingRunUpdate
  ctrl.updateFilter((f) => ({ ...f, keyword: "华佗" }));
  assert.equal(ctrl.getState().filterDirty, true);
  assert.equal(canExportPushLogsCsv(ctrl.getState()), false);
  const callsBeforeDraftFinish = sentQueries.length;
  const draftFinishSnap = extractPushLogsRunSnapshot(ROLE_A, {
    running: false,
    run: {
      id: RUN_FAST,
      roleId: ROLE_A,
      status: "cancelled",
      finishedAt: "2026-12-15T04:08:01.000Z",
    },
    logs: [{ id: "log-fast-11", runId: RUN_FAST }],
  });
  assert.equal(await ctrl.syncRunSnapshot(draftFinishSnap), false);
  assert.equal(sentQueries.length, callsBeforeDraftFinish);
  assert.equal(ctrl.getState().filter.keyword, "华佗");
  assert.equal(ctrl.getState().filterDirty, true);
  assert.equal(ctrl.getState().pendingRunUpdate?.runId, RUN_FAST);
  assert.equal(canExportPushLogsCsv(ctrl.getState()), false);

  // Clicking "按原条件更新" (refreshCommitted) uses committedFilter (keyword=""), keeps draft & filterDirty=true
  nextResponse = makeLogs(RUN_FAST, 11, "fast-updated");
  assert.equal(await ctrl.refreshCommitted(), true);
  assert.equal(sentQueries[sentQueries.length - 1]?.query.keyword, undefined);
  assert.equal(ctrl.getState().filter.keyword, "华佗");
  assert.equal(ctrl.getState().filterDirty, true);
  assert.equal(ctrl.getState().pendingRunUpdate, null);
  assert.equal(canExportPushLogsCsv(ctrl.getState()), false);

  // 5. Pinned historical runId must NEVER switch to latest run on run finish or external refresh
  nextResponse = makeLogs(RUN_OLD, 6, "old");
  ctrl.updateFilter(() => ({
    runId: RUN_OLD,
    category: "all",
    detail: false,
    keyword: "",
    order: "desc",
  }));
  assert.equal(await ctrl.load(), true);
  assert.equal(ctrl.getState().committedFilter.runId, RUN_OLD);
  const callsBeforePinnedFinish = sentQueries.length;

  assert.equal(
    await ctrl.syncRunSnapshot(
      extractPushLogsRunSnapshot(ROLE_A, {
        running: false,
        run: {
          id: RUN_NEW,
          roleId: ROLE_A,
          status: "succeeded",
          finishedAt: "2026-12-15T04:10:00.000Z",
        },
        logs: [{ id: "log-new-99", runId: RUN_NEW }],
      })
    ),
    false
  );
  assert.equal(await ctrl.syncExternalRefresh(), false);
  assert.equal(sentQueries.length, callsBeforePinnedFinish);
  assert.equal(ctrl.getState().data?.runId, RUN_OLD);
  assert.equal(ctrl.getState().filter.runId, RUN_OLD);

  // Cross-role snapshot is rejected cleanly
  assert.equal(
    extractPushLogsRunSnapshot(ROLE_A, {
      running: false,
      run: {
        id: RUN_NEW,
        roleId: ROLE_B,
        status: "failed",
        finishedAt: "2026-12-15T04:11:00.000Z",
      },
      logs: [],
    }),
    null
  );

  // Role switch resets state & ignores stale snapshot
  ctrl.setRole(ROLE_B);
  assert.equal(ctrl.getState().data, null);
  assert.equal(ctrl.getState().pendingRunUpdate, null);
  assert.equal(await ctrl.syncRunSnapshot(failedSnap), false);
  ctrl.dispose();
});

test("B2-01a handles first terminal status arriving after stale initial logs (Order A) and before delayed stale initial logs (Order B), while avoiding duplicate requests when initial logs are already complete", async () => {
  const RUN_RACE = "64989cb6-abfe-45e7-9003-2008dd6f57a1";
  const makeRunLogs = (count: number, prefix: string): PushLogs => ({
    roleId: ROLE_A,
    runId: RUN_RACE,
    items: Array.from({ length: count }, (_, idx) => ({
      id: `10000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      runId: RUN_RACE,
      level: idx === count - 1 ? "error" : "info",
      message: `${prefix}-${idx + 1}`,
      createdAt: "2026-12-15T04:06:12.000Z",
      category: idx === count - 1 ? "result" : "progress",
      stage: 290 + (idx === count - 1 ? 1 : 0),
    })),
    csv: `\uFEFF"序号","时间（UTC）","类别","级别","日志内容","关卡"\r\n"1","2026-12-15T04:06:12.000Z","挑战结果","error","${prefix}-${count}","291"\r\n`,
    truncated: false,
  });

  const stale8 = makeRunLogs(8, "mid");
  const final14 = makeRunLogs(14, "final");
  const lastLogId14 = final14.items[13]!.id;
  const terminalSnap14 = extractPushLogsRunSnapshot(ROLE_A, {
    running: false,
    run: {
      id: RUN_RACE,
      roleId: ROLE_A,
      status: "failed",
      finishedAt: "2026-12-15T04:06:12.000Z",
    },
    logs: [
      { id: stale8.items[7]!.id, runId: RUN_RACE },
      { id: lastLogId14, runId: RUN_RACE },
    ],
  })!;

  // Order A: initial /push/logs returns 8 items first -> then first /push/status arrives with terminal 14 items
  {
    let requests = 0;
    let resolveCatchup: ((logs: PushLogs) => void) | null = null;
    const ctrl = createPushLogsController({
      initialRoleId: ROLE_A,
      fetchLogs: () => {
        requests += 1;
        if (requests === 1) return Promise.resolve(stale8);
        return new Promise<PushLogs>((resolve) => {
          resolveCatchup = resolve;
        });
      },
      onStateChange: () => {},
    });

    assert.equal(await ctrl.load(), true);
    assert.equal(ctrl.getState().data?.items.length, 8);
    assert.equal(canExportPushLogsCsv(ctrl.getState()), true);

    const catchupPromise = ctrl.syncRunSnapshot(terminalSnap14);
    assert.equal(requests, 2);
    assert.equal(ctrl.getState().loading, true);
    assert.equal(canExportPushLogsCsv(ctrl.getState()), false);

    resolveCatchup!(final14);
    assert.equal(await catchupPromise, true);
    assert.equal(ctrl.getState().data?.items.length, 14);
    assert.equal(canExportPushLogsCsv(ctrl.getState()), true);
    assert.ok(ctrl.getState().data?.csv?.includes("final-14"));

    // Repeated identical terminal status triggers 0 extra requests
    assert.equal(await ctrl.syncRunSnapshot(terminalSnap14), false);
    assert.equal(requests, 2);
    ctrl.dispose();
  }

  // Order B: initial /push/logs (8 items) is delayed -> first /push/status (14 items) arrives while still loading ->
  // delayed 8-item response resolves -> MUST keep CSV disabled & immediately fetch 14 items once!
  {
    let requests = 0;
    let resolveInitial: ((logs: PushLogs) => void) | null = null;
    let resolveCatchup: ((logs: PushLogs) => void) | null = null;
    const exportableStatesDuringRace: boolean[] = [];

    const ctrl = createPushLogsController({
      initialRoleId: ROLE_A,
      fetchLogs: () => {
        requests += 1;
        if (requests === 1) {
          return new Promise<PushLogs>((resolve) => {
            resolveInitial = resolve;
          });
        }
        return new Promise<PushLogs>((resolve) => {
          resolveCatchup = resolve;
        });
      },
      onStateChange: (s) => {
        exportableStatesDuringRace.push(canExportPushLogsCsv(s));
      },
    });

    const initialPromise = ctrl.load();
    assert.equal(requests, 1);
    assert.equal(ctrl.getState().loading, true);

    // Terminal status arrives (even twice!) while Request #1 is in-flight: must NOT duplicate yet
    assert.equal(await ctrl.syncRunSnapshot(terminalSnap14), false);
    assert.equal(await ctrl.syncRunSnapshot(terminalSnap14), false);
    assert.equal(requests, 1);

    // Delayed 8-item response arrives -> immediately triggers Request #2 without ever making stale 8-row CSV exportable
    resolveInitial!(stale8);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(requests, 2);
    assert.equal(ctrl.getState().loading, true);
    assert.equal(exportableStatesDuringRace.includes(true), false);

    resolveCatchup!(final14);
    assert.equal(await initialPromise, true);
    assert.equal(ctrl.getState().data?.items.length, 14);
    assert.equal(canExportPushLogsCsv(ctrl.getState()), true);

    // Duplicate terminal snapshot after catchup sends 0 extra requests
    assert.equal(await ctrl.syncRunSnapshot(terminalSnap14), false);
    assert.equal(requests, 2);
    ctrl.dispose();
  }

  // Complete initial logs in BOTH Order A and Order B MUST send ONLY 1 /push/logs request
  {
    let requestsA = 0;
    const ctrlA = createPushLogsController({
      initialRoleId: ROLE_A,
      fetchLogs: async () => {
        requestsA += 1;
        return final14;
      },
      onStateChange: () => {},
    });
    assert.equal(await ctrlA.load(), true);
    assert.equal(await ctrlA.syncRunSnapshot(terminalSnap14), false);
    assert.equal(requestsA, 1);
    ctrlA.dispose();

    let requestsB = 0;
    let resolveB: ((logs: PushLogs) => void) | null = null;
    const ctrlB = createPushLogsController({
      initialRoleId: ROLE_A,
      fetchLogs: () => {
        requestsB += 1;
        return new Promise<PushLogs>((resolve) => {
          resolveB = resolve;
        });
      },
      onStateChange: () => {},
    });
    const loadB = ctrlB.load();
    assert.equal(await ctrlB.syncRunSnapshot(terminalSnap14), false);
    resolveB!(final14);
    assert.equal(await loadB, true);
    assert.equal(requestsB, 1);
    assert.equal(ctrlB.getState().data?.items.length, 14);
    ctrlB.dispose();
  }

  // Non-default filters do NOT unconditionally require lastLogId membership
  assert.equal(
    doesLogsCoverTerminalSnapshot(
      stale8,
      {
        runId: "",
        category: "result",
        detail: false,
        keyword: "",
        order: "desc",
      },
      terminalSnap14
    ),
    true
  );
  assert.equal(
    doesLogsCoverTerminalSnapshot(
      stale8,
      {
        runId: "",
        category: "all",
        detail: false,
        keyword: "290",
        order: "desc",
      },
      terminalSnap14
    ),
    true
  );

  // Order B + user starts editing draft before initial load finishes -> preserves draft, promotes pendingRunUpdate, 0 extra requests
  {
    let requests = 0;
    const ctrl = createPushLogsController({
      initialRoleId: ROLE_A,
      fetchLogs: (_roleId, _query, signal) => {
        requests += 1;
        return new Promise<PushLogs>((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      },
      onStateChange: () => {},
    });
    void ctrl.load();
    await ctrl.syncRunSnapshot(terminalSnap14);
    ctrl.updateFilter((f) => ({ ...f, keyword: "华佗" }));
    assert.equal(requests, 1);
    assert.equal(ctrl.getState().filter.keyword, "华佗");
    assert.equal(ctrl.getState().filterDirty, true);
    assert.equal(ctrl.getState().pendingRunUpdate?.runId, RUN_RACE);
    assert.equal(canExportPushLogsCsv(ctrl.getState()), false);
    ctrl.dispose();
  }

  // Order B + initial load fails -> shows error without auto-retry loop, manual retry succeeds
  {
    let requests = 0;
    let rejectFirst: ((err: unknown) => void) | null = null;
    const ctrl = createPushLogsController({
      initialRoleId: ROLE_A,
      fetchLogs: () => {
        requests += 1;
        if (requests === 1) {
          return new Promise<PushLogs>((_resolve, reject) => {
            rejectFirst = reject;
          });
        }
        return Promise.resolve(final14);
      },
      onStateChange: () => {},
    });
    const p1 = ctrl.load();
    await ctrl.syncRunSnapshot(terminalSnap14);
    rejectFirst!(new ApiClientError("后端错误", { status: 500, code: "INTERNAL_ERROR" }));
    assert.equal(await p1, false);
    assert.equal(requests, 1);
    assert.equal(resolvePushLogsViewState(ctrl.getState()), "error");
    assert.equal(await ctrl.syncRunSnapshot(terminalSnap14), false);
    assert.equal(requests, 1);
    assert.equal(await ctrl.load(), true);
    assert.equal(requests, 2);
    ctrl.dispose();
  }
});

test("B2-01b dispatches exactly one /push/logs request on fast-fail and manual stop while still refreshing on new run or new lastLogId", async () => {
  const RUN_LIVE = "64989cb6-abfe-45e7-9003-2008dd6f57b1";
  const RUN_FAST_FAIL = "64989cb6-abfe-45e7-9003-2008dd6f57b2";
  let requests = 0;

  const ctrl = createPushLogsController({
    initialRoleId: ROLE_A,
    fetchLogs: async () => {
      requests += 1;
      return FIXTURE_RESULTS_LOGS;
    },
    onStateChange: () => {},
  });

  // Initial empty mount: 1 request
  assert.equal(await ctrl.load(), true);
  assert.equal(requests, 1);
  assert.equal(
    await ctrl.syncRunSnapshot(
      extractPushLogsRunSnapshot(ROLE_A, { running: false, run: null, logs: [] })
    ),
    false
  );
  assert.equal(requests, 1);

  // Fast-fail (e.g. locked slot 5 fails immediately): single terminal status -> EXACTLY 1 /push/logs request
  const fastFailSnap = extractPushLogsRunSnapshot(ROLE_A, {
    running: false,
    run: {
      id: RUN_FAST_FAIL,
      roleId: ROLE_A,
      status: "failed",
      finishedAt: "2026-12-15T04:12:00.000Z",
    },
    logs: [{ id: "fast-fail-log-1", runId: RUN_FAST_FAIL }],
  });
  const countBeforeFastFail = requests;
  assert.equal(await ctrl.syncRunSnapshot(fastFailSnap), true);
  assert.equal(requests - countBeforeFastFail, 1);

  // Live run starts -> 1 request on start -> manual stop -> EXACTLY 1 request on cancelled
  const liveStartSnap = extractPushLogsRunSnapshot(ROLE_A, {
    running: true,
    run: {
      id: RUN_LIVE,
      roleId: ROLE_A,
      status: "running",
      finishedAt: null,
    },
    logs: [{ id: "live-log-1", runId: RUN_LIVE }],
  });
  assert.equal(await ctrl.syncRunSnapshot(liveStartSnap), true);
  const countBeforeStop = requests;
  const liveCancelledSnap = extractPushLogsRunSnapshot(ROLE_A, {
    running: false,
    run: {
      id: RUN_LIVE,
      roleId: ROLE_A,
      status: "cancelled",
      finishedAt: "2026-12-15T04:13:00.000Z",
    },
    logs: [{ id: "live-log-9", runId: RUN_LIVE }],
  });
  assert.equal(await ctrl.syncRunSnapshot(liveCancelledSnap), true);
  assert.equal(requests - countBeforeStop, 1);

  // Same terminal key -> 0 requests; updated lastLogId -> 1 request
  assert.equal(await ctrl.syncRunSnapshot(liveCancelledSnap), false);
  assert.equal(requests - countBeforeStop, 1);
  const liveCancelledWithLateLog = extractPushLogsRunSnapshot(ROLE_A, {
    running: false,
    run: {
      id: RUN_LIVE,
      roleId: ROLE_A,
      status: "cancelled",
      finishedAt: "2026-12-15T04:13:00.000Z",
    },
    logs: [
      { id: "live-log-9", runId: RUN_LIVE },
      { id: "live-log-10", runId: RUN_LIVE },
    ],
  });
  assert.equal(await ctrl.syncRunSnapshot(liveCancelledWithLateLog), true);
  assert.equal(requests - countBeforeStop, 2);

  // getPushLogsSyncKey distinguishes running vs terminal and identical snapshots
  assert.notEqual(
    getPushLogsSyncKey(liveStartSnap),
    getPushLogsSyncKey(liveCancelledSnap)
  );
  assert.notEqual(
    getPushLogsSyncKey(liveCancelledSnap),
    getPushLogsSyncKey(liveCancelledWithLateLog)
  );
  assert.equal(
    getPushLogsSyncKey(liveCancelledSnap),
    getPushLogsSyncKey({ ...liveCancelledSnap! })
  );

  ctrl.dispose();
});

test("B2-02 PushLogsController separates error/pending states from empty_no_runs and disables CSV on 404, malformed, mismatched, timeout, and invalid inputs", async () => {
  const MISSING_RUN_ID = "7677e3dc-80a1-4da9-9e18-b63e41f1ad4b";
  let mode:
    | "results"
    | "notFound"
    | "malformedNullWithItems"
    | "mismatchedRunId"
    | "nullForSpecificRun"
    | "timeout"
    | "noRuns"
    | "filteredEmpty" = "results";

  const ctrl = createPushLogsController({
    initialRoleId: ROLE_A,
    timeoutMs: 20,
    fetchLogs: (_roleId, _query, signal) => {
      if (mode === "notFound") {
        return Promise.reject(
          new ApiClientError("资源不存在", { status: 404, code: "NOT_FOUND" })
        );
      }
      if (mode === "malformedNullWithItems") {
        return Promise.resolve({
          ...FIXTURE_RESULTS_LOGS,
          runId: null,
        } as unknown as PushLogs);
      }
      if (mode === "mismatchedRunId") {
        return Promise.resolve(FIXTURE_RESULTS_LOGS);
      }
      if (mode === "nullForSpecificRun") {
        return Promise.resolve(FIXTURE_NO_LOGS);
      }
      if (mode === "timeout") {
        return new Promise<PushLogs>((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      }
      if (mode === "noRuns") return Promise.resolve(FIXTURE_NO_LOGS);
      if (mode === "filteredEmpty") {
        return Promise.resolve({
          roleId: ROLE_A,
          runId: RUN_ID,
          items: [],
          csv: '\uFEFF"序号","时间（UTC）","类别","级别","日志内容","关卡"\r\n',
          truncated: false,
        });
      }
      return Promise.resolve(FIXTURE_RESULTS_LOGS);
    },
    onStateChange: () => {},
  });

  // 1. Initial results loaded -> list view
  assert.equal(await ctrl.load(), true);
  assert.equal(resolvePushLogsViewState(ctrl.getState()), "list");
  assert.equal(canExportPushLogsCsv(ctrl.getState()), true);

  // 2. Non-existent valid UUID -> 404 -> viewState MUST be "error" (NEVER "empty_no_runs"),
  //    preserves runId input, filterDirty=false, export disabled
  mode = "notFound";
  ctrl.updateFilter((f) => ({ ...f, runId: MISSING_RUN_ID }));
  assert.equal(await ctrl.load(), false);
  assert.equal(ctrl.getState().error, "资源不存在");
  assert.equal(ctrl.getState().filter.runId, MISSING_RUN_ID);
  assert.equal(ctrl.getState().filterDirty, false);
  assert.equal(resolvePushLogsViewState(ctrl.getState()), "error");
  assert.equal(canExportPushLogsCsv(ctrl.getState()), false);

  // 3. Editing filter after 404 clears error -> viewState becomes "pending_filter" (still NEVER "empty_no_runs")
  ctrl.updateFilter((f) => ({ ...f, runId: RUN_ID }));
  assert.equal(ctrl.getState().error, null);
  assert.equal(resolvePushLogsViewState(ctrl.getState()), "pending_filter");
  assert.equal(canExportPushLogsCsv(ctrl.getState()), false);

  // 4. Malformed response (runId=null with non-empty items) -> "error", export disabled
  mode = "malformedNullWithItems";
  assert.equal(await ctrl.load(), false);
  assert.equal(resolvePushLogsViewState(ctrl.getState()), "error");
  assert.equal(canExportPushLogsCsv(ctrl.getState()), false);

  // 5. Server returns different runId than requested -> "error", export disabled
  mode = "mismatchedRunId";
  ctrl.updateFilter((f) => ({ ...f, runId: MISSING_RUN_ID }));
  assert.equal(await ctrl.load(), false);
  assert.equal(resolvePushLogsViewState(ctrl.getState()), "error");
  assert.equal(canExportPushLogsCsv(ctrl.getState()), false);

  // 6. Server returns runId=null when a specific runId was requested -> "error", export disabled
  mode = "nullForSpecificRun";
  assert.equal(await ctrl.load(), false);
  assert.equal(resolvePushLogsViewState(ctrl.getState()), "error");
  assert.equal(canExportPushLogsCsv(ctrl.getState()), false);

  // 7. Timeout -> "error", export disabled
  mode = "timeout";
  assert.equal(await ctrl.load(), false);
  assert.ok(ctrl.getState().error?.includes("超时"));
  assert.equal(resolvePushLogsViewState(ctrl.getState()), "error");
  assert.equal(canExportPushLogsCsv(ctrl.getState()), false);

  // 8. Invalid UUID format -> "error" with 0 requests, export disabled
  ctrl.updateFilter((f) => ({ ...f, runId: "bad-uuid" }));
  assert.equal(await ctrl.load(), false);
  assert.equal(resolvePushLogsViewState(ctrl.getState()), "error");
  assert.equal(canExportPushLogsCsv(ctrl.getState()), false);

  // 9. Successful runId=null -> "empty_no_runs"; successful runId!=null with items=[] -> "empty_no_matches"
  mode = "noRuns";
  ctrl.updateFilter((f) => ({ ...f, runId: "" }));
  assert.equal(await ctrl.load(), true);
  assert.equal(resolvePushLogsViewState(ctrl.getState()), "empty_no_runs");
  assert.equal(canExportPushLogsCsv(ctrl.getState()), false);

  mode = "filteredEmpty";
  assert.equal(await ctrl.load(), true);
  assert.equal(resolvePushLogsViewState(ctrl.getState()), "empty_no_matches");
  assert.equal(canExportPushLogsCsv(ctrl.getState()), false);

  // 10. Manual retry recovers back to "list"
  mode = "results";
  assert.equal(await ctrl.load(), true);
  assert.equal(resolvePushLogsViewState(ctrl.getState()), "list");
  assert.equal(canExportPushLogsCsv(ctrl.getState()), true);

  ctrl.dispose();
});

test("B2 push lineups remain independent from the 155 role-settings catalog", () => {
  assert.equal(ROLE_TASK_SETTINGS_CATALOG.length, 155);
  assert.equal(
    ROLE_TASK_SETTINGS_CATALOG.some((item) => item.key.includes("pushLineup")),
    false
  );
});

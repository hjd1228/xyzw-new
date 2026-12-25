import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type {
  GameAssetCleanup,
  GameAssetJob,
  GameAssetState,
  GameAssetUpstream,
} from "@xyzw/contracts";
import { ApiClientError } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import {
  cancelAdminGameAssetJob,
  executeAdminGameAssetCleanup,
  fetchAdminGameAssetDiff,
  fetchAdminGameAssetJob,
  fetchAdminGameAssetsState,
  fetchAdminGameAssetsUpstream,
  previewAdminGameAssetCleanup,
  publishAdminGameAssetRelease,
  revokeAdminGameAssetRelease,
  rollbackAdminGameAssetRelease,
  startAdminGameAssetImport,
  startAdminGameAssetRemoteSync,
  startAdminGameAssetVerify,
  toggleAdminGameAssetMapping,
  toggleAdminGameAssetVariants,
} from "@/features/admin/api";
import { GameAssetsAdminSection } from "../GameAssetsAdminSection";
import {
  GameAssetsCleanupPreviewPanel,
  GameAssetsJobsPanel,
} from "./GameAssetsJobsAndDialogs";
import { GameAssetsReleasesTable } from "./GameAssetsReleasesTable";
import { GameAssetsRemoteSyncPanel } from "./GameAssetsRemoteSyncPanel";
import {
  buildCleanupFinishedNotice,
  buildJobFinishedNotice,
  buildRemoteSyncReleaseId,
  canExecuteCleanupPlan,
  canPublishGameAssetRelease,
  describeGameAssetReleaseId,
  formatGameAssetBytes,
  isGameAssetJobActive,
  resolveGameAssetError,
} from "./gameAssetsViewModel";

const JOB_RUNNING_ID = "11111111-1111-4111-8111-111111111111";
const JOB_DONE_ID = "22222222-2222-4222-8222-222222222222";
const PLAN_ID = "a".repeat(64);
const OBJ_NAME = `${"b".repeat(64)}.png`;

function makeUnconfiguredState(): GameAssetState {
  return {
    configured: false,
    enabled: false,
    variantsEnabled: false,
    remoteSyncEnabled: false,
    ktx2Encoder: null,
    revision: 0,
    current: null,
    previous: null,
    sources: [],
    releases: [],
    jobs: [],
    objects: 0,
    bytes: 0,
    freeBytes: 0,
    reserveBytes: 0,
    delivery: { allowed: 0, missed: 0, allowedBytes: 0 },
  };
}

function makeActiveState(): GameAssetState {
  return {
    configured: true,
    enabled: true,
    variantsEnabled: true,
    remoteSyncEnabled: true,
    ktx2Encoder: "toktx",
    revision: 5,
    current: "sample-2",
    previous: "sample-1",
    sources: ["sample-a", "sample-delta"],
    releases: [
      {
        releaseId: "sample-2",
        baseReleaseId: "sample-1",
        platform: "h5web",
        build: "sample-2",
        manifestVersion: "test-1",
        createdAt: "2026-12-23T08:00:00.000Z",
        expiresAt: "2027-01-23T08:00:00.000Z",
        status: "published",
        bundles: 3,
        images: 2,
        bytes: 12_133,
        variantImages: 2,
        variantBytes: 4_200,
        offline: { groups: 1, variants: 2, chains: 1 },
      },
      {
        releaseId: "sample-3",
        baseReleaseId: "sample-2",
        platform: "h5web",
        build: "sample-3",
        manifestVersion: "test-1",
        createdAt: "2026-12-23T09:00:00.000Z",
        expiresAt: "2027-01-23T09:00:00.000Z",
        status: "candidate",
        bundles: 3,
        images: 3,
        bytes: 18_432,
        variantImages: 0,
        variantBytes: 0,
        offline: { groups: 1, variants: 2, chains: 1 },
      },
      {
        releaseId: "sample-0",
        baseReleaseId: null,
        platform: "h5web",
        build: "sample-0",
        manifestVersion: "test-1",
        createdAt: "2026-12-20T08:00:00.000Z",
        expiresAt: "2027-01-20T08:00:00.000Z",
        status: "revoked",
        bundles: 2,
        images: 1,
        bytes: 4_096,
        variantImages: 0,
        variantBytes: 0,
        offline: { groups: 0, variants: 0, chains: 0 },
      },
    ],
    jobs: [
      {
        jobId: JOB_RUNNING_ID,
        operation: "import",
        target: "sample-delta",
        state: "running",
        reason: null,
        completed: 1,
        total: 3,
        updatedAt: "2026-12-23T09:05:00.000Z",
      },
      {
        jobId: JOB_DONE_ID,
        operation: "verify",
        target: "sample-2",
        state: "cancelled",
        reason: "interrupted",
        completed: 2,
        total: 2,
        updatedAt: "2026-12-23T08:50:00.000Z",
      },
    ],
    objects: 3,
    bytes: 24_576,
    freeBytes: 10 * 1024 * 1024 * 1024,
    reserveBytes: 256 * 1024 * 1024,
    delivery: { allowed: 42, missed: 3, allowedBytes: 512_000 },
  };
}

function renderAdminSection(state: GameAssetState): string {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(queryKeys.adminGameAssets, state);
  return renderToStaticMarkup(
    React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(GameAssetsAdminSection, { enabled: false }),
    ),
  );
}

test("gameAssetsViewModel formats bytes, resolves 409 conflicts safely, and guards publish/cleanup actions", () => {
  assert.equal(formatGameAssetBytes(512), "512 B");
  assert.equal(formatGameAssetBytes(2048), "2.0 KiB");
  assert.equal(formatGameAssetBytes(3 * 1024 * 1024), "3.00 MiB");
  assert.equal(formatGameAssetBytes(2 * 1024 * 1024 * 1024), "2.00 GiB");

  const conflict = resolveGameAssetError(
    new ApiClientError("revision mismatch", {
      status: 409,
      code: "CONFLICT",
    }),
    "发布版本",
  );
  assert.equal(conflict.shouldRefetch, true);
  assert.equal(conflict.shouldClearCleanupPreview, true);
  assert.equal(conflict.notice.tone, "warn");
  assert.match(conflict.notice.message, /409/);
  assert.match(conflict.notice.message, /已刷新最新状态/);

  const generic = resolveGameAssetError(new Error("storage offline"), "复验版本");
  assert.equal(generic.shouldRefetch, false);
  assert.equal(generic.shouldClearCleanupPreview, false);
  assert.equal(generic.notice.tone, "danger");

  assert.equal(isGameAssetJobActive({ state: "running" }), true);
  assert.equal(isGameAssetJobActive({ state: "cancelling" }), true);
  assert.equal(isGameAssetJobActive({ state: "cancelled" }), false);

  assert.equal(
    canPublishGameAssetRelease("sample-2", {
      releaseId: "sample-2",
      status: "published",
    }),
    false,
  );
  assert.equal(
    canPublishGameAssetRelease("sample-2", {
      releaseId: "sample-0",
      status: "revoked",
    }),
    false,
  );
  assert.equal(
    canPublishGameAssetRelease("sample-2", {
      releaseId: "sample-3",
      status: "candidate",
    }),
    true,
  );

  const emptyPlan: GameAssetCleanup = {
    planId: PLAN_ID,
    releases: [],
    objects: [],
    bytes: 0,
    activeWindows: true,
  };
  const activePlan: GameAssetCleanup = {
    planId: PLAN_ID,
    releases: ["sample-0"],
    objects: [OBJ_NAME],
    bytes: 4096,
    activeWindows: false,
  };
  assert.equal(canExecuteCleanupPlan(emptyPlan, false), false);
  assert.equal(canExecuteCleanupPlan(activePlan, true), false);
  assert.equal(canExecuteCleanupPlan(activePlan, false), true);

  const jobNotice = buildJobFinishedNotice({
    jobId: JOB_DONE_ID,
    operation: "import",
    target: "sample-a",
    state: "cancelled",
    reason: "interrupted",
    completed: 1,
    total: 3,
    updatedAt: "2026-12-23T09:00:00.000Z",
  });
  assert.equal(jobNotice.tone, "warn");
  assert.match(jobNotice.message, /已取消/);
  assert.match(jobNotice.message, /interrupted/);

  const cleanupNotice = buildCleanupFinishedNotice(activePlan);
  assert.equal(cleanupNotice.tone, "ok");
  assert.match(cleanupNotice.message, /释放 4\.0 KiB/);

  const builtId = buildRemoteSyncReleaseId({
    codeVersion: "2.59.6",
    mode: "delta",
    ktx2Encoding: "uastc",
    now: new Date("2026-12-25T14:38:00.000Z"),
    suffix: "9e19",
  });
  assert.equal(builtId, "v2.59.6-delta-uastc-20261225143800-9e19");
  assert.deepEqual(describeGameAssetReleaseId(builtId), {
    codeVersion: "v2.59.6",
    modeLabel: "增量",
    ktx2Label: "UASTC",
    isLegacyAutoId: false,
  });

  const plainFullId = buildRemoteSyncReleaseId({
    codeVersion: "v2.60.0",
    mode: "full",
    ktx2Encoding: "none",
    now: new Date("2026-12-25T15:00:00.000Z"),
    suffix: "ab12",
  });
  assert.equal(plainFullId, "v2.60.0-full-20261225150000-ab12");
  assert.deepEqual(describeGameAssetReleaseId(plainFullId), {
    codeVersion: "v2.60.0",
    modeLabel: "整包",
    ktx2Label: null,
    isLegacyAutoId: false,
  });

  assert.deepEqual(describeGameAssetReleaseId("rel-20261223122444-9e19"), {
    codeVersion: null,
    modeLabel: null,
    ktx2Label: null,
    isLegacyAutoId: true,
  });
  assert.deepEqual(describeGameAssetReleaseId("sample-2"), {
    codeVersion: null,
    modeLabel: null,
    ktx2Label: null,
    isLegacyAutoId: false,
  });
});

test("GameAssetsAdminSection renders unconfigured default-off state and configured active state accurately", () => {
  const offHtml = renderAdminSection(makeUnconfiguredState());
  assert.match(offHtml, /未配置根目录/);
  assert.match(offHtml, /分发关闭/);
  assert.match(offHtml, /资源分发/);
  assert.match(offHtml, /KTX2 加速/);
  assert.match(offHtml, /暂无版本/);

  const activeState = makeActiveState();
  const activeHtml = renderAdminSection(activeState);
  assert.match(activeHtml, /已配置/);
  assert.match(activeHtml, /分发开启/);
  assert.match(activeHtml, /KTX2 开启/);
  assert.match(activeHtml, /KTX2 2 图/);
  assert.match(activeHtml, /当前线上/);
  assert.match(activeHtml, /sample-2/);
  assert.match(activeHtml, /上一版：sample-1/);
  assert.match(activeHtml, /命中 42 · 未命中 3/);
  assert.match(activeHtml, /导入候选版/);
  assert.match(activeHtml, /取消任务/);
  assert.match(activeHtml, /回退/);
  assert.match(activeHtml, /清理/);
});

test("sub-panels enforce V12 action visibility, active H5 cleanup guard, and job cancel controls", () => {
  const activeState = makeActiveState();
  const tableHtml = renderToStaticMarkup(
    React.createElement(GameAssetsReleasesTable, {
      currentReleaseId: activeState.current,
      releases: activeState.releases,
      busy: false,
      onShowDiff: () => {},
      onVerify: () => {},
      onPublish: () => {},
      onRevoke: () => {},
    }),
  );
  // Only candidate "sample-3" should show a Publish button; revoked "sample-0" shows neither Publish nor Revoke
  assert.equal((tableHtml.match(/>发布</g) ?? []).length, 1);
  assert.equal((tableHtml.match(/>撤回</g) ?? []).length, 2);

  const cleanupProtectedHtml = renderToStaticMarkup(
    React.createElement(GameAssetsCleanupPreviewPanel, {
      plan: {
        planId: PLAN_ID,
        releases: [],
        objects: [],
        bytes: 0,
        activeWindows: true,
      },
      busy: false,
      onDismiss: () => {},
      onExecute: () => {},
    }),
  );
  assert.match(cleanupProtectedHtml, /活动窗口保护中/);
  assert.match(cleanupProtectedHtml, /不影响用户数据/);
  assert.match(cleanupProtectedHtml, /disabled=""[^>]*>确认清理/);

  const jobsHtml = renderToStaticMarkup(
    React.createElement(GameAssetsJobsPanel, {
      jobs: activeState.jobs,
      busy: false,
      onCancelJob: () => {},
    }),
  );
  // Only the running job should display a Cancel button
  assert.equal((jobsHtml.match(/>取消</g) ?? []).length, 1);
  assert.match(jobsHtml, /原因：interrupted/);

  const upstreamSample: GameAssetUpstream = {
    codeVersion: "2.59.6",
    manifestVersion: "0.1.0-androidh5",
    checkedAt: "2026-12-23T11:45:00.000Z",
    totalBundles: 2,
    changedCount: 1,
    bundles: [
      {
        name: "ui_chat",
        upstreamVersion: "642e8",
        currentVersion: "531d7",
        status: "changed",
      },
      {
        name: "icons",
        upstreamVersion: "99aa1",
        currentVersion: "99aa1",
        status: "unchanged",
      },
    ],
  };
  const syncOffHtml = renderToStaticMarkup(
    React.createElement(GameAssetsRemoteSyncPanel, {
      state: makeUnconfiguredState(),
      upstream: null,
      busyAction: null,
      onInspectUpstream: () => {},
      onStartRemoteSync: () => {},
    }),
  );
  assert.match(syncOffHtml, /未开启/);
  assert.match(syncOffHtml, /仅原图/);

  const syncOnHtml = renderToStaticMarkup(
    React.createElement(GameAssetsRemoteSyncPanel, {
      state: activeState,
      upstream: upstreamSample,
      busyAction: null,
      onInspectUpstream: () => {},
      onStartRemoteSync: () => {},
    }),
  );
  assert.match(syncOnHtml, /已开启/);
  assert.match(syncOnHtml, /KTX2: toktx/);
  assert.match(syncOnHtml, /v2\.59\.6/);
  assert.match(syncOnHtml, /全选（1）/);
  assert.match(syncOnHtml, /ui_chat/);
  assert.match(syncOnHtml, /确认分发许可/);
  assert.match(syncOnHtml, /版本名/);
  assert.match(syncOnHtml, /v2\.59\.6-delta-&lt;时间戳&gt;/);

  const versionedTableHtml = renderToStaticMarkup(
    React.createElement(GameAssetsReleasesTable, {
      currentReleaseId: "v2.59.6-delta-uastc-20261225143800-9e19",
      releases: [
        {
          ...activeState.releases[0]!,
          releaseId: "v2.59.6-delta-uastc-20261225143800-9e19",
        },
        {
          ...activeState.releases[1]!,
          releaseId: "rel-20261223122444-9e19",
        },
      ],
      busy: false,
      onShowDiff: () => {},
      onVerify: () => {},
      onPublish: () => {},
      onRevoke: () => {},
    }),
  );
  assert.match(versionedTableHtml, />v2\.59\.6</);
  assert.match(versionedTableHtml, />增量</);
  assert.match(versionedTableHtml, />UASTC</);
  assert.match(versionedTableHtml, /v2\.59\.6-delta-uastc-20261225143800-9e19/);
  assert.match(versionedTableHtml, /未记录上游版本号/);
});

test("admin game-assets API client enforces contract schemas, no-store caching, and CSRF on V12 write endpoints", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const activeState = makeActiveState();
  const runningJob: GameAssetJob = activeState.jobs[0]!;
  const cleanupPlan: GameAssetCleanup = {
    planId: PLAN_ID,
    releases: ["sample-0"],
    objects: [OBJ_NAME],
    bytes: 4096,
    activeWindows: false,
  };
  const meta = {
    requestId: "req-admin-ga-1",
    timestamp: "2026-12-23T10:00:00.000Z",
  };
  const calls: Array<{
    url: string;
    method: string;
    cache?: RequestCache;
    csrf?: string | null;
    body?: string;
  }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    calls.push({
      url,
      method,
      cache: init?.cache,
      csrf: headers.get("X-CSRF-Token"),
      body: typeof init?.body === "string" ? init.body : undefined,
    });

    if (url === "/api/v1/auth/csrf") {
      return Response.json({
        ok: true,
        data: { csrfToken: "csrf-test-token-123" },
        meta,
      });
    }
    if (url === "/api/v1/admin/game-assets" && method === "GET") {
      return Response.json({ ok: true, data: activeState, meta });
    }
    if (url.startsWith("/api/v1/admin/game-assets/diff?")) {
      return Response.json({
        ok: true,
        data: {
          releaseId: "sample-3",
          current: "sample-2",
          bundles: [
            {
              name: "game",
              from: "v1",
              to: "v2",
              added: 1,
              changed: 0,
              removed: 0,
            },
          ],
        },
        meta,
      });
    }
    if (url === "/api/v1/admin/game-assets/upstream" && method === "GET") {
      return Response.json({
        ok: true,
        data: {
          codeVersion: "2.59.6",
          manifestVersion: "0.1.0-androidh5",
          checkedAt: "2026-12-23T11:45:00.000Z",
          totalBundles: 1,
          changedCount: 1,
          bundles: [
            {
              name: "ui_chat",
              upstreamVersion: "642e8",
              currentVersion: "531d7",
              status: "changed",
            },
          ],
        },
        meta,
      });
    }
    if (
      url === "/api/v1/admin/game-assets/imports" ||
      url === "/api/v1/admin/game-assets/sync" ||
      url === "/api/v1/admin/game-assets/verify" ||
      url === "/api/v1/admin/game-assets/jobs/cancel" ||
      url === `/api/v1/admin/game-assets/jobs/${JOB_RUNNING_ID}`
    ) {
      return Response.json({ ok: true, data: runningJob, meta });
    }
    if (
      url === "/api/v1/admin/game-assets/publish" ||
      url === "/api/v1/admin/game-assets/revoke" ||
      url === "/api/v1/admin/game-assets/rollback" ||
      url === "/api/v1/admin/game-assets/mapping"
    ) {
      return Response.json({ ok: true, data: activeState, meta });
    }
    if (url === "/api/v1/admin/game-assets/cleanup") {
      return Response.json({ ok: true, data: cleanupPlan, meta });
    }
    return new Response("", { status: 404 });
  }) as typeof fetch;

  const state = await fetchAdminGameAssetsState();
  assert.equal(state.current, "sample-2");

  const diff = await fetchAdminGameAssetDiff("sample-3");
  assert.equal(diff.bundles.length, 1);

  const imported = await startAdminGameAssetImport("sample-delta");
  assert.equal(imported.jobId, JOB_RUNNING_ID);

  const polled = await fetchAdminGameAssetJob(JOB_RUNNING_ID);
  assert.equal(polled.state, "running");

  const cancelled = await cancelAdminGameAssetJob(JOB_RUNNING_ID);
  assert.equal(cancelled.jobId, JOB_RUNNING_ID);

  const verified = await startAdminGameAssetVerify("sample-2", false);
  assert.equal(verified.jobId, JOB_RUNNING_ID);

  await publishAdminGameAssetRelease("sample-3", 5);
  await revokeAdminGameAssetRelease("sample-3", 6);
  await rollbackAdminGameAssetRelease(7);
  await toggleAdminGameAssetMapping(8, false);
  await toggleAdminGameAssetVariants(9, true);

  const upstreamRes = await fetchAdminGameAssetsUpstream();
  assert.equal(upstreamRes.codeVersion, "2.59.6");

  const synced = await startAdminGameAssetRemoteSync({
    bundles: ["ui_chat"],
    mode: "delta",
    ktx2Encoding: "etc1s",
    confirmLicense: true,
  });
  assert.equal(synced.jobId, JOB_RUNNING_ID);

  const preview = await previewAdminGameAssetCleanup();
  assert.equal(preview.planId, PLAN_ID);

  const executed = await executeAdminGameAssetCleanup(PLAN_ID);
  assert.equal(executed.bytes, 4096);

  const assetCalls = calls.filter((c) =>
    c.url.startsWith("/api/v1/admin/game-assets"),
  );
  assert.equal(assetCalls.length, 15);
  for (const call of assetCalls) {
    assert.equal(call.cache, "no-store", `expected no-store on ${call.url}`);
    if (call.method === "POST") {
      assert.equal(
        call.csrf,
        "csrf-test-token-123",
        `expected CSRF header on POST ${call.url}`,
      );
    }
  }
});

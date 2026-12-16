import test from "node:test";
import assert from "node:assert/strict";
import { ResourceKeySchema, type ResourceKey, type ResourcesSnapshot } from "@xyzw/contracts";
import {
  computeResourceRefreshDiff,
  executeResourceRefresh,
  formatRefreshSummaryText,
  formatResourceNumber,
  formatSignedResourceDelta,
  MINUS_SIGN,
  type RefreshCoordinatorState,
} from "./resourceRefreshDiff";

function buildSnapshot(
  sampledAt: string,
  overrides: Partial<
    Record<ResourceKey, { value: number | null; delta: number | null }>
  > = {},
  defaultValue: number | null = 0
): ResourcesSnapshot {
  return {
    sampledAt,
    items: ResourceKeySchema.options.map((key) => {
      const override = overrides[key];
      if (override) {
        if (override.value === null) {
          return { key, value: null, delta: null };
        }
        return { key, value: override.value, delta: override.delta ?? 0 };
      }
      if (defaultValue === null) {
        return { key, value: null, delta: null };
      }
      return { key, value: defaultValue, delta: 0 };
    }),
  };
}

test("first sync records inventory without fabricating positive deltas", () => {
  const first = buildSnapshot("2026-12-14T08:00:00.000Z", {
    diamond: { value: 1000, delta: 0 },
    "recruit-token": { value: 11, delta: 0 },
  });

  const diff = computeResourceRefreshDiff(null, first);
  assert.equal(diff.kind, "first-sync");
  assert.equal(diff.changes.length, 0);
  assert.equal(diff.byKey.size, 0);
  assert.equal(formatRefreshSummaryText(diff), "首次同步，已记录库存");
});

test("refresh computes signed per-resource deltas across same-day and cross-day snapshots while preserving cumulative delta", () => {
  const s1 = buildSnapshot("2026-12-14T08:00:00.000Z", {
    diamond: { value: 1000, delta: 0 },
    "recruit-token": { value: 11, delta: 0 },
  });
  const s2 = buildSnapshot("2026-12-14T09:00:00.000Z", {
    diamond: { value: 1250, delta: 250 },
    "recruit-token": { value: 8, delta: -3 },
  });

  const diff1 = computeResourceRefreshDiff(s1, s2);
  assert.equal(diff1.kind, "changed");
  assert.equal(diff1.changes.length, 2);
  assert.equal(diff1.byKey.get("diamond")?.diff, 250);
  assert.equal(diff1.byKey.get("recruit-token")?.diff, -3);
  assert.equal(formatSignedResourceDelta(250)?.compact, "+250");
  assert.equal(formatSignedResourceDelta(-3)?.compact, `${MINUS_SIGN}3`);
  assert.equal(formatRefreshSummaryText(diff1), "本次刷新：1 项增加，1 项减少");

  // Cross-day refresh where recruit-token drops to 0 (valid stock) and diamond drops by 50
  const s3 = buildSnapshot("2026-12-15T08:00:00.000Z", {
    diamond: { value: 1200, delta: 200 },
    "recruit-token": { value: 0, delta: -11 },
  });

  const diff2 = computeResourceRefreshDiff(s2, s3);
  assert.equal(diff2.kind, "changed");
  assert.equal(diff2.byKey.get("diamond")?.diff, -50);
  assert.equal(diff2.byKey.get("diamond")?.cumulativeDelta, 200);
  assert.equal(diff2.byKey.get("recruit-token")?.diff, -8);
  assert.equal(diff2.byKey.get("recruit-token")?.cumulativeDelta, -11);

  // Verify original snapshot delta fields were never mutated
  assert.equal(s3.items.find((i) => i.key === "diamond")?.delta, 200);
  assert.equal(s3.items.find((i) => i.key === "recruit-token")?.delta, -11);

  // Repeat refresh with identical values clears previous changes
  const s4 = buildSnapshot("2026-12-15T08:05:00.000Z", {
    diamond: { value: 1200, delta: 200 },
    "recruit-token": { value: 0, delta: -11 },
  });
  const diff3 = computeResourceRefreshDiff(s3, s4);
  assert.equal(diff3.kind, "unchanged");
  assert.equal(diff3.changes.length, 0);
  assert.equal(formatRefreshSummaryText(diff3), "可比较的资源无变化");
});

test("unknown (null) resources are skipped instead of treated as zero", () => {
  const prev = buildSnapshot("2026-12-14T08:00:00.000Z", {
    diamond: { value: null, delta: null },
    "recruit-token": { value: 10, delta: 0 },
  });
  const next = buildSnapshot("2026-12-14T09:00:00.000Z", {
    diamond: { value: 500, delta: 0 },
    "recruit-token": { value: null, delta: null },
  });

  const diff = computeResourceRefreshDiff(prev, next);
  assert.equal(diff.kind, "unchanged");
  assert.equal(diff.changes.length, 0);
  assert.equal(diff.comparableCount, 21);
  assert.equal(diff.uncomparableCount, 2);
  assert.equal(
    formatRefreshSummaryText(diff),
    "可比较的资源无变化（另有 2 项无法比较）"
  );

  // All 23 unknown -> uncomparable
  const allNullPrev = buildSnapshot("2026-12-14T08:00:00.000Z", {}, null);
  const allNullNext = buildSnapshot("2026-12-14T09:00:00.000Z", {}, null);
  const allUnknown = computeResourceRefreshDiff(allNullPrev, allNullNext);
  assert.equal(allUnknown.kind, "uncomparable");
  assert.equal(allUnknown.comparableCount, 0);
  assert.equal(allUnknown.uncomparableCount, 23);
  assert.equal(formatRefreshSummaryText(allUnknown), "暂无可比较数据");
});

test("large numbers provide abbreviated text and exact integer representation", () => {
  const small = formatResourceNumber(1250);
  assert.equal(small.compact, "1,250");
  assert.equal(small.exact, "1,250");
  assert.equal(small.isAbbreviated, false);

  const wan = formatResourceNumber(125430);
  assert.equal(wan.compact, "12.54万");
  assert.equal(wan.exact, "125,430");
  assert.equal(wan.isAbbreviated, true);

  const negYi = formatSignedResourceDelta(-150_450_000);
  assert.ok(negYi);
  assert.equal(negYi.compact, `${MINUS_SIGN}1.50亿`);
  assert.equal(negYi.exact, `${MINUS_SIGN}150,450,000`);
  assert.equal(negYi.isAbbreviated, true);
  assert.equal(formatSignedResourceDelta(0), null);
});

test("executeResourceRefresh captures pre-click snapshot before cache mutation, deduplicates in-flight clicks, and orders log refetch after success", async () => {
  let cachedSnapshot: ResourcesSnapshot | null = buildSnapshot(
    "2026-12-14T08:00:00.000Z",
    { diamond: { value: 1000, delta: 0 } }
  );
  const events: string[] = [];
  let inFlight = false;
  let seq = 0;
  let fetchCount = 0;
  let latestState: RefreshCoordinatorState | null = null;
  let releaseFetch!: () => void;

  const exec = {
    getActiveRoleId: () => "role-a",
    isInFlight: () => inFlight,
    setInFlight: (v: boolean) => {
      inFlight = v;
    },
    nextSequence: () => ++seq,
    isCurrentSequence: (s: number) => s === seq,
    getPreviousSnapshot: () => cachedSnapshot,
    fetchResources: async () => {
      fetchCount += 1;
      events.push("fetch:start");
      await new Promise<void>((resolve) => {
        releaseFetch = resolve;
      });
      const fresh = buildSnapshot("2026-12-14T08:10:00.000Z", {
        diamond: { value: 1250, delta: 250 },
      });
      // Simulate queryFn writing fresh snapshot into caches before refetch() resolves
      cachedSnapshot = fresh;
      events.push("fetch:done");
      return { data: fresh };
    },
    onResult: (state: RefreshCoordinatorState) => {
      latestState = state;
      events.push(`result:${state.status}`);
    },
    onSuccessAfterDiff: () => {
      events.push("logs:refetch");
    },
  };

  const p1 = executeResourceRefresh(exec);
  const p2 = executeResourceRefresh(exec); // concurrent duplicate click must be ignored
  assert.equal(await p2, false);
  assert.equal(fetchCount, 1);

  releaseFetch();
  assert.equal(await p1, true);
  assert.equal(fetchCount, 1);
  assert.deepEqual(events, [
    "fetch:start",
    "fetch:done",
    "result:success",
    "logs:refetch",
  ]);
  assert.equal(latestState!.status, "success");
  assert.equal(latestState!.diff?.byKey.get("diamond")?.diff, 250);
  assert.equal(inFlight, false);
});

test("executeResourceRefresh clears stale diff on failure without triggering logs and ignores late responses after role switch", async () => {
  let activeRole = "role-a";
  let inFlight = false;
  let seq = 0;
  let logsRefetched = 0;
  let latestState: RefreshCoordinatorState = {
    status: "success",
    roleId: "role-a",
    diff: computeResourceRefreshDiff(
      buildSnapshot("2026-12-14T08:00:00.000Z", { diamond: { value: 100, delta: 0 } }),
      buildSnapshot("2026-12-14T08:05:00.000Z", { diamond: { value: 200, delta: 100 } })
    ),
    errorMessage: null,
  };

  // 1. Failure clears old diff and does not refetch logs
  const failed = await executeResourceRefresh({
    getActiveRoleId: () => activeRole,
    isInFlight: () => inFlight,
    setInFlight: (v) => {
      inFlight = v;
    },
    nextSequence: () => ++seq,
    isCurrentSequence: (s) => s === seq,
    getPreviousSnapshot: () =>
      buildSnapshot("2026-12-14T08:05:00.000Z", { diamond: { value: 200, delta: 100 } }),
    fetchResources: async () => ({ error: new Error("timeout") }),
    onResult: (state) => {
      latestState = state;
    },
    onSuccessAfterDiff: () => {
      logsRefetched += 1;
    },
    formatError: () => "请求超时",
  });
  assert.equal(failed, false);
  assert.equal(latestState.status, "error");
  assert.equal(latestState.diff, null);
  assert.equal(latestState.errorMessage, "请求超时");
  assert.equal(logsRefetched, 0);

  // 2. Role switch mid-flight ignores late response
  let resolveLate!: () => void;
  const resultsAfterSwitch: RefreshCoordinatorState[] = [];
  const latePromise = executeResourceRefresh({
    getActiveRoleId: () => activeRole,
    isInFlight: () => inFlight,
    setInFlight: (v) => {
      inFlight = v;
    },
    nextSequence: () => ++seq,
    isCurrentSequence: (s) => s === seq,
    getPreviousSnapshot: () => null,
    fetchResources: async () => {
      await new Promise<void>((resolve) => {
        resolveLate = resolve;
      });
      return {
        data: buildSnapshot("2026-12-14T08:20:00.000Z", {
          diamond: { value: 999, delta: 0 },
        }),
      };
    },
    onResult: (state) => {
      resultsAfterSwitch.push(state);
    },
    onSuccessAfterDiff: () => {
      logsRefetched += 1;
    },
  });

  // Switch to role-b before role-a's fetch finishes
  activeRole = "role-b";
  seq += 1;
  inFlight = false;

  resolveLate();
  assert.equal(await latePromise, false);
  assert.equal(resultsAfterSwitch.length, 0);
  assert.equal(logsRefetched, 0);
});

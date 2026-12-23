import test from "node:test";
import assert from "node:assert/strict";
import type {
  CloudLineup,
  LineupAssetDiff,
  LineupPreview,
  LineupReview,
  TeamSnapshot,
} from "@xyzw/contracts";
import { ApiClientError } from "@/lib/api-client";
import {
  buildApplyLineupRequest,
  createCloudLineupReviewController,
  formatAssetNullCurrent,
  formatCloudLineupError,
  formatClubTechEntries,
  formatEquipmentParts,
  formatLineupStepLabel,
  formatPearlBadgeLabel,
  formatPearlSnapshot,
  formatPositionTransition,
  formatScalarAssetValue,
  isOptionalAssetLineupStep,
  summarizeApplyOutcome,
  summarizePlannedOperations,
  validateApplyLineupResponse,
  validateLineupPreviewResponse,
  type TeamsData,
} from "./cloudLineupReview";

const ROLE_A = "850330df-171d-497a-a812-8a7317456753";
const ROLE_B = "850330df-171d-497a-a812-8a7317456754";
const LINEUP_1 = "11111111-1111-4111-8111-111111111111";
const LINEUP_2 = "22222222-2222-4222-8222-222222222222";
const HASH_A = "a".repeat(64);
const UPDATED_V1 = "2026-12-15T08:00:00.000Z";
const UPDATED_V2 = "2026-12-15T08:05:00.000Z";
const CHECKED_AT = "2026-12-15T08:01:00.000Z";

function makeSavedSnapshot(): TeamSnapshot {
  return {
    teamId: 1,
    toyId: 8,
    clubTech: { "2": 0 },
    heroes: [
      {
        position: 0,
        heroId: 101,
        fish: 33,
        pearls: { id: 11, skillId: 9, slotMap: { "1": 0 } },
        equip: { "1": { level: 10, quenchTimes: 0 } },
        enchant: { "1": 37 },
      },
      {
        position: 1,
        heroId: 102,
      },
    ],
  };
}

function makeChangedCurrentSnapshot(): TeamSnapshot {
  return {
    teamId: 1,
    toyId: 2,
    clubTech: { "2": 1 },
    heroes: [
      {
        position: 0,
        heroId: 102,
      },
      {
        position: 1,
        heroId: 101,
        equip: { "1": { level: 20, quenchTimes: 0 } },
        enchant: { "1": 37 },
      },
    ],
  };
}

function makeCloudLineup(overrides: Partial<CloudLineup> = {}): CloudLineup {
  return {
    id: LINEUP_1,
    name: "盐场主力",
    scenario: "盐场",
    slots: [
      { slot: 1, heroName: "武将101", roleTag: "主C" },
      { slot: 2, heroName: "武将102", roleTag: "副C" },
    ],
    updatedAt: UPDATED_V1,
    snapshot: makeSavedSnapshot(),
    ...overrides,
  };
}

function makePreview(overrides: Partial<LineupPreview> = {}): LineupPreview {
  const saved = overrides.saved ?? makeSavedSnapshot();
  const current = overrides.current ?? makeChangedCurrentSnapshot();
  const base: LineupPreview = {
    roleId: ROLE_A,
    lineupId: LINEUP_1,
    updatedAt: UPDATED_V1,
    checkedAt: CHECKED_AT,
    active: 2,
    saved,
    current,
    canApply: true,
    positions: [
      { position: 0, saved: 101, current: 102, status: "different" },
      { position: 1, saved: 102, current: 101, status: "different" },
    ],
    assets: [
      {
        field: "toyId",
        saved: 8,
        current: 2,
        status: "different",
        reason: "ready",
        operation: "switch_toy",
        attempted: false,
      },
      {
        field: "clubTech",
        saved: { "2": 0 },
        current: { "2": 1 },
        status: "different",
        reason: "compare_only",
        operation: "none",
        attempted: false,
      },
      {
        heroId: 101,
        field: "equip",
        saved: { "1": { level: 10, quenchTimes: 0 } },
        current: { "1": { level: 20, quenchTimes: 0 } },
        status: "different",
        reason: "compare_only",
        operation: "none",
        attempted: false,
      },
      {
        heroId: 101,
        field: "enchant",
        saved: { "1": 37 },
        current: { "1": 37 },
        status: "matched",
        reason: "matched",
        operation: "none",
        attempted: false,
      },
      {
        heroId: 101,
        field: "fish",
        saved: 33,
        current: null,
        status: "different",
        reason: "ready",
        operation: "load_pair",
        attempted: false,
      },
      {
        heroId: 101,
        field: "pearls",
        saved: { id: 11, skillId: 9, slotMap: { "1": 0 } },
        current: null,
        status: "different",
        reason: "ready",
        operation: "load_pair",
        attempted: false,
      },
    ],
    assetResult: "partial",
    previewHash: HASH_A,
    ...overrides,
  };
  return base;
}

function makeMatchedReview(overrides: Partial<LineupReview> = {}): LineupReview {
  const saved = makeSavedSnapshot();
  return {
    roleId: ROLE_A,
    lineupId: LINEUP_1,
    updatedAt: UPDATED_V1,
    checkedAt: CHECKED_AT,
    active: 1,
    saved,
    current: saved,
    canApply: true,
    positions: [
      { position: 0, saved: 101, current: 101, status: "matched" },
      { position: 1, saved: 102, current: 102, status: "matched" },
    ],
    assets: [
      {
        field: "toyId",
        saved: 8,
        current: 8,
        status: "matched",
        reason: "matched",
        operation: "none",
        attempted: true,
      },
      {
        field: "clubTech",
        saved: { "2": 0 },
        current: { "2": 0 },
        status: "matched",
        reason: "matched",
        operation: "none",
        attempted: false,
      },
      {
        heroId: 101,
        field: "equip",
        saved: { "1": { level: 10, quenchTimes: 0 } },
        current: { "1": { level: 10, quenchTimes: 0 } },
        status: "matched",
        reason: "matched",
        operation: "none",
        attempted: false,
      },
      {
        heroId: 101,
        field: "enchant",
        saved: { "1": 37 },
        current: { "1": 37 },
        status: "matched",
        reason: "matched",
        operation: "none",
        attempted: false,
      },
      {
        heroId: 101,
        field: "fish",
        saved: 33,
        current: 33,
        status: "matched",
        reason: "matched",
        operation: "none",
        attempted: true,
      },
      {
        heroId: 101,
        field: "pearls",
        saved: { id: 11, skillId: 9, slotMap: { "1": 0 } },
        current: { id: 11, skillId: 9, slotMap: { "1": 0 } },
        status: "matched",
        reason: "matched",
        operation: "none",
        attempted: true,
      },
    ],
    assetResult: "matched",
    ...overrides,
  };
}

function makeTeamsResponse(review?: LineupReview): TeamsData {
  const current = review ? review.current : makeSavedSnapshot();
  return {
    active: review ? review.active : 1,
    items: [current, { teamId: 2, heroes: [] }],
    ...(review ? { review } : {}),
  };
}

test("C1 validateLineupPreviewResponse enforces schema, roleId, lineupId, updatedAt, and teamId alignment", () => {
  const preview = makePreview();
  const valid = validateLineupPreviewResponse(preview, {
    roleId: ROLE_A,
    lineupId: LINEUP_1,
    expectedUpdatedAt: UPDATED_V1,
    expectedTeamId: 1,
  });
  assert.equal(valid.ok, true);

  assert.equal(
    validateLineupPreviewResponse(
      { ...preview, roleId: ROLE_B },
      { roleId: ROLE_A, lineupId: LINEUP_1, expectedUpdatedAt: UPDATED_V1 }
    ).ok,
    false
  );
  assert.equal(
    validateLineupPreviewResponse(
      { ...preview, lineupId: LINEUP_2 },
      { roleId: ROLE_A, lineupId: LINEUP_1, expectedUpdatedAt: UPDATED_V1 }
    ).ok,
    false
  );
  assert.equal(
    validateLineupPreviewResponse(
      { ...preview, updatedAt: UPDATED_V2 },
      { roleId: ROLE_A, lineupId: LINEUP_1, expectedUpdatedAt: UPDATED_V1 }
    ).ok,
    false
  );
  assert.equal(
    validateLineupPreviewResponse(
      preview,
      {
        roleId: ROLE_A,
        lineupId: LINEUP_1,
        expectedUpdatedAt: UPDATED_V1,
        expectedTeamId: 2,
      }
    ).ok,
    false
  );
  // Attempted must always be false in preview
  assert.equal(
    validateLineupPreviewResponse(
      {
        ...preview,
        assets: preview.assets.map((row, i) =>
          i === 0 ? { ...row, attempted: true } : row
        ),
      },
      { roleId: ROLE_A, lineupId: LINEUP_1, expectedUpdatedAt: UPDATED_V1 }
    ).ok,
    false
  );
});

test("C1 summarizePlannedOperations counts paired fish+pearls load_pair as ONE operation", () => {
  const preview = makePreview();
  const summary = summarizePlannedOperations(preview.assets);
  assert.equal(summary.switchToyCount, 1);
  assert.deepEqual(summary.loadFishHeroIds, []);
  assert.deepEqual(summary.loadPairHeroIds, [101]);
  assert.equal(summary.totalCount, 2);
  assert.ok(summary.descriptions.some((d) => d.includes("切换玩具（1 次）")));
  assert.ok(
    summary.descriptions.some((d) =>
      d.includes("司马懿 (#101) 鱼灵+鱼珠成对装配（1 次）")
    )
  );
});

test("a verified crystal switch is one optional lineup step with the requested face", () => {
  const current = { activeId: 73, reserveId: 17, face: 2 } as const;
  const saved = { activeId: 17, reserveId: 73, face: 1 } as const;
  const summary = summarizePlannedOperations([{
    field: "crystal", heroId: 101, current, saved,
    status: "different", reason: "ready", attempted: false,
    operation: "switch_crystal",
  }]);
  assert.equal(summary.totalCount, 1);
  assert.match(summary.descriptions[0]!, /切换水晶面/);
  const step = { operation: "switch_crystal", heroId: 101, crystalId: 17, face: 1 } as const;
  assert.equal(isOptionalAssetLineupStep(step), true);
  assert.match(formatLineupStepLabel(step), /水晶面 1（#17）/);
});

test("quench options report each distinct equipment part and face", () => {
  const pairFingerprint = "a".repeat(64);
  const rows: LineupAssetDiff[] = ([1, 2] as const).map((part) => ({
    field: "quench", heroId: 101, part,
    current: { face: 1, pairFingerprint }, saved: { face: 0, pairFingerprint },
    status: "different", reason: "ready", attempted: false, operation: "switch_quench",
  }));
  const summary = summarizePlannedOperations(rows);
  assert.equal(summary.totalCount, 2);
  assert.match(summary.descriptions[0]!, /部位 1 切换至洗练面 1/);
  assert.match(summary.descriptions[1]!, /部位 2 切换至洗练面 1/);
  const step = { operation: "switch_quench", heroId: 101, part: 2, face: 0 } as const;
  assert.equal(isOptionalAssetLineupStep(step), true);
  assert.match(formatLineupStepLabel(step), /部位 2 切换至洗练面 1/);
});

test("C1 formatting helpers preserve explicit 0, omit missing data, and distinguish empty vs unknown", () => {
  const equipParts = formatEquipmentParts({
    "2": { level: 0, quenchTimes: 0 },
    "1": { level: 10 },
  });
  assert.deepEqual(equipParts, [
    { part: "1", summary: "Lv.10" },
    { part: "2", summary: "Lv.0 / 淬炼 0 次" },
  ]);
  assert.equal(formatEquipmentParts(null), null);

  assert.equal(
    formatPearlSnapshot({ id: 11, skillId: 0, slotMap: { "1": 0 } }, "matched"),
    "ID 11 · 技能 0 · 槽位 1:0"
  );
  assert.equal(
    formatPearlSnapshot(
      { id: 11, skillId: 1033007, slotMap: { "1": 6, "2": 5 } },
      "matched"
    ),
    "ID 11 · 技能 碎盾 (#1033007) · 槽位 1:红色(6) / 2:橙色(5)"
  );
  assert.equal(
    formatPearlBadgeLabel({ id: 11, skillId: 1033007 }),
    "鱼珠 碎盾 (#11)"
  );
  assert.equal(formatPearlBadgeLabel({ id: 11 }), "鱼珠 #11");
  assert.deepEqual(formatClubTechEntries({ "101": 60, "2": 0 }), [
    "科技 #2: 0",
    "战士生命 (#101): 60",
  ]);
  assert.equal(
    formatScalarAssetValue("fish", 1304, "matched"),
    "赤羽 (#1304)"
  );
  assert.equal(
    formatScalarAssetValue("toyId", 8, "matched"),
    "驱蚊花露水 (#8)"
  );
  assert.equal(
    formatPearlSnapshot({ id: 11 }, "unavailable"),
    "ID 11 · 技能 未提供 · 槽位 未提供"
  );
  assert.equal(
    formatPearlSnapshot(null, "different", "ready"),
    "空位（未装配）"
  );
  assert.equal(
    formatPearlSnapshot(null, "unavailable", "unverified"),
    "未知（无法核实）"
  );

  const emptyFishRow: LineupAssetDiff = {
    heroId: 101,
    field: "fish",
    saved: 33,
    current: null,
    status: "different",
    reason: "ready",
    operation: "load_fish",
    attempted: false,
  };
  const unknownFishRow: LineupAssetDiff = {
    heroId: 101,
    field: "fish",
    saved: 33,
    current: null,
    status: "unavailable",
    reason: "unverified",
    operation: "none",
    attempted: false,
  };
  assert.equal(formatAssetNullCurrent(emptyFishRow), "空位（未装配）");
  assert.equal(formatAssetNullCurrent(unknownFishRow), "未知（无法核实）");

  assert.equal(
    formatPositionTransition({
      position: 0,
      saved: 101,
      current: null,
      status: "different",
    }),
    "位置 0：空位 → 司马懿 (#101)"
  );
  assert.equal(
    formatPositionTransition({
      position: 0,
      saved: 999,
      current: null,
      status: "different",
    }),
    "位置 0：空位 → 武将 #999"
  );
});

test("C1 buildApplyLineupRequest and validateApplyLineupResponse verify exact payload, items, and missing review", () => {
  const preview = makePreview();
  const payload = buildApplyLineupRequest(preview, false);
  assert.deepEqual(payload, {
    expected: preview.current,
    preview: {
      expectedUpdatedAt: preview.updatedAt,
      previewHash: preview.previewHash,
    },
    restoreAssets: false,
  });

  // Verified review response
  const review = makeMatchedReview();
  const teams = makeTeamsResponse(review);
  const okRes = validateApplyLineupResponse(teams, {
    roleId: ROLE_A,
    lineupId: LINEUP_1,
    expectedUpdatedAt: UPDATED_V1,
    expectedTeamId: 1,
  });
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.reviewMissing, false);
    assert.ok(okRes.review);
  }

  // Missing review is accepted with reviewMissing=true, NEVER claims full recovery
  const noReviewTeams = makeTeamsResponse(undefined);
  const missingRes = validateApplyLineupResponse(noReviewTeams, {
    roleId: ROLE_A,
    lineupId: LINEUP_1,
    expectedUpdatedAt: UPDATED_V1,
    expectedTeamId: 1,
  });
  assert.equal(missingRes.ok, true);
  if (missingRes.ok) {
    assert.equal(missingRes.reviewMissing, true);
    assert.equal(missingRes.review, null);
    const outcome = summarizeApplyOutcome(missingRes.teams, null, "盐场主力");
    assert.equal(outcome.tone, "warn");
    assert.match(outcome.message, /缺少 C1 核验详情|不能宣称/);
  }

  // Rejects mismatched items vs review.current
  const tamperedItems: TeamsData = {
    ...teams,
    items: [{ teamId: 1, heroes: [{ position: 0, heroId: 999 }] }],
  };
  assert.equal(
    validateApplyLineupResponse(tamperedItems, {
      roleId: ROLE_A,
      lineupId: LINEUP_1,
      expectedUpdatedAt: UPDATED_V1,
      expectedTeamId: 1,
    }).ok,
    false
  );

  // Rejects mismatched review roleId / lineupId / updatedAt
  assert.equal(
    validateApplyLineupResponse(
      makeTeamsResponse(makeMatchedReview({ roleId: ROLE_B })),
      {
        roleId: ROLE_A,
        lineupId: LINEUP_1,
        expectedUpdatedAt: UPDATED_V1,
        expectedTeamId: 1,
      }
    ).ok,
    false
  );
});

test("C1 summarizeApplyOutcome prioritizes readback_failed / stopped warning without claiming rollback", () => {
  const review = makeMatchedReview({
    assetResult: "partial",
    assets: [
      {
        field: "toyId",
        saved: 8,
        current: 2,
        status: "different",
        reason: "readback_failed",
        operation: "none",
        attempted: true,
      },
      {
        field: "clubTech",
        saved: { "2": 0 },
        current: { "2": 0 },
        status: "matched",
        reason: "matched",
        operation: "none",
        attempted: false,
      },
      {
        heroId: 101,
        field: "equip",
        saved: { "1": { level: 10, quenchTimes: 0 } },
        current: { "1": { level: 10, quenchTimes: 0 } },
        status: "matched",
        reason: "matched",
        operation: "none",
        attempted: false,
      },
      {
        heroId: 101,
        field: "enchant",
        saved: { "1": 37 },
        current: { "1": 37 },
        status: "matched",
        reason: "matched",
        operation: "none",
        attempted: false,
      },
      {
        heroId: 101,
        field: "fish",
        saved: 33,
        current: null,
        status: "different",
        reason: "stopped",
        operation: "none",
        attempted: false,
      },
      {
        heroId: 101,
        field: "pearls",
        saved: { id: 11, skillId: 9, slotMap: { "1": 0 } },
        current: null,
        status: "different",
        reason: "stopped",
        operation: "none",
        attempted: false,
      },
    ],
  });
  const outcome = summarizeApplyOutcome(
    makeTeamsResponse(review),
    review,
    "盐场主力"
  );
  assert.equal(outcome.tone, "warn");
  assert.equal(outcome.hasReadbackFailureOrStop, true);
  assert.equal(outcome.needsRefreshWarning, true);
  assert.match(outcome.message, /不承诺已自动回滚/);
  assert.match(outcome.message, /先同步游戏卡槽/);
});

test("C1 formatCloudLineupError distinguishes 400/401/403/404/409/429/502/503 and timeout", () => {
  const mk = (status: number, msg: string) =>
    new ApiClientError(msg, { status, code: "ERR" });

  assert.match(formatCloudLineupError(mk(400, "非法参数"), "preview"), /400/);
  assert.match(formatCloudLineupError(mk(401, "未登录"), "preview"), /401/);
  assert.match(formatCloudLineupError(mk(403, "CSRF 无效"), "apply"), /403/);
  assert.match(formatCloudLineupError(mk(404, "阵容不存在"), "preview"), /404/);
  assert.match(formatCloudLineupError(mk(409, "版本冲突"), "apply"), /409.*未自动覆盖/);
  assert.match(formatCloudLineupError(mk(429, "触发限流"), "preview"), /429/);
  assert.match(
    formatCloudLineupError(mk(502, "游戏服异常"), "apply"),
    /502.*可能部分生效/
  );
  assert.match(formatCloudLineupError(mk(503, "协议未配置"), "preview"), /503/);
  assert.match(
    formatCloudLineupError(new DOMException("Timeout", "TimeoutError"), "apply"),
    /超时.*可能部分生效/
  );
});

test("C1 controller enforces explicit preview, default restoreAssets=false, canApply guard, no double submit, and exact apply payload", async () => {
  const previewCalls: Array<{ lineupId: string; expectedUpdatedAt: string }> = [];
  const applyCalls: Array<{ lineupId: string; body: unknown }> = [];
  let appliedTeams: TeamsData | null = null;
  let resolveApply!: (value: unknown) => void;

  const previewData = makePreview();
  const controller = createCloudLineupReviewController({
    initialRoleId: ROLE_A,
    previewLineup: async (_roleId, lineupId, req) => {
      previewCalls.push({ lineupId, expectedUpdatedAt: req.expectedUpdatedAt });
      return previewData;
    },
    applyLineup: async (_roleId, lineupId, body) => {
      applyCalls.push({ lineupId, body });
      return new Promise((resolve) => {
        resolveApply = resolve;
      });
    },
    onStateChange: () => {},
    onApplySuccess: (teams) => {
      appliedTeams = teams;
    },
  });

  // Manual draft cannot preview
  const draft = makeCloudLineup({ id: LINEUP_2, snapshot: null });
  assert.equal(await controller.requestPreview(draft), false);
  assert.equal(previewCalls.length, 0);

  // Explicit preview
  const lineup = makeCloudLineup();
  assert.equal(await controller.requestPreview(lineup), true);
  assert.equal(previewCalls.length, 1);
  assert.deepEqual(previewCalls[0], {
    lineupId: LINEUP_1,
    expectedUpdatedAt: UPDATED_V1,
  });
  assert.equal(controller.getState().phase, "preview_ready");
  assert.equal(controller.getState().restoreAssets, false);

  // Confirm apply without checking restoreAssets; double-click is ignored
  const p1 = controller.confirmApply();
  const p2 = controller.confirmApply();
  assert.equal(await p2, false);
  assert.equal(applyCalls.length, 1);
  assert.deepEqual(applyCalls[0], {
    lineupId: LINEUP_1,
    body: {
      expected: previewData.current,
      preview: {
        expectedUpdatedAt: UPDATED_V1,
        previewHash: HASH_A,
      },
      restoreAssets: false,
    },
  });

  const teamsRes = makeTeamsResponse(makeMatchedReview());
  resolveApply(teamsRes);
  assert.equal(await p1, true);
  assert.equal(controller.getState().phase, "applied");
  assert.equal(controller.getState().restoreAssets, false);
  assert.ok(appliedTeams);
});

test("C1 controller blocks confirmApply when canApply=false and discards late preview on role switch, close, or concurrent rename", async () => {
  // 1. canApply=false blocks apply
  let applyCount = 0;
  const unapplicablePreview = makePreview({
    canApply: false,
    positions: [
      { position: 0, saved: 101, current: 102, status: "hero_missing" },
      { position: 1, saved: 102, current: 101, status: "different" },
    ],
  });
  const c1 = createCloudLineupReviewController({
    initialRoleId: ROLE_A,
    previewLineup: async () => unapplicablePreview,
    applyLineup: async () => {
      applyCount += 1;
      return makeTeamsResponse(makeMatchedReview());
    },
    onStateChange: () => {},
  });
  assert.equal(await c1.requestPreview(makeCloudLineup()), true);
  c1.setRestoreAssets(true);
  assert.equal(c1.getState().restoreAssets, false);
  assert.equal(await c1.confirmApply(), false);
  assert.equal(applyCount, 0);

  // 2. Slow preview aborted & discarded on role switch
  let resolveSlow!: (value: unknown) => void;
  let abortedSignal = false;
  const c2 = createCloudLineupReviewController({
    initialRoleId: ROLE_A,
    previewLineup: async (_r, _id, _req, signal) =>
      new Promise((resolve) => {
        signal.addEventListener("abort", () => {
          abortedSignal = true;
        });
        resolveSlow = resolve;
      }),
    applyLineup: async () => makeTeamsResponse(makeMatchedReview()),
    onStateChange: () => {},
  });
  const pending = c2.requestPreview(makeCloudLineup());
  c2.setRole(ROLE_B);
  assert.equal(abortedSignal, true);
  resolveSlow(makePreview());
  assert.equal(await pending, false);
  assert.equal(c2.getState().roleId, ROLE_B);
  assert.equal(c2.getState().phase, "idle");
  assert.equal(c2.getState().preview, null);

  // 3. Concurrent rename invalidates active preview & resets restoreAssets
  const c3 = createCloudLineupReviewController({
    initialRoleId: ROLE_A,
    previewLineup: async () => makePreview(),
    applyLineup: async () => makeTeamsResponse(makeMatchedReview()),
    onStateChange: () => {},
  });
  assert.equal(await c3.requestPreview(makeCloudLineup()), true);
  c3.setRestoreAssets(true);
  assert.equal(c3.getState().restoreAssets, true);
  c3.syncLineups([
    makeCloudLineup({ name: "已重命名", updatedAt: UPDATED_V2 }),
  ]);
  assert.equal(c3.getState().phase, "idle");
  assert.equal(c3.getState().preview, null);
  assert.equal(c3.getState().restoreAssets, false);
  assert.match(c3.getState().staleNotice ?? "", /版本已变更|重命名/);

  // 4. Close (dispose) discards late preview
  let resolveDisposed!: (value: unknown) => void;
  const c4 = createCloudLineupReviewController({
    initialRoleId: ROLE_A,
    previewLineup: async () =>
      new Promise((resolve) => {
        resolveDisposed = resolve;
      }),
    applyLineup: async () => makeTeamsResponse(makeMatchedReview()),
    onStateChange: () => {},
  });
  const pendingDispose = c4.requestPreview(makeCloudLineup());
  c4.dispose();
  resolveDisposed(makePreview());
  assert.equal(await pendingDispose, false);
  assert.equal(c4.getState().preview, null);
});

test("C1 controller handles 404 clearing, 409 conflict without auto-overwrite, and timeout with manual recovery", async () => {
  const notFoundIds: string[] = [];
  const conflictIds: string[] = [];
  let mode: "404" | "409" | "timeout" | "ok" = "404";

  const controller = createCloudLineupReviewController({
    initialRoleId: ROLE_A,
    timeoutMs: 30,
    previewLineup: async (_r, _id, _req, signal) => {
      if (mode === "404") {
        throw new ApiClientError("未找到云端阵容", {
          status: 404,
          code: "NOT_FOUND",
        });
      }
      if (mode === "timeout") {
        return new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      }
      return makePreview();
    },
    applyLineup: async () => {
      if (mode === "409") {
        throw new ApiClientError("预览已过期", {
          status: 409,
          code: "CONFLICT",
        });
      }
      return makeTeamsResponse(makeMatchedReview());
    },
    onStateChange: () => {},
    onLineupNotFound: (id) => notFoundIds.push(id),
    onLineupConflict: (id) => conflictIds.push(id),
  });

  // 404 clears invisible lineup
  assert.equal(await controller.requestPreview(makeCloudLineup()), false);
  assert.deepEqual(notFoundIds, [LINEUP_1]);
  assert.equal(controller.getState().selectedLineupId, null);
  assert.equal(controller.getState().errorStatus, 404);

  // Timeout does not auto-retry, allows manual recovery
  mode = "timeout";
  assert.equal(await controller.requestPreview(makeCloudLineup()), false);
  assert.equal(controller.getState().phase, "preview_error");
  assert.match(controller.getState().error ?? "", /超时/);

  // Manual recovery succeeds, then 409 on apply discards preview & checkbox
  mode = "ok";
  assert.equal(await controller.requestPreview(makeCloudLineup()), true);
  controller.setRestoreAssets(true);
  mode = "409";
  assert.equal(await controller.confirmApply(), false);
  assert.deepEqual(conflictIds, [LINEUP_1]);
  assert.equal(controller.getState().phase, "apply_error");
  assert.equal(controller.getState().preview, null);
  assert.equal(controller.getState().restoreAssets, false);
  assert.match(controller.getState().error ?? "", /409/);
});

test("C1-01 beginSlotSync/finishSlotSync invalidates preview, unchecks restoreAssets, blocks apply, drops late preview, and preserves post-apply readback", async () => {
  let applyCalls = 0;
  const slowPreviewHolder: { resolve?: (v: unknown) => void } = {};
  let previewMode: "fast" | "slow" = "fast";

  const controller = createCloudLineupReviewController({
    initialRoleId: ROLE_A,
    previewLineup: async () => {
      if (previewMode === "slow") {
        return new Promise((resolve) => {
          slowPreviewHolder.resolve = resolve;
        });
      }
      return makePreview();
    },
    applyLineup: async () => {
      applyCalls += 1;
      return makeTeamsResponse(makeMatchedReview());
    },
    onStateChange: () => {},
  });

  // 1. Preview ready + checked restoreAssets -> manual slot sync invalidates immediately
  assert.equal(await controller.requestPreview(makeCloudLineup()), true);
  controller.setRestoreAssets(true);
  assert.equal(controller.getState().restoreAssets, true);
  assert.ok(controller.getState().preview);

  controller.beginSlotSync();
  assert.equal(controller.getState().slotSyncing, true);
  assert.equal(controller.getState().preview, null);
  assert.equal(controller.getState().restoreAssets, false);
  assert.equal(controller.getState().phase, "idle");
  assert.match(controller.getState().staleNotice ?? "", /旧预览与装配勾选已清空/);

  // Confirming apply or re-checking during slot sync MUST be blocked (0 /apply calls)
  controller.setRestoreAssets(true);
  assert.equal(controller.getState().restoreAssets, false);
  assert.equal(await controller.confirmApply(), false);
  assert.equal(applyCalls, 0);

  // Finishing slot sync (success or failure) NEVER revives old preview or checkbox
  controller.finishSlotSync();
  assert.equal(controller.getState().slotSyncing, false);
  assert.equal(controller.getState().preview, null);
  assert.equal(controller.getState().restoreAssets, false);
  assert.equal(await controller.confirmApply(), false);
  assert.equal(applyCalls, 0);

  // 2. Late preview response after beginSlotSync MUST NOT revive stale preview
  previewMode = "slow";
  const pendingPreview = controller.requestPreview(makeCloudLineup());
  assert.equal(controller.getState().phase, "previewing");
  controller.beginSlotSync();
  controller.finishSlotSync();
  slowPreviewHolder.resolve?.(makePreview());
  assert.equal(await pendingPreview, false);
  assert.equal(controller.getState().preview, null);
  assert.equal(controller.getState().phase, "idle");
  assert.equal(await controller.confirmApply(), false);
  assert.equal(applyCalls, 0);

  // 3. Re-previewing after sync succeeds, applies cleanly, and subsequent slot sync preserves readback
  previewMode = "fast";
  assert.equal(await controller.requestPreview(makeCloudLineup()), true);
  assert.equal(controller.getState().restoreAssets, false);
  assert.equal(await controller.confirmApply(), true);
  assert.equal(applyCalls, 1);
  assert.equal(controller.getState().phase, "applied");
  assert.ok(controller.getState().applyResult);

  controller.beginSlotSync();
  assert.equal(controller.getState().phase, "applied");
  assert.ok(controller.getState().applyResult);
  assert.equal(controller.getState().staleNotice, null);
  controller.finishSlotSync();
  assert.equal(controller.getState().phase, "applied");
  assert.ok(controller.getState().applyResult);
});

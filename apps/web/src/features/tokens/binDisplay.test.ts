import test from "node:test";
import assert from "node:assert/strict";
import type { BinFileSummary, RoleSummary } from "@xyzw/contracts";
import {
  formatBinConflictMessage,
  formatBinIdentityStatusMeta,
  formatBinSlotLabel,
  formatBinSourceLabel,
  formatRoleOptionLabel,
  formatWxImportFeedback,
  resolveImportedRolesBinSummary,
  resolveWxImportFeedbackTone,
  shouldRequireH5MatchOnRebind,
  type ScannedRoleWithoutBin,
} from "./binDisplay";

const ROLE_DIRECT_1 = "11111111-1111-4111-8111-111111111111";
const ROLE_PROXY_1 = "22222222-2222-4222-8222-222222222222";
const ROLE_OTHER_MISSING = "33333333-3333-4333-8333-333333333333";
const ROLE_ALPHA = "44444444-4444-4444-8444-444444444444";
const ROLE_BETA = "55555555-5555-4555-8555-555555555555";
const BIN_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BIN_2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const sampleScannedRole: ScannedRoleWithoutBin = {
  roleId: ROLE_DIRECT_1,
  roleName: "1001服-咸鱼大王",
  server: "1001服",
  gameRoleId: "440462810",
  slot: 1,
};

function makeRole(overrides: Partial<RoleSummary> & Pick<RoleSummary, "id" | "name" | "server">): RoleSummary {
  return {
    tokenMasked: "tok_***",
    connectionState: "disconnected",
    autoTaskEnabled: true,
    lastActiveAt: null,
    createdAt: "2026-12-20T08:00:00.000Z",
    gameRoleId: null,
    ...overrides,
  };
}

function makeBin(overrides: Partial<BinFileSummary> & Pick<BinFileSummary, "id" | "roleId">): BinFileSummary {
  return {
    filename: "role.bin",
    sizeBytes: 1024,
    sha256: "0123456789abcdef0123456789abcdef",
    roleName: "1001服-咸鱼大王",
    uploadedAt: "2026-12-20T08:00:00.000Z",
    source: "wechat_direct_scan",
    identityStatus: "matched",
    ...overrides,
  };
}

test("formatBinSlotLabel formats base slot and alt slots", () => {
  assert.equal(formatBinSlotLabel(0), "基础位");
  assert.equal(formatBinSlotLabel(1), "分号 1");
  assert.equal(formatBinSlotLabel(2), "分号 2");
});

test("formatRoleOptionLabel marks missing scanned roles with slot info", () => {
  const missingMap = new Map([[sampleScannedRole.roleId, sampleScannedRole]]);
  assert.equal(
    formatRoleOptionLabel(
      { id: sampleScannedRole.roleId, name: "新名字", server: "1001服" },
      missingMap,
      "关联："
    ),
    "关联：新名字 (1001服 · 分号 1 · 缺少文件)"
  );
  assert.equal(
    formatRoleOptionLabel(
      { id: "other-id", name: "常规角色", server: "1002服" },
      missingMap
    ),
    "常规角色 (1002服)"
  );
});

test("shouldRequireH5MatchOnRebind only enforces match for unlinked BINs targeting missing scanned roles", () => {
  const missingIds = new Set([sampleScannedRole.roleId]);
  assert.equal(
    shouldRequireH5MatchOnRebind(null, sampleScannedRole.roleId, missingIds),
    true
  );
  assert.equal(
    shouldRequireH5MatchOnRebind("existing-role-id", sampleScannedRole.roleId, missingIds),
    false
  );
  assert.equal(
    shouldRequireH5MatchOnRebind(null, "normal-role-id", missingIds),
    false
  );
  assert.equal(shouldRequireH5MatchOnRebind(null, null, missingIds), false);
});

test("formatBinConflictMessage appends target scanned role identity when provided", () => {
  assert.equal(
    formatBinConflictMessage("启动文件与所选游戏角色不一致。", sampleScannedRole),
    "启动文件与所选游戏角色不一致。（目标角色：1001服-咸鱼大王 · 1001服 · 分号 1 · ID 440462810）"
  );
  assert.equal(
    formatBinConflictMessage(""),
    "文件身份核对未通过或存在冲突，已取消关联。"
  );
});

test("P2-01 proxy new import with empty BIN warehouse never claims BIN linked or ready for H5 launch", () => {
  const proxyRole = makeRole({
    id: ROLE_PROXY_1,
    name: "S1-代理角色",
    server: "S1",
    gameRoleId: null,
  });
  const res = { importedCount: 1, skippedCount: 0, items: [proxyRole] };
  const binSummary = resolveImportedRolesBinSummary({
    result: res,
    bins: { items: [], scannedRolesWithoutBin: [] },
  });

  assert.deepEqual(binSummary, {
    totalTargets: 1,
    linkedMatchedCount: 0,
    linkedAttentionCount: 0,
    missingCount: 1,
    unresolvedCount: 0,
    otherScannedMissingCount: 0,
  });

  const msg = formatWxImportFeedback(res, { source: "wx_scan", binSummary });
  assert.match(msg, /新增 1 个角色，跳过 0 个已有角色/);
  assert.match(msg, /未在「BIN 仓库」查到本次导入角色的关联启动文件/);
  assert.match(msg, /1 个角色暂无关联 BIN/);
  assert.doesNotMatch(msg, /已自动保存并关联/);
  assert.doesNotMatch(msg, /可直接用于 H5 启动/);
  assert.equal(resolveWxImportFeedbackTone({ source: "wx_scan", binSummary }), "info");
});

test("P2-01 proxy duplicate import (collision & control) never borrows another same-server role's matched BIN", () => {
  // Existing role Alpha on 1001服 with gameRoleId 90001 and 1 matched BIN
  const alphaBin = makeBin({
    id: BIN_1,
    roleId: ROLE_ALPHA,
    roleName: "1001服-角色甲",
    fileRoleId: "90001",
    identityStatus: "matched",
  });
  // Proxy role Beta on 1001服 with gameRoleId 95002 and 0 BINs
  const betaRole = makeRole({
    id: ROLE_BETA,
    name: "1001服-角色乙",
    server: "1001服",
    gameRoleId: "95002",
  });

  // First import of Beta (created): checks Beta's own workspace roleId -> missing, never borrows Alpha's BIN
  const firstRes = { importedCount: 1, skippedCount: 0, items: [betaRole] };
  const firstSummary = resolveImportedRolesBinSummary({
    result: firstRes,
    bins: { items: [alphaBin], scannedRolesWithoutBin: [] },
  });
  assert.deepEqual(firstSummary, {
    totalTargets: 1,
    linkedMatchedCount: 0,
    linkedAttentionCount: 0,
    missingCount: 1,
    unresolvedCount: 0,
    otherScannedMissingCount: 0,
  });
  const firstMsg = formatWxImportFeedback(firstRes, {
    source: "wx_scan",
    binSummary: firstSummary,
  });
  assert.match(firstMsg, /未在「BIN 仓库」查到本次导入角色的关联启动文件/);
  assert.doesNotMatch(firstMsg, /身份已核实/);

  // Duplicate import of Beta (skipped=1, items=[]): even when Alpha has a matched BIN on the same server
  // and proxy selection ID collides with Alpha's gameRoleId (90001) or does not collide (80999),
  // skipped items without verified workspace role IDs MUST be unresolved.
  const dupRes = { importedCount: 0, skippedCount: 1, items: [] };
  const dupSummary = resolveImportedRolesBinSummary({
    result: dupRes,
    bins: { items: [alphaBin], scannedRolesWithoutBin: [] },
  });
  assert.deepEqual(dupSummary, {
    totalTargets: 1,
    linkedMatchedCount: 0,
    linkedAttentionCount: 0,
    missingCount: 0,
    unresolvedCount: 1,
    otherScannedMissingCount: 0,
  });

  const dupMsg = formatWxImportFeedback(dupRes, {
    source: "wx_scan",
    binSummary: dupSummary,
  });
  assert.match(dupMsg, /新增 0 个角色，跳过 1 个已有角色/);
  assert.match(dupMsg, /仅微信直连重扫已核验且 H5 就绪的同一身份角色时才会同步更新游戏凭证/);
  assert.match(dupMsg, /未能确认本次涉及角色的 BIN 关联状态/);
  assert.match(dupMsg, /BIN 仓库/);
  assert.doesNotMatch(dupMsg, /已关联登录 BIN/);
  assert.doesNotMatch(dupMsg, /身份已核实/);
  assert.doesNotMatch(dupMsg, /已自动保存并关联/);
  assert.doesNotMatch(dupMsg, /可直接用于 H5 启动/);
  assert.doesNotMatch(dupMsg, /游戏凭证已同步更新/);
  assert.equal(resolveWxImportFeedbackTone({ source: "wx_scan", binSummary: dupSummary }), "info");
});

test("P2-01 mixed new + skipped import checks created role's own BIN only and keeps skipped items unresolved", () => {
  const alphaBin = makeBin({
    id: BIN_1,
    roleId: ROLE_ALPHA,
    roleName: "1001服-角色甲",
    fileRoleId: "90001",
    identityStatus: "matched",
  });
  const betaRole = makeRole({
    id: ROLE_BETA,
    name: "1001服-角色乙",
    server: "1001服",
    gameRoleId: "95002",
  });
  const directRole = makeRole({
    id: ROLE_DIRECT_1,
    name: "1001服-直连新号",
    server: "1001服",
    gameRoleId: "440462810",
  });
  const directBin = makeBin({
    id: BIN_2,
    roleId: ROLE_DIRECT_1,
    roleName: directRole.name,
    fileRoleId: "440462810",
    identityStatus: "matched",
  });

  // Mixed case 1: 1 newly created proxy role without BIN + 1 skipped item (while Alpha has matched BIN on 1001服)
  const mixedNoBinRes = { importedCount: 1, skippedCount: 1, items: [betaRole] };
  const mixedNoBinSummary = resolveImportedRolesBinSummary({
    result: mixedNoBinRes,
    bins: { items: [alphaBin], scannedRolesWithoutBin: [] },
  });
  assert.deepEqual(mixedNoBinSummary, {
    totalTargets: 2,
    linkedMatchedCount: 0,
    linkedAttentionCount: 0,
    missingCount: 1,
    unresolvedCount: 1,
    otherScannedMissingCount: 0,
  });
  const mixedNoBinMsg = formatWxImportFeedback(mixedNoBinRes, {
    source: "wx_scan",
    binSummary: mixedNoBinSummary,
  });
  assert.match(mixedNoBinMsg, /1 个暂无关联 BIN/);
  assert.match(mixedNoBinMsg, /1 个关联状态未能确认/);
  assert.doesNotMatch(mixedNoBinMsg, /身份已核实/);
  assert.equal(resolveWxImportFeedbackTone({ source: "wx_scan", binSummary: mixedNoBinSummary }), "info");

  // Mixed case 2: 1 newly created direct role with matched BIN + 1 skipped item
  const mixedLinkedRes = { importedCount: 1, skippedCount: 1, items: [directRole] };
  const mixedLinkedSummary = resolveImportedRolesBinSummary({
    result: mixedLinkedRes,
    bins: { items: [alphaBin, directBin], scannedRolesWithoutBin: [] },
  });
  assert.deepEqual(mixedLinkedSummary, {
    totalTargets: 2,
    linkedMatchedCount: 1,
    linkedAttentionCount: 0,
    missingCount: 0,
    unresolvedCount: 1,
    otherScannedMissingCount: 0,
  });
  const mixedLinkedMsg = formatWxImportFeedback(mixedLinkedRes, {
    source: "wx_scan",
    binSummary: mixedLinkedSummary,
  });
  assert.match(mixedLinkedMsg, /1 个已关联登录 BIN（身份已核实）/);
  assert.match(mixedLinkedMsg, /1 个关联状态未能确认/);
  assert.equal(resolveWxImportFeedbackTone({ source: "wx_scan", binSummary: mixedLinkedSummary }), "info");
});

test("P2-01 direct scan import confirms linked BIN only when explicit matched BIN record exists for the created role", () => {
  const directRole = makeRole({
    id: ROLE_DIRECT_1,
    name: "1001服-咸鱼大王",
    server: "1001服",
    gameRoleId: "440462810",
  });
  const linkedBin = makeBin({
    id: BIN_1,
    roleId: ROLE_DIRECT_1,
    identityStatus: "matched",
  });

  // Direct new import with linked matched BIN
  const newRes = { importedCount: 1, skippedCount: 0, items: [directRole] };
  const linkedSummary = resolveImportedRolesBinSummary({
    result: newRes,
    bins: { items: [linkedBin], scannedRolesWithoutBin: [] },
  });
  assert.deepEqual(linkedSummary, {
    totalTargets: 1,
    linkedMatchedCount: 1,
    linkedAttentionCount: 0,
    missingCount: 0,
    unresolvedCount: 0,
    otherScannedMissingCount: 0,
  });
  const linkedMsg = formatWxImportFeedback(newRes, {
    source: "wx_scan",
    binSummary: linkedSummary,
  });
  assert.match(linkedMsg, /已在「BIN 仓库」查到本次 1 个角色的已关联登录 BIN（身份已核实）/);
  assert.doesNotMatch(linkedMsg, /可直接用于 H5 启动/);
  assert.equal(resolveWxImportFeedbackTone({ source: "wx_scan", binSummary: linkedSummary }), "ok");

  // Direct import without linked BIN (role appears in scannedRolesWithoutBin)
  const missingSummary = resolveImportedRolesBinSummary({
    result: newRes,
    bins: { items: [], scannedRolesWithoutBin: [sampleScannedRole] },
  });
  assert.deepEqual(missingSummary, {
    totalTargets: 1,
    linkedMatchedCount: 0,
    linkedAttentionCount: 0,
    missingCount: 1,
    unresolvedCount: 0,
    otherScannedMissingCount: 0,
  });
  const missingMsg = formatWxImportFeedback(newRes, {
    source: "wx_scan",
    binSummary: missingSummary,
  });
  assert.match(missingMsg, /未在「BIN 仓库」查到本次导入角色的关联启动文件/);
  assert.doesNotMatch(missingMsg, /其他扫码角色缺少 BIN/);
  assert.equal(resolveWxImportFeedbackTone({ source: "wx_scan", binSummary: missingSummary }), "info");

  // Direct import with multiple linked BINs or unverified/mismatch status requires attention
  const multiBinSummary = resolveImportedRolesBinSummary({
    result: newRes,
    bins: {
      items: [linkedBin, makeBin({ id: BIN_2, roleId: ROLE_DIRECT_1, identityStatus: "unverified" })],
      scannedRolesWithoutBin: [],
    },
  });
  assert.equal(multiBinSummary.linkedAttentionCount, 1);
  assert.equal(multiBinSummary.linkedMatchedCount, 0);
  const multiBinMsg = formatWxImportFeedback(newRes, {
    source: "wx_scan",
    binSummary: multiBinSummary,
  });
  assert.match(multiBinMsg, /存在多个文件或身份待核实\/不匹配/);
  assert.equal(resolveWxImportFeedbackTone({ source: "wx_scan", binSummary: multiBinSummary }), "info");
});

test("P2-01 separates other missing scanned roles under the account from the currently imported role", () => {
  const directRole = makeRole({
    id: ROLE_DIRECT_1,
    name: "1001服-咸鱼大王",
    server: "1001服",
    gameRoleId: "440462810",
  });
  const otherMissing: ScannedRoleWithoutBin = {
    roleId: ROLE_OTHER_MISSING,
    roleName: "1002服-历史分号",
    server: "1002服",
    gameRoleId: "999000111",
    slot: 0,
  };
  const res = { importedCount: 1, skippedCount: 0, items: [directRole] };

  // Current direct role has linked BIN while another account role is missing BIN
  const summaryWithOther = resolveImportedRolesBinSummary({
    result: res,
    bins: {
      items: [makeBin({ id: BIN_1, roleId: ROLE_DIRECT_1, identityStatus: "matched" })],
      scannedRolesWithoutBin: [otherMissing],
    },
  });
  assert.equal(summaryWithOther.linkedMatchedCount, 1);
  assert.equal(summaryWithOther.missingCount, 0);
  assert.equal(summaryWithOther.otherScannedMissingCount, 1);
  const msgWithOther = formatWxImportFeedback(res, {
    source: "wx_scan",
    binSummary: summaryWithOther,
  });
  assert.match(msgWithOther, /已在「BIN 仓库」查到本次 1 个角色的已关联登录 BIN（身份已核实）/);
  assert.match(msgWithOther, /另外账户下还有 1 个其他扫码角色缺少 BIN/);
  assert.equal(resolveWxImportFeedbackTone({ source: "wx_scan", binSummary: summaryWithOther }), "info");

  // Current proxy role has no BIN while another account role is also missing BIN
  const proxyRole = makeRole({
    id: ROLE_PROXY_1,
    name: "S1-代理角色",
    server: "S1",
    gameRoleId: null,
  });
  const proxyRes = { importedCount: 1, skippedCount: 0, items: [proxyRole] };
  const proxyWithOther = resolveImportedRolesBinSummary({
    result: proxyRes,
    bins: { items: [], scannedRolesWithoutBin: [otherMissing] },
  });
  assert.equal(proxyWithOther.missingCount, 1);
  assert.equal(proxyWithOther.otherScannedMissingCount, 1);
  const proxyMsg = formatWxImportFeedback(proxyRes, {
    source: "wx_scan",
    binSummary: proxyWithOther,
  });
  assert.match(proxyMsg, /未在「BIN 仓库」查到本次导入角色的关联启动文件/);
  assert.match(proxyMsg, /另外账户下还有 1 个其他扫码角色缺少 BIN/);
  assert.doesNotMatch(proxyMsg, /已自动保存并关联/);
});

test("formatWxImportFeedback handles refresh failures without inferring BIN status and preserves BIN import wording", () => {
  // Refresh failure must keep server-confirmed counts, show retry cue, and never claim BIN linked or renewal
  const refreshFailedNoSkip = formatWxImportFeedback(
    { importedCount: 3, skippedCount: 0, items: [] },
    { refreshFailed: true, refreshError: "角色列表刷新失败：HTTP 502" }
  );
  assert.match(refreshFailedNoSkip, /新增 3 个角色，跳过 0 个已有角色/);
  assert.match(refreshFailedNoSkip, /导入结果已保存至服务端/);
  assert.match(refreshFailedNoSkip, /列表刷新失败/);
  assert.match(refreshFailedNoSkip, /角色列表刷新失败：HTTP 502/);
  assert.match(refreshFailedNoSkip, /未核实 BIN 关联状态/);
  assert.match(refreshFailedNoSkip, /立即刷新/);
  assert.doesNotMatch(refreshFailedNoSkip, /已自动保存并关联/);
  assert.doesNotMatch(refreshFailedNoSkip, /可直接用于 H5 启动/);
  assert.doesNotMatch(refreshFailedNoSkip, /游戏凭证已同步更新/);
  assert.doesNotMatch(refreshFailedNoSkip, /更新游戏凭证/);
  assert.equal(resolveWxImportFeedbackTone({ refreshFailed: true }), "warn");

  // BIN import never renews credentials even when skippedCount > 0
  const binImportSkipped = formatWxImportFeedback(
    { importedCount: 0, skippedCount: 1, items: [] },
    { source: "bin_import" }
  );
  assert.match(binImportSkipped, /BIN 角色导入完成/);
  assert.match(binImportSkipped, /不会更新游戏凭证/);
  assert.doesNotMatch(binImportSkipped, /游戏凭证已同步更新/);
  assert.equal(resolveWxImportFeedbackTone({ source: "bin_import" }), "ok");
});

test("formatBinSourceLabel and formatBinIdentityStatusMeta format BE-04 BIN metadata", () => {
  assert.equal(formatBinSourceLabel("wechat_direct_scan"), "微信扫码");
  assert.equal(formatBinSourceLabel("manual_upload"), "手动上传");
  assert.equal(formatBinSourceLabel(undefined), null);

  assert.deepEqual(formatBinIdentityStatusMeta("matched"), {
    label: "身份已核实",
    tone: "ok",
  });
  assert.deepEqual(formatBinIdentityStatusMeta("mismatch"), {
    label: "文件身份不匹配",
    tone: "danger",
  });
  assert.deepEqual(formatBinIdentityStatusMeta("unverified"), {
    label: "文件身份待核实",
    tone: "warn",
  });
  assert.deepEqual(formatBinIdentityStatusMeta("missing"), {
    label: "缺少文件",
    tone: "warn",
  });
  assert.equal(formatBinIdentityStatusMeta(undefined), null);
});

test("formatWxImportFeedback and resolveImportedRolesBinSummary use server outcomes to confirm direct rescan renewal and BIN linkage", () => {
  const directBin = makeBin({
    id: BIN_2,
    roleId: ROLE_DIRECT_1,
    roleName: "1001服-咸鱼大王",
    fileRoleId: "440462810",
    identityStatus: "matched",
  });

  const renewedRes = {
    importedCount: 0,
    skippedCount: 1,
    items: [],
    outcomes: [
      {
        candidateId: "440462810",
        roleId: ROLE_DIRECT_1,
        status: "renewed" as const,
      },
    ],
  };

  const renewedSummary = resolveImportedRolesBinSummary({
    result: renewedRes,
    bins: { items: [directBin], scannedRolesWithoutBin: [] },
  });
  assert.deepEqual(renewedSummary, {
    totalTargets: 1,
    linkedMatchedCount: 1,
    linkedAttentionCount: 0,
    missingCount: 0,
    unresolvedCount: 0,
    otherScannedMissingCount: 0,
  });

  const renewedMsg = formatWxImportFeedback(renewedRes, {
    source: "wx_scan",
    binSummary: renewedSummary,
  });
  assert.match(renewedMsg, /新增 0 个角色，覆盖更新 1 个已有角色/);
  assert.match(renewedMsg, /已更新加密游戏凭证与对应扫码 BIN/);
  assert.match(renewedMsg, /已在「BIN 仓库」查到本次 1 个角色的已关联登录 BIN（身份已核实）/);
  assert.doesNotMatch(renewedMsg, /未能确认本次涉及角色的 BIN 关联状态/);
  assert.equal(
    resolveWxImportFeedbackTone({ source: "wx_scan", binSummary: renewedSummary }),
    "ok"
  );

  // Proxy / non-renewed outcome reports skipped accurately without claiming credential renewal
  const skippedOutcomeRes = {
    importedCount: 0,
    skippedCount: 1,
    items: [],
    outcomes: [
      {
        candidateId: "a",
        roleId: ROLE_PROXY_1,
        status: "skipped" as const,
      },
    ],
  };
  const skippedOutcomeSummary = resolveImportedRolesBinSummary({
    result: skippedOutcomeRes,
    bins: { items: [], scannedRolesWithoutBin: [] },
  });
  assert.deepEqual(skippedOutcomeSummary, {
    totalTargets: 1,
    linkedMatchedCount: 0,
    linkedAttentionCount: 0,
    missingCount: 1,
    unresolvedCount: 0,
    otherScannedMissingCount: 0,
  });
  const skippedOutcomeMsg = formatWxImportFeedback(skippedOutcomeRes, {
    source: "wx_scan",
    binSummary: skippedOutcomeSummary,
  });
  assert.match(skippedOutcomeMsg, /跳过 1 个已有角色（未触发凭证覆盖/);
  assert.match(skippedOutcomeMsg, /1 个角色暂无关联 BIN/);
  assert.doesNotMatch(skippedOutcomeMsg, /覆盖更新 \d+ 个/);

  // Renewed role that only has a manual_upload BIN warns the user instead of falsely reassuring
  const manualBin = makeBin({
    id: BIN_1,
    roleId: ROLE_DIRECT_1,
    source: "manual_upload",
    identityStatus: "matched",
  });
  const manualOnlySummary = resolveImportedRolesBinSummary({
    result: renewedRes,
    bins: { items: [manualBin], scannedRolesWithoutBin: [] },
  });
  assert.equal(manualOnlySummary.renewedManualOnlyCount, 1);
  const manualOnlyMsg = formatWxImportFeedback(renewedRes, {
    source: "wx_scan",
    binSummary: manualOnlySummary,
  });
  assert.match(manualOnlyMsg, /仅关联「手动上传」BIN/);
  assert.match(manualOnlyMsg, /删除该旧手动文件后再重新扫码/);
  assert.equal(
    resolveWxImportFeedbackTone({
      source: "wx_scan",
      binSummary: manualOnlySummary,
    }),
    "warn"
  );
});

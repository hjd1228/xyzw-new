import test from "node:test";
import assert from "node:assert/strict";
import {
  formatBinConflictMessage,
  formatBinIdentityStatusMeta,
  formatBinSlotLabel,
  formatBinSourceLabel,
  formatRoleOptionLabel,
  formatWxImportFeedback,
  shouldRequireH5MatchOnRebind,
  type ScannedRoleWithoutBin,
} from "./binDisplay";

const sampleScannedRole: ScannedRoleWithoutBin = {
  roleId: "11111111-1111-4111-8111-111111111111",
  roleName: "1001服-咸鱼大王",
  server: "1001服",
  gameRoleId: "440462810",
  slot: 1,
};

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

test("formatWxImportFeedback accurately reports auto-saved BIN, missing BINs, and refresh failures (P1-03)", () => {
  const autoSaved = formatWxImportFeedback(
    { importedCount: 2, skippedCount: 1, items: [] },
    { missingBinCount: 0 }
  );
  assert.match(autoSaved, /新增 2 个角色/);
  assert.match(autoSaved, /跳过 1 个已有角色/);
  assert.match(autoSaved, /已自动保存并关联/);
  assert.doesNotMatch(autoSaved, /不会自动生成/);

  const withMissing = formatWxImportFeedback(
    { importedCount: 1, skippedCount: 0, items: [] },
    { missingBinCount: 2 }
  );
  assert.match(withMissing, /仍有 2 个扫码角色缺少文件/);
  assert.doesNotMatch(withMissing, /不会自动生成/);

  const refreshFailed = formatWxImportFeedback(
    { importedCount: 3, skippedCount: 0, items: [] },
    { refreshFailed: true, refreshError: "网络超时" }
  );
  assert.match(refreshFailed, /数据已保存至服务端/);
  assert.match(refreshFailed, /列表刷新失败/);
  assert.match(refreshFailed, /网络超时/);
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

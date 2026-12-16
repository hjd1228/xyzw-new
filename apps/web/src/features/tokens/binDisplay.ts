import type {
  BatchImportRolesResponse,
  BinFileSummary,
  RoleSummary,
  ScannedRoleWithoutBinSchema,
} from "@xyzw/contracts";
import type { z } from "zod";

export type ScannedRoleWithoutBin = z.infer<typeof ScannedRoleWithoutBinSchema>;

/** Format BIN file source metadata from GET /api/v1/bins. */
export function formatBinSourceLabel(
  source: BinFileSummary["source"]
): string | null {
  if (source === "wechat_direct_scan") return "微信扫码";
  if (source === "manual_upload") return "手动上传";
  return null;
}

/** Format BIN list-level identity status badge metadata. */
export function formatBinIdentityStatusMeta(
  status: BinFileSummary["identityStatus"]
): { label: string; tone: "ok" | "danger" | "warn" | "neutral" } | null {
  if (!status) return null;
  if (status === "matched") return { label: "身份已核实", tone: "ok" };
  if (status === "mismatch") return { label: "文件身份不匹配", tone: "danger" };
  if (status === "unverified") return { label: "文件身份待核实", tone: "warn" };
  return { label: "缺少文件", tone: "warn" };
}

/** Format same-server slot index (0 = 基础位, 1 = 分号 1, 2 = 分号 2). */
export function formatBinSlotLabel(slot: number): string {
  if (slot === 0) return "基础位";
  if (slot === 1) return "分号 1";
  if (slot === 2) return "分号 2";
  return `分号 ${slot}`;
}

/** Build a clear role selector label, highlighting scanned roles still missing a BIN file. */
export function formatRoleOptionLabel(
  role: Pick<RoleSummary, "id" | "name" | "server">,
  missingByRoleId: ReadonlyMap<string, ScannedRoleWithoutBin>,
  prefix = ""
): string {
  const missing = missingByRoleId.get(role.id);
  if (missing) {
    return `${prefix}${role.name} (${role.server} · ${formatBinSlotLabel(missing.slot)} · 缺少文件)`;
  }
  return `${prefix}${role.name} (${role.server})`;
}

/**
 * Enforce H5 identity match when linking an unlinked BIN file to a scanned role
 * that currently has no BIN file, preventing accidental cross-role binding.
 */
export function shouldRequireH5MatchOnRebind(
  currentBinRoleId: string | null,
  nextRoleId: string | null,
  missingScannedRoleIds: ReadonlySet<string>
): boolean {
  return (
    currentBinRoleId === null &&
    nextRoleId !== null &&
    missingScannedRoleIds.has(nextRoleId)
  );
}

/** Build a clear user-facing conflict message when BIN upload or binding fails with 409. */
export function formatBinConflictMessage(
  serverMessage: string | undefined,
  targetRole?: Pick<
    ScannedRoleWithoutBin,
    "roleName" | "server" | "gameRoleId" | "slot"
  >
): string {
  const detail = serverMessage?.trim() || "文件身份核对未通过或存在冲突，已取消关联。";
  if (!targetRole) return detail;
  return `${detail}（目标角色：${targetRole.roleName} · ${targetRole.server} · ${formatBinSlotLabel(targetRole.slot)} · ID ${targetRole.gameRoleId}）`;
}

export interface WxImportFeedbackOptions {
  /** Number of scanned roles currently missing a linked BIN after refreshing /api/v1/bins. */
  missingBinCount?: number;
  /** True when the import API succeeded, but refreshing roles/bins lists failed. */
  refreshFailed?: boolean;
  /** Optional refresh error detail. */
  refreshError?: string;
}

/**
 * Format post-WeChat-QR-scan import summary strictly reflecting real backend behavior:
 * direct WeChat scan auto-saves and links verified role BINs (and backfills missing BINs on rescan).
 */
export function formatWxImportFeedback(
  res: BatchImportRolesResponse,
  options?: WxImportFeedbackOptions
): string {
  const base = `微信扫码导入完成：新增 ${res.importedCount} 个角色，跳过 ${res.skippedCount} 个已有角色`;

  if (options?.refreshFailed) {
    const errPart = options.refreshError ? `（${options.refreshError}）` : "";
    return `${base}。数据已保存至服务端，但角色或 BIN 列表刷新失败${errPart}，请点击手动刷新核实。`;
  }

  if (typeof options?.missingBinCount === "number") {
    if (options.missingBinCount === 0) {
      return `${base}。对应角色的登录 BIN 已自动保存并关联（重扫已有角色亦已校验补存），可直接用于 H5 启动。`;
    }
    return `${base}。直连扫码角色已自动保存并关联 BIN；当前仍有 ${options.missingBinCount} 个扫码角色缺少文件，可在「BIN 仓库」补传或重新扫码补存。`;
  }

  return `${base}。直连扫码会自动保存并关联对应角色的登录 BIN（重扫已有角色可补存缺失文件），可在「BIN 仓库」查看关联状态。`;
}

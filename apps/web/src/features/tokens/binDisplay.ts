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

export interface ImportedRolesBinSummary {
  /** Total target roles in this import operation (imported + skipped). */
  totalTargets: number;
  /** Newly imported roles that explicitly have a single linked BIN with identityStatus === "matched". */
  linkedMatchedCount: number;
  /** Newly imported roles that have linked BIN(s), but multiple files or non-matched identity status. */
  linkedAttentionCount: number;
  /** Newly imported roles confirmed to have zero linked BIN files in GET /api/v1/bins. */
  missingCount: number;
  /** Target roles without a verified workspace role ID in the import response (all skipped items). */
  unresolvedCount: number;
  /** Other (non-newly-imported) direct-scanned roles under this account still missing a BIN. */
  otherScannedMissingCount: number;
  /** Renewed roles that only have manual_upload BIN(s), which rescan intentionally does not overwrite. */
  renewedManualOnlyCount?: number;
}

/**
 * Determine BIN association status strictly from verified workspace role IDs
 * returned in `result.items` and freshly fetched `/api/v1/bins` records.
 *
 * Never infers BIN presence from `scannedRolesWithoutBin.length === 0`, and
 * never guesses workspace role IDs for skipped items by matching selection IDs
 * against `role.gameRoleId` (proxy selection IDs and game role IDs belong to
 * different namespaces and can collide on the same server).
 */
export function resolveImportedRolesBinSummary(params: {
  result: BatchImportRolesResponse;
  bins: {
    items: readonly BinFileSummary[];
    scannedRolesWithoutBin: readonly ScannedRoleWithoutBin[];
  };
}): ImportedRolesBinSummary {
  const { result, bins } = params;
  const verifiedRoleIds = new Set(result.items.map((role) => role.id));
  for (const outcome of result.outcomes ?? []) {
    verifiedRoleIds.add(outcome.roleId);
  }
  const expectedTargets = Math.max(
    verifiedRoleIds.size,
    Math.max(0, result.importedCount) + Math.max(0, result.skippedCount)
  );
  const unresolvedCount = Math.max(0, expectedTargets - verifiedRoleIds.size);

  let linkedMatchedCount = 0;
  let linkedAttentionCount = 0;
  let missingCount = 0;
  let renewedManualOnlyCount = 0;

  const renewedRoleIds = new Set(
    (result.outcomes ?? [])
      .filter((item) => item.status === "renewed")
      .map((item) => item.roleId)
  );

  for (const roleId of verifiedRoleIds) {
    const linked = bins.items.filter((bin) => bin.roleId === roleId);
    if (linked.length === 0) {
      missingCount += 1;
    } else if (
      linked.length === 1 &&
      linked[0]?.identityStatus === "matched"
    ) {
      linkedMatchedCount += 1;
    } else {
      linkedAttentionCount += 1;
    }
    if (
      renewedRoleIds.has(roleId) &&
      linked.length > 0 &&
      linked.every((bin) => bin.source === "manual_upload")
    ) {
      renewedManualOnlyCount += 1;
    }
  }

  const otherScannedMissingCount = bins.scannedRolesWithoutBin.filter(
    (item) => !verifiedRoleIds.has(item.roleId)
  ).length;

  return {
    totalTargets: verifiedRoleIds.size + unresolvedCount,
    linkedMatchedCount,
    linkedAttentionCount,
    missingCount,
    unresolvedCount,
    otherScannedMissingCount,
    ...(renewedManualOnlyCount > 0 ? { renewedManualOnlyCount } : {}),
  };
}

export interface WxImportFeedbackOptions {
  /** Import source; BIN import skips duplicates without renewing credentials. */
  source?: "wx_scan" | "bin_import";
  /** Per-imported-role BIN association summary derived strictly from verified role IDs and fresh /bins. */
  binSummary?: ImportedRolesBinSummary;
  /** True when the import API succeeded, but refreshing roles/bins lists failed. */
  refreshFailed?: boolean;
  /** Optional refresh error detail. */
  refreshError?: string;
}

export function resolveWxImportFeedbackTone(
  options?: WxImportFeedbackOptions
): "ok" | "info" | "warn" {
  if (options?.refreshFailed) return "warn";
  if ((options?.binSummary?.renewedManualOnlyCount ?? 0) > 0) return "warn";
  if (options?.source === "bin_import") return "ok";
  const summary = options?.binSummary;
  if (
    summary &&
    summary.totalTargets > 0 &&
    summary.linkedMatchedCount === summary.totalTargets &&
    summary.otherScannedMissingCount === 0
  ) {
    return "ok";
  }
  return "info";
}

/**
 * Format post-WeChat-QR-scan / BIN import summary strictly reflecting only facts
 * confirmed by `BatchImportRolesResponse` (`importedCount` and `skippedCount`)
 * and explicitly linked BIN records for the imported roles.
 * Never asserts credential renewal solely from `skippedCount`, and never infers
 * BIN linkage or H5 launch readiness from global `scannedRolesWithoutBin === 0`.
 */
export function formatWxImportFeedback(
  res: BatchImportRolesResponse,
  options?: WxImportFeedbackOptions
): string {
  const isBinImport = options?.source === "bin_import";
  const prefix = isBinImport ? "BIN 角色导入完成" : "微信扫码导入完成";
  const counts = `新增 ${res.importedCount} 个角色，跳过 ${res.skippedCount} 个已有角色`;

  let base: string;
  if (!isBinImport && res.outcomes && res.outcomes.length > 0) {
    const renewedCount = res.outcomes.filter(
      (item) => item.status === "renewed"
    ).length;
    const skippedOnlyCount = res.outcomes.filter(
      (item) => item.status === "skipped"
    ).length;
    if (renewedCount > 0) {
      const segments = [`新增 ${res.importedCount} 个角色`, `覆盖更新 ${renewedCount} 个已有角色`];
      if (skippedOnlyCount > 0) {
        segments.push(`跳过 ${skippedOnlyCount} 个未续期角色`);
      }
      base = `${prefix}：${segments.join("，")}（已更新加密游戏凭证与对应扫码 BIN，保留原名称、任务设置与资源基线）`;
    } else if (skippedOnlyCount > 0) {
      base = `${prefix}：新增 ${res.importedCount} 个角色，跳过 ${skippedOnlyCount} 个已有角色（未触发凭证覆盖；仅微信直连重扫已核验且 H5 就绪的同身份角色时会覆盖更新）`;
    } else {
      base = `${prefix}：${counts}`;
    }
  } else if (res.skippedCount > 0) {
    base = isBinImport
      ? `${prefix}：${counts}（已跳过重复建角；已有角色保留原配置并在缺失时补存 BIN，不会更新游戏凭证）`
      : `${prefix}：${counts}（已跳过重复建角；本次响应仅确认新增与跳过数量，仅微信直连重扫已核验且 H5 就绪的同一身份角色时才会同步更新游戏凭证并保留原名称、任务设置与资源基线，外部代理或未核验路径仅跳过重复建角）`;
  } else {
    base = `${prefix}：${counts}`;
  }

  if (options?.refreshFailed) {
    const errPart = options.refreshError ? `（${options.refreshError}）` : "";
    return `${base}。导入结果已保存至服务端，但列表刷新失败${errPart}，当前未核实 BIN 关联状态，请点击「立即刷新」重新拉取列表。`;
  }

  if (isBinImport) {
    return `${base}。可在「BIN 仓库」核对角色与启动文件的关联状态。`;
  }

  const summary = options?.binSummary;
  if (!summary || summary.totalTargets === 0) {
    return `${base}。请前往「BIN 仓库」查看角色与启动文件的关联状态。`;
  }

  const otherNote =
    summary.otherScannedMissingCount > 0
      ? `；另外账户下还有 ${summary.otherScannedMissingCount} 个其他扫码角色缺少 BIN`
      : "";
  const manualOnlyNote =
    (summary.renewedManualOnlyCount ?? 0) > 0
      ? `；注意：其中 ${summary.renewedManualOnlyCount} 个已续期角色当前仅关联「手动上传」BIN（重扫不会覆盖手动文件），若 H5 仍提示“登录信息已失效”，请到「BIN 仓库」删除该旧手动文件后再重新扫码`
      : "";

  if (summary.linkedMatchedCount === summary.totalTargets) {
    return `${base}。已在「BIN 仓库」查到本次 ${summary.linkedMatchedCount} 个角色的已关联登录 BIN（身份已核实）${otherNote}${manualOnlyNote}，可在「BIN 仓库」查看或在 H5 启动窗口核对后启动。`;
  }

  if (summary.missingCount === summary.totalTargets) {
    return `${base}。未在「BIN 仓库」查到本次导入角色的关联启动文件（${summary.missingCount} 个角色暂无关联 BIN）${otherNote}${manualOnlyNote}，请前往「BIN 仓库」查看或补传 .bin 原件。`;
  }

  if (summary.unresolvedCount === summary.totalTargets) {
    return `${base}。当前未能确认本次涉及角色的 BIN 关联状态${otherNote}${manualOnlyNote}，请前往「BIN 仓库」核对角色与启动文件的关联情况。`;
  }

  if (summary.linkedAttentionCount === summary.totalTargets) {
    return `${base}。已在「BIN 仓库」查到本次 ${summary.linkedAttentionCount} 个角色的关联 BIN，但存在多个文件或身份待核实/不匹配${otherNote}${manualOnlyNote}，请前往「BIN 仓库」核对后再启动 H5。`;
  }

  const parts: string[] = [];
  if (summary.linkedMatchedCount > 0) {
    parts.push(`${summary.linkedMatchedCount} 个已关联登录 BIN（身份已核实）`);
  }
  if (summary.linkedAttentionCount > 0) {
    parts.push(`${summary.linkedAttentionCount} 个已关联文件待核对`);
  }
  if (summary.missingCount > 0) {
    parts.push(`${summary.missingCount} 个暂无关联 BIN`);
  }
  if (summary.unresolvedCount > 0) {
    parts.push(`${summary.unresolvedCount} 个关联状态未能确认`);
  }

  return `${base}。本次涉及角色 BIN 核对结果：${parts.join("，")}${otherNote}${manualOnlyNote}，请前往「BIN 仓库」查看或补传。`;
}

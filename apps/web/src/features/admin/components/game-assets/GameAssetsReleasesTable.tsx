import { Archive, CheckCircle2, Diff, ShieldCheck } from "lucide-react";
import type { GameAssetState } from "@xyzw/contracts";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { formatShanghaiDateTime } from "@/features/game/warAnalytics";
import {
  RELEASE_STATUS_META,
  canPublishGameAssetRelease,
  describeGameAssetReleaseId,
  formatGameAssetBytes,
} from "./gameAssetsViewModel";

interface GameAssetsReleasesTableProps {
  currentReleaseId: string | null;
  releases: GameAssetState["releases"];
  busy: boolean;
  onShowDiff: (releaseId: string) => void;
  onVerify: (releaseId: string, repair: boolean) => void;
  onPublish: (releaseId: string) => void;
  onRevoke: (releaseId: string) => void;
}

export function GameAssetsReleasesTable({
  currentReleaseId,
  releases,
  busy,
  onShowDiff,
  onVerify,
  onPublish,
  onRevoke,
}: GameAssetsReleasesTableProps) {
  return (
    <Panel className="overflow-hidden">
      <div className="border-b border-[var(--border-subtle)] px-4 py-3 text-sm font-semibold text-[var(--ink-primary)]">
        版本列表（{releases.length}）
      </div>
      {releases.length === 0 ? (
        <div className="p-6 text-center text-xs text-[var(--ink-muted)]">
          暂无版本，点击上方「检查更新」同步资源。
        </div>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-label="共享资源版本列表"
          className="overflow-x-auto"
        >
          <table className="w-full min-w-[660px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--surface-fill)]/40 text-[11px] font-medium text-[var(--ink-secondary)]">
                <th className="px-4 py-2.5">版本</th>
                <th className="px-4 py-2.5">适配目标</th>
                <th className="px-4 py-2.5">资源规模</th>
                <th className="px-4 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {releases.map((rel) => {
                const meta = RELEASE_STATUS_META[rel.status];
                const isCurrent = currentReleaseId === rel.releaseId;
                const display = describeGameAssetReleaseId(rel.releaseId);
                return (
                  <tr key={rel.releaseId}>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5 font-mono font-semibold text-[var(--ink-primary)]">
                        <span>{display.codeVersion ?? rel.releaseId}</span>
                        {display.modeLabel && (
                          <Badge tone="neutral" className="font-sans">
                            {display.modeLabel}
                          </Badge>
                        )}
                        {display.ktx2Label && (
                          <Badge tone="accent" className="font-sans">
                            {display.ktx2Label}
                          </Badge>
                        )}
                        <Badge tone={meta.tone} className="font-sans">
                          {meta.label}
                        </Badge>
                        {isCurrent && (
                          <Badge tone="ok" className="font-sans">
                            当前线上
                          </Badge>
                        )}
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
                        {display.codeVersion && `${rel.releaseId} · `}
                        {display.isLegacyAutoId && "未记录上游版本号 · "}
                        创建于 {formatShanghaiDateTime(rel.createdAt)}
                        {rel.baseReleaseId
                          ? ` · 基线 ${rel.baseReleaseId}`
                          : ""}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[var(--ink-secondary)]">
                      <div>
                        {rel.platform} / {rel.build}
                      </div>
                      <div className="text-[10px] text-[var(--ink-muted)]">
                        {rel.manifestVersion}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] tabular-nums text-[var(--ink-secondary)]">
                      <div>
                        {rel.bundles} 包 · {rel.images} 图 ·{" "}
                        {formatGameAssetBytes(rel.bytes)}
                      </div>
                      {rel.variantImages > 0 && (
                        <div className="text-[10px] text-[var(--ink-muted)]">
                          KTX2 {rel.variantImages} 图 ·{" "}
                          {formatGameAssetBytes(rel.variantBytes)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex flex-wrap justify-end gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => onShowDiff(rel.releaseId)}
                        >
                          <Diff className="h-3 w-3" />
                          差异
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => onVerify(rel.releaseId, false)}
                        >
                          <ShieldCheck className="h-3 w-3" />
                          复验
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => onVerify(rel.releaseId, true)}
                        >
                          修复
                        </Button>
                        {canPublishGameAssetRelease(currentReleaseId, rel) && (
                          <Button
                            size="sm"
                            disabled={busy}
                            onClick={() => onPublish(rel.releaseId)}
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            发布
                          </Button>
                        )}
                        {rel.status !== "revoked" && (
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={busy}
                            onClick={() => onRevoke(rel.releaseId)}
                          >
                            <Archive className="h-3 w-3" />
                            撤回
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

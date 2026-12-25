import { useMemo, useState } from "react";
import { CloudDownload, RefreshCw, Search } from "lucide-react";
import {
  GameAssetIdSchema,
  type GameAssetRemoteSyncRequest,
  type GameAssetState,
  type GameAssetUpstream,
} from "@xyzw/contracts";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { buildRemoteSyncReleaseId } from "./gameAssetsViewModel";

interface GameAssetsRemoteSyncPanelProps {
  state: GameAssetState;
  upstream: GameAssetUpstream | null;
  busyAction: string | null;
  onInspectUpstream: () => void;
  onStartRemoteSync: (input: GameAssetRemoteSyncRequest) => void;
}

const STATUS_BADGE = {
  changed: { label: "有更新", tone: "warn" as const },
  added: { label: "新增", tone: "accent" as const },
  unchanged: { label: "一致", tone: "neutral" as const },
};

export function GameAssetsRemoteSyncPanel({
  state,
  upstream,
  busyAction,
  onInspectUpstream,
  onStartRemoteSync,
}: GameAssetsRemoteSyncPanelProps) {
  const [selectedBundles, setSelectedBundles] = useState<string[]>([]);
  const [onlyChanged, setOnlyChanged] = useState(true);
  const [filterText, setFilterText] = useState("");
  const [mode, setMode] = useState<"full" | "delta">(
    state.current ? "delta" : "full",
  );
  const [ktx2Encoding, setKtx2Encoding] = useState<"none" | "etc1s" | "uastc">(
    "none",
  );
  const [customReleaseId, setCustomReleaseId] = useState("");
  const [confirmLicense, setConfirmLicense] = useState(false);

  const busy = busyAction !== null;
  const enabled = state.configured && state.remoteSyncEnabled;
  const effectiveMode = state.current ? mode : "full";
  const effectiveKtx2 = state.ktx2Encoder ? ktx2Encoding : "none";
  const trimmedReleaseId = customReleaseId.trim();
  const customReleaseIdValid =
    !trimmedReleaseId || GameAssetIdSchema.safeParse(trimmedReleaseId).success;
  const autoReleaseIdPreview = upstream
    ? `v${upstream.codeVersion}-${effectiveMode}${effectiveKtx2 !== "none" ? `-${effectiveKtx2}` : ""}-<时间戳>`
    : undefined;

  const filteredBundles = useMemo(() => {
    if (!upstream) return [];
    const kw = filterText.trim().toLowerCase();
    return upstream.bundles
      .filter((b) => !onlyChanged || b.status !== "unchanged")
      .filter((b) => !kw || b.name.toLowerCase().includes(kw));
  }, [upstream, onlyChanged, filterText]);

  const visibleBundles = useMemo(
    () => filteredBundles.slice(0, 200),
    [filteredBundles],
  );

  const selectedSet = useMemo(() => new Set(selectedBundles), [selectedBundles]);
  const allFilteredSelected =
    filteredBundles.length > 0 &&
    filteredBundles.every((b) => selectedSet.has(b.name));

  const toggleBundle = (name: string) => {
    setSelectedBundles((prev) =>
      prev.includes(name)
        ? prev.filter((item) => item !== name)
        : [...prev, name],
    );
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const toRemove = new Set(filteredBundles.map((b) => b.name));
      setSelectedBundles((prev) => prev.filter((name) => !toRemove.has(name)));
      return;
    }
    setSelectedBundles((prev) => {
      const merged = new Set(prev);
      for (const b of filteredBundles) merged.add(b.name);
      return [...merged];
    });
  };

  const handleSubmit = () => {
    if (!confirmLicense || selectedBundles.length === 0 || !customReleaseIdValid) {
      return;
    }
    const releaseId =
      trimmedReleaseId ||
      (upstream
        ? buildRemoteSyncReleaseId({
            codeVersion: upstream.codeVersion,
            mode: effectiveMode,
            ktx2Encoding: effectiveKtx2,
          })
        : undefined);
    onStartRemoteSync({
      bundles: selectedBundles,
      mode: effectiveMode,
      ktx2Encoding: effectiveKtx2,
      confirmLicense: true,
      ...(releaseId ? { releaseId } : {}),
    });
    setConfirmLicense(false);
    setCustomReleaseId("");
  };

  return (
    <Panel className="p-5 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]">
          <CloudDownload className="h-4 w-4 text-[var(--accent-primary)]" />
          <span>在线资源同步</span>
          <Badge tone={enabled ? "ok" : "neutral"}>
            {enabled ? "已开启" : "未开启"}
          </Badge>
          <Badge tone={state.ktx2Encoder ? "ok" : "neutral"}>
            {state.ktx2Encoder ? `KTX2: ${state.ktx2Encoder}` : "仅原图"}
          </Badge>
        </div>

        <Button
          size="sm"
          variant="secondary"
          disabled={!enabled || busy}
          onClick={onInspectUpstream}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${busyAction === "upstream" ? "animate-spin" : ""}`}
          />
          {busyAction === "upstream" ? "检查中..." : "检查更新"}
        </Button>
      </div>

      {!enabled && (
        <p className="text-xs text-[var(--ink-muted)]">
          需在后端配置 <code className="font-mono">GAME_ASSETS_REMOTE_SYNC=true</code> 后启用。
        </p>
      )}

      {upstream && (
        <div className="space-y-3 border-t border-[var(--border-subtle)] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums text-[var(--ink-secondary)]">
              <span className="font-semibold text-[var(--ink-primary)]">
                v{upstream.codeVersion}
              </span>
              <span>共 {upstream.totalBundles} 包</span>
              <span>更新 {upstream.changedCount} 项</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                variant="secondary"
                disabled={busy || filteredBundles.length === 0}
                onClick={toggleSelectAllFiltered}
              >
                {allFilteredSelected
                  ? `取消全选（${filteredBundles.length}）`
                  : `全选（${filteredBundles.length}）`}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy || selectedBundles.length === 0}
                onClick={() => setSelectedBundles([])}
              >
                清空（{selectedBundles.length}）
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--ink-muted)]" />
              <input
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="搜索分包名..."
                className="h-8 w-full rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] pl-8 pr-2.5 font-mono text-xs text-[var(--ink-primary)]"
              />
            </div>
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
              <input
                type="checkbox"
                checked={onlyChanged}
                onChange={(e) => setOnlyChanged(e.target.checked)}
              />
              仅看更新
            </label>
          </div>

          <div className="max-h-52 overflow-y-auto rounded-[10px] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] text-xs">
            {visibleBundles.length === 0 ? (
              <div className="p-4 text-center text-[var(--ink-muted)]">
                无匹配分包
              </div>
            ) : (
              visibleBundles.map((b) => {
                const checked = selectedSet.has(b.name);
                const meta = STATUS_BADGE[b.status];
                return (
                  <label
                    key={b.name}
                    className="flex cursor-pointer items-center justify-between gap-2 px-3 py-1.5 hover:bg-[var(--surface-fill)]/40"
                  >
                    <span className="flex items-center gap-2 font-mono text-[var(--ink-primary)]">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={busy}
                        onChange={() => toggleBundle(b.name)}
                      />
                      <span>{b.name}</span>
                      <Badge tone={meta.tone} className="font-sans">
                        {meta.label}
                      </Badge>
                    </span>
                    <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                      {b.currentVersion ?? "—"} → {b.upstreamVersion}
                    </span>
                  </label>
                );
              })
            )}
            {filteredBundles.length > visibleBundles.length && (
              <div className="px-3 py-1.5 text-center text-[11px] text-[var(--ink-muted)]">
                仅预览前 {visibleBundles.length} 项，点击「全选」将选中全部{" "}
                {filteredBundles.length} 项
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-[var(--ink-secondary)]">
                <span>模式</span>
                <select
                  aria-label="选择同步模式"
                  value={effectiveMode}
                  disabled={busy}
                  onChange={(e) => setMode(e.target.value as "full" | "delta")}
                  className="h-8 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 text-xs text-[var(--ink-primary)]"
                >
                  {state.current && <option value="delta">增量</option>}
                  <option value="full">整包</option>
                </select>
              </label>

              <label className="flex items-center gap-1.5 text-[var(--ink-secondary)]">
                <span>KTX2</span>
                <select
                  aria-label="选择 KTX2 转码策略"
                  value={effectiveKtx2}
                  disabled={busy || !state.ktx2Encoder}
                  onChange={(e) =>
                    setKtx2Encoding(e.target.value as "none" | "etc1s" | "uastc")
                  }
                  className="h-8 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 text-xs text-[var(--ink-primary)]"
                >
                  <option value="none">关闭</option>
                  <option value="etc1s">ETC1S</option>
                  <option value="uastc">UASTC</option>
                </select>
              </label>

              <label className="flex items-center gap-1.5 text-[var(--ink-secondary)]">
                <span>版本名</span>
                <input
                  type="text"
                  aria-label="自定义版本显示名称"
                  value={customReleaseId}
                  disabled={busy}
                  maxLength={80}
                  onChange={(e) => setCustomReleaseId(e.target.value)}
                  placeholder={autoReleaseIdPreview ?? "留空自动带入版本号"}
                  className={`h-8 w-52 rounded-[8px] border bg-[var(--surface-panel)] px-2.5 font-mono text-xs text-[var(--ink-primary)] ${
                    customReleaseIdValid
                      ? "border-[var(--border-subtle)]"
                      : "border-[var(--status-danger)]"
                  }`}
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {!customReleaseIdValid && (
                <span className="text-[11px] text-[var(--status-danger)]">
                  仅支持字母、数字、下划线、短横线与点（≤80 字符）
                </span>
              )}
              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
                <input
                  type="checkbox"
                  checked={confirmLicense}
                  disabled={busy}
                  onChange={(e) => setConfirmLicense(e.target.checked)}
                />
                <span>确认分发许可</span>
              </label>
              <Button
                size="sm"
                disabled={
                  !enabled ||
                  busy ||
                  selectedBundles.length === 0 ||
                  !confirmLicense ||
                  !customReleaseIdValid
                }
                onClick={handleSubmit}
              >
                <CloudDownload className="h-3.5 w-3.5" />
                {busyAction === "remote-sync"
                  ? "同步中..."
                  : `同步候选版（${selectedBundles.length}）`}
              </Button>
            </div>
          </div>
        </div>
      )}
    </Panel>
  );
}

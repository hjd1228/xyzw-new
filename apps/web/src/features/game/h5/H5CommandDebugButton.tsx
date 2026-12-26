import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bug,
  Check,
  ChevronDown,
  ChevronRight,
  CloudUpload,
  Copy,
  Pause,
  Play,
  Trash2,
} from "lucide-react";
import type { H5DebugCaptureEntry } from "@xyzw/contracts";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { cn } from "@/lib/cn";
import { useAuthStore } from "@/stores/auth.store";
import { getSameOriginH5Window } from "./h5FrameRate";
import {
  inspectH5CommandBytes,
  type InspectedH5CommandFrame,
} from "./h5BonInspect";
import { useH5DebugSync } from "./useH5DebugSync";

interface H5CmdTapEntry {
  dir: "out" | "in";
  at: number;
  url: string;
  bytes: Uint8Array;
}

interface H5WindowWithCmdTap extends Window {
  __xyzwCmdTap?: {
    setListener: (fn: ((entry: H5CmdTapEntry) => void) | null) => void;
  };
}

interface CapturedCommand {
  id: number;
  dir: "out" | "in";
  at: number;
  url: string;
  frame: InspectedH5CommandFrame;
}

const MAX_CAPTURED = 150;
const HEARTBEAT_CMD_RE = /^(_sys\/|heartbeat|ping|pong|heart)/i;
const CAPTURING_STORAGE_KEY = "xyzw:h5-debug-capturing";

function loadSavedCapturing(): boolean {
  try {
    return window.sessionStorage.getItem(CAPTURING_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function saveCapturing(active: boolean): void {
  try {
    if (active) {
      window.sessionStorage.setItem(CAPTURING_STORAGE_KEY, "1");
    } else {
      window.sessionStorage.removeItem(CAPTURING_STORAGE_KEY);
    }
  } catch {
    // Ignore storage restriction in private browsing.
  }
}

function clampText(value: string | null | undefined, max: number): string | null | undefined {
  if (typeof value !== "string") return value;
  return value.length > max ? value.slice(0, max) : value;
}

function formatClock(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

function formatExportRecord(item: CapturedCommand) {
  if (!item.frame.ok) {
    return {
      time: formatClock(item.at),
      dir: item.dir,
      url: item.url,
      byteLength: item.frame.byteLength,
      decodeError: item.frame.reason,
    };
  }
  return {
    time: formatClock(item.at),
    dir: item.dir,
    cmd: item.frame.cmd,
    seq: item.frame.seq,
    resp: item.frame.resp,
    code: item.frame.code,
    error: item.frame.error,
    compressed: item.frame.compressed,
    byteLength: item.frame.byteLength,
    structure: item.frame.structure,
    body: item.frame.body,
  };
}

function isNoiseFrame(frame: InspectedH5CommandFrame): boolean {
  if (!frame.ok) return frame.byteLength <= 2;
  const hasErr = frame.code !== null && frame.code !== 0;
  return !hasErr && (!frame.cmd || HEARTBEAT_CMD_RE.test(frame.cmd));
}

function toCaptureEntry(item: CapturedCommand): H5DebugCaptureEntry {
  const safeUrl = clampText(item.url, 256) ?? undefined;
  if (!item.frame.ok) {
    return {
      capturedAt: new Date(item.at).toISOString(),
      dir: item.dir,
      url: safeUrl,
      byteLength: item.frame.byteLength,
      decodeError: clampText(item.frame.reason, 200),
    };
  }
  return {
    capturedAt: new Date(item.at).toISOString(),
    dir: item.dir,
    cmd: clampText(item.frame.cmd, 128),
    seq: item.frame.seq,
    resp: item.frame.resp,
    code: item.frame.code,
    error: clampText(item.frame.error, 400),
    compressed: item.frame.compressed,
    byteLength: item.frame.byteLength,
    url: safeUrl,
    structure: item.frame.structure,
    body: item.frame.body,
  };
}

export function H5CommandDebugButton({
  frame,
  roleId,
}: {
  frame?: HTMLIFrameElement;
  roleId?: string;
}) {
  const isAdmin = useAuthStore((state) => state.user?.role === "admin");
  const [open, setOpen] = useState(false);
  const [capturing, setCapturing] = useState<boolean>(() => loadSavedCapturing());
  const [autoSync, setAutoSync] = useState(true);
  const [tapAvailable, setTapAvailable] = useState(false);
  const [records, setRecords] = useState<CapturedCommand[]>([]);
  const [dirFilter, setDirFilter] = useState<"all" | "out" | "in">("all");
  const [keyword, setKeyword] = useState("");
  const [hideHeartbeat, setHideHeartbeat] = useState(true);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<"structure" | "body">("structure");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const nextIdRef = useRef(1);

  const sync = useH5DebugSync({
    enabled: isAdmin && autoSync,
    roleId,
  });
  const enqueueSyncRef = useRef(sync.enqueue);
  enqueueSyncRef.current = sync.enqueue;

  useEffect(() => {
    if (!isAdmin) return;
    saveCapturing(capturing);
  }, [capturing, isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    let attachedTap: H5WindowWithCmdTap["__xyzwCmdTap"] | null = null;

    const handleEntry = (entry: H5CmdTapEntry) => {
      const inspected = inspectH5CommandBytes(entry.bytes);
      const id = nextIdRef.current++;
      const next: CapturedCommand = {
        id,
        dir: entry.dir,
        at: entry.at,
        url: entry.url,
        frame: inspected,
      };
      setRecords((prev) => [next, ...prev].slice(0, MAX_CAPTURED));
      if (!isNoiseFrame(inspected)) {
        enqueueSyncRef.current(toCaptureEntry(next));
      }
    };

    const syncTapAttachment = () => {
      const win = getSameOriginH5Window(frame) as H5WindowWithCmdTap | null;
      const tap = win?.__xyzwCmdTap ?? null;
      setTapAvailable(Boolean(tap));
      if (!capturing) {
        if (attachedTap) {
          attachedTap.setListener(null);
          attachedTap = null;
        }
        tap?.setListener(null);
        return;
      }
      if (tap && tap !== attachedTap) {
        attachedTap?.setListener(null);
        tap.setListener(handleEntry);
        attachedTap = tap;
      } else if (!tap) {
        attachedTap = null;
      }
    };

    syncTapAttachment();
    frame?.addEventListener("load", syncTapAttachment);
    const pollTimer = capturing
      ? window.setInterval(syncTapAttachment, 1500)
      : null;

    return () => {
      frame?.removeEventListener("load", syncTapAttachment);
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
      }
      attachedTap?.setListener(null);
      attachedTap = null;
    };
  }, [frame, capturing, isAdmin]);

  useEffect(() => {
    if (!open || !isAdmin) return;
    const win = getSameOriginH5Window(frame) as H5WindowWithCmdTap | null;
    setTapAvailable(Boolean(win?.__xyzwCmdTap));
  }, [open, frame, isAdmin]);

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return records.filter((item) => {
      if (dirFilter !== "all" && item.dir !== dirFilter) return false;
      const cmd = item.frame.ok ? item.frame.cmd : null;
      if (hideHeartbeat && isNoiseFrame(item.frame)) return false;
      if (!q) return true;
      return (
        (cmd?.toLowerCase().includes(q) ?? false) ||
        String(item.frame.ok ? (item.frame.code ?? "") : "").includes(q)
      );
    });
  }, [records, dirFilter, keyword, hideHeartbeat]);

  if (!isAdmin) return null;

  const handleOpen = () => {
    setOpen(true);
    setCapturing(true);
  };

  const handleCopyText = async (key: string, payload: unknown) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopiedId(key);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === key ? null : cur));
      }, 1500);
    } catch {
      // Clipboard may be blocked in non-HTTPS contexts.
    }
  };

  return (
    <>
      <Button
        size="sm"
        variant={capturing ? "primary" : "ghost"}
        className="h-7 px-2 text-[11px]"
        onClick={handleOpen}
        aria-label="打开 H5 命令抓包调试面板"
      >
        <Bug className="h-3.5 w-3.5" />
        <span>调试</span>
        {records.length > 0 && (
          <span className="rounded-full bg-black/15 px-1.5 font-mono text-[10px] tabular-nums">
            {records.length}
          </span>
        )}
      </Button>

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="H5 游戏命令调试"
        description="实时抓取 H5 游戏 WebSocket 发出的命令与回包结构（已自动脱敏凭证），便于定位协议字段差异。"
        maxWidthClassName="sm:max-w-[760px]"
      >
        <div className="space-y-3">
          {!tapAvailable && (
            <div className="rounded-[10px] border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-800 dark:text-amber-200">
              当前游戏画面尚未挂载抓包探针（请刷新页面后重新启动 H5 游戏即可自动启用）。
            </div>
          )}

          {/* Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                variant={capturing ? "danger" : "primary"}
                onClick={() => setCapturing((v) => !v)}
                disabled={!tapAvailable}
              >
                {capturing ? (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    暂停抓取
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" />
                    继续抓取
                  </>
                )}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={filtered.length === 0}
                onClick={() =>
                  void handleCopyText(
                    "all",
                    filtered.slice(0, 40).map(formatExportRecord)
                  )
                }
              >
                {copiedId === "all" ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" />
                    已复制
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    复制结果 ({Math.min(filtered.length, 40)})
                  </>
                )}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={records.length === 0 && sync.syncedCount === 0}
                onClick={() => {
                  setRecords([]);
                  setExpandedId(null);
                  void sync.clearRemote();
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                清空
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <label className="inline-flex cursor-pointer items-center gap-1 text-[var(--ink-secondary)]">
                <input
                  type="checkbox"
                  checked={autoSync}
                  onChange={(e) => setAutoSync(e.target.checked)}
                  className="accent-[var(--accent-primary)]"
                />
                <CloudUpload className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                实时接入分析
              </label>
              {autoSync && (
                <span className="rounded-full bg-[var(--surface-fill)] px-2 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)] tabular-nums">
                  {sync.syncing
                    ? "同步中…"
                    : `已同步 ${sync.syncedCount}${sync.pendingCount > 0 ? ` (+${sync.pendingCount})` : ""}`}
                </span>
              )}
              <label className="inline-flex cursor-pointer items-center gap-1 text-[var(--ink-secondary)]">
                <input
                  type="checkbox"
                  checked={hideHeartbeat}
                  onChange={(e) => setHideHeartbeat(e.target.checked)}
                  className="accent-[var(--accent-primary)]"
                />
                隐藏心跳
              </label>
              <span className="font-mono text-[var(--ink-muted)] tabular-nums">
                {filtered.length}/{records.length}
              </span>
            </div>
          </div>

          {sync.lastError && (
            <div className="rounded-[8px] border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-[11px] text-rose-700 dark:text-rose-300">
              同步到后端分析日志失败：{sync.lastError}
            </div>
          )}

          {/* Search & Direction Filter */}
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="筛选命令名（如 club / arena / role / fight）…"
              className="h-8 min-w-[180px] flex-1 font-mono text-[12px]"
            />
            <div className="inline-flex rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-0.5 text-[11px]">
              {(
                [
                  { id: "all", label: "全部" },
                  { id: "out", label: "发出 ↑" },
                  { id: "in", label: "返回 ↓" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDirFilter(opt.id)}
                  className={cn(
                    "cursor-pointer rounded-[6px] px-2.5 py-1 font-medium transition-colors",
                    dirFilter === opt.id
                      ? "bg-[var(--accent-primary)] text-white"
                      : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Captured Command List */}
          <div className="max-h-[55vh] overflow-y-auto rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] divide-y divide-[var(--border-subtle)]">
            {filtered.length === 0 ? (
              <div className="p-6 text-center text-[12px] text-[var(--ink-muted)]">
                {capturing
                  ? "正在监听中：直接最小化或关闭弹窗去点游戏里的对应玩法，再打开即可查看抓到的命令。"
                  : "暂无记录，点击「继续抓取」后在 H5 游戏中操作即可捕获。"}
              </div>
            ) : (
              filtered.map((item) => {
                const expanded = expandedId === item.id;
                const ok = item.frame.ok;
                const cmdLabel = ok
                  ? item.frame.cmd || "(无 cmd)"
                  : `(未解码 ${item.frame.byteLength}B)`;
                const hasErr =
                  !ok || (item.frame.code !== null && item.frame.code !== 0);
                return (
                  <div key={item.id} className="text-[12px]">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedId(expanded ? null : item.id)
                      }
                      className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left hover:bg-[var(--surface-fill)]/60"
                    >
                      {expanded ? (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
                      )}
                      {item.dir === "out" ? (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                          <ArrowUpRight className="h-3 w-3" />
                          发出
                        </span>
                      ) : (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                          <ArrowDownLeft className="h-3 w-3" />
                          返回
                        </span>
                      )}
                      <span className="min-w-0 flex-1 truncate font-mono font-semibold text-[var(--ink-primary)]">
                        {cmdLabel}
                      </span>
                      {ok && item.frame.code !== null && (
                        <span
                          className={cn(
                            "shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums",
                            hasErr
                              ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                              : "bg-[var(--surface-fill)] text-[var(--ink-muted)]"
                          )}
                        >
                          code:{item.frame.code}
                        </span>
                      )}
                      <span className="hidden shrink-0 font-mono text-[10px] text-[var(--ink-muted)] tabular-nums sm:inline">
                        {item.frame.byteLength}B
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
                        {formatClock(item.at)}
                      </span>
                    </button>

                    {expanded && (
                      <div className="space-y-2 border-t border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <div className="flex items-center gap-2 font-mono text-[var(--ink-secondary)]">
                            {ok && item.frame.seq !== null && (
                              <span>seq: {item.frame.seq}</span>
                            )}
                            {ok && item.frame.resp !== null && (
                              <span>resp: {item.frame.resp}</span>
                            )}
                            {ok && item.frame.error && (
                              <span className="text-rose-600 dark:text-rose-400">
                                err: {item.frame.error}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {ok && (
                              <div className="inline-flex rounded border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-0.5 text-[10px]">
                                <button
                                  type="button"
                                  onClick={() => setViewMode("structure")}
                                  className={cn(
                                    "cursor-pointer rounded px-2 py-0.5",
                                    viewMode === "structure"
                                      ? "bg-[var(--accent-primary)] text-white"
                                      : "text-[var(--ink-secondary)]"
                                  )}
                                >
                                  类型结构
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setViewMode("body")}
                                  className={cn(
                                    "cursor-pointer rounded px-2 py-0.5",
                                    viewMode === "body"
                                      ? "bg-[var(--accent-primary)] text-white"
                                      : "text-[var(--ink-secondary)]"
                                  )}
                                >
                                  脱敏载荷
                                </button>
                              </div>
                            )}
                            <Button
                              size="sm"
                              variant="secondary"
                              className="h-6 px-2 text-[10px]"
                              onClick={() =>
                                void handleCopyText(
                                  String(item.id),
                                  formatExportRecord(item)
                                )
                              }
                            >
                              {copiedId === String(item.id) ? "已复制" : "复制"}
                            </Button>
                          </div>
                        </div>

                        <pre className="max-h-60 overflow-auto rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--ink-primary)] whitespace-pre-wrap break-all">
                          {ok
                            ? JSON.stringify(
                                viewMode === "structure"
                                  ? item.frame.structure
                                  : item.frame.body,
                                null,
                                2
                              )
                            : item.frame.reason}
                        </pre>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
            <span>
              提示：点「暂停抓取」可停止记录；关闭本弹窗时抓包仍保持{capturing ? "开启" : "暂停"}，方便切回游戏点击功能。
            </span>
            <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>
              收起
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}

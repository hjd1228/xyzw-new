import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import {
  AlertCircle,
  Camera,
  Check,
  Gamepad2,
  Loader2,
  Maximize2,
  Minimize2,
  Power,
  RotateCw,
  Square,
  Video,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { relayCanvasGestures } from "../h5Sync";
import { H5RolePicker } from "./H5RolePicker";
import { H5PlaybackControls } from "./H5PlaybackControls";
import {
  attachGameFrame,
  closeGameWindow,
  dismissStoppedSession,
  expandGamePanel,
  focusGameWindow,
  H5_FEATURE_FAILURE_LABELS,
  minimizeGamePanel,
  openGameWindow,
  useH5WorkbenchStore,
  type H5BootStage,
  type H5WindowState,
} from "@/features/game/h5Window";
import {
  captureGameScreenshot,
  createGameCanvasRecorder,
  detectH5MediaCapabilities,
  type GameCanvasRecorderHandle,
} from "@/features/game/h5MediaTools";

const BASE_BOOT_STEPS: ReadonlyArray<{ key: H5BootStage; label: string }> = [
  { key: "waiting", label: "等待授权" },
  { key: "session", label: "读取上下文" },
  { key: "bin", label: "载入配置" },
  { key: "login", label: "初始化登录" },
  { key: "boot", label: "启动引擎" },
];

const FEATURE_BOOT_STEPS: ReadonlyArray<{ key: H5BootStage; label: string }> = [
  { key: "waiting", label: "等待授权" },
  { key: "session", label: "读取上下文" },
  { key: "bin", label: "载入配置" },
  { key: "login", label: "初始化登录" },
  { key: "features", label: "扩展脚本" },
  { key: "boot", label: "启动引擎" },
];

function getBootSteps(session: H5WindowState) {
  return session.scripts && session.scripts.length > 0
    ? FEATURE_BOOT_STEPS
    : BASE_BOOT_STEPS;
}

function getActiveStepIndex(
  session: H5WindowState,
  steps: ReadonlyArray<{ key: H5BootStage; label: string }>
): number {
  if (session.phase === "ready") return steps.length;
  if (session.bootStage) {
    const idx = steps.findIndex((step) => step.key === session.bootStage);
    if (idx >= 0) return idx;
  }
  if (session.phase === "connecting") return 0;
  return -1;
}

function formatFeatureSummary(session: H5WindowState): string {
  if (!session.active) return "";
  const fs = session.featureStatus;
  const availableCount = fs?.available.length ?? session.scripts?.length ?? 0;
  if (availableCount === 0) {
    return session.phase === "ready" ? " · 未启用扩展脚本" : "";
  }
  const loadedCount = fs?.loaded.length ?? 0;
  const failedCount = fs?.failed.length ?? 0;
  if (!fs || fs.phase === "idle") {
    return ` · 可用脚本 ${availableCount} 个（待加载）`;
  }
  if (fs.phase === "loading") {
    return ` · 可用 ${availableCount} / 加载中 (${loadedCount + failedCount}/${availableCount})`;
  }
  if (failedCount > 0) {
    return ` · 可用 ${availableCount} / 已加载 ${loadedCount} / 失败 ${failedCount}`;
  }
  return ` · 可用 ${availableCount} / 已加载 ${loadedCount}`;
}

function formatRecordingDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

interface EmbeddedGameFrameProps {
  session: H5WindowState;
  isFocused: boolean;
  onFrameNode: (roleId: string, node: HTMLIFrameElement | null) => void;
}

const EmbeddedGameFrame = memo(function EmbeddedGameFrame({
  session,
  isFocused,
  onFrameNode,
}: EmbeddedGameFrameProps) {
  const frameRef = useCallback(
    (node: HTMLIFrameElement | null) => {
      attachGameFrame(session.roleId, session.launchSeq, node);
      onFrameNode(session.roleId, node);
    },
    [session.roleId, session.launchSeq, onFrameNode]
  );

  const bootSteps = getBootSteps(session);
  const activeStepIdx = getActiveStepIndex(session, bootSteps);

  return (
    <div
      aria-hidden={!isFocused}
      inert={!isFocused}
      className={cn(
        "absolute inset-0 transition-opacity duration-150",
        isFocused
          ? "visible z-10 opacity-100 pointer-events-auto"
          : "invisible z-0 opacity-0 pointer-events-none"
      )}
    >
      {session.frameSrc ? (
        <>
          <iframe
            key={`${session.roleId}:${session.launchSeq}`}
            ref={frameRef}
            src={session.frameSrc}
            title={`H5 游戏 · ${session.roleName}`}
            referrerPolicy="no-referrer"
            allow="autoplay; fullscreen; clipboard-write"
            className="h-full w-full border-0 bg-[var(--surface-game-stage)]"
          />
          {session.phase !== "ready" && (
            <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex flex-col items-center gap-2">
              <div className="inline-flex max-w-full items-center gap-2 rounded-full bg-black/80 px-3 py-1.5 text-[12px] font-medium text-white shadow-sm ring-1 ring-white/15 backdrop-blur-md">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent-primary)]" />
                <span className="truncate">{session.message}</span>
              </div>
              <ol
                aria-label="H5 启动阶段"
                className="flex max-w-full flex-wrap items-center justify-center gap-1 rounded-[12px] bg-black/75 px-2.5 py-1.5 text-[10px] text-white/75 ring-1 ring-white/10 backdrop-blur-md"
              >
                {bootSteps.map((step, index) => {
                  const done = activeStepIdx > index;
                  const current = activeStepIdx === index;
                  return (
                    <li
                      key={step.key}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-1.5 py-0.5",
                        done
                          ? "bg-emerald-500/20 text-emerald-300"
                          : current
                            ? "bg-[var(--accent-primary)]/25 text-white font-semibold"
                            : "text-white/45"
                      )}
                    >
                      {done && <Check className="h-2.5 w-2.5" />}
                      <span>{step.label}</span>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
        </>
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-white">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/15">
            <Loader2 className="h-6 w-6 animate-spin text-[var(--accent-primary)]" />
          </div>
          <div className="space-y-1">
            <p className="text-[15px] font-semibold">
              {session.roleName}
              {session.roleServer ? ` · ${session.roleServer}` : ""}
            </p>
            <p role="status" className="text-[13px] text-white/75">
              {session.message}
            </p>
          </div>
        </div>
      )}
    </div>
  );
});

function statusDotClass(session: H5WindowState) {
  if (session.phase === "ready") return "bg-[var(--status-ok-fill)]";
  if (session.phase === "stopped") return "bg-[var(--status-danger)]";
  return "bg-[var(--status-warn)] animate-pulse";
}

function statusText(session: H5WindowState) {
  if (session.phase === "launching") return "启动中";
  if (session.phase === "connecting") return "连接中";
  if (session.phase === "loading") return "加载中";
  if (session.phase === "ready") return "运行中";
  return session.stoppedByError ? "启动失败" : "已结束";
}

export function H5GameHost() {
  const sessions = useH5WorkbenchStore((state) => state.sessions);
  const focusedRoleId = useH5WorkbenchStore((state) => state.focusedRoleId);
  const panelOpen = useH5WorkbenchStore((state) => state.panelOpen);

  const frameMapRef = useRef<Map<string, HTMLIFrameElement>>(new Map());
  const hostRef = useRef<HTMLElement>(null);
  const [tiled, setTiled] = useState(false);
  const [columns, setColumns] = useState(2);
  const [picker, setPicker] = useState(false);
  const [sync, setSync] = useState(false);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [fullscreen, setFullscreen] = useState(false);
  const recorderRef = useRef<GameCanvasRecorderHandle | null>(null);
  const [recordingRoleId, setRecordingRoleId] = useState<string | null>(null);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [capturingShot, setCapturingShot] = useState(false);
  const [mediaNotice, setMediaNotice] = useState<{
    tone: "ok" | "warn" | "danger";
    text: string;
  } | null>(null);

  const handleFrameNode = useCallback(
    (roleId: string, node: HTMLIFrameElement | null) => {
      if (node) {
        frameMapRef.current.set(roleId, node);
      } else {
        frameMapRef.current.delete(roleId);
      }
    },
    []
  );

  const activeSessions = useMemo(
    () => Object.values(sessions).filter((session) => session.active),
    [sessions]
  );

  const stoppedErrorSession = useMemo(() => {
    if (!focusedRoleId) return null;
    const focused = sessions[focusedRoleId];
    return focused && !focused.active && focused.stoppedByError
      ? focused
      : null;
  }, [sessions, focusedRoleId]);

  const currentSession = useMemo(() => {
    if (stoppedErrorSession) return stoppedErrorSession;
    if (focusedRoleId) {
      const matched = activeSessions.find((s) => s.roleId === focusedRoleId);
      if (matched) return matched;
    }
    return activeSessions[0] ?? null;
  }, [activeSessions, focusedRoleId, stoppedErrorSession]);

  const ready = activeSessions.filter(s => s.phase === "ready");
  const source = currentSession?.active && currentSession.phase === "ready" ? currentSession.roleId : null;
  const targetIds = ready.filter(s => s.roleId !== source && !excluded.includes(s.roleId)).map(s => s.roleId);
  const canSync = !!source && targetIds.length > 0 && panelOpen && !picker;
  const syncKey = JSON.stringify(ready.map(s => [s.roleId, s.launchSeq]));
  const targetsKey = JSON.stringify(targetIds);
  useEffect(() => {
    if (!activeSessions.length) { setTiled(false); setPicker(false); setExcluded([]); }
    if (!canSync) setSync(false);
  }, [canSync, activeSessions.length]);
  useEffect(() => {
    if (!sync || !canSync || !source) return;
    const main = frameMapRef.current.get(source)?.contentWindow;
    const targets = targetIds.flatMap(id => {
      const frame = frameMapRef.current.get(id)?.contentWindow;
      return frame ? [frame] : [];
    });
    if (!main || !targets.length) { setSync(false); return; }
    return relayCanvasGestures(main, targets, window.location.origin);
  }, [sync, canSync, source, targetsKey, syncKey]);
  useEffect(() => {
    const change = () => setFullscreen(Boolean(hostRef.current && document.fullscreenElement === hostRef.current));
    document.addEventListener("fullscreenchange", change);
    return () => document.removeEventListener("fullscreenchange", change);
  }, []);
  const exitFullscreen = async () => {
    if (document.fullscreenElement && document.fullscreenElement === hostRef.current) await document.exitFullscreen();
  };
  const toggleFullscreen = async () => {
    try {
      if (fullscreen) await exitFullscreen();
      else if (hostRef.current?.requestFullscreen) await hostRef.current.requestFullscreen();
      else throw new Error();
    } catch { setMediaNotice({ tone: "warn", text: "浏览器未允许全屏，可继续使用平铺视图。" }); }
  };
  // E2 lifecycle guard: stop recording and release MediaStreamTracks immediately
  // whenever the recorded role stops, loses focus/switches, or the host unmounts.
  useEffect(() => {
    if (!recordingRoleId || !recorderRef.current) return;
    const recorded = sessions[recordingRoleId];
    const stillValid =
      Boolean(recorded?.active) &&
      recorded?.phase === "ready" &&
      currentSession?.roleId === recordingRoleId;
    if (!stillValid) {
      recorderRef.current.stopAndRelease("角色切换或游戏会话结束，已自动停止录制");
    }
  }, [recordingRoleId, sessions, currentSession?.roleId]);

  useEffect(() => {
    return () => {
      recorderRef.current?.stopAndRelease("面板卸载");
      recorderRef.current = null;
    };
  }, []);

  // Auto-dismiss transient media notices after 4s.
  useEffect(() => {
    if (!mediaNotice) return;
    const timer = window.setTimeout(() => setMediaNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [mediaNotice]);

  if (!currentSession) return null;

  const isStageVisible = panelOpen;
  const standalone = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("display") === "window";
  const switcherSessions = stoppedErrorSession
    ? [...activeSessions, stoppedErrorSession]
    : activeSessions;

  const isRecordingCurrent =
    recordingRoleId !== null && recordingRoleId === currentSession.roleId;

  const handleCaptureScreenshot = async () => {
    if (!currentSession.active || currentSession.phase !== "ready") return;
    setCapturingShot(true);
    try {
      const iframe = frameMapRef.current.get(currentSession.roleId);
      const { filename } = await captureGameScreenshot(
        iframe,
        currentSession.roleName
      );
      setMediaNotice({
        tone: "ok",
        text: `已本地保存游戏截图：${filename}`,
      });
    } catch (error) {
      setMediaNotice({
        tone: "danger",
        text:
          error instanceof Error ? error.message : "导出游戏画面截图失败",
      });
    } finally {
      setCapturingShot(false);
    }
  };

  const handleToggleRecording = () => {
    if (!currentSession.active || currentSession.phase !== "ready") return;
    if (recorderRef.current?.active) {
      recorderRef.current.stopAndRelease("用户手动结束录制");
      return;
    }

    const iframe = frameMapRef.current.get(currentSession.roleId);
    const caps = detectH5MediaCapabilities(iframe);
    if (!caps.canRecord) {
      setMediaNotice({
        tone: "warn",
        text:
          caps.reason ??
          "当前浏览器或游戏画布不支持本地 WebM 录制。",
      });
      return;
    }

    try {
      setRecordingSeconds(0);
      setRecordingRoleId(currentSession.roleId);
      recorderRef.current = createGameCanvasRecorder(
        iframe,
        currentSession.roleName,
        {
          onTick: (secs) => setRecordingSeconds(secs),
          onStopped: ({ savedFilename, reason }) => {
            recorderRef.current = null;
            setRecordingRoleId(null);
            setRecordingSeconds(0);
            if (savedFilename) {
              setMediaNotice({
                tone: "ok",
                text: `已保存本地录像：${savedFilename}${reason ? `（${reason}）` : ""}`,
              });
            } else if (reason) {
              setMediaNotice({ tone: "warn", text: reason });
            }
          },
          onError: (message) => {
            recorderRef.current = null;
            setRecordingRoleId(null);
            setRecordingSeconds(0);
            setMediaNotice({ tone: "danger", text: message });
          },
        }
      );
    } catch (error) {
      recorderRef.current = null;
      setRecordingRoleId(null);
      setMediaNotice({
        tone: "danger",
        text: error instanceof Error ? error.message : "启动本地录像失败",
      });
    }
  };

  return (
    <>
      {/* Persistent in-workbench embedded game stage.
          Stays mounted while collapsed (via visibility/opacity/inert instead of display:none)
          so the Cocos2d WebGL canvas keeps its viewport dimensions and never reloads. */}
      <section
        ref={hostRef}
        aria-label="H5 内嵌游戏"
        aria-hidden={!isStageVisible}
        inert={!isStageVisible}
        className={cn(
          "fixed inset-0 z-50 flex flex-col bg-[var(--surface-elevated)] pt-safe pb-safe transition-opacity duration-150",
          !standalone && !fullscreen && "sm:inset-auto sm:right-4 sm:top-[4.5rem] sm:bottom-4 sm:z-40 sm:max-w-[calc(100vw-2rem)] sm:overflow-hidden sm:rounded-[20px] sm:pt-0 sm:pb-0 sm:ring-1 sm:ring-[var(--border-subtle)] sm:shadow-[0_24px_64px_rgba(0,0,0,0.24)]",
          !standalone && !fullscreen && (tiled && columns === 2 ? "sm:w-[860px]" : "sm:w-[430px]"),
          isStageVisible
            ? "visible opacity-100 pointer-events-auto"
            : "invisible opacity-0 pointer-events-none"
        )}
      >
        <header className="liquid-glass-bar flex shrink-0 items-center justify-between gap-2 px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                "h-2.5 w-2.5 shrink-0 rounded-full",
                statusDotClass(currentSession)
              )}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[14px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
                  {currentSession.roleName}
                </span>
                {currentSession.roleServer && (
                  <span className="shrink-0 rounded-full bg-[var(--surface-fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-secondary)]">
                    {currentSession.roleServer}
                  </span>
                )}
              </div>
              <p className="truncate text-[11px] text-[var(--ink-muted)]">
                H5 内嵌游戏 · {statusText(currentSession)}
                {formatFeatureSummary(currentSession)}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {currentSession.active ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => { void exitFullscreen(); setSync(false); minimizeGamePanel(); }}
                  aria-label="收起游戏画面，后台继续运行"
                  title="收起（后台继续运行）"
                >
                  <Minimize2 className="h-4 w-4" />
                  <span className="hidden sm:inline">收起</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => closeGameWindow(currentSession.roleId)}
                  aria-label="结束游戏并释放角色占用"
                >
                  <Power className="h-3.5 w-3.5 text-[var(--status-danger)]" />
                  <span>结束</span>
                </Button>
              </>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => dismissStoppedSession(currentSession.roleId)}
                aria-label="关闭游戏面板"
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
        </header>

        {/* R6/E2 local game-canvas-only media bar + S3 shared assets indicator */}
        {currentSession.active && currentSession.phase === "ready" && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-panel)]/90 px-3 py-1.5 text-[11px]">
            <div className="flex min-w-0 items-center gap-1.5 text-[var(--ink-muted)]">
              {currentSession.sharedAssets?.releaseId ? (
                <span
                  className="truncate rounded-full bg-[var(--surface-fill)] px-2 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)]"
                  title={`共享资源版本 ${currentSession.sharedAssets.releaseId}`}
                >
                  共享资源命中 {currentSession.sharedAssets.hits}{(currentSession.sharedAssets.ktx2Hits ?? 0) > 0 ? `（KTX2 ${currentSession.sharedAssets.ktx2Hits}）` : ""}
                  {currentSession.sharedAssets.fallbacks > 0
                    ? ` · 回退 ${currentSession.sharedAssets.fallbacks}`
                    : ""}
                </span>
              ) : (
                <span className="hidden truncate sm:inline">画布仅保存到本地</span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <H5PlaybackControls key={currentSession.launchSeq} roleId={currentSession.roleId}
                frame={frameMapRef.current.get(currentSession.roleId)}
                onError={text => setMediaNotice({ tone: "warn", text })} />
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-[11px]"
                disabled={capturingShot}
                onClick={() => void handleCaptureScreenshot()}
                aria-label="截取游戏主画布 PNG 并保存到本地"
              >
                <Camera className="h-3.5 w-3.5" />
                <span>{capturingShot ? "截图中…" : "截图"}</span>
              </Button>
              <Button
                variant={isRecordingCurrent ? "danger" : "ghost"}
                size="sm"
                className="h-7 px-2 text-[11px]"
                onClick={handleToggleRecording}
                aria-label={
                  isRecordingCurrent
                    ? "停止录制并本地保存 WebM"
                    : "开始录制游戏主画布为本地 WebM"
                }
              >
                {isRecordingCurrent ? (
                  <>
                    <Square className="h-3 w-3 fill-current" />
                    <span className="font-mono tabular-nums">
                      停止 {formatRecordingDuration(recordingSeconds)}
                    </span>
                  </>
                ) : (
                  <>
                    <Video className="h-3.5 w-3.5" />
                    <span>录制</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        )}

        {currentSession.active &&
          currentSession.featureStatus &&
          currentSession.featureStatus.failed.length > 0 && (
            <div
              role="status"
              className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-amber-500/20 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-800 dark:text-amber-300"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span className="font-medium">
                扩展脚本部分加载失败（未重取 BIN）：
              </span>
              <span className="truncate font-mono text-[10px]">
                {currentSession.featureStatus.failed
                  .map(
                    (item) =>
                      `${item.name}（${H5_FEATURE_FAILURE_LABELS[item.reason]}）`
                  )
                  .join("、")}
              </span>
            </div>
          )}

        {mediaNotice && (
          <div
            role="status"
            className={cn(
              "flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px]",
              mediaNotice.tone === "ok"
                ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : mediaNotice.tone === "warn"
                  ? "border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                  : "border-rose-500/20 bg-rose-500/10 text-rose-700 dark:text-rose-300"
            )}
          >
            <span className="truncate">{mediaNotice.text}</span>
            <button
              type="button"
              onClick={() => setMediaNotice(null)}
              className="shrink-0 opacity-70 hover:opacity-100"
              aria-label="关闭媒体提示"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {currentSession.active && <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[var(--border-subtle)] px-2 py-1.5">
          <Button size="sm" variant={tiled ? "primary" : "secondary"} aria-pressed={tiled} onClick={() => setTiled(!tiled)}>平铺</Button>
          {tiled && [1, 2].map(n => <Button size="sm" key={n} variant={columns === n ? "primary" : "secondary"}
            aria-pressed={columns === n} onClick={() => setColumns(n)}>{n} 列</Button>)}
          <Button size="sm" variant="secondary" onClick={async () => { setSync(false); await exitFullscreen(); setPicker(true); }}>添加角色</Button>
          <Button size="sm" variant="secondary" aria-pressed={fullscreen} onClick={() => void toggleFullscreen()}>{fullscreen ? "退出全屏" : "全屏"}</Button>
          {(tiled || sync) && <Button size="sm" variant={sync ? "danger" : "secondary"} aria-pressed={sync}
            disabled={!canSync} onClick={() => setSync(!sync)}>{sync ? "停止同步" : "同步操作"}</Button>}
          {sync && <span role="status" className="w-full px-1 text-xs text-[var(--status-danger)]">
            同步中 · {currentSession.roleName} → {targetIds.map(id => sessions[id]?.roleName).join("、")}
          </span>}
        </div>}
        {picker && <H5RolePicker sessions={activeSessions} close={() => setPicker(false)} />}
        {switcherSessions.length > 1 && (!tiled || stoppedErrorSession) && (
          <div className="no-scrollbar flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-2">
            {switcherSessions.map((session) => {
              const selected = session.roleId === currentSession.roleId;
              const isRec = recordingRoleId === session.roleId;
              return (
                <div
                  key={session.roleId}
                  className={cn(
                    "inline-flex shrink-0 items-center rounded-full text-[12px] font-medium transition-colors",
                    selected
                      ? "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                      : "bg-[var(--surface-fill)] text-[var(--ink-secondary)] hover:bg-[var(--surface-fill-hover)] hover:text-[var(--ink-primary)]"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => focusGameWindow(session.roleId)}
                    className="inline-flex cursor-pointer items-center gap-1.5 py-1 pl-2.5 pr-1.5"
                  >
                    <span
                      className={cn(
                        "h-1.5 w-1.5 rounded-full",
                        isRec
                          ? "bg-[var(--status-danger)] animate-pulse"
                          : statusDotClass(session)
                      )}
                    />
                    <span className="max-w-[110px] truncate">
                      {session.roleName}
                    </span>
                    {session.roleServer && (
                      <span className="text-[10px] opacity-70">
                        {session.roleServer}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => closeGameWindow(session.roleId)}
                    className="mr-1 flex h-5 w-5 cursor-pointer items-center justify-center rounded-full opacity-60 transition-opacity hover:bg-black/10 hover:opacity-100"
                    aria-label={`结束 ${session.roleName} 的游戏会话`}
                    title="结束此角色游戏"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <div className={cn("relative min-h-0 flex-1 bg-[var(--surface-game-stage)]", tiled && !stoppedErrorSession
          ? "grid auto-rows-[minmax(340px,1fr)] gap-1 overflow-y-auto" : "overflow-hidden")}
          style={tiled && !stoppedErrorSession ? { gridTemplateColumns: "repeat(" + columns + ", minmax(0, 1fr))" } : undefined}>
          {activeSessions.map((session) => (
            <div key={session.roleId} className={tiled && !stoppedErrorSession ? "relative flex min-h-0 min-w-0 flex-col" : "absolute inset-0"}
              style={!tiled && currentSession.roleId !== session.roleId ? { pointerEvents: "none", visibility: "hidden" } : undefined}>
              {tiled && !stoppedErrorSession && <div className="flex min-h-10 shrink-0 items-center gap-1 bg-[var(--surface-panel)] px-2 text-xs">
                <button type="button" className="min-w-0 flex-1 truncate text-left" aria-label={"设为当前角色 " + session.roleName}
                  aria-pressed={session.roleId === currentSession.roleId} onClick={() => focusGameWindow(session.roleId)}>
                  {session.roleId === currentSession.roleId ? "主 · " : ""}{session.roleName}
                </button>
                {session.roleId !== currentSession.roleId && <label className="flex items-center gap-1">
                  <input type="checkbox" aria-label={"同步 " + session.roleName} disabled={session.phase !== "ready"}
                    checked={session.phase === "ready" && !excluded.includes(session.roleId)}
                    onChange={e => setExcluded(e.target.checked ? excluded.filter(id => id !== session.roleId) : [...excluded, session.roleId])} />同步
                </label>}
                <button type="button" className="p-1.5" aria-label={"单独查看 " + session.roleName} onClick={() => {
                  focusGameWindow(session.roleId); setTiled(false);
                }}><Maximize2 className="size-3.5" /></button>
                <button type="button" className="p-1.5" aria-label={"关闭角色 " + session.roleName}
                  onClick={() => closeGameWindow(session.roleId)}><X className="size-3.5" /></button>
              </div>}
              <div key="viewport" className={tiled && !stoppedErrorSession ? "relative min-h-0 flex-1" : "absolute inset-0"}>
                <EmbeddedGameFrame session={session} isFocused={!stoppedErrorSession && (tiled || session.roleId === currentSession.roleId)}
                  onFrameNode={handleFrameNode} />
              </div>
            </div>
          ))}

          {stoppedErrorSession && (
            <div className="relative z-20 flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
                <AlertCircle className="h-6 w-6" />
              </div>
              <div className="max-w-[300px] space-y-1.5">
                <p className="text-[15px] font-semibold text-white">
                  {stoppedErrorSession.roleName}
                  {stoppedErrorSession.roleServer
                    ? ` · ${stoppedErrorSession.roleServer}`
                    : ""}
                </p>
                <p role="alert" className="text-[13px] leading-5 text-white/80">
                  {stoppedErrorSession.message}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {stoppedErrorSession.binId && (
                  <Button
                    size="sm"
                    onClick={() =>
                      openGameWindow(
                        stoppedErrorSession.roleId,
                        stoppedErrorSession.binId!,
                        {
                          name: stoppedErrorSession.roleName,
                          server: stoppedErrorSession.roleServer,
                          enabled: stoppedErrorSession.presetEnabled,
                        }
                      )
                    }
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    重新启动
                  </Button>
                )}
                <Button
                  size="sm"
                  variant={stoppedErrorSession.binId ? "secondary" : "primary"}
                  asChild
                  onClick={() =>
                    dismissStoppedSession(stoppedErrorSession.roleId)
                  }
                >
                  <Link
                    to={`/workspace/game/${encodeURIComponent(stoppedErrorSession.roleId)}`}
                    className="no-underline"
                  >
                    重新核验启动
                  </Link>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    dismissStoppedSession(stoppedErrorSession.roleId)
                  }
                >
                  关闭
                </Button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Minimized floating Liquid Glass pill when game continues running in background */}
      {!isStageVisible && activeSessions.length > 0 && (
        <div className="fixed right-4 bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] z-40 lg:bottom-5">
          <div className="liquid-glass flex items-center gap-1.5 rounded-full p-1.5 pl-3">
            <button
              type="button"
              onClick={() => expandGamePanel(currentSession.roleId)}
              className="flex cursor-pointer items-center gap-2 pr-1 text-left transition-transform active:scale-[0.98]"
              aria-label={`展开 ${currentSession.roleName} 的内嵌 H5 游戏`}
            >
              <span
                className={cn(
                  "h-2 w-2 shrink-0 rounded-full",
                  isRecordingCurrent
                    ? "bg-[var(--status-danger)] animate-pulse"
                    : statusDotClass(currentSession)
                )}
              />
              <Gamepad2 className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
              <span className="max-w-[140px] truncate text-[13px] font-semibold text-[var(--ink-primary)]">
                {currentSession.roleName}
              </span>
              {activeSessions.length > 1 && (
                <span className="rounded-full bg-[var(--accent-primary-soft)] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--accent-primary)]">
                  +{activeSessions.length - 1}
                </span>
              )}
              <Maximize2 className="h-3.5 w-3.5 shrink-0 text-[var(--ink-secondary)]" />
            </button>
            <button
              type="button"
              onClick={() => closeGameWindow(currentSession.roleId)}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-[var(--surface-fill)] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-fill-hover)] hover:text-[var(--status-danger)]"
              aria-label={`结束 ${currentSession.roleName} 的游戏`}
              title="结束游戏"
            >
              <Power className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}

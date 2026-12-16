import { memo, useCallback, useMemo } from "react";
import { Link } from "react-router";
import {
  AlertCircle,
  Gamepad2,
  Loader2,
  Maximize2,
  Minimize2,
  Power,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import {
  attachGameFrame,
  closeGameWindow,
  dismissStoppedSession,
  expandGamePanel,
  focusGameWindow,
  minimizeGamePanel,
  useH5WorkbenchStore,
  type H5WindowState,
} from "@/features/game/h5Window";

interface EmbeddedGameFrameProps {
  session: H5WindowState;
  isFocused: boolean;
}

const EmbeddedGameFrame = memo(function EmbeddedGameFrame({
  session,
  isFocused,
}: EmbeddedGameFrameProps) {
  const frameRef = useCallback(
    (node: HTMLIFrameElement | null) => {
      attachGameFrame(session.roleId, session.launchSeq, node);
    },
    [session.roleId, session.launchSeq]
  );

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
            className="h-full w-full border-0 bg-[#0b0e14]"
          />
          {session.phase !== "ready" && (
            <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex justify-center">
              <div className="inline-flex max-w-full items-center gap-2 rounded-full bg-black/75 px-3 py-1.5 text-[12px] font-medium text-white shadow-sm ring-1 ring-white/15 backdrop-blur-md">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent-primary)]" />
                <span className="truncate">{session.message}</span>
              </div>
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

  if (!currentSession) return null;

  const isStageVisible = panelOpen;
  const switcherSessions = stoppedErrorSession
    ? [...activeSessions, stoppedErrorSession]
    : activeSessions;

  return (
    <>
      {/* Persistent in-workbench embedded game stage.
          Stays mounted while collapsed (via visibility/opacity/inert instead of display:none)
          so the Cocos2d WebGL canvas keeps its viewport dimensions and never reloads. */}
      <section
        aria-label="H5 内嵌游戏"
        aria-hidden={!isStageVisible}
        inert={!isStageVisible}
        className={cn(
          "fixed inset-0 z-50 flex flex-col bg-[var(--surface-elevated)] pt-safe pb-safe transition-opacity duration-150",
          "sm:inset-auto sm:right-4 sm:top-[4.5rem] sm:bottom-4 sm:z-40 sm:w-[430px] sm:max-w-[calc(100vw-2rem)] sm:overflow-hidden sm:rounded-[20px] sm:pt-0 sm:pb-0 sm:ring-1 sm:ring-[var(--border-subtle)] sm:shadow-[0_24px_64px_rgba(0,0,0,0.24)]",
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
                {currentSession.active &&
                  (currentSession.scripts && currentSession.scripts.length > 0
                    ? ` · 已下发 ${currentSession.scripts.length} 个脚本`
                    : currentSession.phase === "ready"
                      ? " · 未下发扩展脚本"
                      : "")}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {currentSession.active ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={minimizeGamePanel}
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

        {switcherSessions.length > 1 && (
          <div className="no-scrollbar flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-2">
            {switcherSessions.map((session) => {
              const selected = session.roleId === currentSession.roleId;
              return (
                <button
                  key={session.roleId}
                  type="button"
                  onClick={() => focusGameWindow(session.roleId)}
                  className={cn(
                    "inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium transition-colors",
                    selected
                      ? "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                      : "bg-[var(--surface-fill)] text-[var(--ink-secondary)] hover:bg-[var(--surface-fill-hover)] hover:text-[var(--ink-primary)]"
                  )}
                >
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      statusDotClass(session)
                    )}
                  />
                  <span className="max-w-[120px] truncate">
                    {session.roleName}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className="relative flex-1 overflow-hidden bg-[#0b0e14]">
          {activeSessions.map((session) => (
            <EmbeddedGameFrame
              key={session.roleId}
              session={session}
              isFocused={
                !stoppedErrorSession && session.roleId === currentSession.roleId
              }
            />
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
                <Button
                  size="sm"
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
                  statusDotClass(currentSession)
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

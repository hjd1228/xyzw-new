import { useState } from "react";
import { Link, Outlet, useLocation } from "react-router";
import { ArrowUpRight, Pause, Play } from "lucide-react";
import { BrandMark } from "@/components/ui/BrandMark";
import { HeroShaderCanvas } from "@/features/public/components/HeroShaderCanvas";

const GITHUB_REPO_URL = "https://github.com/wingera/xyzw-new";

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
    </svg>
  );
}

export function AuthLayout() {
  const { pathname } = useLocation();
  const [motionPaused, setMotionPaused] = useState(false);

  const isLogin = pathname === "/login";
  const isRegister = pathname === "/register";

  return (
    <div
      className="xyzw-stage xyzw-auth-stage pt-safe pb-safe relative flex min-h-dvh flex-col overflow-x-clip selection:bg-sky-500/30 selection:text-sky-100"
      data-motion-paused={motionPaused ? "true" : "false"}
    >
      {/* Full-bleed WebGL volumetric shader backdrop matching Homepage */}
      <HeroShaderCanvas paused={motionPaused} />

      {/* Subtle ambient drifting light orbs */}
      <div
        aria-hidden="true"
        className="xyzw-orb-float pointer-events-none fixed top-24 left-[10%] h-52 w-52 rounded-full bg-sky-500/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="xyzw-orb-float pointer-events-none fixed right-[10%] bottom-20 h-48 w-48 rounded-full bg-amber-500/12 blur-3xl"
        style={{ animationDelay: "1.9s" }}
      />

      {/* Matching floating dark obsidian glass header */}
      <header className="pt-safe fixed inset-x-0 top-0 z-40 px-3 pt-3 sm:px-6 sm:pt-4">
        <div className="mx-auto flex h-13 max-w-[1180px] items-center justify-between gap-3 rounded-full border border-white/10 bg-[#080c14]/75 px-3 shadow-[0_14px_40px_rgba(0,0,0,0.48)] backdrop-blur-xl backdrop-saturate-150 sm:px-4">
          <div className="flex items-center gap-4 sm:gap-5">
            <Link
              to="/"
              className="flex items-center gap-2.5 text-[15px] font-semibold tracking-[-0.02em] text-white no-underline"
            >
              <BrandMark size="sm" className="ring-white/20" />
              <span>XYZW</span>
              <span className="hidden rounded-full border border-sky-400/25 bg-sky-400/10 px-2 py-0.5 font-mono text-[11px] font-medium text-sky-300 sm:inline-flex">
                v3.0
              </span>
            </Link>

            <nav
              className="hidden items-center gap-1 md:flex"
              aria-label="公开导航"
            >
              <Link
                to="/"
                className="rounded-full px-3 py-1.5 text-[13px] font-medium text-slate-300 no-underline transition-colors hover:bg-white/[0.06] hover:text-white"
              >
                首页概览
              </Link>
              <Link
                to="/changelog"
                className="rounded-full px-3 py-1.5 text-[13px] font-medium text-slate-300 no-underline transition-colors hover:bg-white/[0.06] hover:text-white"
              >
                更新日志
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="访问 GitHub 仓库 wingera/xyzw-new"
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.05] px-2.5 text-[12px] font-medium text-slate-200 no-underline transition-[background-color,border-color,color,transform] duration-150 ease-out hover:border-sky-400/40 hover:bg-white/[0.1] hover:text-white active:scale-[0.97] sm:px-3"
            >
              <GitHubIcon className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden font-mono sm:inline">wingera/xyzw-new</span>
              <span className="sm:hidden">GitHub</span>
              <ArrowUpRight className="h-3 w-3 text-slate-400" />
            </a>

            {isLogin ? (
              <Link
                to="/register"
                className="inline-flex h-8 items-center rounded-full bg-white px-3.5 text-[13px] font-semibold text-slate-950 no-underline shadow-[0_1px_12px_rgba(255,255,255,0.2)] transition-[background-color,transform] duration-150 ease-out hover:bg-sky-100 active:scale-[0.97]"
              >
                注册
              </Link>
            ) : isRegister ? (
              <Link
                to="/login"
                className="inline-flex h-8 items-center rounded-full bg-white px-3.5 text-[13px] font-semibold text-slate-950 no-underline shadow-[0_1px_12px_rgba(255,255,255,0.2)] transition-[background-color,transform] duration-150 ease-out hover:bg-sky-100 active:scale-[0.97]"
              >
                登录
              </Link>
            ) : (
              <Link
                to="/login"
                className="inline-flex h-8 items-center rounded-full bg-white px-3.5 text-[13px] font-semibold text-slate-950 no-underline shadow-[0_1px_12px_rgba(255,255,255,0.2)] transition-[background-color,transform] duration-150 ease-out hover:bg-sky-100 active:scale-[0.97]"
              >
                登录
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="relative z-10 flex flex-1 items-center justify-center px-4 pt-24 pb-10 sm:px-6 sm:pt-28 sm:pb-12">
        <Outlet />
      </main>

      <footer className="relative z-10 border-t border-white/[0.07] bg-[#04060a]/75 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-between gap-3 px-4 py-4 text-[12px] text-slate-400 sm:px-6">
          <div className="flex items-center gap-2 font-mono">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            <span>Argon2 · HttpOnly Cookie · CSRF · TOTP MFA</span>
          </div>

          <div className="flex items-center gap-3">
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-slate-300 no-underline transition-colors hover:text-sky-300"
            >
              github.com/wingera/xyzw-new
            </a>
            <button
              type="button"
              onClick={() => setMotionPaused((prev) => !prev)}
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-2.5 text-[11px] font-medium text-slate-300 transition-colors hover:border-white/25 hover:text-white"
            >
              {motionPaused ? (
                <>
                  <Play className="h-3 w-3 text-sky-400" aria-hidden="true" />
                  <span>恢复动效</span>
                </>
              ) : (
                <>
                  <Pause className="h-3 w-3 text-slate-400" aria-hidden="true" />
                  <span>暂停动效</span>
                </>
              )}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

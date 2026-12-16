import { Link, NavLink, Outlet, useLocation } from "react-router";
import { ArrowUpRight } from "lucide-react";
import { BrandMark } from "@/components/ui/BrandMark";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";

const GITHUB_REPO_URL = "https://github.com/wingera/xyzw-new";

const PUBLIC_LINKS = [
  { to: "/", label: "概览", end: true },
  { to: "/pricing", label: "方案", end: false },
  { to: "/changelog", label: "更新日志", end: false },
];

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

export function PublicLayout() {
  const { pathname } = useLocation();
  const isObsidianRoute = pathname === "/" || pathname === "/changelog";
  const isChangelog = pathname === "/changelog";

  if (isObsidianRoute) {
    const anchorPrefix = pathname === "/" ? "" : "/";
    return (
      <div className="xyzw-stage min-h-svh pb-safe selection:bg-sky-500/30 selection:text-sky-100">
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
                <a
                  href={`${anchorPrefix}#capabilities`}
                  className="rounded-full px-3 py-1.5 text-[13px] font-medium text-slate-300 no-underline transition-colors hover:bg-white/[0.06] hover:text-white"
                >
                  核心能力
                </a>
                <a
                  href={`${anchorPrefix}#architecture`}
                  className="rounded-full px-3 py-1.5 text-[13px] font-medium text-slate-300 no-underline transition-colors hover:bg-white/[0.06] hover:text-white"
                >
                  架构链路
                </a>
                <a
                  href={`${anchorPrefix}#tech-stack`}
                  className="rounded-full px-3 py-1.5 text-[13px] font-medium text-slate-300 no-underline transition-colors hover:bg-white/[0.06] hover:text-white"
                >
                  技术栈
                </a>
                <NavLink
                  to="/changelog"
                  className={({ isActive }) =>
                    cn(
                      "rounded-full px-3 py-1.5 text-[13px] font-medium no-underline transition-colors",
                      isActive
                        ? "bg-sky-500/18 text-sky-200 ring-1 ring-sky-400/35"
                        : "text-slate-300 hover:bg-white/[0.06] hover:text-white"
                    )
                  }
                >
                  更新日志
                </NavLink>
              </nav>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              <Link
                to={isChangelog ? "/" : "/changelog"}
                className="inline-flex h-8 items-center rounded-full border border-white/10 bg-white/[0.04] px-2.5 text-[12px] font-medium text-slate-200 no-underline transition-colors hover:bg-white/[0.1] hover:text-white md:hidden"
              >
                {isChangelog ? "概览" : "日志"}
              </Link>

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

              <Link
                to="/login"
                className="inline-flex h-8 items-center rounded-full bg-white px-3.5 text-[13px] font-semibold text-slate-950 no-underline shadow-[0_1px_12px_rgba(255,255,255,0.2)] transition-[background-color,transform] duration-150 ease-out hover:bg-sky-100 active:scale-[0.97]"
              >
                登录
              </Link>
            </div>
          </div>
        </header>

        <main>
          <Outlet />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-svh bg-[var(--surface-canvas)] text-[var(--ink-primary)] pb-safe">
      <header className="liquid-glass-bar pt-safe sticky top-0 z-30">
        <div className="mx-auto flex h-14 max-w-[1080px] items-center justify-between gap-2 px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link
              to="/"
              className="flex items-center gap-2.5 text-[15px] font-semibold tracking-[-0.015em] text-[var(--ink-primary)] no-underline"
            >
              <BrandMark size="sm" />
              <span>XYZW</span>
            </Link>

            <nav
              className="hidden items-center gap-1 sm:flex"
              aria-label="公开导航"
            >
              {PUBLIC_LINKS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      "rounded-full px-3 py-1.5 text-[13px] font-medium no-underline transition-colors",
                      isActive
                        ? "bg-[var(--surface-fill)] text-[var(--ink-primary)] font-semibold"
                        : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    )
                  }
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="GitHub 仓库"
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--surface-fill)] px-3 text-[12px] font-medium text-[var(--ink-primary)] no-underline transition-colors hover:bg-[var(--surface-fill-hover)]"
            >
              <GitHubIcon className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">GitHub</span>
            </a>
            <Button variant="secondary" size="sm" asChild>
              <Link to="/login" className="no-underline">
                登录
              </Link>
            </Button>
            <Button variant="primary" size="sm" asChild>
              <Link to="/workspace/tokens" className="no-underline">
                进入工作台
              </Link>
            </Button>
          </div>
        </div>

        <nav
          aria-label="移动端公开导航"
          className="no-scrollbar flex items-center gap-1 overflow-x-auto border-t border-[var(--border-subtle)] px-4 py-1.5 sm:hidden"
        >
          {PUBLIC_LINKS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  "shrink-0 rounded-full px-3 py-1 text-[13px] font-medium no-underline transition-colors",
                  isActive
                    ? "bg-[var(--surface-fill)] font-semibold text-[var(--ink-primary)]"
                    : "text-[var(--ink-secondary)]"
                )
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      </header>

      <main>
        <Outlet />
      </main>
    </div>
  );
}

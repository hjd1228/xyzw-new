import { useState } from "react";
import { Link } from "react-router";
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  GitBranch,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { BrandMark } from "@/components/ui/BrandMark";
import { cn } from "@/lib/cn";
import { useChangelogsQuery } from "@/lib/system-api";
import { HeroShaderCanvas } from "../components/HeroShaderCanvas";
import { RevealOnScroll } from "../components/RevealOnScroll";
import { ScrollProgressBar } from "../components/ScrollProgressBar";
import { SpotlightCard } from "../components/SpotlightCard";

const GITHUB_REPO_URL = "https://github.com/wingera/xyzw-new";

type ReleaseCategory = "all" | "architecture" | "protocol" | "security";

interface DisplayChangelogEntry {
  id: string;
  version: string;
  title: string;
  summary: string;
  publishedAt: string;
  highlights: string[];
  pinned?: boolean;
  category: Exclude<ReleaseCategory, "all">;
  source: "live" | "builtin";
}

const BUILTIN_MILESTONES: DisplayChangelogEntry[] = [
  {
    id: "v3.0.0-ui-flagship",
    version: "v3.0.0",
    title: "旗舰深色光影门户与 Monorepo 全栈重构落成",
    summary:
      "全面切换至 React 19 + Fastify 5 + Drizzle ORM + Zod v4 强类型架构，公开门户升级为 WebGL 光场与 GPU 动效驱动的统一体验。",
    publishedAt: "2026-12-15",
    category: "architecture",
    source: "builtin",
    highlights: [
      "公开首页与更新日志统一采用深色黑曜石材质、指针高光卡片与流光边框语言",
      "引入实时 WebGL GLSL 体积光场背景、Canvas 链路波形示波器与四层 Monorepo 架构图",
      "全量移除旧版胶水层、冗余入口与 13MB 历史前端协议文件，构建产物体积显著收敛",
    ],
  },
  {
    id: "v3.0.0-protocol",
    version: "v3.0.0-rc.2",
    title: "@xyzw/protocol 纯 TypeScript 服务端游戏协议层",
    summary:
      "将 BON 二进制编解码、LZ4 有界解压与 WebSocket 双工会话完全收口至服务端独立包，彻底阻断协议细节向浏览器端泄漏。",
    publishedAt: "2026-12-10",
    category: "protocol",
    source: "builtin",
    highlights: [
      "重写 BON 读写器、Int64 解析与带安全解压上限校验的 LZ4 解压管道",
      "实现 GameProtocolAdapter 抽象与受控并发队列，覆盖 40 项协议与边界单测",
      "集成营地预览、盐场态势快照、月度战报分析与竞技场避让策略解析",
    ],
  },
  {
    id: "v3.0.0-security",
    version: "v3.0.0-rc.1",
    title: "零信任认证链路、契约先行与自动化调度内核",
    summary:
      "建立 @xyzw/contracts 跨端 Zod v4 单一事实源，默认启用全链路加密与多端会话管控，夯实高频运维安全底座。",
    publishedAt: "2026-12-04",
    category: "security",
    source: "builtin",
    highlights: [
      "Argon2 密码哈希、HttpOnly Cookie、CSRF 双重校验与敏感操作限流审计默认开启",
      "支持 TOTP 二次验证、一次性恢复码、AES-256-GCM 凭证密文托管与多端会话一键吊销",
      "基于 node-cron + 防重入锁的 10 大分类调度引擎，配合 /ws 实时推送运行状态",
    ],
  },
];

const CATEGORY_META: Record<
  ReleaseCategory,
  { label: string; dot: string; badge: string }
> = {
  all: {
    label: "全部里程碑",
    dot: "bg-sky-400",
    badge: "border-sky-400/30 bg-sky-500/15 text-sky-200",
  },
  architecture: {
    label: "架构演进",
    dot: "bg-sky-400",
    badge: "border-sky-400/30 bg-sky-500/15 text-sky-200",
  },
  protocol: {
    label: "协议与引擎",
    dot: "bg-amber-400",
    badge: "border-amber-400/30 bg-amber-500/15 text-amber-200",
  },
  security: {
    label: "安全加固",
    dot: "bg-emerald-400",
    badge: "border-emerald-400/30 bg-emerald-500/15 text-emerald-200",
  },
};

function inferCategory(text: string): Exclude<ReleaseCategory, "all"> {
  const lower = text.toLowerCase();
  if (
    lower.includes("协议") ||
    lower.includes("bon") ||
    lower.includes("lz4") ||
    lower.includes("ws")
  ) {
    return "protocol";
  }
  if (
    lower.includes("安全") ||
    lower.includes("mfa") ||
    lower.includes("csrf") ||
    lower.includes("加密") ||
    lower.includes("argon2")
  ) {
    return "security";
  }
  return "architecture";
}

export function ChangelogPage() {
  const [motionPaused, setMotionPaused] = useState(false);
  const [category, setCategory] = useState<ReleaseCategory>("all");
  const changelogsQuery = useChangelogsQuery();

  const liveItems: DisplayChangelogEntry[] = (
    changelogsQuery.data?.items ?? []
  ).map((entry) => ({
    id: entry.id,
    version: entry.version,
    title: entry.title,
    summary: entry.summary,
    publishedAt: entry.publishedAt.slice(0, 10),
    highlights: entry.highlights,
    pinned: entry.pinned,
    category: inferCategory(`${entry.title} ${entry.summary}`),
    source: "live",
  }));

  const usingLive = liveItems.length > 0;
  const allEntries = usingLive ? liveItems : BUILTIN_MILESTONES;
  const filteredEntries =
    category === "all"
      ? allEntries
      : allEntries.filter((entry) => entry.category === category);

  return (
    <div
      className="xyzw-stage relative min-h-svh overflow-x-clip"
      data-motion-paused={motionPaused ? "true" : "false"}
    >
      <ScrollProgressBar />

      {/* Hero Stage matching Homepage */}
      <section className="relative overflow-hidden border-b border-white/[0.06] pt-28 pb-14 sm:pt-32 sm:pb-16">
        <HeroShaderCanvas paused={motionPaused} />

        <div
          aria-hidden="true"
          className="xyzw-orb-float pointer-events-none absolute top-24 right-[10%] h-44 w-44 rounded-full bg-sky-500/18 blur-3xl"
        />

        <div className="relative z-10 mx-auto max-w-[1040px] px-4 sm:px-6">
          <div className="xyzw-hero-enter flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-4">
              <div className="inline-flex flex-wrap items-center gap-2.5 rounded-full border border-white/12 bg-black/45 px-3.5 py-1.5 backdrop-blur-xl">
                <span className="relative flex h-2 w-2">
                  <span className="xyzw-status-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                </span>
                <GitBranch
                  className="h-3.5 w-3.5 text-sky-300"
                  aria-hidden="true"
                />
                <span className="font-mono text-[12px] text-slate-200">
                  {usingLive
                    ? `API 实时同步 · ${liveItems.length} 条发布记录`
                    : "内置架构里程碑 · 本地快照"}
                </span>
              </div>

              <h1 className="text-[32px] font-bold leading-[1.15] tracking-[-0.035em] text-white sm:text-[48px]">
                <span className="xyzw-gradient-text bg-gradient-to-r from-white via-sky-200 to-amber-200 bg-clip-text text-transparent">
                  版本演进与更新日志
                </span>
              </h1>

              <p className="max-w-2xl text-[15px] leading-7 text-slate-300">
                记录 XYZW v3.0 Monorepo 的架构重构、服务端 BON / LZ4
                协议演进、零信任安全加固与界面交互升级轨迹。
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void changelogsQuery.refetch()}
                disabled={changelogsQuery.isFetching}
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 text-[13px] font-medium text-white backdrop-blur-md transition-[background-color,border-color,transform] duration-150 hover:border-sky-400/45 hover:bg-white/[0.11] active:scale-[0.97] disabled:opacity-60"
              >
                <RefreshCw
                  className={cn(
                    "h-3.5 w-3.5 text-sky-300",
                    changelogsQuery.isFetching && "animate-spin"
                  )}
                  aria-hidden="true"
                />
                <span>{changelogsQuery.isFetching ? "同步中..." : "同步日志"}</span>
              </button>

              <a
                href={`${GITHUB_REPO_URL}/commits`}
                target="_blank"
                rel="noopener noreferrer"
                className="xyzw-cta-shimmer inline-flex h-10 items-center gap-1.5 rounded-full bg-gradient-to-b from-sky-400 to-blue-600 px-4 text-[13px] font-semibold text-white no-underline shadow-[0_10px_28px_-10px_rgba(47,140,255,0.75)] transition-[transform,filter] duration-150 hover:brightness-110 active:scale-[0.97]"
              >
                <span>GitHub 提交记录</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>

          {/* Filter Pills */}
          <div
            className="xyzw-hero-enter mt-8 flex flex-wrap items-center gap-2"
            style={{ animationDelay: "90ms" }}
            role="tablist"
            aria-label="更新日志分类筛选"
          >
            {(["all", "architecture", "protocol", "security"] as const).map(
              (key) => {
                const active = category === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setCategory(key)}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-[12px] font-medium transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97]",
                      active
                        ? "border-sky-400/45 bg-sky-500/18 text-white shadow-[0_0_24px_-6px_rgba(56,189,248,0.6)]"
                        : "border-white/10 bg-black/40 text-slate-300 hover:border-white/25 hover:text-white"
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "h-1.5 w-1.5 rounded-full",
                        CATEGORY_META[key].dot
                      )}
                    />
                    <span>{CATEGORY_META[key].label}</span>
                  </button>
                );
              }
            )}
          </div>
        </div>
      </section>

      {/* Kinetic Timeline Content */}
      <section className="xyzw-grid-backdrop relative py-14 sm:py-20">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(60% 45% at 50% 0%, rgba(47,140,255,0.10) 0%, rgba(5,7,11,0.96) 72%)",
          }}
        />

        <div className="relative z-10 mx-auto max-w-[1040px] px-4 sm:px-6">
          {changelogsQuery.isPending && !usingLive ? (
            <SpotlightCard className="p-10 text-center">
              <div className="inline-flex items-center gap-2 font-mono text-[13px] text-slate-300">
                <RefreshCw
                  className="h-4 w-4 animate-spin text-sky-400"
                  aria-hidden="true"
                />
                <span>正在同步版本更新日志...</span>
              </div>
            </SpotlightCard>
          ) : (
            <div className="relative pl-6 sm:pl-10">
              {/* Vertical Kinetic Timeline Rail */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-2 bottom-2 left-[9px] w-px overflow-hidden bg-white/12 sm:left-[15px]"
              >
                <div className="xyzw-timeline-beam h-28 w-full bg-gradient-to-b from-transparent via-sky-400 to-transparent" />
              </div>

              <div className="space-y-6">
                {filteredEntries.map((entry, idx) => {
                  const catMeta = CATEGORY_META[entry.category];
                  return (
                    <RevealOnScroll key={entry.id} delayMs={idx * 70}>
                      <div className="relative">
                        {/* Sonar Timeline Node */}
                        <span
                          aria-hidden="true"
                          className="absolute top-7 -left-6 flex h-5 w-5 items-center justify-center sm:-left-10"
                        >
                          {idx === 0 && (
                            <span className="xyzw-status-ring absolute inline-flex h-4 w-4 rounded-full bg-sky-400/70" />
                          )}
                          <span className="relative inline-flex h-2.5 w-2.5 rounded-full border border-sky-200 bg-sky-400 shadow-[0_0_12px_rgba(56,189,248,0.85)]" />
                        </span>

                        <div
                          className={cn(
                            idx === 0 && "xyzw-beam-frame xyzw-beam-orbit"
                          )}
                        >
                          <SpotlightCard
                            featured={idx === 0}
                            className={cn(
                              "p-6 sm:p-7",
                              idx === 0 && "rounded-[21px] border-0"
                            )}
                          >
                            <div className="space-y-4">
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="flex flex-wrap items-center gap-2.5">
                                  <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/35 bg-sky-500/15 px-3 py-0.5 font-mono text-[12px] font-semibold text-sky-200">
                                    <Sparkles
                                      className="h-3 w-3"
                                      aria-hidden="true"
                                    />
                                    {entry.version}
                                  </span>
                                  <span
                                    className={cn(
                                      "rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
                                      catMeta.badge
                                    )}
                                  >
                                    {catMeta.label}
                                  </span>
                                  {entry.pinned && (
                                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-200">
                                      置顶
                                    </span>
                                  )}
                                  {entry.source === "live" && (
                                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[11px] text-emerald-300">
                                      <ShieldCheck
                                        className="h-3 w-3"
                                        aria-hidden="true"
                                      />
                                      已发布
                                    </span>
                                  )}
                                </div>

                                <span className="font-mono text-[12px] text-slate-400 tabular-nums">
                                  {entry.publishedAt}
                                </span>
                              </div>

                              <div className="space-y-2">
                                <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-white sm:text-[22px]">
                                  {entry.title}
                                </h2>
                                <p className="text-[14px] leading-7 text-slate-300">
                                  {entry.summary}
                                </p>
                              </div>

                              {entry.highlights.length > 0 && (
                                <ul className="space-y-2.5 border-t border-white/[0.08] pt-4 text-[13px] leading-6 text-slate-200 sm:text-[14px]">
                                  {entry.highlights.map((item) => (
                                    <li
                                      key={item}
                                      className="flex items-start gap-2.5"
                                    >
                                      <CheckCircle2
                                        className="mt-1 h-4 w-4 shrink-0 text-emerald-400"
                                        aria-hidden="true"
                                      />
                                      <span>{item}</span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          </SpotlightCard>
                        </div>
                      </div>
                    </RevealOnScroll>
                  );
                })}
              </div>
            </div>
          )}

          {/* Back to Home / Repo Navigation Strip */}
          <div className="mt-12 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.025] px-5 py-4">
            <Link
              to="/"
              className="inline-flex items-center gap-2 text-[14px] font-medium text-slate-200 no-underline transition-colors hover:text-sky-300"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>返回首页概览</span>
            </Link>

            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-mono text-[13px] text-sky-300 no-underline transition-colors hover:text-sky-200"
            >
              <span>{GITHUB_REPO_URL}</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>
      </section>

      {/* Matching Obsidian Footer + Motion Control */}
      <footer className="border-t border-white/[0.08] bg-[#04060a]">
        <div className="mx-auto flex max-w-[1180px] flex-col items-start justify-between gap-4 px-4 py-8 sm:flex-row sm:items-center sm:px-6">
          <div className="flex items-center gap-3">
            <BrandMark size="sm" className="ring-white/15" />
            <div className="text-[13px] text-slate-400">
              <span className="font-semibold text-white">XYZW 控制台</span>
              <span className="mx-2 text-slate-600">/</span>
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-[12px] text-slate-300 no-underline transition-colors hover:text-sky-300"
              >
                github.com/wingera/xyzw-new
              </a>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[13px] text-slate-400">
            <Link
              to="/"
              className="no-underline transition-colors hover:text-white"
            >
              首页概览
            </Link>
            <Link
              to="/pricing"
              className="no-underline transition-colors hover:text-white"
            >
              方案说明
            </Link>
            <Link
              to="/login"
              className="no-underline transition-colors hover:text-white"
            >
              登录账号
            </Link>
            <button
              type="button"
              onClick={() => setMotionPaused((prev) => !prev)}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-3 text-[12px] font-medium text-slate-300 transition-colors hover:border-white/25 hover:text-white"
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

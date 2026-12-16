import { useEffect, useRef, useState } from "react";
import {
  Activity,
  Clock,
  Play,
  Radio,
  ShieldCheck,
  Terminal,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/cn";

interface WorkbenchPreviewProps {
  paused?: boolean;
}

type PreviewTab = "protocol" | "scheduler";

const PROTOCOL_LOGS = [
  {
    ts: "17:09:11.042",
    tag: "BON",
    tone: "text-sky-300",
    rtt: "0.4ms",
    msg: "decode frame #4821 · 1.84KB → LZ4 safe-inflate 6.12KB",
  },
  {
    ts: "17:09:11.219",
    tag: "WS",
    tone: "text-emerald-300",
    rtt: "14ms",
    msg: "heartbeat ack · gateway-cn-east · session verified",
  },
  {
    ts: "17:09:12.008",
    tag: "CRON",
    tone: "text-amber-300",
    rtt: "1.2ms",
    msg: "lock acquired [queue:salt_harvest] · concurrency 2/4",
  },
  {
    ts: "17:09:12.487",
    tag: "VAULT",
    tone: "text-cyan-300",
    rtt: "0.8ms",
    msg: "credential sealed AES-256-GCM · zero plaintext logged",
  },
  {
    ts: "17:09:13.105",
    tag: "API",
    tone: "text-slate-200",
    rtt: "6.4ms",
    msg: "POST /api/v1/tasks/dispatch · Zod v4 schema valid · 200 OK",
  },
];

interface PipelineTask {
  id: string;
  name: string;
  cron: string;
  category: string;
  progress: number;
  state: string;
}

const INITIAL_PIPELINES: PipelineTask[] = [
  {
    id: "daily",
    name: "日常巡检与黑市扫货",
    cron: "0 8,12,20 * * *",
    category: "日常",
    progress: 100,
    state: "已完成 · 防重入锁释放",
  },
  {
    id: "salt",
    name: "盐场罐子与领地协同",
    cron: "*/20 * * * *",
    category: "盐场",
    progress: 76,
    state: "执行中 · 队列并发 2/4",
  },
  {
    id: "arena",
    name: "竞技场避让与推关记录",
    cron: "30 21 * * *",
    category: "竞技",
    progress: 92,
    state: "待命 · 21:30 自动触发",
  },
];

function TelemetryWaveCanvas({ paused }: { paused: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let phase = 1.4;
    let rafId = 0;

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.floor(rect.width * dpr));
      const h = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      ctx.clearRect(0, 0, w, h);

      // Subtle oscilloscope baseline grid
      ctx.strokeStyle = "rgba(148, 163, 184, 0.10)";
      ctx.lineWidth = 1;
      for (let i = 1; i <= 3; i++) {
        const y = (h / 4) * i;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      const drawWave = (
        stroke: string,
        fillTop: string,
        amp: number,
        freq: number,
        speed: number,
        offset: number
      ) => {
        ctx.beginPath();
        const mid = h * 0.56;
        for (let x = 0; x <= w; x += Math.max(2, dpr * 2)) {
          const nx = x / w;
          const env = Math.sin(nx * Math.PI);
          const y =
            mid +
            Math.sin(nx * Math.PI * freq + phase * speed + offset) *
              amp *
              h *
              (0.45 + 0.55 * env) +
            Math.cos(nx * Math.PI * (freq * 1.7) - phase * (speed * 0.7)) *
              (amp * 0.35) *
              h;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.8 * dpr;
        ctx.stroke();

        ctx.lineTo(w, h);
        ctx.lineTo(0, h);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, fillTop);
        grad.addColorStop(1, "rgba(5, 7, 11, 0)");
        ctx.fillStyle = grad;
        ctx.fill();
      };

      drawWave(
        "rgba(56, 189, 248, 0.92)",
        "rgba(56, 189, 248, 0.22)",
        0.22,
        4.2,
        1.7,
        0
      );
      drawWave(
        "rgba(52, 211, 153, 0.78)",
        "rgba(52, 211, 153, 0.14)",
        0.16,
        3.1,
        1.15,
        1.8
      );
    };

    const tick = () => {
      if (!pausedRef.current && !reduce.matches) {
        phase += 0.032;
        draw();
      }
      rafId = window.requestAnimationFrame(tick);
    };

    draw();
    rafId = window.requestAnimationFrame(tick);

    return () => window.cancelAnimationFrame(rafId);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="h-[74px] w-full rounded-xl border border-white/[0.07] bg-black/50"
    />
  );
}

export function WorkbenchPreview({ paused = false }: WorkbenchPreviewProps) {
  const [activeTab, setActiveTab] = useState<PreviewTab>("protocol");
  const [activeLogIndex, setActiveLogIndex] = useState(0);
  const [pipelines, setPipelines] = useState<PipelineTask[]>(INITIAL_PIPELINES);
  const [simulating, setSimulating] = useState(false);

  useEffect(() => {
    if (paused) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduce.matches) return;

    const timer = window.setInterval(() => {
      setActiveLogIndex((prev) => (prev + 1) % PROTOCOL_LOGS.length);
    }, 2100);
    return () => window.clearInterval(timer);
  }, [paused]);

  const handleSimulateDispatch = () => {
    if (simulating) return;
    setSimulating(true);
    setPipelines((prev) =>
      prev.map((item) => ({
        ...item,
        progress: 18,
        state: "队列派发中 · 校验防重入锁...",
      }))
    );

    window.setTimeout(() => {
      setPipelines((prev) =>
        prev.map((item, idx) => ({
          ...item,
          progress: idx === 0 ? 78 : idx === 1 ? 64 : 52,
          state: "BON 协议执行中 · WS 实时回传",
        }))
      );
    }, 420);

    window.setTimeout(() => {
      setPipelines(
        INITIAL_PIPELINES.map((item) => ({
          ...item,
          progress: 100,
          state: "巡检完成 · 全部响应已通过 Zod 校验",
        }))
      );
      setSimulating(false);
    }, 1100);
  };

  const activeLog = PROTOCOL_LOGS[activeLogIndex] ?? PROTOCOL_LOGS[0];

  return (
    <div className="xyzw-beam-frame xyzw-beam-orbit shadow-[0_32px_100px_-20px_rgba(0,0,0,0.88),0_0_88px_-22px_rgba(56,189,248,0.34)]">
      <div className="relative overflow-hidden rounded-[21px] bg-[#080d16]/95 backdrop-blur-2xl">
        {/* Top window bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-white/[0.025] px-4 py-3 sm:px-5">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
              <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
              <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
            </div>
            <div className="h-3.5 w-px bg-white/10" aria-hidden="true" />
            <span className="font-mono text-[12px] text-slate-300">
              xyzw-runtime · /protocol &amp; /scheduler
            </span>
          </div>

          <div
            role="tablist"
            aria-label="运行引擎实时预览"
            className="flex items-center gap-1 rounded-full border border-white/[0.08] bg-black/40 p-1"
          >
            {(
              [
                { id: "protocol", label: "BON / LZ4 协议遥测", icon: Terminal },
                { id: "scheduler", label: "Cron 调度队列", icon: Clock },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const selected = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(id)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium transition-[background-color,color] duration-150",
                    selected
                      ? "bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/35"
                      : "text-slate-400 hover:text-slate-200"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Interactive Stage Body */}
        <div className="grid gap-5 p-4 sm:p-6 lg:grid-cols-[1.28fr_0.72fr]">
          {/* Left main view */}
          <div className="min-w-0 space-y-3">
            {activeTab === "protocol" && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-slate-400">
                  <span>@xyzw/protocol 二进制编解码与 WS 帧流</span>
                  <span className="inline-flex items-center gap-1.5 font-mono text-emerald-300">
                    <span className="relative flex h-2 w-2">
                      <span className="xyzw-status-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                    </span>
                    BON + LZ4 + WebSocket
                  </span>
                </div>
                <div className="space-y-1.5 rounded-2xl border border-white/[0.08] bg-black/55 p-3.5 font-mono text-[12px]">
                  {PROTOCOL_LOGS.map((entry, idx) => {
                    const highlighted = idx === activeLogIndex;
                    return (
                      <div
                        key={entry.ts}
                        className={cn(
                          "flex items-start justify-between gap-2.5 rounded-xl px-2.5 py-2 transition-[background-color,color,transform] duration-200",
                          highlighted
                            ? "translate-x-0.5 bg-sky-500/12 text-white ring-1 ring-sky-400/30"
                            : "text-slate-400"
                        )}
                      >
                        <div className="flex min-w-0 items-start gap-2.5">
                          <span className="hidden shrink-0 text-slate-500 tabular-nums sm:inline">
                            {entry.ts}
                          </span>
                          <span
                            className={cn(
                              "w-12 shrink-0 font-semibold",
                              entry.tone
                            )}
                          >
                            [{entry.tag}]
                          </span>
                          <span className="min-w-0 break-words leading-5">
                            {entry.msg}
                          </span>
                        </div>
                        <span className="shrink-0 rounded bg-white/[0.05] px-1.5 py-0.5 text-[10px] text-slate-300 tabular-nums">
                          {entry.rtt}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {activeTab === "scheduler" && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-slate-400">
                  <span>受控 node-cron 调度队列与防重入锁</span>
                  <button
                    type="button"
                    onClick={handleSimulateDispatch}
                    disabled={simulating}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-sky-400/35 bg-sky-500/15 px-3 py-1 font-mono text-[11px] font-medium text-sky-200 transition-[background-color,transform] duration-150 hover:bg-sky-500/25 active:scale-[0.97] disabled:opacity-60"
                  >
                    <Play className="h-3 w-3" aria-hidden="true" />
                    <span>{simulating ? "模拟派发中..." : "模拟触发一轮调度"}</span>
                  </button>
                </div>
                <div className="space-y-2.5">
                  {pipelines.map((task) => (
                    <div
                      key={task.id}
                      className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-3.5 space-y-2.5 transition-colors hover:border-sky-400/25"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="rounded-md border border-sky-400/25 bg-sky-400/10 px-2 py-0.5 text-[11px] font-medium text-sky-300">
                            {task.category}
                          </span>
                          <span className="text-[14px] font-semibold text-white">
                            {task.name}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-400">
                          {task.cron}
                        </span>
                      </div>

                      <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-sky-400 via-cyan-300 to-emerald-400 transition-[width] duration-500 ease-out"
                          style={{ width: `${task.progress}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>{task.state}</span>
                        <span className="font-mono tabular-nums text-slate-300">
                          {task.progress}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Right telemetry oscilloscope rail */}
          <div className="flex min-w-0 flex-col justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-slate-400">
                  实时链路波形
                </span>
                <div className="flex items-center gap-2">
                  {/* Live animated signal equalizer bars */}
                  <div
                    className="flex h-3.5 items-end gap-[2px]"
                    aria-hidden="true"
                  >
                    {[0, 180, 360, 120, 280].map((delay, i) => (
                      <span
                        key={i}
                        className="xyzw-eq-bar h-full w-[2.5px] rounded-full bg-emerald-400"
                        style={{ animationDelay: `${delay}ms` }}
                      />
                    ))}
                  </div>
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-300">
                    <Radio className="h-3 w-3" aria-hidden="true" />
                    LIVE
                  </span>
                </div>
              </div>

              <TelemetryWaveCanvas paused={paused} />

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-white/[0.07] bg-black/35 p-3">
                  <div className="text-[11px] text-slate-400">凭证加密</div>
                  <div className="mt-1 font-mono text-[13px] font-semibold text-white">
                    AES-256
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.07] bg-black/35 p-3">
                  <div className="text-[11px] text-slate-400">协议引擎</div>
                  <div className="mt-1 font-mono text-[13px] font-semibold text-sky-300">
                    BON / LZ4
                  </div>
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-white/[0.07] bg-black/35 p-3 text-[12px]">
                <div className="flex items-center justify-between text-slate-300">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck
                      className="h-3.5 w-3.5 text-emerald-400"
                      aria-hidden="true"
                    />
                    会话安全链
                  </span>
                  <span className="font-mono text-[11px] text-emerald-300">
                    TOTP + CSRF
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-300">
                  <span className="inline-flex items-center gap-1.5">
                    <Activity
                      className="h-3.5 w-3.5 text-sky-400"
                      aria-hidden="true"
                    />
                    契约校验
                  </span>
                  <span className="font-mono text-[11px] text-sky-300">
                    Zod v4 Strict
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-300">
                  <span className="inline-flex items-center gap-1.5">
                    <Zap
                      className="h-3.5 w-3.5 text-amber-400"
                      aria-hidden="true"
                    />
                    实时通道
                  </span>
                  <span className="font-mono text-[11px] text-amber-300">
                    WS /ws
                  </span>
                </div>
              </div>
            </div>

            {activeLog && (
              <div className="truncate rounded-xl border border-sky-400/20 bg-sky-500/[0.07] px-3 py-2 font-mono text-[11px] leading-5 text-sky-200">
                <span className="text-sky-400">$</span> {activeLog.msg}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

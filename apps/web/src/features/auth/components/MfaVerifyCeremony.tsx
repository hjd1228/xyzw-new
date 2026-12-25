import type { CSSProperties } from "react";

const RADIAL_TICKS = [
  { angle: 0, delay: 330 },
  { angle: 90, delay: 330 },
  { angle: 180, delay: 330 },
  { angle: 270, delay: 330 },
  { angle: 45, delay: 375 },
  { angle: 135, delay: 375 },
  { angle: 225, delay: 375 },
  { angle: 315, delay: 375 },
] as const;

export function MfaSuccessCeremonyOverlay({
  identifier,
}: {
  identifier: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="xyzw-mfa-overlay-in absolute inset-0 z-20 flex flex-col items-center justify-center overflow-hidden rounded-[21px] bg-[#060b12]/90 px-6 py-8 text-center backdrop-blur-xl sm:px-8"
    >
      {/* Ambient emerald vault bloom */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(280px circle at 50% 34%, rgba(16, 185, 129, 0.22), rgba(45, 212, 191, 0.06) 48%, transparent 74%)",
        }}
      />

      {/* Sapphire glass specular light sweep */}
      <div
        aria-hidden="true"
        className="xyzw-mfa-specular-sweep pointer-events-none absolute inset-y-0 left-0 w-1/2"
        style={{
          background:
            "linear-gradient(90deg, transparent, rgba(167, 243, 208, 0.16) 48%, rgba(255, 255, 255, 0.22) 52%, transparent)",
        }}
      />

      {/* Lead: Biometric / Obsidian Vault Unlock Crest */}
      <div className="xyzw-mfa-crest-in relative mb-6 flex h-24 w-24 items-center justify-center">
        {/* Dual concentric harmonic shockwaves */}
        <span
          aria-hidden="true"
          className="xyzw-mfa-ring-wave pointer-events-none absolute inset-1 rounded-full border border-emerald-300/65"
        />
        <span
          aria-hidden="true"
          className="xyzw-mfa-ring-wave-far pointer-events-none absolute inset-1 rounded-full border border-teal-300/40"
        />

        {/* 8 fine radial impact ticks landing right as checkmark finishes */}
        {RADIAL_TICKS.map((tick) => (
          <span
            key={tick.angle}
            aria-hidden="true"
            className="xyzw-mfa-tick pointer-events-none absolute left-1/2 top-1/2 h-2.5 w-[1.5px] -ml-[0.75px] -mt-[5px] rounded-full bg-gradient-to-t from-emerald-400/20 to-emerald-200"
            style={
              {
                "--tick-angle": `${tick.angle}deg`,
                "--tick-delay": `${tick.delay}ms`,
              } as CSSProperties
            }
          />
        ))}

        {/* Precision SVG orbital dial + drawn emerald seal + drawn checkmark */}
        <svg
          viewBox="0 0 96 96"
          className="relative h-24 w-24 drop-shadow-[0_0_24px_rgba(16,185,129,0.45)]"
          fill="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient
              id="xyzw-mfa-seal-grad"
              x1="14"
              y1="12"
              x2="82"
              y2="84"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#a7f3d0" />
              <stop offset="52%" stopColor="#34d399" />
              <stop offset="100%" stopColor="#2dd4bf" />
            </linearGradient>
            <radialGradient
              id="xyzw-mfa-disc-grad"
              cx="50%"
              cy="28%"
              r="72%"
            >
              <stop offset="0%" stopColor="rgba(167, 243, 208, 0.24)" />
              <stop offset="55%" stopColor="rgba(16, 185, 129, 0.14)" />
              <stop offset="100%" stopColor="rgba(6, 20, 17, 0.72)" />
            </radialGradient>
          </defs>

          {/* Outer micro-calibrated dashed ring rotating slowly */}
          <circle
            cx="48"
            cy="48"
            r="44"
            stroke="rgba(110, 231, 183, 0.28)"
            strokeWidth="1"
            strokeDasharray="2 5"
            className="xyzw-mfa-dial-spin"
          />

          {/* Recessed inner track */}
          <circle
            cx="48"
            cy="48"
            r="36"
            fill="url(#xyzw-mfa-disc-grad)"
            stroke="rgba(16, 185, 129, 0.18)"
            strokeWidth="1.5"
          />

          {/* Continuous emerald arc drawing around the seal */}
          <circle
            cx="48"
            cy="48"
            r="36"
            stroke="url(#xyzw-mfa-seal-grad)"
            strokeWidth="2.2"
            strokeLinecap="round"
            transform="rotate(-90 48 48)"
            className="xyzw-mfa-dial-draw"
          />

          {/* Inner specular rim */}
          <circle
            cx="48"
            cy="48"
            r="31"
            stroke="rgba(255, 255, 255, 0.1)"
            strokeWidth="0.75"
          />

          {/* Crisp checkmark drawing right as seal completes */}
          <path
            d="M34.5 48.8L43.6 57.6L62 39.2"
            stroke="#d1fae5"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="xyzw-mfa-draw"
            style={{ "--draw-delay": "210ms" } as CSSProperties}
          />
        </svg>
      </div>

      {/* Support: Editorial Typography */}
      <div className="relative space-y-1.5">
        <h2
          className="xyzw-mfa-copy-rise bg-gradient-to-r from-white via-emerald-100 to-teal-200 bg-clip-text text-[22px] font-bold tracking-[-0.025em] text-transparent"
          style={{ "--copy-delay": "240ms" } as CSSProperties}
        >
          身份核验已通过
        </h2>
        <p
          className="xyzw-mfa-copy-rise text-[13px] text-slate-300/85"
          style={{ "--copy-delay": "310ms" } as CSSProperties}
        >
          零信任加密会话已就绪，正在进入工作台
        </p>
      </div>

      {/* Decoration: Verified account chip (fade only, no movement) */}
      <div
        className="xyzw-mfa-fade-in relative mt-4 inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-3 py-1 font-mono text-[11px] text-emerald-200/90"
        style={{ "--fade-delay": "380ms" } as CSSProperties}
      >
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
        <span className="max-w-[220px] truncate">{identifier}</span>
      </div>

      {/* 2s Precision Progress Hairline */}
      <div
        className="xyzw-mfa-fade-in relative mt-7 w-full max-w-[240px]"
        style={{ "--fade-delay": "200ms" } as CSSProperties}
      >
        <div className="h-[2.5px] w-full overflow-hidden rounded-full bg-white/10">
          <div className="xyzw-mfa-progress h-full w-full rounded-full bg-gradient-to-r from-emerald-400 via-teal-300 to-sky-300 shadow-[0_0_12px_rgba(52,211,153,0.85)]" />
        </div>
      </div>
    </div>
  );
}

export function MfaErrorFeedback({
  message,
  animKey,
}: {
  message: string;
  animKey: number;
}) {
  return (
    <div
      key={`mfa-err-card-${animKey}`}
      role="alert"
      className="xyzw-mfa-overlay-in relative overflow-hidden rounded-[14px] border border-rose-400/35 bg-gradient-to-b from-rose-500/14 to-rose-950/35 px-4 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_12px_30px_-14px_rgba(244,63,94,0.48)]"
    >
      <div className="flex items-center gap-3">
        <div className="relative flex h-9 w-9 shrink-0 items-center justify-center">
          <span
            aria-hidden="true"
            className="xyzw-mfa-ring-wave pointer-events-none absolute inset-0 rounded-full border border-rose-400/65"
            style={{ animationDelay: "0ms" }}
          />
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-rose-500/20 text-rose-200 ring-1 ring-rose-400/45">
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path
                d="M7.5 7.5l9 9"
                className="xyzw-mfa-draw"
                style={{ "--draw-delay": "40ms" } as CSSProperties}
              />
              <path
                d="M16.5 7.5l-9 9"
                className="xyzw-mfa-draw"
                style={{ "--draw-delay": "120ms" } as CSSProperties}
              />
            </svg>
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[12px] font-semibold tracking-[-0.01em] text-rose-100">
            安全校验未通过
          </div>
          <div className="mt-0.5 text-[11px] leading-relaxed text-rose-200/85">
            {message}
          </div>
        </div>
      </div>
    </div>
  );
}

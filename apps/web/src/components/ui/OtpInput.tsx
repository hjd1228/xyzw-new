import {
  useEffect,
  useRef,
  type CSSProperties,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import { cn } from "@/lib/cn";

const OTP_WAVE_DELAYS_MS = [0, 42, 78, 108, 134, 156] as const;

export interface OtpInputProps {
  value: string;
  onChange: (nextValue: string) => void;
  length?: number;
  disabled?: boolean;
  autoFocus?: boolean;
  tone?: "default" | "verifying" | "success" | "error";
  idPrefix?: string;
}

export function OtpInput({
  value,
  onChange,
  length = 6,
  disabled = false,
  autoFocus = false,
  tone = "default",
  idPrefix = "otp",
}: OtpInputProps) {
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length }, (_, idx) => value[idx] ?? "");

  useEffect(() => {
    if (!autoFocus || disabled) return;
    inputsRef.current[0]?.focus();
  }, [autoFocus, disabled]);

  const focusIndex = (idx: number) => {
    const clamped = Math.max(0, Math.min(length - 1, idx));
    inputsRef.current[clamped]?.focus();
    inputsRef.current[clamped]?.select();
  };

  const handleDigitChange = (index: number, raw: string) => {
    const clean = raw.replace(/\D/g, "");
    if (!clean) {
      const next = digits.slice();
      next[index] = "";
      onChange(next.join(""));
      return;
    }

    if (clean.length >= length) {
      const sliced = clean.slice(0, length);
      onChange(sliced);
      focusIndex(length - 1);
      return;
    }

    if (digits[index] && clean.length === 2) {
      const typed = clean[0] === digits[index] ? clean[1]! : clean[0]!;
      const next = digits.slice();
      next[index] = typed;
      onChange(next.join(""));
      focusIndex(index + 1);
      return;
    }

    const next = digits.slice();
    for (
      let offset = 0;
      offset < clean.length && index + offset < length;
      offset++
    ) {
      next[index + offset] = clean[offset] ?? "";
    }
    onChange(next.join(""));
    focusIndex(index + clean.length);
  };

  const handleKeyDown = (
    index: number,
    event: KeyboardEvent<HTMLInputElement>
  ) => {
    if (event.key === "Backspace" && !digits[index] && index > 0) {
      event.preventDefault();
      const next = digits.slice();
      next[index - 1] = "";
      onChange(next.join(""));
      focusIndex(index - 1);
    } else if (event.key === "ArrowLeft" && index > 0) {
      event.preventDefault();
      focusIndex(index - 1);
    } else if (event.key === "ArrowRight" && index < length - 1) {
      event.preventDefault();
      focusIndex(index + 1);
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData("text").replace(/\D/g, "");
    if (!pasted) return;
    event.preventDefault();
    const sliced = pasted.slice(0, length);
    onChange(sliced);
    focusIndex(Math.min(sliced.length, length - 1));
  };

  return (
    <div
      className="grid grid-cols-6 gap-2"
      role="group"
      aria-label="6 位数字动态码"
    >
      {digits.map((digit, index) => (
        <input
          key={`${idPrefix}-${index}`}
          ref={(el) => {
            inputsRef.current[index] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          disabled={disabled}
          value={digit}
          onChange={(e) => handleDigitChange(index, e.target.value)}
          onKeyDown={(e) => handleKeyDown(index, e)}
          onPaste={handlePaste}
          aria-label={`第 ${index + 1} 位验证码`}
          style={
            tone === "verifying"
              ? ({
                  "--otp-delay": `${OTP_WAVE_DELAYS_MS[index] ?? index * 28}ms`,
                } as CSSProperties)
              : undefined
          }
          className={cn(
            "h-12 w-full rounded-[10px] border border-transparent bg-[var(--surface-fill)] text-center font-mono text-[18px] font-semibold text-[var(--ink-primary)] tabular-nums transition-[background-color,border-color,box-shadow,color] duration-150 focus:border-[var(--accent-primary)] focus:bg-[var(--surface-panel)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/20 disabled:opacity-75",
            tone === "default" &&
              digit &&
              "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]",
            tone === "verifying" &&
              "xyzw-mfa-otp-wave border-sky-400/55 bg-sky-500/15 text-sky-200 shadow-[0_0_0_1px_rgba(56,189,248,0.28),0_8px_20px_-8px_rgba(56,189,248,0.45)]",
            tone === "success" &&
              "border-emerald-400/70 bg-emerald-500/18 text-emerald-200 shadow-[0_0_0_2px_rgba(52,211,153,0.22),0_10px_24px_-10px_rgba(16,185,129,0.55)]",
            tone === "error" &&
              "border-rose-400/70 bg-rose-500/15 text-rose-200 shadow-[0_0_0_2px_rgba(248,113,113,0.2),0_8px_20px_-10px_rgba(244,63,94,0.45)]"
          )}
        />
      ))}
    </div>
  );
}

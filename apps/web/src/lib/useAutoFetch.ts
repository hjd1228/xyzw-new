import { useEffect, useRef } from "react";

export function scheduleAutoFetch(
  key: string | null,
  run: () => void | Promise<unknown>
): () => void {
  if (key === null) return () => {};
  const timer = globalThis.setTimeout(() => {
    void run();
  }, 0);
  return () => {
    globalThis.clearTimeout(timer);
  };
}

/**
 * Automatically invokes a read-only fetch when `key` becomes non-null or changes.
 * Schedules on a 0ms timer cancelled in cleanup so React StrictMode double-mounts
 * and rapid tab switches never fire duplicate exclusive game-session requests.
 */
export function useAutoFetch(
  key: string | null,
  run: () => void | Promise<unknown>
): void {
  const runRef = useRef(run);
  runRef.current = run;

  useEffect(() => scheduleAutoFetch(key, () => runRef.current()), [key]);
}

import { create } from "zustand";

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "xyzw.theme.preference";
const THEME_COLORS: Record<ResolvedTheme, string> = {
  light: "#f2f2f7",
  dark: "#000000",
};

function getSystemTheme(): ResolvedTheme {
  if (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  ) {
    return "dark";
  }
  return "light";
}

function resolvePreference(): ThemePreference {
  if (typeof window === "undefined") return "system";
  const saved = window.localStorage.getItem(STORAGE_KEY);
  if (saved === "light" || saved === "dark" || saved === "system") {
    return saved;
  }
  return "system";
}

function applyResolvedTheme(resolved: ResolvedTheme) {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", resolved === "dark");
  document.documentElement.style.colorScheme = resolved;

  let dynamicMeta = document.querySelector<HTMLMetaElement>(
    'meta[name="theme-color"][data-dynamic-theme="true"]'
  );
  if (!dynamicMeta) {
    dynamicMeta = document.createElement("meta");
    dynamicMeta.name = "theme-color";
    dynamicMeta.dataset.dynamicTheme = "true";
    document.head.appendChild(dynamicMeta);
  }
  dynamicMeta.content = THEME_COLORS[resolved];
}

let mediaListenerBound = false;

interface ThemeStore {
  preference: ThemePreference;
  mode: ResolvedTheme;
  setPreference: (preference: ThemePreference) => void;
  setMode: (mode: ResolvedTheme) => void;
  toggleMode: () => void;
  hydrate: () => void;
}

export const useThemeStore = create<ThemeStore>((set, get) => ({
  preference: "system",
  mode: "light",
  setPreference: (preference) => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, preference);
    }
    const mode = preference === "system" ? getSystemTheme() : preference;
    applyResolvedTheme(mode);
    set({ preference, mode });
  },
  setMode: (mode) => {
    get().setPreference(mode);
  },
  toggleMode: () => {
    const next: ResolvedTheme = get().mode === "light" ? "dark" : "light";
    get().setPreference(next);
  },
  hydrate: () => {
    const preference = resolvePreference();
    const mode = preference === "system" ? getSystemTheme() : preference;
    applyResolvedTheme(mode);
    set({ preference, mode });

    if (!mediaListenerBound && typeof window !== "undefined") {
      mediaListenerBound = true;
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      mq.addEventListener("change", (event) => {
        if (get().preference === "system") {
          const nextMode: ResolvedTheme = event.matches ? "dark" : "light";
          applyResolvedTheme(nextMode);
          set({ mode: nextMode });
        }
      });
    }
  },
}));

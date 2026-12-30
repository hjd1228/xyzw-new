import { useSyncExternalStore } from "react";

const desktopQuery = "(min-width: 64rem)";
const desktopMatches = () => window.matchMedia?.(desktopQuery).matches ?? false;
function subscribe(onChange: () => void) {
  const media = window.matchMedia?.(desktopQuery);
  if (!media) return () => {};
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

export function useDesktopRoleLayout() {
  return useSyncExternalStore(subscribe, desktopMatches, () => false);
}

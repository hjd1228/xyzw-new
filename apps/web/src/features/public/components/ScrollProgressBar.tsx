import { useEffect, useState } from "react";

export function ScrollProgressBar() {
  const [nativeSupported, setNativeSupported] = useState(true);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const supported =
      typeof CSS !== "undefined" &&
      typeof CSS.supports === "function" &&
      CSS.supports("animation-timeline", "scroll()");
    setNativeSupported(supported);

    if (supported) return;

    const onScroll = () => {
      const max =
        document.documentElement.scrollHeight - window.innerHeight;
      setProgress(max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div
      aria-hidden="true"
      data-native-scroll={nativeSupported ? "true" : "false"}
      className="xyzw-scroll-laser"
      style={
        nativeSupported
          ? undefined
          : { transform: `scaleX(${progress.toFixed(4)})` }
      }
    />
  );
}

import {
  H5CanvasGestureSchema,
  H5ReplayGestureSchema,
  H5SyncModeSchema,
} from "@xyzw/contracts";
import { isSameWorkbenchOrigin } from "./h5Window";

export function relayCanvasGestures(
  source: Window,
  targets: Window[],
  origin: string,
) {
  const selected = [...new Set(targets)].filter((target) => target !== source);
  const mode = (frame: Window, value: "source" | "target" | "off") => {
    frame.postMessage(
      H5SyncModeSchema.parse({ type: "xyzw-h5-sync-mode", mode: value }),
      origin,
    );
  };
  function relay(event: MessageEvent<unknown>) {
    if (event.source !== source || !isSameWorkbenchOrigin(event, origin))
      return;
    const parsed = H5CanvasGestureSchema.safeParse(event.data);
    if (!parsed.success) return;
    const message = H5ReplayGestureSchema.parse({
      type: "xyzw-h5-replay-gesture",
      gesture: parsed.data.gesture,
    });
    for (const target of selected) target.postMessage(message, origin);
  }
  window.addEventListener("message", relay);
  for (const target of selected) mode(target, "target");
  mode(source, "source");
  return () => {
    window.removeEventListener("message", relay);
    mode(source, "off");
    for (const target of selected) mode(target, "off");
  };
}

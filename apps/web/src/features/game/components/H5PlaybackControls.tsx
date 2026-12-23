import { useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/Button";

interface GameRuntime {
  game?: { setFrameRate: (fps: number) => void; getFrameRate?: () => number };
  audioEngine?: {
    getMusicVolume: () => number;
    getEffectsVolume: () => number;
    setMusicVolume: (volume: number) => void;
    setEffectsVolume: (volume: number) => void;
  };
}

function runtime(frame?: HTMLIFrameElement) {
  try {
    const content = frame?.contentWindow as (Window & { cc?: GameRuntime }) | null;
    if (content?.location.origin === window.location.origin) return content.cc;
  } catch {
    return undefined;
  }
}

export function H5PlaybackControls({ frame, onError }: {
  frame?: HTMLIFrameElement;
  onError: (message: string) => void;
}) {
  const [fps, setFps] = useState(() => runtime(frame)?.game?.getFrameRate?.());
  const [muted, setMuted] = useState(() => {
    const audio = runtime(frame)?.audioEngine;
    return audio?.getMusicVolume?.() === 0 && audio.getEffectsVolume?.() === 0;
  });
  const [volumes, setVolumes] = useState({ music: 1, effects: 1 });
  function toggleAudio() {
    const audio = runtime(frame)?.audioEngine;
    try {
      if (!audio) throw new Error();
      if (!muted) setVolumes({ music: audio.getMusicVolume(), effects: audio.getEffectsVolume() });
      audio.setMusicVolume(muted ? volumes.music : 0);
      audio.setEffectsVolume(muted ? volumes.effects : 0);
      setMuted(!muted);
    } catch { onError("当前游戏画面暂时无法调整声音。"); }
  }
  return <div className="flex items-center gap-1">
    <select aria-label="游戏帧率" value={fps ?? ""} className="h-7 rounded-lg bg-[var(--surface-fill)] px-1 text-xs"
      onChange={event => {
        const next = Number(event.target.value);
        const game = runtime(frame)?.game;
        try {
          if (!game || ![30, 60, 120].includes(next)) throw new Error();
          game.setFrameRate(next);
          setFps(game.getFrameRate?.() ?? next);
        } catch { onError("当前游戏画面暂时无法切换帧率。"); }
      }}>
      <option value="" disabled>帧率</option>
      {[30, 60, 120].map(n => <option key={n} value={n}>{n} FPS</option>)}
    </select>
    <Button size="sm" variant="ghost" aria-label={muted ? "开启声音" : "静音"} aria-pressed={muted} onClick={toggleAudio}>
      {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
    </Button>
  </div>;
}

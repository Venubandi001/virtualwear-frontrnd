import { useEffect, useState } from "react";

export type HudState = {
  model: string;
  loaded: boolean;
  scale: number;
  angle: number;
  fps: number;
  tracking: boolean;
};

export function createHudState(): HudState {
  return { model: "", loaded: false, scale: 0, angle: 0, fps: 0, tracking: false };
}

type DebugHudProps = {
  enabled: boolean;
  hudRef: React.RefObject<HudState>;
};

/**
 * Read-only HUD: polls the hud ref (written by the overlay render loop) and
 * re-renders at 150ms when values actually change.
 */
export function DebugHud({ enabled, hudRef }: DebugHudProps) {
  const [hud, setHud] = useState<HudState | null>(null);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const timer = window.setInterval(() => {
      setHud((current) => {
        const next = hudRef.current;
        if (
          current &&
          current.model === next.model &&
          current.loaded === next.loaded &&
          current.scale === next.scale &&
          current.angle === next.angle &&
          current.fps === next.fps &&
          current.tracking === next.tracking
        ) {
          return current;
        }
        return next;
      });
    }, 150);
    return () => {
      window.clearInterval(timer);
    };
  }, [enabled, hudRef]);

  if (!enabled || !hud) {
    return null;
  }
  return (
    <div className="absolute left-4 top-16 z-20 rounded-xl border border-cyan-300/20 bg-slate-950/70 px-3 py-2 font-mono text-[0.65rem] leading-5 text-cyan-200 backdrop-blur">
      <p>
        model <span className="text-slate-100">{hud.model || "—"}</span>
        {hud.loaded ? "" : " (loading)"}
      </p>
      <p>
        scale <span className="text-slate-100">{hud.scale.toFixed(1)} px</span>
      </p>
      <p>
        angle <span className="text-slate-100">{hud.angle.toFixed(1)}°</span>
      </p>
      <p>
        fps <span className="text-slate-100">{hud.fps}</span> ·{" "}
        {hud.tracking ? (
          <span className="text-emerald-300">tracking</span>
        ) : (
          <span className="text-amber-300">frozen</span>
        )}
      </p>
    </div>
  );
}

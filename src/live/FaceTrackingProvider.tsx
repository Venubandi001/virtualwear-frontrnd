import {
  createContext,
  memo,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { EngineStatus } from "../engine/TryOnEngine";
import { useCamera } from "./CameraProvider";

/**
 * Tracking state is split into two contexts:
 *  - status/error change rarely (only on camera lifecycle).
 *  - fps updates every 500ms while tracking. Putting it in its own context
 *    keeps the big consumers (preview canvas, overlays) off the hot path —
 *    only the tiny FPS badge subscribes to it.
 *
 * The engine (MediaPipe FaceLandmarker + WASM loader, ~250 kB) is imported
 * dynamically exactly when the camera becomes ready, so the landing page
 * never parses or executes AI code. The import resolves from the browser
 * cache on every later use — MediaPipe is still initialized exactly once.
 */

type FaceTrackingContextValue = {
  status: EngineStatus;
  error: string | null;
};

const FaceTrackingContext = createContext<FaceTrackingContextValue | null>(null);
const FpsContext = createContext<number>(0);

function FaceTrackingProviderInner({ children }: { children: ReactNode }) {
  const { videoRef, started, status: cameraStatus } = useCamera();
  const [trackingStatus, setTrackingStatus] = useState<EngineStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [fps, setFps] = useState(0);
  const fpsTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (cameraStatus !== "ready") {
      setTrackingStatus("idle");
      return;
    }

    let cancelled = false;

    setTrackingStatus("loading");
    let engine: typeof import("../engine/TryOnEngine") | null = null;
    void import("../engine/TryOnEngine")
      .then((mod) => {
        if (cancelled) {
          return;
        }
        engine = mod;
        return mod.tryOnEngine.ensureInitialized();
      })
      .then(() => {
        if (cancelled || !engine) {
          return;
        }
        const video = videoRef.current;
        if (video) {
          engine.tryOnEngine.startTracking(video);
        }
        setTrackingStatus("ready");
      })
      .catch((caught) => {
        if (cancelled) {
          return;
        }
        console.error("[9] FaceLandmarker initialization failed:", caught);
        setTrackingStatus("error");
        setError(
          caught instanceof Error
            ? caught.message
            : "Could not initialize the face tracking engine.",
        );
      });

    // The tracking loop is owned by the engine singleton and only stopped by
    // TryOnEngine.dispose() when the Live Workspace is truly left. This
    // effect never calls stopTracking(): doing so on every camera status
    // change (starting -> ready -> idle) would kill and restart the rAF loop
    // repeatedly and could leave the preview dead. startTracking() is
    // idempotent (guarded by trackingActive), so re-running this effect
    // during a StrictMode remount or a camera status transition is harmless.
    return () => {
      cancelled = true;
    };
  }, [cameraStatus, videoRef]);

  useEffect(() => {
    if (trackingStatus !== "ready") {
      setFps(0);
      return;
    }

    fpsTimerRef.current = window.setInterval(() => {
      void import("../engine/TryOnEngine")
        .then(({ tryOnEngine }) => tryOnEngine.getFps())
        .then((nextFps) => {
          setFps((current) => (current === nextFps ? current : nextFps));
        })
        .catch(() => {
          // Engine unavailable — keep the last fps value.
        });
    }, 500);

    return () => {
      if (fpsTimerRef.current !== null) {
        window.clearInterval(fpsTimerRef.current);
        fpsTimerRef.current = null;
      }
    };
  }, [trackingStatus]);

  useEffect(() => {
    if (!started) {
      setTrackingStatus("idle");
    }
  }, [started]);

  const value = useMemo<FaceTrackingContextValue>(
    () => ({ status: trackingStatus, error }),
    [trackingStatus, error],
  );

  return (
    <FaceTrackingContext.Provider value={value}>
      <FpsContext.Provider value={fps}>{children}</FpsContext.Provider>
    </FaceTrackingContext.Provider>
  );
}

export const FaceTrackingProvider = memo(FaceTrackingProviderInner);

export function useFaceTracking(): FaceTrackingContextValue {
  const value = useContext(FaceTrackingContext);
  if (!value) {
    throw new Error("useFaceTracking must be used inside FaceTrackingProvider");
  }
  return value;
}

/** FPS only — subscribed exclusively by the tiny FPS badge. */
export function useFaceTrackingFps(): number {
  return useContext(FpsContext);
}

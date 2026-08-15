import {
  createContext,
  memo,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { useTryOnEngineStore } from "../store/tryOnEngineStore";

type CameraContextValue = {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  started: boolean;
  status: "idle" | "starting" | "ready" | "error";
  error: string | null;
  retry: () => void;
};

const CameraContext = createContext<CameraContextValue | null>(null);

function CameraProviderInner({ children }: { children: ReactNode }) {
  const videoRef = useRef<HTMLVideoElement>(null);

  const started = useTryOnEngineStore((state) => state.camera.started);
  const status = useTryOnEngineStore((state) => state.camera.status);
  const error = useTryOnEngineStore((state) => state.camera.error);
  const attempt = useTryOnEngineStore((state) => state.camera.attempt);
  const setCameraStatus = useTryOnEngineStore((state) => state.setCameraStatus);
  const retryCamera = useTryOnEngineStore((state) => state.retryCamera);

  useEffect(() => {
    if (!started) {
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    const video = videoRef.current;

    async function startCamera() {
      setCameraStatus("starting");

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "user",
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        if (video) {
          video.srcObject = stream;

          try {
            await video.play();
          } catch (playError) {
            console.warn("[8] video.play() rejected:", playError);
            await video.play();
          }

          // Wait for metadata so videoWidth/videoHeight are known before the
          // engine starts (drawImage is never called on a 0x0 video).
          if (video.readyState < 1) {
            await new Promise<void>((resolve, reject) => {
              const onMetadata = () => {
                video.removeEventListener("loadedmetadata", onMetadata);
                resolve();
              };
              video.addEventListener("loadedmetadata", onMetadata);
              window.setTimeout(() => {
                video.removeEventListener("loadedmetadata", onMetadata);
                reject(new Error("loadedmetadata did not fire within 3 seconds"));
              }, 3000);
            });
          }
        }
        setCameraStatus("ready");
        if (useTryOnEngineStore.getState().debugMode) {
          console.info(
            "[camera] ready — video " +
              (video ? video.videoWidth + "x" + video.videoHeight : "?") +
              ", engine can start tracking",
          );
        }
      } catch (caught) {
        if (cancelled) {
          return;
        }
        console.error("[camera] startup failed:", caught);
        setCameraStatus(
          "error",
          caught instanceof DOMException && caught.name === "NotAllowedError"
            ? "Camera permission denied. Allow camera access and try again."
            : "Could not start the camera. Make sure it is available and not in use.",
        );
      }
    }

    void startCamera();

    return () => {
      cancelled = true;
      // Release the camera: stop every track and detach the element so no
      // session stays alive after stopping or switching input modes.
      stream?.getTracks().forEach((track) => track.stop());
      if (video) {
        video.srcObject = null;
      }
    };
  }, [started, attempt, setCameraStatus]);

  const value = useMemo<CameraContextValue>(
    () => ({ videoRef, started, status, error, retry: retryCamera }),
    [videoRef, started, status, error, retryCamera],
  );

  return (
    <CameraContext.Provider value={value}>
      <video
        ref={videoRef}
        playsInline
        muted
        className="pointer-events-none absolute h-px w-px opacity-0"
        aria-hidden="true"
      />
      {children}
    </CameraContext.Provider>
  );
}

export const CameraProvider = memo(CameraProviderInner);

export function useCamera(): CameraContextValue {
  const value = useContext(CameraContext);
  if (!value) {
    throw new Error("useCamera must be used inside CameraProvider");
  }
  return value;
}

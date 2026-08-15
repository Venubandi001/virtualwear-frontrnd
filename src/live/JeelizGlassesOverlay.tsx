import { useEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import type { GlassesCatalogEntry } from "../data/glassesCatalog";
import { useTryOnEngineStore } from "../store/tryOnEngineStore";

const START_TIMEOUT_MS = 8000;

function debugLog(message: string): void {
  if (useTryOnEngineStore.getState().debugMode) {
    console.info("[jeeliz] " + message);
  }
}

/**
 * Resolves once the AR container reports a non-zero layout size. Transient
 * 0x0 sizes (mount before layout, hidden tab, mid-transition) are ignored —
 * the Jeeliz engine would otherwise create zero-sized GL textures and
 * framebuffers ("Attachment has zero size" / GL_INVALID_FRAMEBUFFER_OPERATION)
 * and then fail every render with NOT_READY.
 */
function waitForValidSize(element: HTMLElement, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const deadline = performance.now() + timeoutMs;
    let raf = 0;
    const observer = new ResizeObserver(() => {
      if (element.offsetWidth > 0 && element.offsetHeight > 0) {
        observer.disconnect();
        cancelAnimationFrame(raf);
        resolve();
      }
    });
    observer.observe(element);
    const poll = () => {
      if (element.offsetWidth > 0 && element.offsetHeight > 0) {
        observer.disconnect();
        resolve();
        return;
      }
      if (performance.now() > deadline) {
        observer.disconnect();
        reject(new Error("AR viewport stayed at zero size."));
        return;
      }
      raf = requestAnimationFrame(poll);
    };
    poll();
  });
}

type JeelizVTOWidget = {
  start: (opts: {
    sku: string;
    isShadow?: boolean;
    searchImageMask?: string;
    searchImageColor?: number;
    callbackReady?: () => void;
    onError?: (label: string) => void;
  }) => void;
  load: (sku: string) => void;
  pause: () => void;
  destroy: () => void;
};

declare global {
  interface Window {
    JEELIZVTOWIDGET?: JeelizVTOWidget;
  }
}

const SCRIPT_SRC = "/vto-engine/vto-engine.js";
const CSS_HREF = "/vto-engine/vto-engine.css";

let loadPromise: Promise<void> | null = null;

function loadEngine(): Promise<void> {
  if (loadPromise) {
    return loadPromise;
  }
  loadPromise = new Promise((resolve, reject) => {
    if (window.JEELIZVTOWIDGET) {
      resolve();
      return;
    }
    if (!document.head.querySelector(`link[href="${CSS_HREF}"]`)) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = CSS_HREF;
      document.head.appendChild(link);
    }
    const existing = document.head.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_SRC}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("Failed to load vto-engine.js")));
      return;
    }
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Failed to load vto-engine.js"));
    document.head.appendChild(script);
  });
  return loadPromise;
}

const ERROR_MESSAGES: Record<string, string> = {
  WEBCAM_UNAVAILABLE: "Camera permission was denied or no camera is available.",
  INVALID_SKU: "That frame is not available for AR try-on.",
  PLACEHOLDER_NULL_WIDTH: "The AR viewport has zero width.",
  PLACEHOLDER_NULL_HEIGHT: "The AR viewport has zero height.",
  FATAL: "The face tracker hit a fatal error and could not start.",
};

type JeelizGlassesOverlayProps = {
  model: GlassesCatalogEntry;
  sourceType: "camera" | "upload";
  onStatusChange?: (status: "loading" | "ready" | "error") => void;
};

export function JeelizGlassesOverlay({ model, sourceType, onStatusChange }: JeelizGlassesOverlayProps) {
  const startedRef = useRef(false);
  const modelRef = useRef(model);
  modelRef.current = model;
  const widgetContainerRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    onStatusChange?.(status);
  }, [status, onStatusChange]);

  // Mount/deactivate lifecycle only — starts the engine once per camera
  // session and pauses it only when truly leaving (sourceType changes away
  // from "camera", or the component unmounts). Deliberately does NOT depend
  // on model.sku: re-running this on every frame selection would pause and
  // then have to resume the whole AR session on every click, which is what
  // was freezing the camera when switching glasses.
  useEffect(() => {
    if (sourceType !== "camera") {
      return;
    }
    let cancelled = false;

    setStatus("loading");
    setErrorMessage(null);

    // Jeeliz can fail to call either callback (e.g. a stalled getUserMedia
    // prompt, or the shared camera stream still holding the device) —
    // without a hard timeout that leaves the loading overlay stuck forever
    // with no visible error.
    const timeoutId = window.setTimeout(() => {
      if (!cancelled) {
        cancelled = true;
        setStatus("error");
        setErrorMessage(
          "Glasses AR took too long to start. Close any other app using your camera, then try again.",
        );
      }
    }, START_TIMEOUT_MS);

    loadEngine()
      .then(async () => {
        if (cancelled) {
          return;
        }
        const widget = window.JEELIZVTOWIDGET;
        if (!widget) {
          window.clearTimeout(timeoutId);
          setStatus("error");
          setErrorMessage("AR engine failed to initialize.");
          return;
        }
        if (startedRef.current) {
          // Already running from a previous mount of this component (e.g.
          // StrictMode double-invoke) — nothing to (re)start.
          window.clearTimeout(timeoutId);
          setStatus("ready");
          return;
        }
        // INIT ORDER: the AR engine must never create its WebGL textures or
        // framebuffers while the container is 0x0. Wait until the viewport
        // has a real size before start() — the engine's own start() would
        // otherwise reject with PLACEHOLDER_NULL_WIDTH/HEIGHT or, worse,
        // resize to 0 on a transient layout frame.
        const container = widgetContainerRef.current;
        if (!container) {
          window.clearTimeout(timeoutId);
          setStatus("error");
          setErrorMessage("AR viewport container is missing.");
          return;
        }
        const canvas = document.getElementById("JeelizVTOWidgetCanvas") as HTMLCanvasElement | null;
        debugLog(
          "size before start: container=" +
            container.offsetWidth +
            "x" +
            container.offsetHeight +
            (canvas ? " canvas=" + canvas.width + "x" + canvas.height : ""),
        );
        try {
          await waitForValidSize(container, START_TIMEOUT_MS);
        } catch {
          if (!cancelled) {
            window.clearTimeout(timeoutId);
            setStatus("error");
            setErrorMessage("The AR viewport has no size. Make the try-on stage visible, then retry.");
          }
          return;
        }
        if (cancelled) {
          return;
        }
        debugLog(
          "size before start: container=" +
            container.offsetWidth +
            "x" +
            container.offsetHeight +
            " (valid) — starting engine",
        );
        widget.start({
          sku: modelRef.current.sku,
          isShadow: true,
          searchImageMask: "https://appstatic.jeeliz.com/jeewidget/images/target512.jpg",
          searchImageColor: 0xeeeeee,
          callbackReady: () => {
            window.clearTimeout(timeoutId);
            startedRef.current = true;
            debugLog("engine ready — AR render loop started");
            setStatus("ready");
          },
          onError: (label) => {
            window.clearTimeout(timeoutId);
            startedRef.current = false;
            debugLog("engine error: " + label);
            setStatus("error");
            setErrorMessage(ERROR_MESSAGES[label] ?? `Engine error: ${label}`);
          },
        });
      })
      .catch((error: Error) => {
        window.clearTimeout(timeoutId);
        if (!cancelled) {
          setStatus("error");
          setErrorMessage(error.message);
        }
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      startedRef.current = false;
      try {
        window.JEELIZVTOWIDGET?.pause();
      } catch {
        // pause() can throw if the widget was never started — safe to ignore.
      }
    };
  }, [sourceType]);

  // Live model swap — fires on every frame selection, but only ever calls
  // load(), never pause()/start(). This is what keeps switching glasses
  // instant instead of tearing down and resuming the whole AR session.
  useEffect(() => {
    if (sourceType !== "camera" || !startedRef.current) {
      return;
    }
    window.JEELIZVTOWIDGET?.load(model.sku);
  }, [sourceType, model.sku]);

  useEffect(() => {
    return () => {
      try {
        window.JEELIZVTOWIDGET?.destroy();
      } catch {
        // destroy() can throw if the widget was never started — safe to ignore.
      }
      startedRef.current = false;
      loadPromise = null;
    };
  }, []);

  // Uploaded photos render glasses through TryOnEngine's own 2D renderer
  // (see GlassesRenderer.ts) instead of this live-only Jeeliz AR layer —
  // nothing for this component to show here.
  if (sourceType !== "camera") {
    return null;
  }

  return (
    <div className="pointer-events-none absolute inset-0 z-[5]">
      {/*
        vto-engine.css ships #JeelizVTOWidget { max-width: calc(100vh - 70px);
        margin: auto; position: relative } and #JeelizVTOWidgetCanvas rules
        meant for its own standalone page. Those ID selectors outrank our
        Tailwind classes, clamping/re-centering this layer so it no longer
        covers the full container — a sliver of the raw camera feed behind
        it peeks out, misaligned with the AR render. Inline styles beat any
        external stylesheet selector, so pin the box explicitly here.
      */}
      <div
        ref={widgetContainerRef}
        id="JeelizVTOWidget"
        className="absolute inset-0 h-full w-full"
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", maxWidth: "none", margin: 0 }}
      >
        <canvas
          id="JeelizVTOWidgetCanvas"
          className="h-full w-full"
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", maxWidth: "none", margin: 0 }}
        />
        <div
          id="JeelizVTOWidgetLoading"
          className={`flex flex-col items-center justify-center gap-4 text-xs tracking-wide text-white/80 transition-opacity duration-300 ${
            status === "ready" ? "pointer-events-none opacity-0" : "opacity-100"
          }`}
          style={{
            position: "absolute",
            inset: 0,
            top: 0,
            left: 0,
            width: "100%",
            height: "100%",
            backgroundColor: "#000",
          }}
        >
          {status === "error" ? (
            errorMessage
          ) : (
            <>
              <LoaderCircle className="h-8 w-8 animate-spin text-white/70" />
              <span>Loading face tracker…</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

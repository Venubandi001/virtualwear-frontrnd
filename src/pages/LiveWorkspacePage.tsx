import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  Camera,
  CircleCheck,
  Columns2,
  Diamond,
  Gauge,
  Gem,
  Glasses,
  LoaderCircle,
  Palette,
  ScanSearch,
  SlidersHorizontal,
  Sparkles,
  Wand2,
  Watch,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useCamera } from "../live/CameraProvider";
import { useFaceTracking, useFaceTrackingFps } from "../live/FaceTrackingProvider";
import { JeelizGlassesOverlay } from "../live/JeelizGlassesOverlay";
import { useGlassesThumbnail } from "../live/GlassesThumbnails";
import { tryOnEngine } from "../engine/TryOnEngine";
import { photoGlassesRenderer } from "../engine/PhotoGlassesRenderer";
import { LIPSTICK_FINISHES, LIPSTICK_SHADE_CATEGORIES } from "../data/lipstickShades";
import { GLASSES_CATALOG, type GlassesCatalogEntry } from "../data/glassesCatalog";
import { PHOTO_GLASSES, findPhotoGlass, type PhotoGlass } from "../data/photoGlassesCatalog";
import { computeVideoTransform, type TrackingSnapshot } from "../live/types";
import { sortGlassesByFaceMatch } from "../data/glassesStyle";
import { sortLipstickByFaceMatch } from "../data/lipstickStyle";
import { recommendationEngine, type Recommendation } from "../services/recommendationEngine";
import { earringsCatalog, type EarringsCatalogEntry } from "../data/earringsCatalog";
import { useTryOnEngineStore } from "../store/tryOnEngineStore";
import { CATEGORY_META, TRY_ON_CATEGORIES, type TryOnCategory } from "../store/tryOnStore";
import { TryOnProvider, useTryOn } from "../tryon/TryOnContext";
import { uiConfig } from "../config/ui";
import { MeshBackground } from "../components/landing/effects";
import { SectionHeader } from "../components/ui";
import StudioIntake from "../live/StudioIntake";

/** Monotonic session counter for the Live Workspace mount effect (StrictMode-safe teardown). */
let liveWorkspaceSession = 0;

/** Maps Recommendation Engine products onto the closest catalog shade. */
const RECOMMENDATION_PRODUCT_SHADE: Record<string, string> = {
  Coral: "Coral",
  Nude: "Nude Beige",
  "Cherry Red": "Cherry",
  Peach: "Peach",
  Berry: "Plum Wine",
  Wine: "Wine",
  "Soft Pink": "Baby Pink",
  Mauve: "Mauve",
  Rosewood: "Mocha Nude",
  "Velvet Rose": "Rose Pink",
};

const SHADE_BY_NAME = new Map<string, { name: string; hex: string }>();
for (const category of LIPSTICK_SHADE_CATEGORIES) {
  for (const shadeOption of category.shades) {
    SHADE_BY_NAME.set(shadeOption.name, shadeOption);
  }
}

function shadeForProduct(
  product: string,
  fallbackHex: string,
): { name: string; hex: string } {
  const catalogName = RECOMMENDATION_PRODUCT_SHADE[product];
  return (
    (catalogName ? SHADE_BY_NAME.get(catalogName) : undefined) ?? {
      name: product,
      hex: fallbackHex,
    }
  );
}

function FpsText() {
  const fps = useFaceTrackingFps();
  return <span>{fps} FPS</span>;
}

/** Fills its parent ΓÇö the entire viewport stage behind all floating UI. */
const WorkspacePreview = memo(function WorkspacePreview({
  uploadImageRef,
  glassesModel,
  photoGlass,
}: {
  uploadImageRef: React.RefObject<HTMLImageElement | null>;
  glassesModel: GlassesCatalogEntry | null;
  photoGlass: PhotoGlass | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { status: cameraStatus, error: cameraError, retry } = useCamera();
  const { status: trackingStatus, error: trackingError } = useFaceTracking();

  const { sourceType, currentCategory, sourceImage, setProcessedImage, currentShade } = useTryOn();
  const faceLandmarks = useTryOnEngineStore((state) => state.faceLandmarks);
  const headRotation = useTryOnEngineStore((state) => state.faceAnalysis?.headRotation ?? null);

  const [jeelizStatus, setJeelizStatus] = useState<"loading" | "ready" | "error">("loading");
  const [isPerfectFit, setIsPerfectFit] = useState(false);
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(null);
  const [compareSlots, setCompareSlots] = useState<({ url: string; glassesName: string } | null)[]>([
    null,
    null,
  ]);
  const fitSinceRef = useRef<number | null>(null);

  const isCamera = sourceType === "camera";
  const isGlasses = currentCategory === "glasses";
  const isLipstick = currentCategory === "lipstick";
  // Glasses render through the separate Jeeliz AR layer, so "perfect fit"
  // there also waits on that engine being ready. Lipstick renders straight
  // off tryOnEngine's own canvas, so alignment alone is enough.
  const canDetectFit = isGlasses ? jeelizStatus === "ready" : isLipstick;

  useEffect(() => {
    if (!isCamera || !canDetectFit) {
      fitSinceRef.current = null;
      setIsPerfectFit(false);
      return;
    }

    let intervalId = 0;

    const check = () => {
      const snapshot = tryOnEngine.getSnapshot();
      const rotation = snapshot.headRotation;
      const isAligned =
        snapshot.faceDetected &&
        rotation !== null &&
        Math.abs(rotation.yaw) < 10 &&
        Math.abs(rotation.pitch) < 10;

      if (!isAligned) {
        fitSinceRef.current = null;
        setIsPerfectFit(false);
        return;
      }
      const now = performance.now();
      if (fitSinceRef.current === null) {
        fitSinceRef.current = now;
      }
      setIsPerfectFit(now - fitSinceRef.current >= 700);
    };

    intervalId = window.setInterval(check, 150);
    return () => window.clearInterval(intervalId);
  }, [isCamera, canDetectFit]);

  const captureFrame = useCallback((): string | null => {
    const baseCanvas = canvasRef.current;
    const jeelizCanvas = document.getElementById("JeelizVTOWidgetCanvas") as HTMLCanvasElement | null;
    // Jeeliz's own canvas is an opaque z-[5] layer that fully covers the
    // base video canvas on screen ΓÇö it IS the live picture the user sees
    // (camera passthrough + glasses, its own mirroring). Compositing the
    // base canvas underneath it stacked two independently-updating frames
    // of the same feed and produced a ghosted double exposure with
    // mismatched mirroring. Capture only whichever layer is actually
    // visible, so the photo matches exactly what was on screen.
    const sourceCanvas = jeelizCanvas ?? baseCanvas;
    if (!sourceCanvas) {
      return null;
    }
    const rect = sourceCanvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const composite = document.createElement("canvas");
    composite.width = Math.round(rect.width * dpr);
    composite.height = Math.round(rect.height * dpr);
    const ctx = composite.getContext("2d");
    if (!ctx) {
      return null;
    }
    ctx.drawImage(sourceCanvas, 0, 0, composite.width, composite.height);
    return composite.toDataURL("image/jpeg", 0.95);
  }, []);

  const handleCaptureSnapshot = useCallback(() => {
    const url = captureFrame();
    if (url) {
      setSnapshotUrl(url);
    }
  }, [captureFrame]);

  // Compare fills whichever slot is still empty first, so "Snapshot the
  // current pair, then switch frames and snapshot again" naturally fills
  // slot 0 then slot 1 without the user having to track which side is next.
  const handleCaptureCompare = useCallback(() => {
    const url = captureFrame();
    if (!url) {
      return;
    }
    const label = isLipstick ? currentShade?.name ?? "Untitled shade" : glassesModel?.name ?? "Untitled frame";
    setCompareSlots((current) => {
      const emptyIndex = current.findIndex((slot) => slot === null);
      const targetIndex = emptyIndex === -1 ? 1 : emptyIndex;
      const next = [...current];
      next[targetIndex] = { url, glassesName: label };
      return next;
    });
  }, [captureFrame, glassesModel, isLipstick, currentShade]);

  const handleClearCompareSlot = useCallback((index: number) => {
    setCompareSlots((current) => {
      const next = [...current];
      next[index] = null;
      return next;
    });
  }, []);

  const handleClearCompare = useCallback(() => {
    setCompareSlots([null, null]);
  }, []);

  const [uploadImageError, setUploadImageError] = useState<string | null>(null);
  const [uploadImageLoaded, setUploadImageLoaded] = useState(false);

  useEffect(() => {
    if (!sourceImage) {
      return;
    }
    setUploadImageError(null);
    setUploadImageLoaded(false);
    const image = new Image();
    image.onload = () => setUploadImageLoaded(true);
    image.onerror = () => {
      setUploadImageError("Could not load that photo. Try a different image.");
    };
    image.src = sourceImage;
    uploadImageRef.current = image;
  }, [sourceImage, uploadImageRef]);

  useEffect(() => {
    if (sourceType !== "camera") {
      return;
    }
    tryOnEngine.attachCanvas(canvasRef.current);
    return () => tryOnEngine.attachCanvas(null);
  }, [sourceType]);

  useEffect(() => {
    tryOnEngine.setStaticTracking(faceLandmarks, headRotation);
  }, [faceLandmarks, headRotation]);

  // Static tracking for the photo-glasses overlay: derived from the one-shot
  // MediaPipe analysis already computed for the uploaded image (iris centers
  // at indices 468/473, nose bridge at 168). The photo renderer is fully
  // independent of the live pipeline ΓÇö it only reads these points.
  const staticTrackingRef = useRef<TrackingSnapshot | null>(null);

  useEffect(() => {
    if (!faceLandmarks || !faceLandmarks[468] || !faceLandmarks[473]) {
      staticTrackingRef.current = null;
      return;
    }
    staticTrackingRef.current = {
      faceDetected: true,
      landmarks: faceLandmarks,
      rawLandmarks: null,
      headRotation,
      blendshapes: null,
      lipOuter: null,
      lipInner: null,
      mouthOpen: 0,
      leftEye: faceLandmarks[468],
      rightEye: faceLandmarks[473],
      noseBridge: faceLandmarks[168] ?? null,
      boundingBox: null,
      timestamp: performance.now(),
    };
  }, [faceLandmarks, headRotation]);

  // Keep the tight rAF loop free of React deps that would restart it: read
  // the latest category/selection through these mutable refs instead.
  const photoGlassesRef = useRef(currentCategory);
  const selectedPhotoGlassRef = useRef<PhotoGlass | null>(photoGlass);
  photoGlassesRef.current = currentCategory;
  selectedPhotoGlassRef.current = photoGlass;

  useEffect(() => {
    if (sourceType !== "upload") {
      return;
    }
    let animationFrame = 0;
    let lastProcessedAt = 0;

    const loop = () => {
      animationFrame = requestAnimationFrame(loop);
      const canvas = canvasRef.current;
      const image = uploadImageRef.current;
      if (!canvas || !image || image.width === 0) {
        return;
      }
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        return;
      }
      const width = Math.round(rect.width);
      const height = Math.round(rect.height);
      if (canvas.width !== width) {
        canvas.width = width;
      }
      if (canvas.height !== height) {
        canvas.height = height;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        return;
      }
      tryOnEngine.renderFrame(ctx, width, height, { kind: "upload", image });

      if (photoGlassesRef.current === "glasses" && selectedPhotoGlassRef.current) {
        const photoGlassEntry = selectedPhotoGlassRef.current;
        photoGlassesRenderer.setConfig({
          glasses: {
            id: photoGlassEntry.id,
            name: photoGlassEntry.name,
            style: photoGlassEntry.id,
            frameColor: "",
            tint: 0,
          },
        });
        const tracking = staticTrackingRef.current;
        if (tracking?.faceDetected) {
          const transform = computeVideoTransform(
            image.width,
            image.height,
            width,
            height,
            false,
            "contain",
          );
          photoGlassesRenderer.draw(ctx, { width, height, transform, tracking, image });
        }
      }

      const now = performance.now();
      if (now - lastProcessedAt > 300) {
        lastProcessedAt = now;
        setProcessedImage(canvas.toDataURL("image/jpeg", 0.85));
      }
    };

    animationFrame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animationFrame);
  }, [sourceType, uploadImageRef, setProcessedImage]);

  const isReady = isCamera ? cameraStatus === "ready" && trackingStatus === "ready" : uploadImageLoaded;

  return (
    <div className="absolute inset-0">
      <canvas ref={canvasRef} className="h-full w-full" />

      {currentCategory === "glasses" && glassesModel && (
        <JeelizGlassesOverlay
          model={glassesModel}
          sourceType={sourceType ?? "camera"}
          onStatusChange={setJeelizStatus}
        />
      )}

      {isCamera && cameraStatus === "starting" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-midnight/85 backdrop-blur">
          <LoaderCircle className="h-8 w-8 animate-spin text-gold" />
          <p className="text-sm font-extralight tracking-wide text-white/60">Resuming cameraΓÇª</p>
        </div>
      )}

      {isCamera && cameraStatus === "error" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-midnight/85 backdrop-blur">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-red-400/20 bg-red-500/10 text-red-300">
            <Camera className="h-6 w-6" />
          </div>
          <p className="max-w-sm px-6 text-center text-sm text-red-200">{cameraError}</p>
          <button
            type="button"
            onClick={retry}
            className="glass inline-flex h-11 items-center rounded-full px-6 text-sm font-medium text-white transition hover:bg-white/10"
          >
            Retry camera
          </button>
        </div>
      )}

      {isCamera && cameraStatus === "ready" && trackingStatus === "loading" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-midnight/85 backdrop-blur">
          <LoaderCircle className="h-8 w-8 animate-spin text-gold" />
          <p className="text-sm font-extralight tracking-wide text-white/60">Starting face trackerΓÇª</p>
        </div>
      )}

      {isCamera && cameraStatus === "ready" && trackingStatus === "error" && (
        <div className="absolute inset-x-1/2 top-6 z-30 w-max max-w-[90%] -translate-x-1/2 rounded-xl border border-amber-400/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-200 backdrop-blur">
          {trackingError}
        </div>
      )}

      {!isCamera && sourceImage && !uploadImageLoaded && !uploadImageError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-midnight/85 backdrop-blur">
          <LoaderCircle className="h-8 w-8 animate-spin text-gold" />
          <p className="text-sm font-extralight tracking-wide text-white/60">Loading photoΓÇª</p>
        </div>
      )}

      {!isCamera && uploadImageError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-midnight/85 backdrop-blur">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-red-400/20 bg-red-500/10 text-red-300">
            <Camera className="h-6 w-6" />
          </div>
          <p className="max-w-sm px-6 text-center text-sm text-red-200">{uploadImageError}</p>
        </div>
      )}

      {isReady && (
        <>
          <div className="absolute left-4 top-12 z-20 sm:left-6 sm:top-14">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/45 px-3.5 py-1.5 text-xs font-medium tracking-wide text-white/90 backdrop-blur">
              <span className={`h-1.5 w-1.5 rounded-full ${isCamera ? "animate-pulse bg-gold" : "bg-white/40"}`} />
              {isCamera ? "Face Locked" : "Static AI analysis"}
            </span>
          </div>

          {uiConfig.debug && (
            <div className="absolute right-4 top-28 z-20 hidden lg:block">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/45 px-3.5 py-1.5 text-xs font-medium text-white/70 backdrop-blur">
                <Gauge className="h-3.5 w-3.5" />
                {isCamera ? <FpsText /> : "once"}
              </span>
            </div>
          )}
        </>
      )}

      {isPerfectFit && (
        <div className="absolute bottom-6 left-1/2 z-30 flex -translate-x-1/2 items-center gap-3">
          <button
            type="button"
            onClick={handleCaptureSnapshot}
            className="glass-sheen inline-flex h-11 items-center gap-2 rounded-full bg-gradient-to-r from-gold-bright via-gold to-[#c9a000] px-5 text-sm font-semibold text-black shadow-[0_20px_60px_-20px_rgba(255,212,0,0.5)] transition-all duration-300 hover:shadow-[0_24px_70px_-20px_rgba(255,212,0,0.65)] active:scale-[0.98]"
          >
            <Camera className="h-4 w-4" />
            Snapshot
          </button>
          {compareSlots[0] === null || compareSlots[1] === null ? (
            <button
              type="button"
              onClick={handleCaptureCompare}
              className="glass inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/10"
            >
              <Columns2 className="h-4 w-4" />
              {compareSlots[0] === null ? "Compare" : "Capture 2nd"}
            </button>
          ) : null}
        </div>
      )}

      {snapshotUrl && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-midnight/90 p-6 backdrop-blur">
          <img
            src={snapshotUrl}
            alt="Captured try-on snapshot"
            className="max-h-[70%] max-w-full rounded-2xl object-contain shadow-[0_40px_120px_-40px_rgba(0,0,0,0.9)]"
          />
          <div className="flex items-center gap-3">
            <a
              href={snapshotUrl}
              download="visionfit-ai-snapshot.jpg"
              onClick={() => setSnapshotUrl(null)}
              className="glass-sheen inline-flex h-11 items-center gap-2 rounded-full bg-gradient-to-r from-gold-bright via-gold to-[#c9a000] px-6 text-sm font-semibold text-black transition-all duration-300 active:scale-[0.98]"
            >
              Save Photo
            </a>
            <button
              type="button"
              onClick={() => setSnapshotUrl(null)}
              className="glass inline-flex h-11 items-center gap-2 rounded-full px-6 text-sm font-medium text-white transition hover:bg-white/10"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Pinned compare panel: the first captured pair stays large on screen
          ΓÇö with its own detail card ΓÇö while the live camera underneath stays
          fully interactive so a second pair can be captured. Fills in beside
          it once slot 2 is filled. */}
      {(compareSlots[0] || compareSlots[1]) && (
        <div className="absolute inset-y-20 left-4 z-30 flex w-[13rem] flex-col gap-3 sm:w-[15rem]">
          {compareSlots.map((slot, index) =>
            slot ? (
              <div
                key={index}
                className="glass relative flex flex-1 flex-col overflow-hidden rounded-2xl shadow-[0_30px_90px_-30px_rgba(0,0,0,0.9)]"
              >
                <img
                  src={slot.url}
                  alt={`Captured try-on with ${slot.glassesName}`}
                  className="h-full w-full flex-1 object-cover"
                />
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-black/60 px-3 py-2 backdrop-blur">
                  <span className="truncate text-xs font-semibold text-white">{slot.glassesName}</span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <a
                      href={slot.url}
                      download={`visionfit-ai-${slot.glassesName.toLowerCase().replace(/\s+/g, "-")}.jpg`}
                      className="rounded-full bg-white/15 px-2.5 py-1 text-[0.65rem] font-medium text-white transition hover:bg-white/25"
                    >
                      Save
                    </a>
                    <button
                      type="button"
                      onClick={() => handleClearCompareSlot(index)}
                      className="flex h-5 w-5 items-center justify-center rounded-full bg-white/15 text-white/80 transition hover:bg-white/25"
                      aria-label="Remove this compare photo"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div
                key={index}
                className="glass flex flex-1 flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-white/15 px-3 text-center"
              >
                <Columns2 className="h-5 w-5 text-white/40" />
                <p className="text-[0.7rem] font-medium leading-snug text-white/50">
                  Pick another pair, then Snapshot to fill this slot
                </p>
              </div>
            ),
          )}
          <button
            type="button"
            onClick={handleClearCompare}
            className="glass inline-flex h-9 items-center justify-center rounded-full text-xs font-medium text-white/70 transition hover:bg-white/10"
          >
            Clear Comparison
          </button>
        </div>
      )}
    </div>
  );
});

function CategoryBar({
  active,
  onChange,
}: {
  active: TryOnCategory;
  onChange: (category: TryOnCategory) => void;
}) {
  return (
    <div className="glass inline-flex max-w-full items-center gap-1 rounded-full p-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {TRY_ON_CATEGORIES.map((category) => {
        const meta = CATEGORY_META[category];
        const isActive = category === active;
        return (
          <button
            key={category}
            type="button"
            onClick={() => onChange(category)}
            className={`relative shrink-0 rounded-full px-4 py-2 text-sm font-medium tracking-wide transition-colors duration-300 ${
              isActive ? "text-midnight" : "text-white/55 hover:text-white"
            }`}
          >
            {isActive && (
              <motion.span
                layoutId="studio-category-pill"
                className="absolute inset-0 rounded-full bg-gradient-to-r from-gold-bright to-gold shadow-[0_10px_36px_-10px_rgba(255,212,0,0.7)]"
                transition={{ type: "spring", stiffness: 380, damping: 34 }}
              />
            )}
            <span className="relative z-10">{meta.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Left floating category navigator ΓÇö icons only, expands on hover     */
/* ------------------------------------------------------------------ */

const CATEGORY_ICONS: Record<TryOnCategory, LucideIcon> = {
  glasses: Glasses,
  lipstick: Palette,
  ring: Gem,
  watch: Watch,
  necklace: Diamond,
  earrings: Sparkles,
};

function CategoryNavigator({
  active,
  onChange,
}: {
  active: TryOnCategory;
  onChange: (category: TryOnCategory) => void;
}) {
  return (
    <div className="group absolute inset-y-0 left-0 z-30 hidden w-10 lg:block">
      <div className="glass-deep absolute left-2 top-1/2 flex -translate-x-[calc(100%+0.5rem)] -translate-y-1/2 flex-col gap-1 rounded-[1.75rem] p-2 opacity-0 shadow-[0_24px_70px_-28px_rgba(0,0,0,0.85)] transition-all duration-300 group-hover:translate-x-0 group-hover:opacity-100">
        {TRY_ON_CATEGORIES.map((category) => {
          const Icon = CATEGORY_ICONS[category];
          const meta = CATEGORY_META[category];
          const isActive = category === active;
          return (
            <button
              key={category}
              type="button"
              onClick={() => onChange(category)}
              aria-label={meta.label}
              className={`flex h-11 items-center gap-3 rounded-full px-3 transition-all duration-300 ${
                isActive
                  ? "bg-gradient-to-r from-gold-bright via-gold to-[#c9a000] text-midnight shadow-[0_8px_28px_-8px_rgba(255,212,0,0.85)]"
                  : "text-white/45 hover:bg-white/5 hover:text-white"
              }`}
            >
              <Icon className="h-5 w-5 shrink-0" strokeWidth={1.5} />
              <span className="max-w-0 overflow-hidden whitespace-nowrap text-xs font-semibold tracking-wide opacity-0 transition-all duration-300 group-hover:max-w-[8rem] group-hover:opacity-100">
                {meta.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const LipstickBrowser = memo(function LipstickBrowser({
  shade,
  onShadeSelect,
  finish,
  onFinishSelect,
  activeShadeCategory,
  onShadeCategorySelect,
  recommendedShadeNames,
}: {
  shade: { name: string; hex: string } | null;
  onShadeSelect: (shade: { name: string; hex: string }) => void;
  finish: (typeof LIPSTICK_FINISHES)[number];
  onFinishSelect: (finish: (typeof LIPSTICK_FINISHES)[number]) => void;
  activeShadeCategory: string;
  onShadeCategorySelect: (label: string) => void;
  recommendedShadeNames?: Set<string>;
}) {
  const aiProfile = useTryOnEngineStore((state) => state.aiProfile);
  const recommendations = useMemo(
    () => recommendationEngine.recommendForCategory(aiProfile, "lipstick"),
    [aiProfile],
  );
  const recommended = useMemo(
    () =>
      recommendations.map((recommendation) => ({
        recommendation,
        shadeOption: shadeForProduct(recommendation.product, recommendation.accent),
      })),
    [recommendations],
  );
  const activeShades =
    LIPSTICK_SHADE_CATEGORIES.find((category) => category.label === activeShadeCategory)
      ?.shades ?? [];

  const apply = (recommendation: Recommendation) => {
    const shadeOption = shadeForProduct(recommendation.product, recommendation.accent);
    onShadeSelect(shadeOption);
    const category = LIPSTICK_SHADE_CATEGORIES.find((entry) =>
      entry.shades.some((option) => option.name === shadeOption.name),
    );
    if (category) {
      onShadeCategorySelect(category.label);
    }
    const finishOption = recommendation.finish
      ? LIPSTICK_FINISHES.find((option) => option.value === recommendation.finish)
      : undefined;
    if (finishOption) {
      onFinishSelect(finishOption);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap gap-1.5">
        {LIPSTICK_FINISHES.map((option) => {
          const isActive = finish.value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              onClick={() => onFinishSelect(option)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-all duration-200 ${
                isActive
                  ? "bg-gradient-to-r from-gold-bright to-gold text-midnight shadow-[0_8px_24px_-8px_rgba(255,212,0,0.7)]"
                  : "border border-white/10 bg-white/[0.03] text-white/50 hover:border-white/25 hover:text-white"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {LIPSTICK_SHADE_CATEGORIES.map((category) => {
          const isActive = category.label === activeShadeCategory;
          return (
            <button
              key={category.label}
              type="button"
              onClick={() => onShadeCategorySelect(category.label)}
              className={`rounded-full border px-3 py-1 text-[0.65rem] font-medium transition-all duration-200 ${
                isActive
                  ? "border-gold/60 bg-gold/10 text-gold"
                  : "border-white/5 bg-white/[0.02] text-white/40 hover:border-white/20 hover:text-white/80"
              }`}
            >
              {category.label}
            </button>
          );
        })}
      </div>

      {recommended.length > 0 && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-3 w-3 text-gold" />
            <span className="text-[0.62rem] font-semibold uppercase tracking-[0.22em] text-gold/90">
              For Your Face
            </span>
            <span className="h-px flex-1 bg-gradient-to-r from-gold/30 to-transparent" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            {recommended.map(({ recommendation, shadeOption }, index) => {
              const isSelected =
                shade?.hex === shadeOption.hex && shade?.name === shadeOption.name;
              return (
                <BrowserProductCard
                  key={recommendation.id}
                  id={recommendation.id}
                  name={shadeOption.name}
                  colorHex={shadeOption.hex}
                  match={recommendation.confidence}
                  isRecommended
                  isSelected={isSelected}
                  index={index}
                  onSelect={() => apply(recommendation)}
                />
              );
            })}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <span className="text-[0.62rem] font-semibold uppercase tracking-[0.22em] text-white/40">
            The Collection
          </span>
          <span className="h-px flex-1 bg-gradient-to-r from-white/15 to-transparent" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          {activeShades.map((shadeOption, index) => (
            <BrowserProductCard
              key={shadeOption.hex}
              id={shadeOption.hex}
              name={shadeOption.name}
              colorHex={shadeOption.hex}
              isRecommended={recommendedShadeNames?.has(shadeOption.name) ?? false}
              isSelected={shade?.hex === shadeOption.hex}
              index={index}
              onSelect={() => onShadeSelect(shadeOption)}
            />
          ))}
        </div>
      </div>
    </div>
  );
});

const BrowserProductCard = memo(function BrowserProductCard({
  id,
  name,
  image = null,
  colorHex = null,
  match = null,
  isRecommended = false,
  isSelected,
  index,
  onSelect,
}: {
  id: string;
  name: string;
  image?: string | null;
  colorHex?: string | null;
  match?: number | null;
  isRecommended?: boolean;
  isSelected: boolean;
  index: number;
  onSelect: (id: string) => void;
}) {
  return (
    <motion.button
      type="button"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: 0.25,
        delay: Math.min(index * 0.04, 0.4),
        ease: [0.22, 1, 0.36, 1],
      }}
      whileHover={{ y: -4, scale: 1.03 }}
      whileTap={{ scale: 0.97 }}
      onClick={() => onSelect(id)}
      className={`group relative flex flex-col gap-2.5 rounded-2xl border p-3 text-left backdrop-blur-xl transition-colors duration-300 ${
        isSelected
          ? "border-gold/60 bg-gradient-to-b from-gold/[0.16] via-gold/[0.06] to-transparent shadow-[0_0_0_1px_rgba(255,212,0,0.2),0_18px_50px_-18px_rgba(255,212,0,0.5)]"
          : "border-white/10 bg-white/[0.04] shadow-[0_18px_44px_-28px_rgba(0,0,0,0.9)] hover:border-gold/25 hover:bg-white/[0.07]"
      }`}
    >
      {isRecommended && (
        <span className="absolute right-3 top-3 z-10 inline-flex items-center gap-1 rounded-full border border-gold/30 bg-black/55 px-2 py-0.5 text-[0.5rem] font-bold uppercase tracking-[0.16em] text-gold backdrop-blur">
          <Sparkles className="h-2.5 w-2.5" />
          AI
        </span>
      )}

      <span className="relative block aspect-square w-full overflow-hidden rounded-xl bg-gradient-to-b from-white/[0.07] to-white/[0.02] ring-1 ring-white/5">
        {image ? (
          <img
            src={image}
            alt={name}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-contain p-2 transition-transform duration-300 group-hover:scale-[1.06]"
          />
        ) : colorHex ? (
          <span
            className="absolute inset-2 rounded-lg"
            style={{
              backgroundColor: colorHex,
              boxShadow:
                "inset 0 2px 10px rgba(255,255,255,0.35), inset 0 -5px 12px rgba(0,0,0,0.4)",
            }}
          >
            <span className="absolute inset-0 rounded-lg bg-[radial-gradient(70%_60%_at_30%_22%,rgba(255,255,255,0.45),transparent_65%)]" />
          </span>
        ) : (
          <span className="flex h-full w-full items-center justify-center text-white/15">
            <Sparkles className="h-7 w-7" strokeWidth={1} />
          </span>
        )}
      </span>

      <span className="flex items-center justify-between gap-2 px-0.5">
        <span className="min-w-0 flex-1 truncate text-[0.8rem] font-semibold tracking-tight text-white/90">
          {name}
        </span>
        {match != null && (
          <span
            className={`shrink-0 text-[0.6rem] font-bold tabular-nums tracking-wide ${
              isSelected ? "text-gold" : "text-gold/70"
            }`}
          >
            {match}% Match
          </span>
        )}
        {isSelected && (
          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-gold text-midnight shadow-[0_0_14px_rgba(255,212,0,0.9)]">
            <CircleCheck className="h-3 w-3" strokeWidth={3} />
          </span>
        )}
      </span>
    </motion.button>
  );
});

const GlassesBrowserCard = memo(function GlassesBrowserCard({
  entry,
  match,
  isRecommended,
  isSelected,
  index,
  onSelect,
}: {
  entry: GlassesCatalogEntry;
  match: number | null;
  isRecommended: boolean;
  isSelected: boolean;
  index: number;
  onSelect: (id: string) => void;
}) {
  const thumbnail = useGlassesThumbnail(entry);
  return (
    <BrowserProductCard
      id={entry.id}
      name={entry.name}
      image={thumbnail}
      match={match}
      isRecommended={isRecommended}
      isSelected={isSelected}
      index={index}
      onSelect={onSelect}
    />
  );
});

/** Ranked glasses order: face-shape matched styles first, then the rest. */
function useRankedGlasses() {
  const aiProfile = useTryOnEngineStore((state) => state.aiProfile);
  return useMemo(
    () => sortGlassesByFaceMatch(GLASSES_CATALOG, aiProfile?.faceShape ?? null),
    [aiProfile],
  );
}

const GlassesBrowser = memo(function GlassesBrowser({
  currentId,
  onSelect,
}: {
  currentId: string | null;
  onSelect: (id: string) => void;
}) {
  const { entries, recommendedIds } = useRankedGlasses();

  return (
    <div className="grid grid-cols-2 gap-3">
      {entries.map((entry, index) => (
        <GlassesBrowserCard
          key={entry.id}
          entry={entry}
          match={null}
          isRecommended={recommendedIds.has(entry.id)}
          isSelected={currentId === entry.id}
          index={index}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
});

const GlassesCarousel = memo(function GlassesCarousel({
  currentId,
  onSelect,
}: {
  currentId: string | null;
  onSelect: (id: string) => void;
}) {
  const { entries, recommendedIds } = useRankedGlasses();

  return (
    <div className="flex gap-3 overflow-x-auto px-6 pb-3 pt-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {entries.map((entry, index) => (
        <div key={entry.id} className="w-44 shrink-0 snap-start">
          <GlassesBrowserCard
            entry={entry}
            match={null}
            isRecommended={recommendedIds.has(entry.id)}
            isSelected={currentId === entry.id}
            index={index}
            onSelect={onSelect}
          />
        </div>
      ))}
    </div>
  );
});

/** Photo-upload glasses collection: the static 2D catalog. No AI ranking,
 *  no face-matching, no "AI" badge ΓÇö a simple product grid. */
const PhotoGlassesBrowser = memo(function PhotoGlassesBrowser({
  currentId,
  onSelect,
}: {
  currentId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      {PHOTO_GLASSES.map((entry, index) => (
        <BrowserProductCard
          key={entry.id}
          id={entry.id}
          name={entry.name}
          image={entry.image}
          isSelected={currentId === entry.id}
          index={index}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
});

const PhotoGlassesCarousel = memo(function PhotoGlassesCarousel({
  currentId,
  onSelect,
}: {
  currentId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="flex gap-3 overflow-x-auto px-6 pb-3 pt-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {PHOTO_GLASSES.map((entry, index) => (
        <div key={entry.id} className="w-44 shrink-0 snap-start">
          <BrowserProductCard
            id={entry.id}
            name={entry.name}
            image={entry.image}
            isSelected={currentId === entry.id}
            index={index}
            onSelect={onSelect}
          />
        </div>
      ))}
    </div>
  );
});

const EarringsBrowser = memo(function EarringsBrowser({
  currentId,
  onSelect,
}: {
  currentId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      {earringsCatalog.map((entry, index) => (
        <BrowserProductCard
          key={entry.id}
          id={entry.id}
          name={entry.name}
          image={entry.file}
          isSelected={currentId === entry.id}
          index={index}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
});

function ComingSoon({ category }: { category: TryOnCategory }) {
  const meta = CATEGORY_META[category];
  const Icon = CATEGORY_ICONS[category];
  return (
    <div className="flex flex-col items-center gap-4 py-10 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-gold/20 bg-gold/[0.06] text-gold">
        <Icon className="h-6 w-6" strokeWidth={1.25} />
      </div>
      <div>
        <p className="text-sm font-semibold tracking-tight text-white">{meta.label}</p>
        <p className="mt-1 text-xs font-extralight text-white/40">
          New collection arriving soon
        </p>
      </div>
    </div>
  );
}

type CategoryProductsProps = {
  active: TryOnCategory;
  shade: { name: string; hex: string } | null;
  onShadeSelect: (shade: { name: string; hex: string }) => void;
  finish: (typeof LIPSTICK_FINISHES)[number];
  onFinishSelect: (finish: (typeof LIPSTICK_FINISHES)[number]) => void;
  activeShadeCategory: string;
  onShadeCategorySelect: (label: string) => void;
  recommendedShadeNames: Set<string>;
  selectedGlasses: GlassesCatalogEntry | null;
  onGlassesSelect: (id: string) => void;
  selectedPhotoGlass: PhotoGlass | null;
  onPhotoGlassesSelect: (id: string) => void;
  isUpload: boolean;
  selectedEarrings: EarringsCatalogEntry | null;
  onEarringsSelect: (id: string) => void;
};

const CategoryProducts = memo(function CategoryProducts(props: CategoryProductsProps) {
  const {
    active,
    shade,
    onShadeSelect,
    finish,
    onFinishSelect,
    activeShadeCategory,
    onShadeCategorySelect,
    recommendedShadeNames,
    selectedGlasses,
    onGlassesSelect,
    selectedPhotoGlass,
    onPhotoGlassesSelect,
    isUpload,
    selectedEarrings,
    onEarringsSelect,
  } = props;

  if (active === "glasses") {
    return isUpload ? (
      <PhotoGlassesBrowser
        currentId={selectedPhotoGlass?.id ?? null}
        onSelect={onPhotoGlassesSelect}
      />
    ) : (
      <GlassesBrowser currentId={selectedGlasses?.id ?? null} onSelect={onGlassesSelect} />
    );
  }
  if (active === "earrings") {
    return <EarringsBrowser currentId={selectedEarrings?.id ?? null} onSelect={onEarringsSelect} />;
  }
  if (active === "lipstick") {
    return (
      <LipstickBrowser
        shade={shade}
        onShadeSelect={onShadeSelect}
        finish={finish}
        onFinishSelect={onFinishSelect}
        activeShadeCategory={activeShadeCategory}
        onShadeCategorySelect={onShadeCategorySelect}
        recommendedShadeNames={recommendedShadeNames}
      />
    );
  }
  return <ComingSoon category={active} />;
});

function ProductBrowserPanel(props: CategoryProductsProps) {
  return (
    <div className="glass-deep flex h-full flex-col overflow-hidden rounded-[1.75rem] shadow-[0_40px_120px_-40px_rgba(0,0,0,0.9)]">
      <div className="shrink-0 border-b border-white/[0.07] px-5 pb-4 pt-5">
        <div className="flex items-center justify-between">
          <p className="eyebrow text-gold">AI Select</p>
          <span className="inline-flex items-center gap-1 rounded-full border border-gold/25 bg-gold/10 px-2.5 py-1 text-[0.55rem] font-semibold uppercase tracking-[0.2em] text-gold">
            <Sparkles className="h-2.5 w-2.5" /> AI
          </span>
        </div>
        <p className="mt-1.5 text-sm font-semibold tracking-tight text-white">
          Recommended for You
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={props.active}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <CategoryProducts {...props} />
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

function StudioContent() {
  const uploadImageRef = useRef<HTMLImageElement | null>(null);

  const { sourceType, currentCategory, currentShade, finish, setCategory, setShade, setFinish } =
    useTryOn();

  const [activeShadeCategory, setActiveShadeCategory] = useState(
    LIPSTICK_SHADE_CATEGORIES[0].label,
  );
  const [selectedGlasses, setSelectedGlasses] = useState<GlassesCatalogEntry | null>(null);
  const [selectedPhotoGlass, setSelectedPhotoGlass] = useState<PhotoGlass>(PHOTO_GLASSES[0]);
  const [selectedEarrings, setSelectedEarrings] = useState<EarringsCatalogEntry | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const autoSelectAppliedRef = useRef(false);
  const manualSelectRef = useRef(false);

  const aiProfile = useTryOnEngineStore((state) => state.aiProfile);
  // Face-shape-matched styles float to the top with an "AI" badge;
  // falls back to the untouched catalog order until onboarding runs.
  const { entries: sortedGlasses, recommendedIds: recommendedGlassesIds } = useMemo(
    () => sortGlassesByFaceMatch(GLASSES_CATALOG, aiProfile?.faceShape ?? null),
    [aiProfile],
  );
  // Skin-tone-matched color families float to the top with an "AI" badge;
  // falls back to the untouched shade list until onboarding runs.
  const { shades: sortedLipstickShades, recommendedNames } = useMemo(
    () => sortLipstickByFaceMatch(LIPSTICK_SHADE_CATEGORIES, aiProfile?.skinTone ?? null, aiProfile?.lipShape ?? null),
    [aiProfile],
  );

  useEffect(() => {
    document.title = "Try-On Studio ΓÇö VisionFit AI";
  }, []);

  useEffect(() => {
    if (currentCategory !== "glasses") {
      setSelectedGlasses(null);
      autoSelectAppliedRef.current = false;
      manualSelectRef.current = false;
    }
  }, [currentCategory]);

  useEffect(() => {
    if (currentCategory !== "glasses") {
      return;
    }
    if (manualSelectRef.current) {
      return;
    }
    if (autoSelectAppliedRef.current) {
      return;
    }
    // Prefer the top AI-recommended frame for the detected face shape;
    // falls back to the plain catalog order until a profile exists.
    const topPick = sortedGlasses.find((entry) => recommendedGlassesIds.has(entry.id)) ?? GLASSES_CATALOG[0] ?? null;
    setSelectedGlasses(topPick);
    autoSelectAppliedRef.current = true;
  }, [currentCategory, sortedGlasses, recommendedGlassesIds]);

  useEffect(() => {
    if (currentCategory !== "earrings") {
      setSelectedEarrings(null);
      return;
    }
    setSelectedEarrings((current: EarringsCatalogEntry | null) => current ?? earringsCatalog[0] ?? null);
  }, [currentCategory]);

  const handleGlassesSelect = useCallback((id: string) => {
    manualSelectRef.current = true;
    const entry = GLASSES_CATALOG.find((item) => item.id === id) ?? null;
    setSelectedGlasses(entry);
  }, []);

  const handlePhotoGlassesSelect = useCallback((id: string) => {
    const entry = findPhotoGlass(id);
    if (entry) {
      setSelectedPhotoGlass(entry);
    }
  }, []);

  const handleEarringsSelect = useCallback((id: string) => {
    const entry = earringsCatalog.find((item) => item.id === id) ?? null;
    setSelectedEarrings(entry);
  }, []);

  useEffect(() => {
    tryOnEngine.setCategory(currentCategory);

    if (currentCategory === "lipstick") {
      tryOnEngine.setConfig({
        shade: currentShade ?? undefined,
        finish: { value: finish.value, label: finish.label },
      });
    } else if (currentCategory === "earrings") {
      tryOnEngine.setConfig({
        earrings: selectedEarrings
          ? { id: selectedEarrings.id, name: selectedEarrings.name }
          : undefined,
      });
    } else if (currentCategory === "glasses") {
      // Camera mode renders glasses through the separate Jeeliz AR layer;
      // this config feeds the fallback 2D renderer used for uploaded photos,
      // where Jeeliz has no static-image input. In upload mode the photo
      // glasses are drawn by the PhotoGlassesRenderer overlay instead of the
      // live-catalog fallback, so the engine gets an empty config here.
      if (sourceType === "upload") {
        tryOnEngine.setConfig({});
      } else {
        tryOnEngine.setConfig({
          glasses: selectedGlasses
            ? {
                id: selectedGlasses.id,
                name: selectedGlasses.name,
                style: selectedGlasses.id,
                frameColor: "",
                tint: 0,
              }
            : undefined,
        });
      }
    } else {
      tryOnEngine.setConfig({});
    }
  }, [currentCategory, currentShade, finish, selectedEarrings, selectedGlasses, sourceType]);

  const handleCategoryChange = useCallback(
    (category: TryOnCategory) => {
      setCategory(category);
    },
    [setCategory],
  );

  return (
    <div className="relative h-dvh w-full overflow-hidden">
      <MeshBackground />

      <div className="absolute inset-2 sm:inset-3 lg:inset-4">
        <div className="relative h-full w-full overflow-hidden rounded-[1.5rem] bg-midnight-soft ring-1 ring-white/10 shadow-[0_60px_180px_-60px_rgba(0,0,0,0.95)]">
          <div className="flex h-full w-full">
            <div className="relative h-full w-full">
              <WorkspacePreview
                uploadImageRef={uploadImageRef}
                glassesModel={selectedGlasses}
                photoGlass={sourceType === "upload" ? selectedPhotoGlass : null}
              />
            </div>
          </div>

          {/* Left floating category navigator ΓÇö icons only, expands on hover */}
          <CategoryNavigator active={currentCategory} onChange={handleCategoryChange} />

          {/* Right floating premium product browser (desktop) */}
          <div className="absolute bottom-4 right-4 top-[4.5rem] z-30 hidden w-[23rem] lg:block">
            <ProductBrowserPanel
              active={currentCategory}
              shade={currentShade}
              onShadeSelect={setShade}
              finish={finish}
              onFinishSelect={setFinish}
              activeShadeCategory={activeShadeCategory}
              onShadeCategorySelect={setActiveShadeCategory}
              recommendedShadeNames={sortedLipstickShades.length > 0 ? recommendedNames : new Set()}
              selectedGlasses={selectedGlasses}
              onGlassesSelect={handleGlassesSelect}
              selectedPhotoGlass={selectedPhotoGlass}
              onPhotoGlassesSelect={handlePhotoGlassesSelect}
              isUpload={sourceType === "upload"}
              selectedEarrings={selectedEarrings}
              onEarringsSelect={handleEarringsSelect}
            />
          </div>

          {/* Top floating row */}
          <div className="absolute inset-x-3 top-3 z-30 flex items-start gap-3 sm:inset-x-4 sm:top-4">
            <Link
              to="/"
              className="glass inline-flex h-11 shrink-0 items-center gap-2.5 rounded-full px-4 backdrop-blur transition hover:bg-white/10"
            >
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-gold to-royal text-[0.6rem] font-bold text-midnight">
                VF
              </div>
              <span className="hidden text-xs font-semibold tracking-[0.16em] text-white sm:block">
                VISIONFIT AI
              </span>
            </Link>

            <div className="mx-auto hidden min-w-0 items-center justify-center md:flex">
              <CategoryBar active={currentCategory} onChange={handleCategoryChange} />
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-2.5">
              <span className="glass hidden items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium text-white/70 backdrop-blur sm:inline-flex">
                <ScanSearch className="h-3.5 w-3.5 text-gold" />
                {sourceType === "upload" ? "Static analysis" : "Live camera"}
              </span>
              <Link
                to="/"
                className="glass inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm text-white/70 backdrop-blur transition hover:bg-white/10"
              >
                Exit
              </Link>
            </div>
          </div>

          {/* Mobile category pills */}
          <div className="absolute left-1/2 top-[4.6rem] z-30 flex -translate-x-1/2 items-center justify-center md:hidden">
            <div className="max-w-[calc(100vw-2rem)] overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <CategoryBar active={currentCategory} onChange={handleCategoryChange} />
            </div>
          </div>

          {/* Bottom floating product shelf ΓÇö mobile fallback for glasses (panel is lg:+ only) */}
          {currentCategory === "glasses" && (
            <div
              className="absolute inset-x-0 bottom-0 z-20 lg:hidden"
              style={{
                background: "linear-gradient(to top, rgba(5,5,5,0.92) 10%, rgba(5,5,5,0.55) 55%, transparent)",
              }}
            >
              <SectionHeader
                icon={<Glasses className="h-4 w-4 text-gold" />}
                title="Frame collection"
                subtitle={
                  sourceType === "upload"
                    ? `${PHOTO_GLASSES.length} styles ┬╖ Photo try-on`
                    : `${GLASSES_CATALOG.length} styles ┬╖ AI Selects your best fit`
                }
                iconClassName="bg-black/40"
              />
              {sourceType === "upload" ? (
                <PhotoGlassesCarousel
                  currentId={selectedPhotoGlass.id}
                  onSelect={handlePhotoGlassesSelect}
                />
              ) : (
                <GlassesCarousel currentId={selectedGlasses?.id ?? null} onSelect={handleGlassesSelect} />
              )}
            </div>
          )}

          {/* Mobile customize toggle */}
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className="glass absolute bottom-5 right-5 z-30 inline-flex h-12 items-center gap-2 rounded-full px-5 text-sm font-medium text-white backdrop-blur transition hover:bg-white/10 lg:hidden"
          >
            <SlidersHorizontal className="h-4 w-4 text-gold" />
            Customize
          </button>
        </div>
      </div>

      {/* Mobile controls sheet */}
      <AnimatePresence>
        {sheetOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSheetOpen(false)}
              className="fixed inset-0 z-40 bg-midnight/60 backdrop-blur-sm lg:hidden"
            />
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 280, damping: 32 }}
              className="glass-deep fixed inset-x-0 bottom-0 z-50 max-h-[72dvh] rounded-t-[1.75rem] p-5 lg:hidden"
            >
              <div className="mx-auto mb-4 h-1 w-12 rounded-full bg-white/20" />
              <div className="flex items-center justify-between">
                <p className="eyebrow text-gold">Atelier Controls</p>
                <button
                  type="button"
                  onClick={() => setSheetOpen(false)}
                  className="glass inline-flex h-9 w-9 items-center justify-center rounded-full text-white/70 transition hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-4 max-h-[calc(72dvh-6rem)] overflow-y-auto pr-1">
                <CategoryProducts
                  active={currentCategory}
                  shade={currentShade}
                  onShadeSelect={setShade}
                  finish={finish}
                  onFinishSelect={setFinish}
                  activeShadeCategory={activeShadeCategory}
                  onShadeCategorySelect={setActiveShadeCategory}
                  recommendedShadeNames={sortedLipstickShades.length > 0 ? recommendedNames : new Set()}
                  selectedGlasses={selectedGlasses}
                  onGlassesSelect={handleGlassesSelect}
                  selectedPhotoGlass={selectedPhotoGlass}
                  onPhotoGlassesSelect={handlePhotoGlassesSelect}
                  isUpload={sourceType === "upload"}
                  selectedEarrings={selectedEarrings}
                  onEarringsSelect={handleEarringsSelect}
                />
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function LiveWorkspacePage() {
  const { sourceType } = useTryOn();

  const debugMode = useTryOnEngineStore((state) => state.debugMode);
  const toggleDebug = useTryOnEngineStore((state) => state.toggleDebug);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "d" || event.key === "D") {
        toggleDebug();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleDebug]);

  useEffect(() => {
    const store = useTryOnEngineStore.getState();
    if (store.inputMode === "camera") {
      if (!store.camera.started) {
        store.startCamera();
      }
    }

    liveWorkspaceSession += 1;
    const session = liveWorkspaceSession;

    return () => {
      window.setTimeout(() => {
        if (session !== liveWorkspaceSession) {
          return;
        }
        tryOnEngine.dispose();
        useTryOnEngineStore.getState().stopCamera();
        useTryOnEngineStore.getState().resetUploadSession();
      }, 0);
    };
  }, []);

  return (
    <div className="relative h-dvh overflow-hidden bg-midnight text-[#f4f2ee]">
      {sourceType ? <StudioContent /> : <StudioIntake />}

      {uiConfig.debug && (
        <button
          type="button"
          onClick={toggleDebug}
          className={`glass fixed bottom-4 left-4 z-50 inline-flex h-10 items-center gap-2 rounded-full px-4 text-xs font-medium backdrop-blur transition ${
            debugMode ? "text-gold" : "text-white/50"
          }`}
        >
          <Wand2 className="h-3.5 w-3.5" />
          Debug {debugMode ? "on" : "off"}
        </button>
      )}
    </div>
  );
}

export function TryOnStudioRoute() {
  return (
    <TryOnProvider>
      <LiveWorkspacePage />
    </TryOnProvider>
  );
}
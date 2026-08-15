import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  BrainCircuit,
  Camera,
  Check,
  ImageUp,
  LoaderCircle,
  ScanFace,
  Sun,
  Wand2,
} from "lucide-react";
import { tryOnEngine } from "../engine/TryOnEngine";
import {
  classifyEyeDistance,
  classifyFaceShape,
  classifyFaceWidth,
  classifyLipShape,
  computeSymmetryScore,
  estimateConfidence,
} from "../services/faceAnalysisService";
import { useCamera } from "./CameraProvider";
import { useFaceTracking } from "./FaceTrackingProvider";
import { useTryOnEngineStore, type InputMode } from "../store/tryOnEngineStore";
import { primaryButtonClass, ghostButtonClass } from "../components/ui";

const SCAN_STEPS = [
  { label: "Preparing Your Studio", icon: Wand2 },
  { label: "Analyzing Face Geometry", icon: ScanFace },
  { label: "Optimizing Lighting", icon: Sun },
  { label: "Initializing AI", icon: BrainCircuit },
];

function BrandMark() {
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-sm font-semibold tracking-wide text-champagne">
        VF
      </div>
      <div>
        <p className="text-lg font-semibold tracking-tight text-white">VisionFit AI</p>
        <p className="text-xs text-slate-500">Virtual beauty, reimagined</p>
      </div>
    </div>
  );
}

function CameraPreviewPanel() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { videoRef, status, error, retry } = useCamera();
  const { status: trackingStatus } = useFaceTracking();

  useEffect(() => {
    let animationFrame = 0;

    const loop = () => {
      animationFrame = requestAnimationFrame(loop);
      const canvas = canvasRef.current;
      const video = videoRef.current;
      if (!canvas || !video) {
        return;
      }
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        return;
      }
      if (canvas.width !== Math.round(rect.width) || canvas.height !== Math.round(rect.height)) {
        canvas.width = Math.round(rect.width);
        canvas.height = Math.round(rect.height);
      }
      const ctx = canvas.getContext("2d");
      if (!ctx || video.readyState < 2 || video.videoWidth === 0) {
        return;
      }
      const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      // Mirrored selfie preview, matching the try-on workspace: a single
      // horizontal paint flip so the preview behaves like a real mirror
      // (right hand appears on the right, head turns match the screen).
      ctx.save();
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(
        video,
        (canvas.width - video.videoWidth * scale) / 2,
        (canvas.height - video.videoHeight * scale) / 2,
        video.videoWidth * scale,
        video.videoHeight * scale,
      );
      ctx.restore();
    };

    animationFrame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animationFrame);
  }, [videoRef]);

  return (
    <div className="relative w-full overflow-hidden rounded-[2rem] border border-white/10 bg-ink-soft shadow-[0_60px_140px_-60px_rgba(0,0,0,0.9)]">
      <canvas ref={canvasRef} className="aspect-[4/5] w-full sm:aspect-video" />

      {status === "starting" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-ink/85 backdrop-blur">
          <LoaderCircle className="h-8 w-8 animate-spin text-white/70" />
          <p className="text-sm text-slate-400">Starting camera…</p>
        </div>
      )}

      {status === "error" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-ink/85 backdrop-blur">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-red-400/20 bg-red-500/10 text-red-300">
            <Camera className="h-6 w-6" />
          </div>
          <p className="max-w-sm px-6 text-center text-sm text-red-200">{error}</p>
          <button type="button" onClick={retry} className={ghostButtonClass}>
            Retry camera
          </button>
        </div>
      )}

      {status === "ready" && (
        <div className="absolute left-4 top-4 flex items-center gap-2">
          <span className="glass inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium tracking-wide text-white/90">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                trackingStatus === "ready" ? "animate-pulse bg-champagne" : "bg-white/40"
              }`}
            />
            {trackingStatus === "ready" ? "Face locked" : "Starting face tracker…"}
          </span>
        </div>
      )}
    </div>
  );
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("Could not read the selected file."));
    reader.readAsDataURL(file);
  });
}

/**
 * The studio's first-run state: choose camera vs. upload, then run the AI
 * face scan. This used to be a separate routed page (`/onboarding`); now
 * it renders inline inside the Try-On Studio (`LiveWorkspacePage`) whenever
 * no input source has been chosen yet, so there is no page navigation
 * between "choosing input" and "using the studio" — completing a scan just
 * swaps this component out for `StudioContent` in place.
 */
export default function StudioIntake() {
  const startCamera = useTryOnEngineStore((state) => state.startCamera);
  const completeOnboarding = useTryOnEngineStore((state) => state.completeOnboarding);

  const { videoRef } = useCamera();

  const [pendingChoice, setPendingChoice] = useState<InputMode | null>(null);
  const [uploadDataUrl, setUploadDataUrl] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [scanError, setScanError] = useState<string | null>(null);
  const [profileReady, setProfileReady] = useState(false);
  const completeTimerRef = useRef<number | null>(null);

  const choice = pendingChoice;

  useEffect(() => {
    document.title = "AI Face Scan — VisionFit AI";
  }, []);

  useEffect(() => {
    return () => {
      if (completeTimerRef.current !== null) {
        window.clearTimeout(completeTimerRef.current);
      }
    };
  }, []);

  const handleChooseCamera = useCallback(() => {
    setPendingChoice("camera");
    setScanError(null);
    startCamera();
  }, [startCamera]);

  const handleChooseUpload = useCallback(() => {
    setPendingChoice("upload");
    setUploadDataUrl(null);
    setScanError(null);
    // Upload input never uses the camera — release any active session
    // (e.g. after switching from Live Camera back to the input chooser).
    useTryOnEngineStore.getState().stopCamera();
  }, []);

  const resetChoice = useCallback(() => {
    setPendingChoice(null);
    setUploadDataUrl(null);
    setScanError(null);
    setScanning(false);
    setProfileReady(false);
  }, []);

  const runScan = useCallback(
    async (imageDataUrl: string, mode: InputMode) => {
      setScanning(true);
      setScanError(null);
      setStepIndex(0);
      setProfileReady(false);

      const stepTimer = window.setInterval(() => {
        setStepIndex((current) => Math.min(current + 1, SCAN_STEPS.length - 1));
      }, 450);

      try {
        const analysis = await tryOnEngine.analyzeImage(imageDataUrl);

        window.clearInterval(stepTimer);

        if (!analysis) {
          setScanError("No face detected — try a clear, well-lit portrait.");
          setScanning(false);
          return;
        }

        const faceShape = classifyFaceShape(analysis.faceLandmarks);
        const lipShape = classifyLipShape(analysis.faceLandmarks);
        const eyeDistance = classifyEyeDistance(analysis.faceLandmarks);
        const faceWidth = classifyFaceWidth(analysis.faceLandmarks);
        const symmetryScore = computeSymmetryScore(analysis.faceLandmarks);
        const confidence = estimateConfidence(
          analysis.faceLandmarks,
          analysis.faceAnalysis.headRotation,
          symmetryScore,
        );

        setStepIndex(SCAN_STEPS.length - 1);
        setProfileReady(true);

        // Keep the existing UX pacing (a beat on "AI profile ready…" before
        // the studio takes over) — but there is no route change anymore, so
        // what used to be a `navigate("/try-on")` after this delay is now
        // just the store update that swaps this intake screen out for the
        // studio's `StudioContent` in place.
        completeTimerRef.current = window.setTimeout(() => {
          completeOnboarding({
            inputMode: mode,
            originalImage: imageDataUrl,
            faceLandmarks: analysis.faceLandmarks,
            lipLandmarks: analysis.lipLandmarks,
            faceAnalysis: analysis.faceAnalysis,
            skinTone: analysis.skinTone,
            faceShape,
            lipShape,
            eyeDistance,
            faceWidth,
            symmetryScore,
            confidence,
          });
        }, 1400);
      } catch (caught) {
        window.clearInterval(stepTimer);
        setScanError(
          caught instanceof Error ? caught.message : "Could not analyze the photo.",
        );
        setScanning(false);
      }
    },
    [completeOnboarding],
  );

  const handleCameraScan = useCallback(() => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) {
      setScanError("The camera is not ready yet. Please wait a moment.");
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setScanError("Could not capture the camera frame.");
      return;
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(video, 0, 0);
    const frameDataUrl = canvas.toDataURL("image/jpeg", 0.92);
    void runScan(frameDataUrl, "camera");
  }, [runScan, videoRef]);

  const handleUploadFile = useCallback(
    async (file: File) => {
      setScanError(null);
      try {
        const dataUrl = await readFileAsDataUrl(file);
        setUploadDataUrl(dataUrl);
      } catch {
        setScanError("Could not read the selected file.");
      }
    },
    [],
  );

  if (!choice) {
    return (
      <div className="relative min-h-screen overflow-hidden bg-ink text-white">
        <div className="pointer-events-none absolute -left-52 -top-52 h-[40rem] w-[40rem] rounded-full bg-royal/[0.12] blur-3xl" />
        <div className="pointer-events-none absolute -bottom-64 -right-52 h-[40rem] w-[40rem] rounded-full bg-electric/[0.08] blur-3xl" />
        <div className="pointer-events-none absolute right-1/4 top-1/4 h-[28rem] w-[28rem] rounded-full bg-champagne/[0.05] blur-3xl" />

        <header className="relative z-10 mx-auto flex max-w-7xl items-center justify-between px-6 py-6 lg:px-8">
          <BrandMark />
          <Link
            to="/"
            className="glass inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm text-slate-300 transition hover:border-white/25 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            About
          </Link>
        </header>

        <main className="relative z-10 mx-auto max-w-4xl px-6 pb-24">
          <section className="text-center">
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              className="glass mx-auto mb-6 inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-medium uppercase tracking-[0.24em] text-slate-300"
            >
              <ScanFace className="h-3.5 w-3.5 text-champagne" />
              AI Face Scan
            </motion.div>
            <motion.h1
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.1 }}
              className="text-5xl font-medium leading-tight tracking-[-0.03em] sm:text-6xl"
            >
              <span className="text-gradient-silver">Choose your input</span>
            </motion.h1>
            <motion.p
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.2 }}
              className="mx-auto mt-5 max-w-xl text-lg font-light leading-8 text-slate-400"
            >
              One face, one scan, then straight into the studio.
            </motion.p>
          </section>

          <motion.section
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.3 }}
            className="mt-14 grid gap-6 sm:grid-cols-2"
          >
            <button
              type="button"
              onClick={handleChooseCamera}
              className="glass group relative overflow-hidden rounded-[1.75rem] p-8 text-left transition-all duration-300 hover:-translate-y-1 hover:border-white/20 hover:bg-white/[0.07] hover:shadow-[0_30px_80px_-40px_rgba(255,255,255,0.15)]"
            >
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-champagne transition-transform duration-300 group-hover:scale-110">
                <Camera className="h-7 w-7" />
              </div>
              <p className="mt-6 text-xl font-medium tracking-tight text-white">
                Live Camera
              </p>
              <p className="mt-1.5 text-sm font-light leading-6 text-slate-400">
                Real-time tracking on your live feed — every category renders
                straight onto your face.
              </p>
              <div className="mt-6 flex items-center gap-2 text-[0.6875rem] font-semibold uppercase tracking-[0.24em] text-slate-500 transition-colors duration-300 group-hover:text-white">
                Choose
                <ArrowRight className="h-3.5 w-3.5 transition-transform duration-300 group-hover:translate-x-1" />
              </div>
            </button>

            <button
              type="button"
              onClick={handleChooseUpload}
              className="glass group relative overflow-hidden rounded-[1.75rem] p-8 text-left transition-all duration-300 hover:-translate-y-1 hover:border-white/20 hover:bg-white/[0.07] hover:shadow-[0_30px_80px_-40px_rgba(255,255,255,0.15)]"
            >
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-champagne transition-transform duration-300 group-hover:scale-110">
                <ImageUp className="h-7 w-7" />
              </div>
              <p className="mt-6 text-xl font-medium tracking-tight text-white">
                Upload Image
              </p>
              <p className="mt-1.5 text-sm font-light leading-6 text-slate-400">
                A single photo becomes your permanent canvas — analyzed once,
                re-rendered instantly.
              </p>
              <div className="mt-6 flex items-center gap-2 text-[0.6875rem] font-semibold uppercase tracking-[0.24em] text-slate-500 transition-colors duration-300 group-hover:text-white">
                Choose
                <ArrowRight className="h-3.5 w-3.5 transition-transform duration-300 group-hover:translate-x-1" />
              </div>
            </button>
          </motion.section>
        </main>
      </div>
    );
  }

  const isCamera = choice === "camera";

  return (
    <div className="relative min-h-screen overflow-hidden bg-ink text-white">
      <div className="pointer-events-none absolute -left-52 -top-52 h-[40rem] w-[40rem] rounded-full bg-royal/[0.12] blur-3xl" />
      <div className="pointer-events-none absolute -bottom-64 -right-52 h-[40rem] w-[40rem] rounded-full bg-electric/[0.08] blur-3xl" />

      <header className="relative z-10 mx-auto flex max-w-5xl items-center justify-between px-6 py-6 lg:px-8">
        <BrandMark />
        <button
          type="button"
          onClick={resetChoice}
          className="glass inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm text-slate-300 transition hover:border-white/25 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Change input
        </button>
      </header>

      <main className="relative z-10 mx-auto max-w-3xl px-6 pb-24">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center"
        >
          <div className="glass mx-auto mb-5 inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-medium uppercase tracking-[0.24em] text-slate-300">
            <ScanFace className="h-3.5 w-3.5 text-champagne" />
            {isCamera ? "Live Camera input" : "Upload input"}
          </div>
          <h1 className="text-4xl font-medium tracking-[-0.03em] sm:text-5xl">
            {isCamera ? "Position your face" : "Your photo, ready"}
          </h1>
          <p className="mx-auto mt-3 max-w-lg text-base font-light leading-7 text-slate-400">
            {isCamera
              ? "Look straight at the camera in good light, then run the scan."
              : "Choose a clear, well-lit portrait, then run the scan."}
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.15 }}
          className="mt-8"
        >
          {isCamera ? (
            <CameraPreviewPanel />
          ) : (
            <div className="relative w-full overflow-hidden rounded-[2rem] border border-white/10 bg-ink-soft shadow-[0_60px_140px_-60px_rgba(0,0,0,0.9)]">
              {uploadDataUrl ? (
                <img
                  src={uploadDataUrl}
                  alt="Selected photo"
                  decoding="async"
                  className="aspect-[4/5] w-full object-cover sm:aspect-video"
                />
              ) : (
                <label className="group flex aspect-[4/5] w-full cursor-pointer flex-col items-center justify-center gap-4 bg-ink/80 sm:aspect-video">
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) {
                        void handleUploadFile(file);
                      }
                    }}
                  />
                  <div className="flex h-16 w-16 items-center justify-center rounded-full border border-champagne/25 bg-champagne/10 text-champagne transition-transform duration-300 group-hover:scale-110">
                    <ImageUp className="h-7 w-7" />
                  </div>
                  <div className="px-6 text-center">
                    <p className="text-lg font-medium text-white">Upload a photo</p>
                    <p className="mt-1 text-sm font-light text-slate-400">
                      JPG or PNG — it becomes the permanent try-on canvas.
                    </p>
                  </div>
                  <span className="inline-flex h-11 items-center justify-center rounded-full bg-white px-6 text-sm font-semibold tracking-wide text-black transition group-hover:bg-slate-200">
                    Choose photo
                  </span>
                </label>
              )}
            </div>
          )}
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.25 }}
          className="mt-8 flex flex-col items-center gap-4"
        >
          {scanError && (
            <p className="rounded-xl border border-red-400/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">
              {scanError}
            </p>
          )}

          {!scanning && !profileReady && (
            <button
              type="button"
              onClick={isCamera ? handleCameraScan : () => void runScan(uploadDataUrl ?? "", "upload")}
              disabled={!isCamera && !uploadDataUrl}
              className={primaryButtonClass}
            >
              <ScanFace className="h-5 w-5" />
              Run AI Face Scan
            </button>
          )}

          {scanning && (
            <div className="glass w-full max-w-md rounded-2xl p-6">
              <div className="grid gap-4">
                {SCAN_STEPS.map((step, index) => {
                  const Icon = step.icon;
                  const done = profileReady || index < stepIndex;
                  const active = !profileReady && index === stepIndex;
                  return (
                    <div key={step.label} className="flex items-center gap-3">
                      <div
                        className={`flex h-8 w-8 items-center justify-center rounded-full border transition-all duration-300 ${
                          done
                            ? "border-champagne/40 bg-champagne/10 text-champagne"
                            : active
                              ? "border-white/30 bg-white/10 text-white"
                              : "border-white/10 bg-white/5 text-slate-500"
                        }`}
                      >
                        {done ? (
                          <Check className="h-4 w-4" />
                        ) : (
                          <Icon className="h-4 w-4" />
                        )}
                      </div>
                      <p
                        className={`text-sm font-medium ${
                          done ? "text-white" : active ? "text-white" : "text-slate-500"
                        }`}
                      >
                        {step.label}
                      </p>
                      {active && <LoaderCircle className="h-4 w-4 animate-spin text-champagne" />}
                    </div>
                  );
                })}
              </div>
              {profileReady && (
                <p className="mt-5 text-center text-sm font-medium text-champagne">
                  AI profile ready — opening the Try-On Studio…
                </p>
              )}
            </div>
          )}
        </motion.div>
      </main>
    </div>
  );
}

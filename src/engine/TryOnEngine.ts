import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import {
  EMPTY_TRACKING,
  computeVideoTransform,
  lerpRotation,
  type CategoryRenderer,
  type FaceBox,
  type HeadRotation,
  type RendererConfig,
  type RenderView,
  type TrackingSnapshot,
  type Vec3,
  type VideoFrameTransform,
} from "../live/types";
import { INNER_LIP_INDICES, OUTER_LIP_INDICES } from "../live/landmarks";
import { createCategoryRenderer } from "../live/renderers";
import { imageQualityConfig } from "../config/imageQuality";
import { CameraQualityPass } from "./CameraQualityPass";
import { useTryOnEngineStore } from "../store/tryOnEngineStore";
import type {
  EngineBoundingBox,
  EngineFaceAnalysis,
  SkinToneLabel,
  UploadAnalysis,
} from "../store/tryOnEngineStore";
import type { TryOnCategory } from "../store/tryOnStore";

const WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/wasm";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

/**
 * TEMPORARILY set to 1.0 (raw pass-through) to eliminate renderer latency:
 * with 0.15 the EMA kept the lipstick ~6 frames behind the lips during head
 * movement. Reintroduce only minimal smoothing after confirming zero lag.
 */
const LANDMARK_SMOOTHING = 1.0;
/** Head rotation follows detections immediately. */
const ROTATION_SMOOTHING = 1.0;
/** Mouth openness reacts immediately. */
const MOUTH_SMOOTHING = 1.0;
/**
 * Keep rendering the last landmarks through short tracking gaps. Only clear
 * the overlay after 150 ms of continuous loss, then resume tracking.
 */
const TRACKING_HOLD_MS = 150;
/**
 * Max per-landmark velocity prediction step (normalized landmark units).
 * Clamps the one-frame lookahead so a noisy detection cannot jump the lips.
 */
const VELOCITY_PREDICTION_CLAMP = 0.012;

export type PaintSource =
  | { kind: "camera"; video: HTMLVideoElement }
  | { kind: "upload"; image: HTMLImageElement };

export type EngineStatus = "idle" | "loading" | "ready" | "error";

function matrixToRotation(matrix: Float32Array | number[] | undefined): HeadRotation | null {
  if (!matrix || matrix.length < 16) {
    return null;
  }
  const r00 = matrix[0];
  const r10 = matrix[1];
  const r20 = matrix[2];
  const r21 = matrix[6];
  const r22 = matrix[10];

  const roll = Math.atan2(r10, r00);
  const pitch = Math.asin(-r20);
  const yaw = Math.atan2(r21, r22);

  return {
    pitch: (pitch * 180) / Math.PI,
    roll: (roll * 180) / Math.PI,
    yaw: (yaw * 180) / Math.PI,
  };
}

function computeBoundingBox(landmarks: Vec3[], out: FaceBox): FaceBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of landmarks) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  out.x = minX;
  out.y = minY;
  out.width = maxX - minX;
  out.height = maxY - minY;
  return out;
}

function estimateSkinTone(
  image: HTMLImageElement,
  boundingBox: EngineBoundingBox | null,
): SkinToneLabel {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 240 / Math.max(image.width, 1));
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return "Neutral";
  }

  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;

  const region = boundingBox
    ? {
        x: Math.max(0, boundingBox.x * canvas.width + canvas.width * 0.08),
        y: Math.max(0, boundingBox.y * canvas.height + canvas.height * 0.06),
        width: Math.min(
          canvas.width,
          boundingBox.width * canvas.width * 0.6,
        ),
        height: Math.min(
          canvas.height,
          boundingBox.height * canvas.height * 0.5,
        ),
      }
    : {
        x: canvas.width * 0.3,
        y: canvas.height * 0.25,
        width: canvas.width * 0.4,
        height: canvas.height * 0.3,
      };

  let hueX = 0;
  let hueY = 0;
  let totalSat = 0;
  let count = 0;

  for (let y = region.y; y < region.y + region.height; y += 2) {
    for (let x = region.x; x < region.x + region.width; x += 2) {
      const index = (Math.round(y) * canvas.width + Math.round(x)) * 4;
      const r = pixels[index] / 255;
      const g = pixels[index + 1] / 255;
      const b = pixels[index + 2] / 255;

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const delta = max - min;

      if (max < 0.3 || max > 0.97) {
        continue;
      }

      let hue = 0;
      if (delta > 0.02) {
        if (max === r) {
          hue = 60 * (((g - b) / delta) % 6);
        } else if (max === g) {
          hue = 60 * ((b - r) / delta + 2);
        } else {
          hue = 60 * ((r - g) / delta + 4);
        }
        if (hue < 0) {
          hue += 360;
        }
      }

      const sat = max === 0 ? 0 : delta / max;
      const hueRad = (hue * Math.PI) / 180;
      hueX += Math.cos(hueRad) * sat;
      hueY += Math.sin(hueRad) * sat;
      totalSat += sat;
      count += 1;
    }
  }

  if (count === 0) {
    return "Neutral";
  }

  const averageHue = (Math.atan2(hueY, hueX) * 180) / Math.PI;
  const normalizedHue = averageHue < 0 ? averageHue + 360 : averageHue;
  const averageSat = totalSat / count;

  if (averageSat < 0.12) {
    return "Neutral";
  }

  if (normalizedHue > 335 || normalizedHue < 15) {
    return "Cool";
  }

  if (normalizedHue < 55) {
    return "Warm";
  }

  return "Neutral";
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

class TryOnEngine {
  private static instance: TryOnEngine | null = null;

  static getInstance(): TryOnEngine {
    if (!TryOnEngine.instance) {
      TryOnEngine.instance = new TryOnEngine();
    }
    return TryOnEngine.instance;
  }

  constructor() {
    for (let i = 0; i < OUTER_LIP_INDICES.length; i += 1) {
      this.lipOuterBuf.push({ x: 0, y: 0, z: 0 });
    }
    for (let i = 0; i < INNER_LIP_INDICES.length; i += 1) {
      this.lipInnerBuf.push({ x: 0, y: 0, z: 0 });
    }
  }

  private videoLandmarker: FaceLandmarker | null = null;
  private imageLandmarker: FaceLandmarker | null = null;

  private initStatus: EngineStatus = "idle";
  private initError: string | null = null;
  private initPromise: Promise<void> | null = null;

  private renderer: CategoryRenderer | null = null;
  /** GPU post-processing pass (auto exposure, contrast, sharpening, denoise). */
  private qualityPass: CameraQualityPass | null = null;

  /** The canvas the live pipeline renders into (camera mode). */
  private canvas: HTMLCanvasElement | null = null;
  /** The video the tracking loop consumes. */
  private video: HTMLVideoElement | null = null;

  private trackingActive = false;
  private animationFrame = 0;
  private frameCount = 0;
  private lastFpsSample = performance.now();
  private fps = 0;

  /** Latest live snapshot, produced by the loop and consumed by paint. */
  private trackingSnapshot: TrackingSnapshot = EMPTY_TRACKING;
  /** Static snapshot for upload mode (from analyzeImage). */
  private staticTracking: TrackingSnapshot = EMPTY_TRACKING;

  // --- Per-frame scratch buffers (allocated once, reused every frame). ---
  /** Double-buffered EMA landmark arrays (ping-pong, no per-frame allocs). */
  private smoothA: Vec3[] = [];
  private smoothB: Vec3[] = [];
  private prevWrite: Vec3[] = [];
  /** Per-landmark velocity (smoothed delta), used for one-frame lookahead. */
  private velArray: Vec3[] = [];
  /** Reusable lip polygons (predicted positions), 20 points each. */
  private lipOuterBuf: Vec3[] = [];
  private lipInnerBuf: Vec3[] = [];
  private bboxBuf: FaceBox = { x: 0, y: 0, width: 0, height: 0 };
  private viewBuf: RenderView = {
    width: 0,
    height: 0,
    transform: {
      scale: 1,
      offsetX: 0,
      offsetY: 0,
      sourceWidth: 0,
      sourceHeight: 0,
      mirrored: false,
    },
    tracking: null,
  };
  private cachedTransform: VideoFrameTransform | null = null;
  private cachedTransformDims: {
    sw: number;
    sh: number;
    cw: number;
    ch: number;
    mirrored: boolean;
    fit: "cover" | "contain";
  } | null = null;
  private scratchA: { x: number; y: number } = { x: 0, y: 0 };
  private scratchB: { x: number; y: number } = { x: 0, y: 0 };

  // Simple exponential smoothing state.
  private smoothLandmarks: Vec3[] | null = null;
  private smoothRotation: HeadRotation | null = null;
  private lastFaceSeenMs = 0;
  private mouthSmooth = 0;
  private heldMs = 0;
  private lastDetectTimestamp = -1;
  private lastDetectFrameTs = -1;

  /** Debug timing (ms) — detection, landmark processing, canvas paint. */
  private lastDetectMs = 0;
  private lastTrackMs = 0;
  private lastDrawMs = 0;

  private loggedWaitingForVideo = false;
  private loggedDetectError = false;
  private loggedRenderStarted = false;

  getStatus(): EngineStatus {
    return this.initStatus;
  }

  getError(): string | null {
    return this.initError;
  }

  getFps(): number {
    return this.fps;
  }

  getSnapshot(): TrackingSnapshot {
    return this.trackingSnapshot;
  }

  ensureInitialized(): Promise<void> {
    if (this.initStatus === "ready") {
      return Promise.resolve();
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initStatus = "loading";
    this.initPromise = (async () => {
      try {
        const vision = await FilesetResolver.forVisionTasks(WASM_URL);
        const [videoLandmarker, imageLandmarker] = await Promise.all([
          FaceLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
            runningMode: "VIDEO",
            numFaces: 1,
            outputFaceBlendshapes: true,
            outputFacialTransformationMatrixes: true,
          }),
          FaceLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
            runningMode: "IMAGE",
            numFaces: 1,
            outputFacialTransformationMatrixes: true,
          }),
        ]);
        this.videoLandmarker = videoLandmarker;
        this.imageLandmarker = imageLandmarker;
        this.initStatus = "ready";
        if (useTryOnEngineStore.getState().debugMode) {
          console.info("[latency] mediapipe ready — video + image landmarkers initialized");
        }
      } catch (caught) {
        this.initStatus = "error";
        this.initError =
          caught instanceof Error ? caught.message : "Could not initialize the AI engine.";
        this.initPromise = null;
        throw caught;
      }
    })();

    return this.initPromise;
  }

  setCategory(category: TryOnCategory): void {
    this.renderer?.destroy?.();
    this.renderer = createCategoryRenderer(category);
  }

  setConfig(config: RendererConfig): void {
    this.renderer?.setConfig(config);
  }

  /** Attach (or detach with null) the canvas the live loop renders into. */
  attachCanvas(canvas: HTMLCanvasElement | null): void {
    this.canvas = canvas;
  }

  /** Provide static landmarks (upload mode) so paint never uses stale video data. */
  setStaticTracking(landmarks: Vec3[] | null, headRotation: HeadRotation | null): void {
    if (!landmarks) {
      this.staticTracking = EMPTY_TRACKING;
      return;
    }
    this.staticTracking = this.buildDerivedSnapshot(
      landmarks,
      headRotation,
      0,
      performance.now(),
      true,
    );
  }

  startTracking(video: HTMLVideoElement): void {
    this.video = video;
    if (this.trackingActive) {
      return;
    }
    this.trackingActive = true;
    this.frameCount = 0;
    this.lastFpsSample = performance.now();
    this.smoothLandmarks = null;
    this.smoothRotation = null;
    this.lastFaceSeenMs = 0;
    this.heldMs = 0;
    this.mouthSmooth = 0;
    this.lastDetectTimestamp = -1;
    this.lastDetectFrameTs = -1;
    this.loggedWaitingForVideo = false;
    this.loggedDetectError = false;
    this.loggedRenderStarted = false;
    this.animationFrame = requestAnimationFrame(this.loop);
  }

  stopTracking(): void {
    this.trackingActive = false;
    cancelAnimationFrame(this.animationFrame);
  }

  /**
   * Single pipeline per rendered frame:
   * capture -> detect -> smooth -> derive -> render. Runs at rAF rate.
   * Never hides the lipstick: brief tracking gaps keep the last landmarks.
   */
  private loop = (): void => {
    if (!this.trackingActive) {
      return;
    }
    this.animationFrame = requestAnimationFrame(this.loop);

    const canvas = this.canvas;
    const video = this.video;
    if (!canvas) {
      return;
    }
    if (!video || video.readyState < 2 || video.videoWidth === 0) {
      // drawImage is never called until the video has actual frames.
      if (!this.loggedWaitingForVideo) {
        this.loggedWaitingForVideo = true;
        console.error(
          "[13] video NOT ready yet — no video frames (readyState " +
            video?.readyState +
            ", " +
            video?.videoWidth +
            "x" +
            video?.videoHeight +
            ")",
        );
      }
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

    // Never render before initialization completes: without the video
    // landmarker there is nothing to paint and no NOT_READY render attempt
    // should reach the canvas.
    const landmarker = this.videoLandmarker;
    if (!landmarker) {
      return;
    }
    if (!this.loggedRenderStarted) {
      this.loggedRenderStarted = true;
      if (useTryOnEngineStore.getState().debugMode) {
        console.info(
          "[latency] render started: canvas=" +
            width +
            "x" +
            height +
            " video=" +
            video.videoWidth +
            "x" +
            video.videoHeight,
        );
      }
    }

    const now = performance.now();
    this.frameCount += 1;
    if (now - this.lastFpsSample >= 500) {
      this.fps = Math.round((this.frameCount * 1000) / (now - this.lastFpsSample));
      this.frameCount = 0;
      this.lastFpsSample = now;
    }

    const frameTs = video.currentTime * 1000;
    // 1-2. Capture the current frame + run MediaPipe. Detection runs on
    //      every rAF tick that carries a NEW video frame (no throttle, no
    //      gap): the lipstick must always render the newest landmarks in
    //      the very same animation frame as the detection.
    const trackStart = performance.now();
    if (frameTs > this.lastDetectFrameTs) {
      this.lastDetectFrameTs = frameTs;
      const detectionTs = frameTs > this.lastDetectTimestamp ? frameTs : this.lastDetectTimestamp + 1;
      this.lastDetectTimestamp = detectionTs;

      const detectStart = performance.now();
      let detection;
      try {
        detection = landmarker.detectForVideo(video, detectionTs);
        this.lastDetectMs = performance.now() - detectStart;

        // 3. Update landmarks (raw) with simple exponential smoothing.
        this.processDetection(detection, now);
      } catch (detectError) {
        // A failed detection never blocks the preview: keep the last
        // landmarks and paint the video frame regardless — but the reason
        // is printed loudly, once, so a failing stage is never silent.
        if (!this.loggedDetectError) {
          this.loggedDetectError = true;
          console.error("[12] detectForVideo threw:", detectError);
        }
        this.lastDetectMs = performance.now() - detectStart;
      }
    }
    this.lastTrackMs = performance.now() - trackStart;

    // 5-6. Render the active category + display the frame.
    const drawStart = performance.now();
    this.renderFrame(ctx, width, height, { kind: "camera", video });
    this.lastDrawMs = performance.now() - drawStart;

    // Latency diagnostics (debugMode only, ~2 logs/sec): if landmarkAge
    // stays above one frame interval, the lag is upstream of paint.
    if (useTryOnEngineStore.getState().debugMode && this.frameCount % 30 === 0) {
      console.info(
        "[latency] canvas=" +
          width +
          "x" +
          height +
          " video=" +
          video.videoWidth +
          "x" +
          video.videoHeight +
          " mediaPipeFrameTs=" +
          frameTs.toFixed(1) +
          "ms renderTs=" +
          now.toFixed(1) +
          "ms frameDelta=" +
          (frameTs - this.lastDetectFrameTs).toFixed(1) +
          "ms landmarkAge=" +
          (now - this.trackingSnapshot.timestamp).toFixed(1) +
          "ms detect=" +
          this.lastDetectMs.toFixed(1) +
          "ms track=" +
          this.lastTrackMs.toFixed(1) +
          "ms draw=" +
          this.lastDrawMs.toFixed(1) +
          "ms",
      );
    }
  };

  /**
   * Feed one detection result into the smoothing + derived-geometry pipeline.
   * Zero per-frame allocations: landmarks are smoothed in place into a
   * double buffer, velocity is tracked per landmark for one-frame lookahead.
   */
  private processDetection(
    detection: {
      faceLandmarks?: { x: number; y: number; z?: number }[][];
      facialTransformationMatrixes?: { data: number[] | Float32Array }[];
      faceBlendshapes?: { categories: { categoryName: string; score: number }[] }[];
    },
    now: number,
  ): void {
    const rawLm = detection.faceLandmarks?.[0] ?? null;

    let rawRotation: HeadRotation | null = null;
    const matrix = detection.facialTransformationMatrixes?.[0]?.data;
    if (matrix) {
      rawRotation = matrixToRotation(matrix);
    }

    let mouthBlendshape = 0;
    const categories = detection.faceBlendshapes?.[0]?.categories;
    if (categories) {
      for (let i = 0; i < categories.length; i += 1) {
        if (categories[i].categoryName === "mouthOpen") {
          mouthBlendshape = categories[i].score;
          break;
        }
      }
    }

    if (rawLm) {
      const reacquired = this.lastFaceSeenMs > 0 && now - this.lastFaceSeenMs > 40;
      this.lastFaceSeenMs = now;
      this.heldMs = 0;

      this.updateSmoothed(rawLm, reacquired);

      if (rawRotation) {
        this.smoothRotation = this.smoothRotation
          ? lerpRotation(this.smoothRotation, rawRotation, ROTATION_SMOOTHING)
          : { ...rawRotation };
      } else {
        this.smoothRotation = null;
      }

      // 4. Update the lip polygon and derived geometry for THIS frame.
      this.trackingSnapshot = this.buildDerivedSnapshot(
        this.smoothLandmarks as Vec3[],
        this.smoothRotation,
        mouthBlendshape,
        now,
        false,
      );
    } else {
      // Brief tracking loss: keep rendering the last landmarks. Only clear
      // the overlay after TRACKING_HOLD_MS of continuous loss.
      this.heldMs = now - this.lastFaceSeenMs;
      if (this.heldMs > TRACKING_HOLD_MS) {
        this.trackingSnapshot = { ...EMPTY_TRACKING, timestamp: now };
        this.smoothLandmarks = null;
        this.smoothRotation = null;
      }
    }
  }

  /**
   * In-place EMA into a ping-pong buffer, tracking per-landmark velocity.
   * No arrays or objects are allocated.
   */
  private updateSmoothed(raw: { x: number; y: number; z?: number }[], reacquired: boolean): void {
    const count = raw.length;
    const current = this.smoothLandmarks;
    const needsInit = reacquired || !current || current.length !== count;

    if (needsInit) {
      if (this.smoothA.length !== count) {
        this.smoothA = this.makeVecArray(count);
        this.smoothB = this.makeVecArray(count);
        this.velArray = this.makeVecArray(count);
      }
      const target = this.smoothA;
      for (let i = 0; i < count; i += 1) {
        target[i].x = raw[i].x;
        target[i].y = raw[i].y;
        target[i].z = raw[i].z ?? 0;
        this.velArray[i].x = 0;
        this.velArray[i].y = 0;
        this.velArray[i].z = 0;
      }
      this.smoothLandmarks = target;
      this.prevWrite = this.smoothB;
      return;
    }

    const target = this.prevWrite;
    const alpha = LANDMARK_SMOOTHING;
    for (let i = 0; i < count; i += 1) {
      const cur = current[i];
      const tgt = target[i];
      const rawPoint = raw[i];
      const vel = this.velArray[i];
      const rawZ = rawPoint.z ?? 0;
      tgt.x = cur.x + (rawPoint.x - cur.x) * alpha;
      vel.x = tgt.x - cur.x;
      tgt.y = cur.y + (rawPoint.y - cur.y) * alpha;
      vel.y = tgt.y - cur.y;
      tgt.z = cur.z + (rawZ - cur.z) * alpha;
      vel.z = tgt.z - cur.z;
    }
    this.smoothLandmarks = target;
    this.prevWrite = current;
  }

  private makeVecArray(count: number): Vec3[] {
    const array: Vec3[] = [];
    for (let i = 0; i < count; i += 1) {
      array.push({ x: 0, y: 0, z: 0 });
    }
    return array;
  }

  /**
   * Recalculate the per-frame derived geometry: lip polygons, mouth opening,
   * eye centers, nose bridge, bounding box. All output arrays are reused
   * scratch buffers — nothing is allocated per frame. Lip polygons are
   * predicted one frame ahead (smooth + velocity) so the lipstick stays
   * attached to the lips during movement despite throttled detection.
   */
  private buildDerivedSnapshot(
    landmarks: Vec3[],
    headRotation: HeadRotation | null,
    mouthBlendshape: number,
    timestamp: number,
    staticMode: boolean,
  ): TrackingSnapshot {
    const predict = !staticMode && this.velArray.length === landmarks.length;

    const fillPoly = (indices: number[], out: Vec3[]): void => {
      for (let i = 0; i < indices.length; i += 1) {
        const src = landmarks[indices[i]];
        const p = out[i];
        if (predict) {
          const vel = this.velArray[indices[i]];
          let dx = vel.x;
          let dy = vel.y;
          let dz = vel.z;
          const magnitude = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (magnitude > VELOCITY_PREDICTION_CLAMP) {
            const scale = VELOCITY_PREDICTION_CLAMP / magnitude;
            dx *= scale;
            dy *= scale;
            dz *= scale;
          }
          p.x = src.x + dx;
          p.y = src.y + dy;
          p.z = src.z + dz;
        } else {
          p.x = src.x;
          p.y = src.y;
          p.z = src.z;
        }
      }
    };

    fillPoly(OUTER_LIP_INDICES, this.lipOuterBuf);
    fillPoly(INNER_LIP_INDICES, this.lipInnerBuf);

    const top = landmarks[13];
    const bottom = landmarks[14];
    const outerTop = landmarks[61];
    const outerBottom = landmarks[291];
    let mouthTarget = 0;
    if (top && bottom && outerTop && outerBottom) {
      const outerHeight = Math.max(1e-5, Math.abs(outerBottom.y - outerTop.y));
      const innerHeight = Math.max(0, bottom.y - top.y);
      mouthTarget = clamp01((innerHeight / outerHeight - 0.12) / 0.32);
    }
    mouthTarget = Math.max(mouthTarget, mouthBlendshape);

    this.mouthSmooth = staticMode
      ? mouthTarget
      : this.mouthSmooth + (mouthTarget - this.mouthSmooth) * MOUTH_SMOOTHING;

    computeBoundingBox(landmarks, this.bboxBuf);

    return {
      faceDetected: true,
      landmarks,
      rawLandmarks: null,
      headRotation,
      blendshapes: null,
      lipOuter: this.lipOuterBuf,
      lipInner: this.lipInnerBuf,
      mouthOpen: this.mouthSmooth,
      leftEye: landmarks[468] ?? null,
      rightEye: landmarks[473] ?? null,
      noseBridge: landmarks[168] ?? null,
      boundingBox: this.bboxBuf,
      timestamp,
    };
  }

  /**
   * Paint one frame. Camera uses the live snapshot produced by the loop in
   * the same tick; upload uses the static snapshot. The video/image fit
   * transform is cached and only recomputed when sizes actually change.
   */
  renderFrame(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    source: PaintSource,
  ): void {
    if (width <= 0 || height <= 0) {
      return;
    }
    ctx.clearRect(0, 0, width, height);

    let transform;
    if (source.kind === "camera") {
      const video = source.video;
      if (!video || video.readyState < 2 || video.videoWidth === 0) {
        return;
      }
      // Mirrored selfie preview — the only horizontal flip in the whole
      // pipeline (2D paint flip). No CSS scaleX(-1), no canvas flip elsewhere,
      // no WebGL/Three.js mirror: the glasses overlay renders in the same
      // mirrored coordinate system with an identity projection. The mirrored
      // transform is fed to every renderer, so overlays stay aligned with the
      // painted frame.
      transform = this.getCachedTransform(width, height, video.videoWidth, video.videoHeight, true);
      ctx.save();
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(
        video,
        transform.offsetX,
        transform.offsetY,
        video.videoWidth * transform.scale,
        video.videoHeight * transform.scale,
      );
      ctx.restore();
    } else {
      const image = source.image;
      if (!image || image.width === 0) {
        return;
      }
      // Unlike the live camera (a selfie feed, expected mirrored), an
      // uploaded photo has no "mirror" convention — flipping it just
      // shows the user's own photo backwards. The transform's `mirrored`
      // flag still propagates to every renderer's point projection, so
      // overlays stay aligned with the face however this is drawn.
      //
      // "contain" (not "cover"): the canvas box's aspect ratio rarely
      // matches an uploaded portrait's, so filling+cropping ("cover") was
      // cutting the top of the head off and pushing the glasses anchor
      // outside the visible frame. "contain" fits the whole photo inside
      // the box (letterboxed) so nothing is cropped.
      transform = this.getCachedTransform(width, height, image.width, image.height, false, "contain");
      ctx.drawImage(
        image,
        transform.offsetX,
        transform.offsetY,
        image.width * transform.scale,
        image.height * transform.scale,
      );
    }

    const tracking = source.kind === "camera" ? this.trackingSnapshot : this.staticTracking;

    this.viewBuf.width = width;
    this.viewBuf.height = height;
    this.viewBuf.transform = transform;
    this.viewBuf.tracking = tracking;
    this.viewBuf.video = source.kind === "camera" ? source.video : null;
    this.viewBuf.image = source.kind === "upload" ? source.image : null;
    this.renderer?.draw(ctx, this.viewBuf);

    if (useTryOnEngineStore.getState().debugMode) {
      this.drawDebugOverlay(ctx, this.viewBuf);
    }

    if (imageQualityConfig.enabled) {
      this.qualityPass ??= new CameraQualityPass();
      const output = this.qualityPass.apply(ctx.canvas, width, height, imageQualityConfig);
      if (output) {
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(output, 0, 0);
      }
    }
  }

  private getCachedTransform(
    canvasWidth: number,
    canvasHeight: number,
    sourceWidth: number,
    sourceHeight: number,
    mirrored: boolean,
    fit: "cover" | "contain" = "cover",
  ): VideoFrameTransform {
    const cached = this.cachedTransformDims;
    if (
      cached &&
      cached.sw === sourceWidth &&
      cached.sh === sourceHeight &&
      cached.cw === canvasWidth &&
      cached.ch === canvasHeight &&
      cached.mirrored === mirrored &&
      cached.fit === fit &&
      this.cachedTransform
    ) {
      return this.cachedTransform;
    }
    this.cachedTransform = computeVideoTransform(
      sourceWidth,
      sourceHeight,
      canvasWidth,
      canvasHeight,
      mirrored,
      fit,
    );
    this.cachedTransformDims = {
      sw: sourceWidth,
      sh: sourceHeight,
      cw: canvasWidth,
      fit,
      ch: canvasHeight,
      mirrored,
    };
    return this.cachedTransform;
  }

  /** Project a normalized point into the canvas using a reusable buffer. */
  private projectXY(
    x: number,
    y: number,
    transform: VideoFrameTransform,
    out: { x: number; y: number },
  ): { x: number; y: number } {
    const sourceX = transform.mirrored ? 1 - x : x;
    out.x = transform.offsetX + sourceX * transform.sourceWidth * transform.scale;
    out.y = transform.offsetY + y * transform.sourceHeight * transform.scale;
    return out;
  }

  /** Developer overlay: face mesh, lip polygons, key points, pose axes, HUD. */
  private drawDebugOverlay(ctx: CanvasRenderingContext2D, view: RenderView): void {
    const { tracking, transform } = view;
    if (!tracking?.faceDetected || !tracking.landmarks) {
      return;
    }

    const landmarks = tracking.landmarks;

    // Bounding box.
    const box = tracking.boundingBox;
    if (box) {
      const topLeft = this.projectXY(box.x, box.y, transform, this.scratchA);
      const bottomRight = this.projectXY(
        box.x + box.width,
        box.y + box.height,
        transform,
        this.scratchB,
      );
      ctx.strokeStyle = "rgba(250,204,21,0.8)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(topLeft.x, topLeft.y, bottomRight.x - topLeft.x, bottomRight.y - topLeft.y);
    }

    // All 478 landmarks.
    ctx.fillStyle = "rgba(34,211,238,0.7)";
    for (const point of landmarks) {
      const p = this.projectXY(point.x, point.y, transform, this.scratchA);
      ctx.fillRect(p.x - 1, p.y - 1, 2, 2);
    }

    // Lip polygons.
    const strokePoly = (points: Vec3[] | null, color: string) => {
      if (!points || points.length === 0) {
        return;
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      points.forEach((point, index) => {
        const p = this.projectXY(point.x, point.y, transform, this.scratchA);
        if (index === 0) {
          ctx.moveTo(p.x, p.y);
        } else {
          ctx.lineTo(p.x, p.y);
        }
      });
      ctx.closePath();
      ctx.stroke();
    };
    strokePoly(tracking.lipOuter, "rgba(244,114,182,0.95)");
    strokePoly(tracking.lipInner, "rgba(167,139,250,0.95)");

    // Eye centers (iris) + nose bridge.
    const cross = (point: Vec3 | null, color: string, radius: number) => {
      if (!point) {
        return;
      }
      const p = this.projectXY(point.x, point.y, transform, this.scratchA);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(p.x - radius, p.y);
      ctx.lineTo(p.x + radius, p.y);
      ctx.moveTo(p.x, p.y - radius);
      ctx.lineTo(p.x, p.y + radius);
      ctx.stroke();
    };
    cross(tracking.leftEye, "rgba(250,204,21,0.95)", 5);
    cross(tracking.rightEye, "rgba(250,204,21,0.95)", 5);
    cross(tracking.noseBridge, "rgba(248,113,113,0.95)", 4);

    // Lip center point.
    if (tracking.lipOuter && tracking.lipOuter.length > 0) {
      let centerX = 0;
      let centerY = 0;
      for (const point of tracking.lipOuter) {
        centerX += point.x;
        centerY += point.y;
      }
      const lipCenter = this.projectXY(
        centerX / tracking.lipOuter.length,
        centerY / tracking.lipOuter.length,
        transform,
        this.scratchB,
      );
      ctx.strokeStyle = "rgba(251,191,36,0.95)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(lipCenter.x, lipCenter.y, 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(lipCenter.x - 2.5, lipCenter.y);
      ctx.lineTo(lipCenter.x + 2.5, lipCenter.y);
      ctx.moveTo(lipCenter.x, lipCenter.y - 2.5);
      ctx.lineTo(lipCenter.x, lipCenter.y + 2.5);
      ctx.stroke();
    }

    // Head pose axes from the nose bridge.
    const nose = tracking.noseBridge;
    const rotation = tracking.headRotation;
    if (nose && rotation) {
      const origin = this.projectXY(nose.x, nose.y, transform, this.scratchA);
      const length = (box?.width ?? 0.25) * view.width * 0.28;
      const yawRad = (rotation.yaw * Math.PI) / 180;
      const pitchRad = (rotation.pitch * Math.PI) / 180;
      const rollRad = (rotation.roll * Math.PI) / 180;
      const cosR = Math.cos(rollRad);
      const sinR = Math.sin(rollRad);
      const cosP = Math.cos(pitchRad);
      const sinP = Math.sin(pitchRad);
      const cosY = Math.cos(yawRad);
      const sinY = Math.sin(yawRad);

      const axes = [
        {
          color: "rgba(248,113,113,0.95)",
          x: cosR * cosY + sinR * sinP * sinY,
          y: sinR * cosP,
        },
        {
          color: "rgba(74,222,128,0.95)",
          x: -sinR * cosY + cosR * sinP * sinY,
          y: cosR * cosP,
        },
        {
          color: "rgba(96,165,250,0.95)",
          x: cosP * sinY,
          y: -sinP,
        },
      ];
      for (const axis of axes) {
        ctx.strokeStyle = axis.color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(origin.x, origin.y);
        ctx.lineTo(origin.x + axis.x * length, origin.y + axis.y * length);
        ctx.stroke();
      }
    }

    // HUD.
    ctx.fillStyle = "rgba(8,8,16,0.55)";
    ctx.fillRect(0, 0, 340, 122);
    ctx.font = "11px ui-monospace, monospace";
    ctx.fillStyle = "#7dd3fc";
    ctx.fillText("yaw    " + rotation?.yaw.toFixed(1).padStart(6, " ") + "°", 8, 16);
    ctx.fillStyle = "#86efac";
    ctx.fillText("pitch  " + rotation?.pitch.toFixed(1).padStart(6, " ") + "°", 8, 30);
    ctx.fillStyle = "#fda4af";
    ctx.fillText("roll   " + rotation?.roll.toFixed(1).padStart(6, " ") + "°", 8, 44);
    ctx.fillStyle = "#e9d5ff";
    ctx.fillText("mouth  " + tracking.mouthOpen.toFixed(2).padStart(6, " "), 8, 58);
    ctx.fillStyle = "#a5f3fc";
    ctx.fillText(
      "hold " + this.heldMs.toString().padStart(5, " ") + "ms · " + landmarks.length + " pts · " + this.fps + " fps",
      8,
      74,
    );
    ctx.fillStyle = "#fcd34d";
    ctx.fillText(
      "detect " + this.lastDetectMs.toFixed(1).padStart(5, " ") + " · track " + this.lastTrackMs.toFixed(1).padStart(4, " ") + " · draw " + this.lastDrawMs.toFixed(1).padStart(5, " ") + "ms",
      8,
      90,
    );
    ctx.fillStyle = "#f9a8d4";
    ctx.fillText(
      "react " + useTryOnEngineStore.getState().debugReactRenders.toString().padStart(5, " ") + " renders",
      8,
      106,
    );
  }

  async analyzeImage(dataUrl: string): Promise<UploadAnalysis | null> {
    await this.ensureInitialized();

    const image = new Image();
    image.src = dataUrl;
    await image.decode();

    const landmarker = this.imageLandmarker;
    if (!landmarker) {
      throw new Error("AI engine is not initialized.");
    }

    const detection = landmarker.detect(image);
    const landmarksRaw = detection.faceLandmarks?.[0];
    if (!landmarksRaw) {
      return null;
    }

    const landmarks = landmarksRaw.map((point) => ({
      x: point.x,
      y: point.y,
      z: point.z ?? 0,
    })) as Vec3[];

    const matrix = detection.facialTransformationMatrixes?.[0]?.data;
    const headRotation = matrixToRotation(matrix);
    const boundingBox = computeBoundingBox(landmarks, {
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    });
    const skinTone = estimateSkinTone(image, boundingBox);

    const faceAnalysis: EngineFaceAnalysis = {
      boundingBox,
      confidence: null,
      headRotation,
    };

    return {
      faceLandmarks: landmarks,
      lipLandmarks: {
        outer: OUTER_LIP_INDICES.map((index) => landmarks[index]),
        inner: INNER_LIP_INDICES.map((index) => landmarks[index]),
      },
      faceAnalysis,
      skinTone,
    };
  }

  /**
   * Teardown for a normal navigation leave. Stops tracking, detaches the
   * canvas and releases per-renderer GPU/texture resources — but KEEPS the
   * MediaPipe landmarkers and the "ready" status alive. Re-creating the
   * FaceLandmarker is the single slowest step of the whole pipeline
   * (model load + GPU compile, ~1s); a singleton app that returns to the
   * scan page should never pay it again. The landmarkers are released only
   * by disposeAll().
   */
  dispose(): void {
    this.stopTracking();
    this.canvas = null;
    this.renderer?.destroy?.();
    this.renderer = null;
    this.qualityPass?.dispose();
    this.qualityPass = null;
    this.trackingSnapshot = EMPTY_TRACKING;
    this.staticTracking = EMPTY_TRACKING;
  }

  /** Full teardown — also frees the MediaPipe landmarkers + GPU memory. */
  disposeAll(): void {
    this.dispose();
    this.videoLandmarker?.close();
    this.videoLandmarker = null;
    this.imageLandmarker?.close();
    this.imageLandmarker = null;
    this.initStatus = "idle";
    this.initPromise = null;
  }
}

export const tryOnEngine = TryOnEngine.getInstance();

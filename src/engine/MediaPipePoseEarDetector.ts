import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import type {
  EarDetector,
  EarTrackingInput,
  EarTrackingResult,
  EarState,
  FaceSignals,
} from "./EarTrackingEngine";
import { OCCLUDE_HIDE_DEG, computeFaceSignals } from "./EarTrackingEngine";

/**
 * Real-model ear detector: MediaPipe Pose Landmarker (BlazePose).
 *
 * The Face Landmarker is used only for head pose, face scale and face
 * rotation; ear POSITIONS come from the pose model's actual ear landmarks
 * (indices 7 = left ear, 8 = right ear) — nothing is invented or estimated
 * from FaceMesh side landmarks. This module lives in its own chunk (it is
 * imported dynamically by `EarringsRenderer`) so MediaPipe never reaches
 * the static bundle.
 *
 * Cost control (FPS): pose inference is throttled to every Nth frame — the
 * engine's per-ear EMA bridges the gaps. When the head is turned so far
 * that both ears are occluded, inference is skipped entirely.
 *
 * Swappable later: a MediaPipe Tasks variant, TensorFlow.js or ONNX model
 * only needs to implement `EarDetector`; nothing else changes.
 */

const WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/wasm";
const POSE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task";

const POSE_LEFT_EAR = 7;
const POSE_RIGHT_EAR = 8;
/** Pose landmark quality gates (0..1 each). */
const POSE_MIN_VISIBILITY = 0.4;
const POSE_MIN_PRESENCE = 0.5;
/** Pose inference runs every Nth frame; engine EMA fills the gaps. */
const POSE_EVERY_N_FRAMES = 3;
/** Monotonic timestamp step for static images (video mode needs rising ts). */
const STATIC_TS_STEP_MS = 33.4;
/** Ear must sit this far (fraction of face width) from the face center at minimum. */
const MIN_EAR_DIST_FACE_W = 0.15;
/** ...and at most this far, to reject pose landmarks that jumped elsewhere. */
const MAX_EAR_DIST_FACE_W = 1.1;

type PoseEar = {
  x: number;
  y: number;
  z: number;
  visibility: number;
  presence: number;
};

export class MediaPipePoseEarDetector implements EarDetector {
  readonly id = "ear-mediapipe-pose-1.0";

  private landmarker: PoseLandmarker | null = null;
  private loadPromise: Promise<void> | null = null;
  private lastPose: { left: PoseEar | null; right: PoseEar | null } | null = null;
  private lastTs = -1;
  private framesSincePose = POSE_EVERY_N_FRAMES;
  private loggedError = false;

  /** Load the model in the background; safe to call every frame. */
  ensureLoaded(): Promise<void> {
    if (this.landmarker) {
      return Promise.resolve();
    }
    if (this.loadPromise) {
      return this.loadPromise;
    }
    this.loadPromise = (async () => {
      try {
        const vision = await FilesetResolver.forVisionTasks(WASM_URL);
        this.landmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate: "GPU" },
          runningMode: "VIDEO",
          numPoses: 1,
        });
      } catch (caught) {
        this.loadPromise = null;
        this.landmarker = null;
        if (!this.loggedError) {
          this.loggedError = true;
          console.error("[ear-tracking] Pose Landmarker init failed:", caught);
        }
        throw caught;
      }
    })();
    return this.loadPromise;
  }

  detect(input: EarTrackingInput): EarTrackingResult {
    const signals = computeFaceSignals(input);
    void this.ensureLoaded();

    // Skip pose inference when the head is turned past both ears — nothing
    // can be seen; the engine keeps the previous (hidden) state.
    const anyEarCouldBeVisible =
      !signals.usable || signals.turnDeg < OCCLUDE_HIDE_DEG;

    const source = input.video ?? input.image ?? null;
    if (this.landmarker && source && anyEarCouldBeVisible) {
      if (source instanceof HTMLVideoElement) {
        this.framesSincePose += 1;
        if (this.framesSincePose >= POSE_EVERY_N_FRAMES || this.lastPose === null) {
          this.framesSincePose = 0;
          this.runPose(this.landmarker, source, signals);
        }
      } else if (this.lastPose === null) {
        // Static upload: pixels never change — detect once.
        this.runPose(this.landmarker, source, signals);
      }
    }

    const left = this.composeSide("left", signals);
    const right = this.composeSide("right", signals);
    return {
      left,
      right,
      headPose: { yaw: signals.yaw, pitch: signals.pitch, roll: signals.roll },
    };
  }

  /** Synchronous pose inference on the current source frame. */
  private runPose(
    landmarker: PoseLandmarker,
    source: HTMLVideoElement | HTMLImageElement,
    signals: FaceSignals,
  ): void {
    let ts: number;
    if (source instanceof HTMLVideoElement) {
      ts = source.currentTime * 1000;
      if (ts <= this.lastTs) {
        ts = this.lastTs + 1;
      }
    } else {
      ts = this.lastTs < 0 ? 0 : this.lastTs + STATIC_TS_STEP_MS;
    }
    this.lastTs = ts;

    try {
      const result = landmarker.detectForVideo(source, ts);
      const pose = result.landmarks[0] ?? null;
      this.lastPose = {
        left: pose ? this.validEar(pose[POSE_LEFT_EAR], signals) : null,
        right: pose ? this.validEar(pose[POSE_RIGHT_EAR], signals) : null,
      };
    } catch (caught) {
      // Keep the last good pose; the engine's EMA bridges the gap.
      if (!this.loggedError) {
        this.loggedError = true;
        console.error("[ear-tracking] Pose detectForVideo threw:", caught);
      }
    }
  }

  /** Gate a pose ear landmark: presence, visibility, frame bounds, plausible
   *  distance from the face center (rejects landmarks that jumped off the
   *  head onto a hand or background object). */
  private validEar(
    landmark: { x: number; y: number; z?: number; visibility?: number; presence?: number } | undefined,
    signals: FaceSignals,
  ): PoseEar | null {
    if (!landmark) {
      return null;
    }
    const visibility = landmark.visibility ?? 0;
    const presence = landmark.presence ?? 0;
    if (visibility < POSE_MIN_VISIBILITY || presence < POSE_MIN_PRESENCE) {
      return null;
    }
    if (
      landmark.x < -0.05 ||
      landmark.x > 1.05 ||
      landmark.y < -0.05 ||
      landmark.y > 1.05
    ) {
      return null;
    }

    if (signals.usable) {
      const cheekL = signals.cheekCenterL;
      const cheekR = signals.cheekCenterR;
      if (cheekL && cheekR) {
        const faceCenterX = (cheekL.x + cheekR.x) / 2;
        const faceCenterY = (cheekL.y + cheekR.y) / 2;
        const d = Math.hypot(landmark.x - faceCenterX, landmark.y - faceCenterY);
        const distW = d / signals.faceW;
        if (distW < MIN_EAR_DIST_FACE_W || distW > MAX_EAR_DIST_FACE_W) {
          return null;
        }
      }
    }

    return {
      x: landmark.x,
      y: landmark.y,
      z: landmark.z ?? 0,
      visibility,
      presence,
    };
  }

  private composeSide(
    side: "left" | "right",
    signals: FaceSignals,
  ): EarState {
    const pose = this.lastPose?.[side] ?? null;
    const earIsBehind = signals.turnLeft === (side === "left");

    if (!pose || !signals.usable) {
      return {
        visible: false,
        confidence: 0,
        anchor: { x: 0.5, y: 0.5, z: 0 },
        lobe: { x: 0.5, y: 0.5, z: 0 },
        rotation: signals.roll,
        scale: signals.faceW,
        opacity: 0,
      };
    }

    const turnedAway =
      signals.turnDeg >= OCCLUDE_HIDE_DEG && earIsBehind;
    const visible = !turnedAway;

    const turnPenalty = Math.min(100, signals.turnDeg * 0.9);
    const confidence = Math.round(
      Math.max(
        visible ? 10 : 0,
        Math.min(99, (pose.visibility * 0.7 + pose.presence * 0.3) * 100 - turnPenalty),
      ),
    );

    return {
      visible,
      confidence,
      // Raw pose ear landmark — the ENGINE refines this into the virtual
      // earlobe (FaceMesh ear-region landmarks + head pose) and smooths it.
      anchor: {
        x: pose.x,
        y: pose.y,
        z: pose.z,
      },
      lobe: { x: pose.x, y: pose.y, z: pose.z },
      rotation: signals.roll,
      scale: signals.faceW,
      opacity: visible ? 1 : 0,
    };
  }
}

/** Factory entry point — keeps the class swappable behind `EarDetector`. */
export function createPoseEarDetector(): EarDetector {
  return new MediaPipePoseEarDetector();
}

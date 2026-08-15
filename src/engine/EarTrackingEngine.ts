import type { HeadRotation, Vec3 } from "../live/types";
import type { FaceGeometryMetrics } from "../services/faceAnalysisService";
import { analyzeFaceGeometry } from "../services/faceAnalysisService";

/**
 * Ear Tracking Engine
 * -------------------
 * Dedicated module responsible ONLY for locating the ears. The MediaPipe
 * Face Landmarker is used for head pose, face scale and face rotation, and
 * (in `computeVirtualEarlobe`) to SIZE the virtual earlobe from its
 * ear-region landmarks — ear POSITIONS come from the pose model alone.
 *
 * Pipeline:
 *   Camera -> MediaPipe Face Landmarker -> Head Pose -> Ear Tracking Engine
 *                                                      -> Earrings Renderer
 *
 * Architecture: the engine consumes a replaceable `EarDetector`. The
 * shipped detector is a REAL model — MediaPipe Pose Landmarker (BlazePose),
 * which detects actual ear landmarks (indices 7 and 8). It is loaded
 * lazily from a separate chunk (`MediaPipePoseEarDetector.ts`) so the
 * static bundle never parses MediaPipe code. A different model (MediaPipe
 * Tasks variant, TensorFlow or ONNX) can be swapped in via `setDetector`
 * without touching `EarringsRenderer` or any consumer of `EarTrackingResult`.
 *
 * Temporal behaviour lives in the engine, not the detector:
 *  - per-ear EMA smoothing (no visible lag, independent per side),
 *  - per-ear visibility hysteresis (an ear only hides after several
 *    consecutive lost frames, and reappears instantly),
 *  - ears are tracked independently — coordinates are never mirrored.
 */

export interface EarState {
  visible: boolean;
  /** 0..100 — detection quality for this ear this frame. */
  confidence: number;
  /** Earlobe anchor, normalized to the source frame (x, y) + head-local z.
   *  This is the FINAL value renderers draw (smoothed by the engine). */
  anchor: { x: number; y: number; z: number };
  /** Computed earlobe for THIS frame, before smoothing (debug only). Drawn
   *  green; shows the raw estimate that `anchor` is smoothed from. */
  lobe: { x: number; y: number; z: number };
  /** Ear tilt in degrees (head roll), for the earring hang. */
  rotation: number;
  /** Ear size reference: face width as a fraction of source-frame width. */
  scale: number;
  /** Visibility fade opacity (0 = hidden, 1 = fully visible). Used for
   *  smooth 120ms fade in/out — never instant pop. */
  opacity: number;
}

export interface EarTrackingResult {
  left: EarState;
  right: EarState;
  headPose: {
    yaw: number;
    pitch: number;
    roll: number;
  };
}

export interface EarTrackingInput {
  /** Face Landmarker output — used only for head pose / face scale. */
  landmarks: Vec3[];
  /** Head rotation from the Face Landmarker (degrees). */
  headRotation?: HeadRotation | null;
  /** Optional precomputed geometry — analyzed from landmarks when absent. */
  geometry?: FaceGeometryMetrics | null;
  /** Live camera frame (camera mode) for the ear detector. */
  video?: HTMLVideoElement | null;
  /** Static source image (upload mode) for the ear detector. */
  image?: HTMLImageElement | null;
}

/** Replaceable ear locator. Detectors stay stateless: the engine owns
 *  smoothing, visibility hysteresis and per-side independence. */
export interface EarDetector {
  readonly id: string;
  detect(input: EarTrackingInput): EarTrackingResult;
}

export const EMPTY_EAR_TRACKING: EarTrackingResult = {
  left: { visible: false, confidence: 0, anchor: { x: 0.5, y: 0.5, z: 0 }, lobe: { x: 0.5, y: 0.5, z: 0 }, rotation: 0, scale: 0, opacity: 0 },
  right: { visible: false, confidence: 0, anchor: { x: 0.5, y: 0.5, z: 0 }, lobe: { x: 0.5, y: 0.5, z: 0 }, rotation: 0, scale: 0, opacity: 0 },
  headPose: { yaw: 0, pitch: 0, roll: 0 },
};

const POSITION_SMOOTHING = 0.75;
const ROTATION_SMOOTHING = 0.7;
const SCALE_SMOOTHING = 0.8;
/** An ear must be lost this many consecutive frames before it hides (anti-flicker). */
const HIDE_AFTER_FRAMES = 3;
/** Fade in/out duration in milliseconds — smooth, never instant pop. */
const FADE_DURATION_MS = 120;

type EmaSide = { x: number; y: number; z: number; rotation: number; scale: number };
type FadeSide = { targetVisible: boolean; opacity: number; lastTime: number };

/**
 * Stateful tracker: detector output -> per-ear EMA smoothing + visibility
 * hysteresis. Detector-agnostic — swap the detector without touching this.
 */
export class EarTrackingEngine {
  private detector: EarDetector | null;
  private ema: { initialized: boolean; left: EmaSide; right: EmaSide };
  private invisibleFrames = { left: 0, right: 0 };
  private fade: { left: FadeSide; right: FadeSide };
  private last: EarTrackingResult | null = null;

  constructor(detector: EarDetector | null = null) {
    this.detector = detector;
    this.ema = {
      initialized: false,
      left: { x: 0, y: 0, z: 0, rotation: 0, scale: 0 },
      right: { x: 0, y: 0, z: 0, rotation: 0, scale: 0 },
    };
    const now = performance.now();
    this.fade = {
      left: { targetVisible: false, opacity: 0, lastTime: now },
      right: { targetVisible: false, opacity: 0, lastTime: now },
    };
  }

  get detectorId(): string | null {
    return this.detector?.id ?? null;
  }

  /** Replace the ear locator (MediaPipe Tasks / TensorFlow / ONNX later). */
  setDetector(detector: EarDetector): void {
    this.detector = detector;
    this.reset();
  }

  /** Feed one frame; returns the smoothed tracking result. */
  update(input: EarTrackingInput): EarTrackingResult {
    if (!this.detector) {
      return EMPTY_EAR_TRACKING;
    }
    const raw = this.detector.detect(input);
    const signals = computeFaceSignals(input);

    // Anchor quality: refine the detector's ear base into a virtual
    // earlobe using the FaceMesh ear-region landmarks + head pose (see
    // `computeVirtualEarlobe`). The raw lobe is kept per-frame for debug
    // (green); `anchor` becomes the smoothed version renderers draw (blue).
    for (const side of ["left", "right"] as const) {
      const r = raw[side];
      if (r.visible && signals.usable) {
        r.lobe = computeVirtualEarlobe(side, input, r.anchor, signals);
        r.anchor = r.lobe;
      } else {
        r.lobe = this.last?.[side].anchor ?? r.anchor;
      }
    }

    // Visibility hysteresis: an ear only hides after several consecutive
    // lost frames; it reappears instantly on the first good frame.
    this.invisibleFrames.left = raw.left.visible ? 0 : this.invisibleFrames.left + 1;
    this.invisibleFrames.right = raw.right.visible ? 0 : this.invisibleFrames.right + 1;
    const leftVisible = this.invisibleFrames.left < HIDE_AFTER_FRAMES;
    const rightVisible = this.invisibleFrames.right < HIDE_AFTER_FRAMES;

    // Per-ear 120ms fade opacity (independent, confidence-weighted).
    const now = performance.now();
    for (const side of ["left", "right"] as const) {
      const f = this.fade[side];
      const target = side === "left" ? leftVisible : rightVisible;
      if (f.targetVisible !== target) {
        f.targetVisible = target;
        f.lastTime = now;
      }
      const elapsed = now - f.lastTime;
      const targetOpacity = target ? 1 : 0;
      if (elapsed >= FADE_DURATION_MS) {
        f.opacity = targetOpacity;
      } else if (elapsed > 0) {
        const t = elapsed / FADE_DURATION_MS;
        // Ease-out for natural feel; weight by confidence so low-conf fades faster.
        const conf = (side === "left" ? raw.left : raw.right).confidence / 100;
        const ease = 1 - (1 - t) * (1 - t);
        f.opacity = target ? ease * conf : 1 - ease * conf;
      }
    }
    const leftOpacity = this.fade.left.opacity;
    const rightOpacity = this.fade.right.opacity;

    const left = this.smoothSide("left", raw.left, leftVisible);
    const right = this.smoothSide("right", raw.right, rightVisible);

    const result: EarTrackingResult = {
      left: { ...raw.left, anchor: left, visible: leftVisible, opacity: leftOpacity },
      right: { ...raw.right, anchor: right, visible: rightVisible, opacity: rightOpacity },
      headPose: raw.headPose,
    };
    this.last = result;
    return result;
  }

  /** Last smoothed result, or null before the first update. */
  get lastResult(): EarTrackingResult | null {
    return this.last;
  }

  reset(): void {
    this.ema.initialized = false;
    this.invisibleFrames = { left: 0, right: 0 };
    const now = performance.now();
    this.fade = {
      left: { targetVisible: false, opacity: 0, lastTime: now },
      right: { targetVisible: false, opacity: 0, lastTime: now },
    };
    this.last = null;
  }

  private smoothSide(side: "left" | "right", raw: EarState, visible: boolean): EmaSide {
    const ema = this.ema[side];
    if (!this.ema.initialized) {
      ema.x = raw.anchor.x;
      ema.y = raw.anchor.y;
      ema.z = raw.anchor.z;
      ema.rotation = raw.rotation;
      ema.scale = raw.scale;
      this.ema.initialized = true;
      return { ...ema };
    }
    if (!visible) {
      // Hidden ear: keep its last state — it is not smoothed while gone.
      return { ...ema };
    }
    // Snap back after occlusion; otherwise lightweight EMA (no visible lag).
    if (!this.last || !this.last[side].visible) {
      ema.x = raw.anchor.x;
      ema.y = raw.anchor.y;
      ema.z = raw.anchor.z;
      ema.rotation = raw.rotation;
      ema.scale = raw.scale;
    } else {
      ema.x += (raw.anchor.x - ema.x) * POSITION_SMOOTHING;
      ema.y += (raw.anchor.y - ema.y) * POSITION_SMOOTHING;
      ema.z += (raw.anchor.z - ema.z) * POSITION_SMOOTHING;
      ema.rotation += (raw.rotation - ema.rotation) * ROTATION_SMOOTHING;
      ema.scale += (raw.scale - ema.scale) * SCALE_SMOOTHING;
    }
    return { ...ema };
  }
}

// --- Face-derived signals used by detectors (head pose / face scale only). ---

/** When the head turns past this yaw a side ear is considered gone. */
export const OCCLUDE_HIDE_DEG = 42;
/** Ears require the full 478-point landmark mesh (face scale is measured on it). */
export const MIN_EAR_LANDMARKS = 468;

export const NOSE_BRIDGE = 168;
export const CHEEK_RIGHT = 234;
export const CHEEK_LEFT = 454;
/** Ear-region landmarks on the Face Landmarker mesh, used ONLY to size the
 *  virtual earlobe (anchor quality) — never to detect the ear itself.
 *  Top = temple (127 left / 356 right), bottom = jaw-ear junction (454
 *  left / 234 right). The bottom landmarks are the same side as the
 *  cheeks, not the opposite one. */
export const EAR_REGION_LEFT_TOP = 127;
export const EAR_REGION_LEFT_BOTTOM = CHEEK_LEFT;
export const EAR_REGION_RIGHT_TOP = 356;
export const EAR_REGION_RIGHT_BOTTOM = CHEEK_RIGHT;

/** Ear length reference when the ear contour is degenerate (fraction of face width). */
const EAR_REF_FRACTION = 0.32;
/** Lobe hangs below the ear base by this fraction of the ear reference. */
const LOBE_HANG_FRACTION = 0.3;
/** Lobe sits this far outward from the ear, fraction of the ear reference. */
const LOBE_LATERAL_FRACTION = 0.1;
/** Head-local depth behind the face plane, fraction of the ear reference. */
const LOBE_DEPTH_FRACTION = 0.15;

export type FaceSignals = {
  usable: boolean;
  yaw: number;
  pitch: number;
  roll: number;
  faceW: number;
  faceH: number;
  /** Magnitude of the head turn (degrees), from face yaw + cheek geometry. */
  turnDeg: number;
  /** True when the LEFT ear is the one turned behind the head. */
  turnLeft: boolean;
  /** Cheek landmarks (for anchor validation only). */
  cheekCenterL: Vec3 | null;
  cheekCenterR: Vec3 | null;
};

export function computeFaceSignals(input: EarTrackingInput): FaceSignals {
  const lm = input.landmarks;
  const landmarksOk = lm.length >= MIN_EAR_LANDMARKS;
  const rotation = input.headRotation;
  const yaw = rotation?.yaw ?? 0;
  const pitch = rotation?.pitch ?? 0;
  const roll = rotation?.roll ?? 0;

  const geometry = input.geometry ?? (landmarksOk ? analyzeFaceGeometry(lm) : null);
  const faceW = geometry?.cheekWidth ?? 0;
  const faceH = geometry?.faceHeight ?? 0;
  const usable = landmarksOk && faceW > 1e-4 && faceH > 1e-4;

  const cheekL = landmarksOk ? lm[CHEEK_LEFT] ?? null : null;
  const cheekR = landmarksOk ? lm[CHEEK_RIGHT] ?? null : null;

  let turnDeg = Math.abs(yaw);
  let turnLeft = false;
  if (cheekL && cheekR) {
    const nose = lm[NOSE_BRIDGE];
    if (nose) {
      const dL = Math.hypot(nose.x - cheekL.x, nose.y - cheekL.y);
      const dR = Math.hypot(nose.x - cheekR.x, nose.y - cheekR.y);
      const sum = dL + dR;
      if (sum > 1e-4) {
        turnDeg = Math.max(turnDeg, (1 - Math.min(dL, dR) / Math.max(dL, dR)) * 130);
        turnLeft = dL < dR;
      }
    }
  }

  return {
    usable,
    yaw,
    pitch,
    roll,
    faceW,
    faceH,
    turnDeg,
    turnLeft,
    cheekCenterL: cheekL,
    cheekCenterR: cheekR,
  };
}

// --- Virtual earlobe (anchor quality). ---

/** Head-local offset -> frame offset, R = Ry(yaw) * Rx(pitch) * Rz(roll).
 *  Same convention as the head-pose axes drawn in TryOnEngine's debug. */
function rotateHeadOffset(
  dx: number,
  dy: number,
  dz: number,
  yawDeg: number,
  pitchDeg: number,
  rollDeg: number,
): { x: number; y: number; z: number } {
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;
  const roll = (rollDeg * Math.PI) / 180;
  const cosR = Math.cos(roll);
  const sinR = Math.sin(roll);
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);

  const x =
    (cosY * cosR + sinY * sinP * sinR) * dx +
    (-cosY * sinR + sinY * sinP * cosR) * dy +
    (sinY * cosP) * dz;
  const y = cosP * sinR * dx + cosP * cosR * dy - sinP * dz;
  const z =
    (-sinY * cosR + cosY * sinP * sinR) * dx +
    (sinY * sinR + cosY * sinP * cosR) * dy +
    cosY * cosP * dz;
  return { x, y, z };
}

/**
 * Virtual earlobe anchor, computed from the pose ear base plus the FaceMesh
 * ear-region landmarks and the head pose.
 *
 *  - `earRef` = the ear length measured between the region top (temple) and
 *    bottom (jaw-ear junction) landmarks; falls back to a fraction of the
 *    face width when the contour is degenerate or foreshortened.
 *  - The lobe hangs below the ear by `LOBE_HANG_FRACTION`, sits
 *    `LOBE_LATERAL_FRACTION` outward (away from the face) and
 *    `LOBE_DEPTH_FRACTION` behind the face plane — all relative to `earRef`,
 *    never fixed pixels.
 *  - The offset is rotated by the head pose so it stays attached to the
 *    head (not the camera) when the face turns or tilts.
 *
 * Nothing here touches the cheek/jaw/face contour as an anchor — those
 * landmarks only SIZE the offset.
 */
export function computeVirtualEarlobe(
  side: "left" | "right",
  input: EarTrackingInput,
  base: { x: number; y: number; z: number },
  signals: FaceSignals,
): { x: number; y: number; z: number } {
  const lm = input.landmarks;
  const top = lm[side === "left" ? EAR_REGION_LEFT_TOP : EAR_REGION_RIGHT_TOP];
  const bottom = lm[side === "left" ? EAR_REGION_LEFT_BOTTOM : EAR_REGION_RIGHT_BOTTOM];
  const fallback = EAR_REF_FRACTION * signals.faceW;

  let earRef = 0;
  if (top && bottom) {
    const d = Math.hypot(bottom.x - top.x, bottom.y - top.y);
    if (d > 1e-4 && d < signals.faceW * 2) {
      earRef = d;
    }
  }
  // Guard against edge-on foreshortening: never collapse below 60% of the
  // face-width-based reference.
  earRef = earRef > 0 ? Math.max(earRef, fallback * 0.6) : fallback;
  if (earRef <= 0) {
    return { x: base.x, y: base.y, z: base.z };
  }

  // Subject's left ear sits on the image's right side (outward = +x),
  // subject's right ear on the image's left (outward = -x).
  const outward = side === "left" ? 1 : -1;
  const rotated = rotateHeadOffset(
    outward * LOBE_LATERAL_FRACTION * earRef,
    LOBE_HANG_FRACTION * earRef,
    -LOBE_DEPTH_FRACTION * earRef,
    signals.yaw,
    signals.pitch,
    signals.roll,
  );

  return {
    x: base.x + rotated.x,
    y: base.y + rotated.y,
    z: base.z + rotated.z,
  };
}

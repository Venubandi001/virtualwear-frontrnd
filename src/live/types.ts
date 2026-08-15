export type Vec3 = {
  x: number;
  y: number;
  z: number;
};

export type HeadRotation = {
  pitch: number;
  roll: number;
  yaw: number;
};

export type FaceBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type TrackingSnapshot = {
  faceDetected: boolean;
  /** Smoothed 478-point landmarks (the ones renderers should consume). */
  landmarks: Vec3[] | null;
  /** Raw detection output, before temporal smoothing (debug only). */
  rawLandmarks: Vec3[] | null;
  headRotation: HeadRotation | null;
  blendshapes: Map<string, number> | null;
  /** Outer lip contour polygon, recalculated every frame. */
  lipOuter: Vec3[] | null;
  /** Inner lip contour polygon, recalculated every frame. */
  lipInner: Vec3[] | null;
  /** Mouth openness 0..1 (lip-ratio + blendshape, temporally smoothed). */
  mouthOpen: number;
  /** Iris centers (indices 468 / 473). */
  leftEye: Vec3 | null;
  rightEye: Vec3 | null;
  /** Nose bridge (index 168). */
  noseBridge: Vec3 | null;
  /** Bounding box of all landmarks, recalculated every frame. */
  boundingBox: FaceBox | null;
  timestamp: number;
};

export type VideoFrameTransform = {
  scale: number;
  offsetX: number;
  offsetY: number;
  sourceWidth: number;
  sourceHeight: number;
  mirrored: boolean;
};

export type RenderView = {
  width: number;
  height: number;
  transform: VideoFrameTransform;
  tracking: TrackingSnapshot | null;
  /** Live camera frame (camera mode) — for detectors that need raw pixels. */
  video?: HTMLVideoElement | null;
  /** Static source image (upload mode) — for detectors that need raw pixels. */
  image?: HTMLImageElement | null;
};

export type RendererConfig = {
  shade?: { name: string; hex: string };
  finish?: { value: "matte" | "glossy" | "satin"; label: string };
  glasses?: { id: string; name: string; style: string; frameColor: string; tint: number };
  earrings?: { id: string; name: string };
};

export interface CategoryRenderer {
  readonly id: string;
  readonly label: string;
  readonly emoji: string;
  setConfig(config: RendererConfig): void;
  draw(ctx: CanvasRenderingContext2D, view: RenderView): void;
  destroy?(): void;
}

export const EMPTY_TRACKING: TrackingSnapshot = {
  faceDetected: false,
  landmarks: null,
  rawLandmarks: null,
  headRotation: null,
  blendshapes: null,
  lipOuter: null,
  lipInner: null,
  mouthOpen: 0,
  leftEye: null,
  rightEye: null,
  noseBridge: null,
  boundingBox: null,
  timestamp: 0,
};

export function lerpPoint(a: Vec3, b: Vec3, alpha: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * alpha,
    y: a.y + (b.y - a.y) * alpha,
    z: a.z + (b.z - a.z) * alpha,
  };
}

export function lerpRotation(
  prev: HeadRotation,
  next: HeadRotation,
  alpha: number,
): HeadRotation {
  const lerpAngle = (a: number, b: number) => {
    const delta = ((b - a + 540) % 360) - 180;
    return a + delta * alpha;
  };
  return {
    pitch: lerpAngle(prev.pitch, next.pitch),
    roll: lerpAngle(prev.roll, next.roll),
    yaw: lerpAngle(prev.yaw, next.yaw),
  };
}

export function computeVideoTransform(
  videoWidth: number,
  videoHeight: number,
  canvasWidth: number,
  canvasHeight: number,
  mirrored: boolean,
  // "cover" fills the box and crops overflow — correct for a live camera
  // feed, which should fill the frame edge-to-edge. A static uploaded
  // photo rarely shares the canvas box's aspect ratio, so "cover" was
  // cropping the top of the head off (and, downstream, projecting the
  // glasses anchor outside the visible area). "contain" fits the whole
  // image inside the box (letterboxed) so nothing gets cropped.
  fit: "cover" | "contain" = "cover",
): VideoFrameTransform {
  const scale =
    fit === "cover"
      ? Math.max(canvasWidth / videoWidth, canvasHeight / videoHeight)
      : Math.min(canvasWidth / videoWidth, canvasHeight / videoHeight);
  return {
    scale,
    offsetX: (canvasWidth - videoWidth * scale) / 2,
    offsetY: (canvasHeight - videoHeight * scale) / 2,
    sourceWidth: videoWidth,
    sourceHeight: videoHeight,
    mirrored,
  };
}

export function projectPoint(
  point: Vec3,
  transform: VideoFrameTransform,
): { x: number; y: number } {
  const sourceX = transform.mirrored ? 1 - point.x : point.x;
  return {
    x: transform.offsetX + sourceX * transform.sourceWidth * transform.scale,
    y: transform.offsetY + point.y * transform.sourceHeight * transform.scale,
  };
}

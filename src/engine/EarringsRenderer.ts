import type { CategoryRenderer, RendererConfig, RenderView, VideoFrameTransform } from "../live/types";
import { earringsCatalog, findEarringsEntry, type EarringsCatalogEntry } from "../data/earringsCatalog";
import { useTryOnEngineStore } from "../store/tryOnEngineStore";
import { EarTrackingEngine, EMPTY_EAR_TRACKING } from "./EarTrackingEngine";

const LANDMARK = {
  leftEarBottom: 234,
  leftEarTop: 127,
  leftFaceEdge: 172,
  rightEarBottom: 454,
  rightEarTop: 356,
  rightFaceEdge: 397,
  noseBridge: 168,
} as const;

const MIN_FACE_WIDTH_PX = 16;
const MIN_DRAW_PX = 10;
const POSITION_SMOOTHING = 0.75;
const ROTATION_SMOOTHING = 0.7;
const SCALE_SMOOTHING = 0.8;

/**
 * Centralized earring calibration — all sizes, positions, and offsets
 * are defined here as fractions of face width / ear length so they
 * scale naturally with any face size and camera distance.
 */
const EARRING_CALIBRATION = {
  // Anchor offsets (fractions of face width / ear length)
  // LOBE_HANG: how far below ear-bottom the lobe sits (fraction of ear length).
  //   Lower = higher on ear. Target: slightly upward from current.
  LOBE_HANG: 0.25,
  // LOBE_BEHIND: how far outward from face center (fraction of face width).
  //   Higher = further outward toward ear. Target: further outward.
  LOBE_BEHIND: 0.08,
  // LOBE_DEPTH: how far behind the face plane (fraction of face width).
  //   Higher = deeper behind ear. Target: slightly behind.
  LOBE_DEPTH: 0.04,

  // Per-style scale multipliers (fraction of face width).
  // Every style is ~65% smaller than before so earrings read as real
  // jewellery: studs very tiny, hoops small, drops natural, jhumkas
  // slightly larger but still realistic. No single global factor —
  // each style keeps its own calibration.
  STUD_SCALE: 0.16,
  SMALL_HOOP_SCALE: 0.23,
  MEDIUM_HOOP_SCALE: 0.28,
  DROP_SCALE: 0.32,
  JHUMKA_SCALE: 0.35,
  CUFF_SCALE: 0.20,
  DEFAULT_SCALE: 0.05,
};

/**
 * Per-ear occlusion (yaw degrees): when the head turns enough for an ear
 * to go behind the face, that earring is removed completely — it is never
 * faded. Hysteresis between the two thresholds prevents flicker at the
 * edge: hide above OCCLUDE_HIDE_DEG, render again below OCCLUDE_SHOW_DEG.
 */
const OCCLUDE_HIDE_DEG = 42;
const OCCLUDE_SHOW_DEG = 34;

type EarringStyleConfig = {
  anchorU: number;
  anchorV: number;
  scaleMultiplier: number;
  hangK: number;
};

const EARRING_CONFIG: Record<string, EarringStyleConfig> = {
  gold_stud: { anchorU: 0.5, anchorV: 0.02, scaleMultiplier: EARRING_CALIBRATION.STUD_SCALE, hangK: 1 },
  diamond_stud: { anchorU: 0.5, anchorV: 0.02, scaleMultiplier: EARRING_CALIBRATION.STUD_SCALE, hangK: 1 },
  gold_hoop: { anchorU: 0.5, anchorV: 0.05, scaleMultiplier: EARRING_CALIBRATION.SMALL_HOOP_SCALE, hangK: 0.35 },
  silver_hoop: { anchorU: 0.5, anchorV: 0.05, scaleMultiplier: EARRING_CALIBRATION.SMALL_HOOP_SCALE, hangK: 0.35 },
  pearl_drop: { anchorU: 0.5, anchorV: 0.02, scaleMultiplier: EARRING_CALIBRATION.DROP_SCALE, hangK: 0.3 },
  gold_jhumka: { anchorU: 0.5, anchorV: 0.02, scaleMultiplier: EARRING_CALIBRATION.JHUMKA_SCALE, hangK: 0.25 },
  ear_cuff: { anchorU: 0.5, anchorV: 0.15, scaleMultiplier: EARRING_CALIBRATION.CUFF_SCALE, hangK: 0.7 },
};

const FALLBACK_EARRING_CONFIG: EarringStyleConfig = {
  anchorU: 0.5,
  anchorV: 0.02,
  scaleMultiplier: EARRING_CALIBRATION.DEFAULT_SCALE,
  hangK: 0.3,
};

type SideState = { x: number; y: number; angle: number; scale: number };

type EmaState = {
  initialized: boolean;
  left: SideState;
  right: SideState;
  occluded: { left: boolean; right: boolean };
};

export class EarringsRenderer implements CategoryRenderer {
  readonly id = "earrings";
  readonly label = "Earrings";
  readonly emoji = "👂";

  private selected: EarringsCatalogEntry | null = earringsCatalog[0] ?? null;
  private imageCache = new Map<string, HTMLImageElement>();
  private ema: EmaState = {
    initialized: false,
    left: { x: 0, y: 0, angle: 0, scale: 0 },
    right: { x: 0, y: 0, angle: 0, scale: 0 },
    occluded: { left: false, right: false },
  };
  private hud = {
    yaw: 0,
    pitch: 0,
    roll: 0,
    scalePx: 0,
    leftVis: 100,
    rightVis: 100,
    leftConf: 0,
    rightConf: 0,
    leftRot: 0,
    rightRot: 0,
    tracking: false,
    loaded: false,
    name: "",
  };

  // Optional new ear tracking engine (feature flag: disabled by default).
  // Enable via `EarringsRenderer.setUseNewEarTracking(true)` for testing.
  private static useNewEarTracking = false;
  private engine: EarTrackingEngine | null = null;

  static setUseNewEarTracking(enabled: boolean): void {
    EarringsRenderer.useNewEarTracking = enabled;
  }

  static getUseNewEarTracking(): boolean {
    return EarringsRenderer.useNewEarTracking;
  }

  // Reusable scratch buffers (normalized anchors, projected pixels).
  private anchorL = { x: 0, y: 0 };
  private anchorR = { x: 0, y: 0 };
  private nosePx = { x: 0, y: 0 };
  private earBotL = { x: 0, y: 0 };
  private earBotR = { x: 0, y: 0 };

  constructor() {
    for (const entry of earringsCatalog) {
      this.getImage(entry.file);
    }
    // Optional: lazy-load the new EarTrackingEngine when the feature flag is on.
    if (EarringsRenderer.useNewEarTracking) {
      void import("./MediaPipePoseEarDetector")
        .then(({ createPoseEarDetector }) => {
          this.engine = new EarTrackingEngine();
          this.engine.setDetector(createPoseEarDetector());
        })
        .catch((caught) => {
          console.error("[earrings] pose ear detector load failed:", caught);
          this.engine = null;
        });
    }
  }

  setConfig(config: RendererConfig): void {
    if (!config.earrings?.id) return;
    const entry = findEarringsEntry(config.earrings.id);
    if (entry) this.selected = entry;
  }

  private getImage(file: string): HTMLImageElement {
    let image = this.imageCache.get(file);
    if (!image) {
      image = new Image();
      image.onerror = () => {
        console.error("[earrings] failed to load PNG:", file);
      };
      image.src = file;
      this.imageCache.set(file, image);
    }
    return image;
  }

  private projectInto(x: number, y: number, transform: VideoFrameTransform, out: { x: number; y: number }): void {
    const sourceX = transform.mirrored ? 1 - x : x;
    out.x = transform.offsetX + sourceX * transform.sourceWidth * transform.scale;
    out.y = transform.offsetY + y * transform.sourceHeight * transform.scale;
  }

  /**
   * Estimate the earlobe anchor from the ear contour (outer ear landmarks
   * 127/234 and 356/454): the lobe hangs below the ear-bottom landmark
   * along the ear axis and sits slightly behind the cheek — outward from
   * the face center — with a depth component into the head. Offsets scale
   * with the detected ear length and face width, so they work for any
   * face size and camera distance. The head-local offset is rotated by
   * the head pose matrix (same R = Ry(yaw)*Rx(pitch)*Rz(roll) convention
   * as the engine debug axes) so the earring stays attached through yaw,
   * pitch and roll. The face contour landmark (172/397) is used only as a
   * safety fence: the anchor is never allowed inside the cheek line.
   */
  private estimateAnchor(
    earTop: { x: number; y: number },
    earBottom: { x: number; y: number },
    faceEdge: { x: number; y: number },
    faceCenter: { x: number; y: number },
    sideSign: number,
    widthN: number,
    yawRad: number,
    pitchRad: number,
    rollRad: number,
    out: { x: number; y: number },
  ): boolean {
    const axisX = earBottom.x - earTop.x;
    const axisY = earBottom.y - earTop.y;
    const earLen = Math.hypot(axisX, axisY);
    if (earLen < 1e-4) {
      return false;
    }

    // Down the ear contour (top -> bottom), then below the lobe.
    const dirX = axisX / earLen;
    const dirY = axisY / earLen;

    // Away from the face center — the lobe is behind the cheek line.
    let ox = earBottom.x - faceCenter.x;
    let oy = earBottom.y - faceCenter.y;
    const olen = Math.hypot(ox, oy);
    if (olen < 1e-4) {
      return false;
    }
    ox /= olen;
    oy /= olen;

    let x = dirX * earLen * EARRING_CALIBRATION.LOBE_HANG + ox * widthN * EARRING_CALIBRATION.LOBE_BEHIND;
    let y = dirY * earLen * EARRING_CALIBRATION.LOBE_HANG + oy * widthN * EARRING_CALIBRATION.LOBE_BEHIND;
    let z = widthN * EARRING_CALIBRATION.LOBE_DEPTH;

    // Apply Rz(roll), then Rx(pitch), then Ry(yaw) to the head-local
    // offset — same matrix as the engine's head-pose debug axes.
    const cosR = Math.cos(rollRad);
    const sinR = Math.sin(rollRad);
    const cosP = Math.cos(pitchRad);
    const sinP = Math.sin(pitchRad);
    const cosY = Math.cos(yawRad);
    const sinY = Math.sin(yawRad);
    const rx = x * cosR - y * sinR;
    const ry = x * sinR + y * cosR;
    const pitchY = ry * cosP - z * sinP;
    const pitchZ = ry * sinP + z * cosP;
    const yawX = rx * cosY + pitchZ * sinY;
    const yawY = pitchY;

    out.x = earBottom.x + yawX;
    out.y = earBottom.y + yawY;

    // Safety fence: the anchor stays at or behind the cheek line — it
    // never slides onto the cheek.
    if (sideSign < 0 && out.x > faceEdge.x) {
      out.x = faceEdge.x;
    }
    if (sideSign > 0 && out.x < faceEdge.x) {
      out.x = faceEdge.x;
    }
    return true;
  }

  draw(ctx: CanvasRenderingContext2D, view: RenderView): void {
    const tracking = view.tracking;
    const image = this.selected ? this.getImage(this.selected.file) : null;
    const config = this.selected ? EARRING_CONFIG[this.selected.id] ?? FALLBACK_EARRING_CONFIG : FALLBACK_EARRING_CONFIG;
    const name = this.selected?.name ?? "";

    this.hud.name = name;
    this.hud.loaded = Boolean(image && image.complete && image.naturalWidth > 0);

    // Optional new ear tracking engine (feature flag).
    if (EarringsRenderer.useNewEarTracking && this.engine) {
      this.drawWithNewEngine(ctx, view, tracking, image, config);
      return;
    }

    // Original implementation below...

    if (!tracking?.faceDetected || !tracking.landmarks) {
      this.hud.tracking = false;
      if (useTryOnEngineStore.getState().debugMode) this.drawDebugHud(ctx);
      return;
    }

    const lm = tracking.landmarks;
    if (lm.length <= LANDMARK.rightEarBottom) {
      this.hud.tracking = false;
      if (useTryOnEngineStore.getState().debugMode) this.drawDebugHud(ctx);
      return;
    }

    const transform = view.transform;
    const earTopL = lm[LANDMARK.leftEarTop];
    const earBotL = lm[LANDMARK.leftEarBottom];
    const edgeL = lm[LANDMARK.leftFaceEdge];
    const earTopR = lm[LANDMARK.rightEarTop];
    const earBotR = lm[LANDMARK.rightEarBottom];
    const edgeR = lm[LANDMARK.rightFaceEdge];
    const nose = lm[LANDMARK.noseBridge];
    if (!earTopL || !earBotL || !edgeL || !earTopR || !earBotR || !edgeR || !nose) {
      this.hud.tracking = false;
      if (useTryOnEngineStore.getState().debugMode) this.drawDebugHud(ctx);
      return;
    }

    // Face width in normalized space (ear bottom to ear bottom) — the
    // reference for every anchor offset below.
    const widthN = Math.hypot(earBotR.x - earBotL.x, earBotR.y - earBotL.y);
    if (widthN < 1e-4) {
      this.hud.tracking = false;
      if (useTryOnEngineStore.getState().debugMode) this.drawDebugHud(ctx);
      return;
    }

    // Face center from the ear geometry — the reference for the
    // "behind the cheek" direction.
    const faceCenter = {
      x: (earBotL.x + earBotR.x) / 2,
      y: (earBotL.y + earBotR.y) / 2,
    };

    // Head pose rotation (same R = Ry(yaw)*Rx(pitch)*Rz(roll) convention
    // as the engine debug axes). The offsets below are head-local and are
    // rotated by this matrix, so the anchor follows the ear through yaw /
    // pitch / roll instead of sliding onto the cheek.
    const rotation = tracking.headRotation;
    const yawRad = ((rotation?.yaw ?? 0) * Math.PI) / 180;
    const pitchRad = ((rotation?.pitch ?? 0) * Math.PI) / 180;
    const rollRad = ((rotation?.roll ?? 0) * Math.PI) / 180;
    const yaw = rotation?.yaw ?? 0;
    const pitch = rotation?.pitch ?? 0;

    if (
      !this.estimateAnchor(earTopL, earBotL, edgeL, faceCenter, -1, widthN, yawRad, pitchRad, rollRad, this.anchorL) ||
      !this.estimateAnchor(earTopR, earBotR, edgeR, faceCenter, 1, widthN, yawRad, pitchRad, rollRad, this.anchorR)
    ) {
      this.hud.tracking = false;
      if (useTryOnEngineStore.getState().debugMode) this.drawDebugHud(ctx);
      return;
    }

    this.projectInto(this.anchorL.x, this.anchorL.y, transform, this.anchorL);
    this.projectInto(this.anchorR.x, this.anchorR.y, transform, this.anchorR);
    this.projectInto(nose.x, nose.y, transform, this.nosePx);
    this.projectInto(earBotL.x, earBotL.y, transform, this.earBotL);
    this.projectInto(earBotR.x, earBotR.y, transform, this.earBotR);

    // Face width in pixels — the scale reference (large face -> larger
    // earrings, small face -> smaller earrings).
    const widthPx = Math.hypot(this.earBotR.x - this.earBotL.x, this.earBotR.y - this.earBotL.y);
    if (widthPx < MIN_FACE_WIDTH_PX || !image || !image.complete || image.naturalWidth === 0) {
      this.hud.tracking = false;
      if (useTryOnEngineStore.getState().debugMode) this.drawDebugHud(ctx);
      return;
    }

    let rollDeg = rotation?.roll ?? 0;
    if (!rotation) {
      let roll = Math.atan2(this.earBotR.y - this.earBotL.y, this.earBotR.x - this.earBotL.x);
      if (roll > Math.PI / 2) roll -= Math.PI;
      if (roll < -Math.PI / 2) roll += Math.PI;
      rollDeg = (roll * 180) / Math.PI;
    }

    // Per-ear visibility, independent per side: the ear that projects
    // closer to the nose is the one turned behind the head. The turn is
    // estimated from the head pose yaw and from the ear-to-nose geometry,
    // so it works even without headRotation. A hidden earring is removed
    // completely (never faded) and returns instantly when the ear is
    // visible again; hysteresis avoids flicker at the edge.
    const dL = Math.abs(this.anchorL.x - this.nosePx.x);
    const dR = Math.abs(this.anchorR.x - this.nosePx.x);
    const farIsLeft = dL < dR;
    const ratio = Math.min(dL, dR) / Math.max(dL, dR);
    const yawAbs = rotation ? Math.abs(yaw) : 0;
    const turnDeg = Math.max(yawAbs, (1 - ratio) * 130);
    const ema = this.ema;
    const hideL = farIsLeft && turnDeg > (ema.occluded.left ? OCCLUDE_SHOW_DEG : OCCLUDE_HIDE_DEG);
    const hideR = !farIsLeft && turnDeg > (ema.occluded.right ? OCCLUDE_SHOW_DEG : OCCLUDE_HIDE_DEG);
    const leftVisible = !hideL;
    const rightVisible = !hideR;
    const leftOpacity = leftVisible ? 1 : 0;
    const rightOpacity = rightVisible ? 1 : 0;

    const scale =
      (widthPx / Math.max(1, image.naturalWidth)) *
      config.scaleMultiplier *
      (1 - Math.abs(pitch) * 0.004);
    const leftScale = scale;
    const rightScale = scale;

    const leftAngleRad = (rollDeg * config.hangK * Math.PI) / 180;
    const rightAngleRad = (rollDeg * config.hangK * Math.PI) / 180;

    if (!ema.initialized) {
      ema.left.x = this.anchorL.x;
      ema.left.y = this.anchorL.y;
      ema.left.angle = leftAngleRad;
      ema.left.scale = leftScale;
      ema.right.x = this.anchorR.x;
      ema.right.y = this.anchorR.y;
      ema.right.angle = rightAngleRad;
      ema.right.scale = rightScale;
      ema.initialized = true;
    } else {
      // Only the visible ear is smoothed. A hidden ear keeps its last
      // state; when it becomes visible again it snaps back instantly to
      // the freshly computed lobe anchor.
      if (leftVisible) {
        if (ema.occluded.left) {
          ema.left.x = this.anchorL.x;
          ema.left.y = this.anchorL.y;
          ema.left.angle = leftAngleRad;
          ema.left.scale = leftScale;
        } else {
          ema.left.x += (this.anchorL.x - ema.left.x) * POSITION_SMOOTHING;
          ema.left.y += (this.anchorL.y - ema.left.y) * POSITION_SMOOTHING;
          ema.left.angle += (leftAngleRad - ema.left.angle) * ROTATION_SMOOTHING;
          ema.left.scale += (leftScale - ema.left.scale) * SCALE_SMOOTHING;
        }
      }
      if (rightVisible) {
        if (ema.occluded.right) {
          ema.right.x = this.anchorR.x;
          ema.right.y = this.anchorR.y;
          ema.right.angle = rightAngleRad;
          ema.right.scale = rightScale;
        } else {
          ema.right.x += (this.anchorR.x - ema.right.x) * POSITION_SMOOTHING;
          ema.right.y += (this.anchorR.y - ema.right.y) * POSITION_SMOOTHING;
          ema.right.angle += (rightAngleRad - ema.right.angle) * ROTATION_SMOOTHING;
          ema.right.scale += (rightScale - ema.right.scale) * SCALE_SMOOTHING;
        }
      }
    }
    ema.occluded.left = hideL;
    ema.occluded.right = hideR;

    this.hud.yaw = yaw;
    this.hud.pitch = pitch;
    this.hud.roll = rollDeg;
    this.hud.scalePx = image.naturalWidth * ema.left.scale;
    this.hud.leftVis = Math.round(leftOpacity * 100);
    this.hud.rightVis = Math.round(rightOpacity * 100);
    this.hud.tracking = true;

    this.drawEarring(ctx, image, config, ema.left, leftOpacity, false);
    this.drawEarring(ctx, image, config, ema.right, rightOpacity, true);

    if (useTryOnEngineStore.getState().debugMode) this.drawDebugHud(ctx);
  }

  /** New engine path (feature flag) — uses MediaPipe Pose Landmarker ears. */
  private drawWithNewEngine(
    ctx: CanvasRenderingContext2D,
    view: RenderView,
    tracking: RenderView["tracking"],
    image: HTMLImageElement | null,
    config: EarringStyleConfig,
  ): void {
    const debugMode = useTryOnEngineStore.getState().debugMode;
    if (!tracking?.faceDetected || !tracking.landmarks || tracking.landmarks.length < 468) {
      this.hud.tracking = false;
      if (debugMode) this.drawDebugHud(ctx);
      return;
    }

    const transform = view.transform;
    const result = this.engine!.update({
      landmarks: tracking.landmarks,
      headRotation: tracking.headRotation,
      video: view.video ?? null,
      image: view.image ?? null,
    });

    this.hud.yaw = result.headPose.yaw;
    this.hud.pitch = result.headPose.pitch;
    this.hud.roll = result.headPose.roll;
    this.hud.leftVis = Math.round((result.left.opacity ?? (result.left.visible ? 1 : 0)) * 100);
    this.hud.rightVis = Math.round((result.right.opacity ?? (result.right.visible ? 1 : 0)) * 100);
    this.hud.leftConf = result.left.confidence;
    this.hud.rightConf = result.right.confidence;
    this.hud.leftRot = result.left.rotation;
    this.hud.rightRot = result.right.rotation;
    this.hud.tracking = true;

    const faceWidthPx = (side: typeof result.left) =>
      side.scale * transform.sourceWidth * transform.scale;
    this.hud.scalePx =
      faceWidthPx(result.left) * config.scaleMultiplier ||
      faceWidthPx(result.right) * config.scaleMultiplier;

    if (!image || !image.complete || image.naturalWidth === 0) {
      if (debugMode) this.drawDebugHud(ctx);
      return;
    }

    this.drawSideNew(ctx, view, image, config, result.left, false);
    this.drawSideNew(ctx, view, image, config, result.right, true);

    if (debugMode) {
      this.drawDebugBoxesNew(ctx, view, result);
      this.drawDebugHud(ctx);
    }
  }

  private drawSideNew(
    ctx: CanvasRenderingContext2D,
    view: RenderView,
    image: HTMLImageElement,
    config: EarringStyleConfig,
    ear: typeof EMPTY_EAR_TRACKING.left,
    mirrored: boolean,
  ): void {
    const opacity = ear.opacity ?? (ear.visible ? 1 : 0);
    if (opacity <= 0.01) {
      return;
    }
    const transform = view.transform;
    const anchor = mirrored ? this.anchorR : this.anchorL;
    this.projectInto(ear.anchor.x, ear.anchor.y, transform, anchor);

    const faceWidthPx = ear.scale * transform.sourceWidth * transform.scale;
    if (faceWidthPx < MIN_FACE_WIDTH_PX) {
      return;
    }

    const pitchShrink = 1 - Math.abs(view.tracking?.headRotation?.pitch ?? 0) * 0.004;
    const scale = (faceWidthPx / image.naturalWidth) * config.scaleMultiplier * pitchShrink;
    const angle = (ear.rotation * config.hangK * Math.PI) / 180;

    const w = Math.max(MIN_DRAW_PX, image.naturalWidth * scale);
    const h = Math.max(MIN_DRAW_PX, image.naturalHeight * scale);
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.translate(anchor.x, anchor.y);
    ctx.rotate(angle);
    if (mirrored) ctx.scale(-1, 1);
    ctx.drawImage(image, -w * config.anchorU, -h * config.anchorV, w, h);
    ctx.restore();
  }

  /** Debug boxes for new engine: green = computed earlobe, blue = render anchor. */
  private drawDebugBoxesNew(
    ctx: CanvasRenderingContext2D,
    view: RenderView,
    result: typeof EMPTY_EAR_TRACKING,
  ): void {
    const transform = view.transform;
    const drawBox = (
      ear: typeof result.left,
      anchor: { x: number; y: number },
      color: string,
      label: string,
      alpha: number,
    ) => {
      const earPx = ear.scale * transform.sourceWidth * transform.scale;
      const w = Math.max(6, earPx * 0.52);
      const h = Math.max(8, earPx * 0.68);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.strokeRect(anchor.x - w / 2, anchor.y - h / 2, w, h);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(anchor.x, anchor.y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = "10px ui-monospace, monospace";
      ctx.fillText(
        `${label} ${ear.confidence}% · ${ear.rotation.toFixed(0)}° · ${(ear.opacity * 100).toFixed(0)}%`,
        anchor.x + w / 2 + 4,
        anchor.y - h / 2,
      );
      ctx.restore();
    };

    const leftOpacity = result.left.opacity ?? (result.left.visible ? 1 : 0);
    const rightOpacity = result.right.opacity ?? (result.right.visible ? 1 : 0);
    if (leftOpacity > 0.01) {
      this.projectInto(result.left.lobe.x, result.left.lobe.y, transform, this.anchorL);
      drawBox(result.left, this.anchorL, "#4ade80", "L lobe", 0.9 * leftOpacity);
    }
    if (rightOpacity > 0.01) {
      this.projectInto(result.right.lobe.x, result.right.lobe.y, transform, this.anchorR);
      drawBox(result.right, this.anchorR, "#4ade80", "R lobe", 0.9 * rightOpacity);
    }

    this.projectInto(result.left.anchor.x, result.left.anchor.y, transform, this.anchorL);
    this.projectInto(result.right.anchor.x, result.right.anchor.y, transform, this.anchorR);
    drawBox(result.left, this.anchorL, "#60a5fa", "L anchor", leftOpacity > 0.01 ? leftOpacity : 0.35);
    drawBox(result.right, this.anchorR, "#60a5fa", "R anchor", rightOpacity > 0.01 ? rightOpacity : 0.35);
  }

  private drawEarring(
    ctx: CanvasRenderingContext2D,
    image: HTMLImageElement,
    config: EarringStyleConfig,
    side: SideState,
    opacity: number,
    mirrored: boolean,
  ): void {
    if (opacity < 0.02) return;
    const w = Math.max(MIN_DRAW_PX, image.naturalWidth * side.scale);
    const h = Math.max(MIN_DRAW_PX, image.naturalHeight * side.scale);
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.translate(side.x, side.y);
    ctx.rotate(side.angle);
    if (mirrored) ctx.scale(-1, 1);
    ctx.drawImage(image, -w * config.anchorU, -h * config.anchorV, w, h);
    ctx.restore();
  }

  private drawDebugHud(ctx: CanvasRenderingContext2D): void {
    if (!useTryOnEngineStore.getState().debugMode) return;
    const h = this.hud;
    if (h.tracking) {
      ctx.save();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#4ade80";
      ctx.beginPath();
      ctx.arc(this.anchorL.x, this.anchorL.y, 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "#60a5fa";
      ctx.beginPath();
      ctx.arc(this.anchorR.x, this.anchorR.y, 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "#facc15";
      ctx.beginPath();
      ctx.arc(this.ema.left.x, this.ema.left.y, 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(this.ema.right.x, this.ema.right.y, 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.fillStyle = "rgba(8,8,16,0.55)";
    ctx.fillRect(0, 126, 320, 108);
    ctx.font = "11px ui-monospace, monospace";
    ctx.fillStyle = "#fcd34d";
    ctx.fillText("earring " + (h.name || "—") + (h.loaded ? "" : " (loading)"), 8, 140);
    ctx.fillStyle = "#7dd3fc";
    ctx.fillText("scale   " + h.scalePx.toFixed(1).padStart(6, " ") + " px", 8, 154);
    ctx.fillStyle = "#86efac";
    ctx.fillText("yaw     " + h.yaw.toFixed(1).padStart(6, " ") + "°", 8, 168);
    ctx.fillStyle = "#fda4af";
    ctx.fillText("pitch   " + h.pitch.toFixed(1).padStart(6, " ") + "°", 8, 182);
    ctx.fillStyle = "#e9d5ff";
    ctx.fillText("roll    " + h.roll.toFixed(1).padStart(6, " ") + "°", 8, 196);
    ctx.fillStyle = "#a5f3fc";
    ctx.fillText("vis " + h.leftVis + "% / " + h.rightVis + "% · " + (h.tracking ? "tracking" : "frozen"), 8, 210);
    ctx.restore();
  }
}

import type { CategoryRenderer, RendererConfig, RenderView, VideoFrameTransform } from "../live/types";
import { findGlassesEntry } from "../data/glassesCatalog";

/**
 * Fallback 2D glasses renderer for uploaded photos. Live camera renders
 * glasses through the separate Jeeliz AR widget (3D model + its own face
 * tracking) — Jeeliz has no static-image input, so uploads need this
 * simpler flat-PNG overlay positioned from the one-shot MediaPipe analysis
 * already computed for the photo (leftEye/rightEye iris centers, the same
 * TrackingSnapshot fields the live pipeline derives).
 */

const MIN_EYE_DISTANCE_PX = 8;
const MIN_DRAW_PX = 10;
/** Frame artwork width vs. iris-to-iris distance — typical frame span is
 *  roughly 2.2-2.6x the interpupillary distance. Measured against the full
 *  natural image width (see the scale computation below for why). */
const SCALE_MULTIPLIER = 2.4;
/** Frames rest a little below the pupils (on the nose), not exactly at
 *  iris height. */
const VERTICAL_OFFSET = 0.08;
const POSITION_SMOOTHING = 0.6;
const ROTATION_SMOOTHING = 0.6;
const SCALE_SMOOTHING = 0.6;
/** Alpha threshold for "this pixel is part of the frame artwork". */
const ALPHA_THRESHOLD = 16;
/** Stride for the content-box scan — every Nth pixel is enough to find a
 *  bounding box and is far cheaper than scanning every pixel. */
const SCAN_STEP = 3;

type AnchorState = { x: number; y: number; angle: number; scale: number };

/** Normalized (0..1) bounding box of the opaque artwork within the image. */
type ContentBox = { minX: number; minY: number; maxX: number; maxY: number };

const FULL_BOX: ContentBox = { minX: 0, minY: 0, maxX: 1, maxY: 1 };

function computeContentBox(image: HTMLImageElement): ContentBox {
  const w = image.naturalWidth;
  const h = image.naturalHeight;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    return FULL_BOX;
  }
  ctx.drawImage(image, 0, 0);
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, w, h).data;
  } catch {
    // Canvas tainted (cross-origin asset) — fall back to the full box.
    return FULL_BOX;
  }

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y += SCAN_STEP) {
    const rowOffset = y * w * 4;
    for (let x = 0; x < w; x += SCAN_STEP) {
      const alpha = data[rowOffset + x * 4 + 3];
      if (alpha > ALPHA_THRESHOLD) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return FULL_BOX;
  }
  return { minX: minX / w, minY: minY / h, maxX: (maxX + 1) / w, maxY: (maxY + 1) / h };
}

export class GlassesRenderer implements CategoryRenderer {
  readonly id = "glasses";
  readonly label = "Glasses";
  readonly emoji = "👓";

  private fileByEntry: string | null = null;
  private imageCache = new Map<string, HTMLImageElement>();
  private contentBoxCache = new Map<string, ContentBox>();
  private ema: AnchorState | null = null;

  private leftEyePx = { x: 0, y: 0 };
  private rightEyePx = { x: 0, y: 0 };

  setConfig(config: RendererConfig): void {
    const id = config.glasses?.id;
    const entry = id ? findGlassesEntry(id) : null;
    const nextFile = entry?.file ?? null;
    if (nextFile !== this.fileByEntry) {
      this.fileByEntry = nextFile;
      this.ema = null;
    }
  }

  private getImage(file: string): HTMLImageElement {
    let image = this.imageCache.get(file);
    if (!image) {
      image = new Image();
      image.onload = () => {
        this.contentBoxCache.set(file, computeContentBox(image!));
      };
      image.onerror = () => {
        console.error("[glasses] failed to load PNG:", file);
      };
      image.src = file;
      this.imageCache.set(file, image);
    }
    return image;
  }

  private projectInto(
    point: { x: number; y: number },
    transform: VideoFrameTransform,
    out: { x: number; y: number },
  ): void {
    const sourceX = transform.mirrored ? 1 - point.x : point.x;
    out.x = transform.offsetX + sourceX * transform.sourceWidth * transform.scale;
    out.y = transform.offsetY + point.y * transform.sourceHeight * transform.scale;
  }

  draw(ctx: CanvasRenderingContext2D, view: RenderView): void {
    if (!this.fileByEntry) {
      return;
    }
    const image = this.getImage(this.fileByEntry);
    if (!image.complete || image.naturalWidth === 0) {
      return;
    }

    const tracking = view.tracking;
    if (!tracking?.faceDetected || !tracking.leftEye || !tracking.rightEye) {
      return;
    }

    const transform = view.transform;
    this.projectInto(tracking.leftEye, transform, this.leftEyePx);
    this.projectInto(tracking.rightEye, transform, this.rightEyePx);

    // If the transform mirrors the image, "left"/"right" eye landmarks swap
    // screen sides too — always draw with the visually-left point first so
    // the frame is never rendered flipped.
    const screenLeft = this.leftEyePx.x <= this.rightEyePx.x ? this.leftEyePx : this.rightEyePx;
    const screenRight = this.leftEyePx.x <= this.rightEyePx.x ? this.rightEyePx : this.leftEyePx;

    const eyeDistance = Math.hypot(screenRight.x - screenLeft.x, screenRight.y - screenLeft.y);
    if (eyeDistance < MIN_EYE_DISTANCE_PX) {
      return;
    }

    const eyeMidX = (screenLeft.x + screenRight.x) / 2;
    const eyeMidY = (screenLeft.y + screenRight.y) / 2;
    const anchorX = eyeMidX;
    const anchorY = eyeMidY + eyeDistance * VERTICAL_OFFSET;

    const rotation = tracking.headRotation;
    const angle =
      rotation !== null
        ? (rotation.roll * Math.PI) / 180
        : Math.atan2(screenRight.y - screenLeft.y, screenRight.x - screenLeft.x);

    // Scale against the actual frame artwork width, not the padded PNG
    // canvas — but scale off the full natural width, not the detected
    // content width: a thin wire frame's anti-aliased edges can fall under
    // the alpha threshold and under-measure its true extent, which then
    // wildly inflates the scale (huge oversized frame). The content box is
    // only used below to find where the artwork's center sits for anchoring.
    const box = this.contentBoxCache.get(this.fileByEntry) ?? FULL_BOX;
    const scale = (eyeDistance * SCALE_MULTIPLIER) / image.naturalWidth;

    if (!this.ema) {
      this.ema = { x: anchorX, y: anchorY, angle, scale };
    } else {
      this.ema.x += (anchorX - this.ema.x) * POSITION_SMOOTHING;
      this.ema.y += (anchorY - this.ema.y) * POSITION_SMOOTHING;
      this.ema.angle += (angle - this.ema.angle) * ROTATION_SMOOTHING;
      this.ema.scale += (scale - this.ema.scale) * SCALE_SMOOTHING;
    }

    const w = Math.max(MIN_DRAW_PX, image.naturalWidth * this.ema.scale);
    const h = Math.max(MIN_DRAW_PX, image.naturalHeight * this.ema.scale);

    // Anchor the CONTENT box's center on the eye line, not the padded
    // image's own center — so the eyes land at the lens center for any
    // PNG regardless of its transparent margins.
    const contentCenterXN = (box.minX + box.maxX) / 2;
    const contentCenterYN = (box.minY + box.maxY) / 2;

    ctx.save();
    ctx.translate(this.ema.x, this.ema.y);
    ctx.rotate(this.ema.angle);
    ctx.drawImage(image, -contentCenterXN * w, -contentCenterYN * h, w, h);
    ctx.restore();
  }
}

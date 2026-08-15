import type { CategoryRenderer, RendererConfig, RenderView, VideoFrameTransform } from "../types";

const FINISH_SETTINGS: Record<
  "matte" | "glossy" | "satin",
  {
    /** multiply pass — tints while keeping luminance/texture underneath */
    colorAlpha: number;
    /** soft-light pass — adds color richness, preserves highlights/shadows */
    richnessAlpha: number;
    /** overlay pass — feathered curvature shading (top light, bottom dark) */
    shadeAlpha: number;
    glossAlpha: number;
    glossScale: number;
  }
> = {
  matte: { colorAlpha: 0.6, richnessAlpha: 0.4, shadeAlpha: 0.5, glossAlpha: 0, glossScale: 0 },
  satin: { colorAlpha: 0.72, richnessAlpha: 0.48, shadeAlpha: 0.5, glossAlpha: 0.14, glossScale: 0.9 },
  glossy: { colorAlpha: 0.84, richnessAlpha: 0.55, shadeAlpha: 0.45, glossAlpha: 0.32, glossScale: 1 },
};

/** Blur in mask-canvas space; the mask canvas is half-res, so the
 *  effective feather on screen is 2x this value. */
const EDGE_FEATHER_BLUR = 1.6;

/** Mask canvas scale factor (cheapens the per-frame blur 4x). */
const MASK_SCALE = 0.5;

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const value = hex.replace("#", "");
  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16),
  };
}

export class LipstickRenderer implements CategoryRenderer {
  readonly id = "lipstick";
  readonly label = "Lipstick";
  readonly emoji = "💄";

  private config: RendererConfig = {};
  private maskCanvas: HTMLCanvasElement | null = null;
  private maskContext: CanvasRenderingContext2D | null = null;
  /** Cached lipstick color (re-parsed only when the shade changes). */
  private shadeRgb: { r: number; g: number; b: number } | null = null;
  /** Reusable projected-point buffers (no per-frame allocations). */
  private scratchOuter: { x: number; y: number }[] = [];
  private scratchInner: { x: number; y: number }[] = [];

  setConfig(config: RendererConfig): void {
    this.config = config;
    this.shadeRgb = config.shade ? hexToRgb(config.shade.hex) : null;
  }

  /** Project a normalized point into canvas space (buffer-reusing). */
  private projectInto(
    point: { x: number; y: number },
    transform: VideoFrameTransform,
    out: { x: number; y: number },
  ): void {
    const sourceX = transform.mirrored ? 1 - point.x : point.x;
    out.x = transform.offsetX + sourceX * transform.sourceWidth * transform.scale;
    out.y = transform.offsetY + point.y * transform.sourceHeight * transform.scale;
  }

  private ensureScratch(list: { x: number; y: number }[], length: number): { x: number; y: number }[] {
    while (list.length < length) {
      list.push({ x: 0, y: 0 });
    }
    return list;
  }

  draw(ctx: CanvasRenderingContext2D, view: RenderView): void {
    const tracking = view.tracking;
    const shade = this.config.shade;
    if (!tracking?.lipOuter || !tracking.lipInner || !shade) {
      return;
    }

    const { width, height, transform } = view;
    const outerCount = tracking.lipOuter.length;
    const innerCount = tracking.lipInner.length;
    const outerPoints = this.ensureScratch(this.scratchOuter, outerCount);
    const innerPoints = this.ensureScratch(this.scratchInner, innerCount);
    for (let i = 0; i < outerCount; i += 1) {
      this.projectInto(tracking.lipOuter[i], transform, outerPoints[i]);
    }
    for (let i = 0; i < innerCount; i += 1) {
      this.projectInto(tracking.lipInner[i], transform, innerPoints[i]);
    }
    if (outerCount === 0 || innerCount === 0) {
      return;
    }

    // Global opacity: mouth-open fade. The mouth interior stays empty while
    // the color on the lips dims slightly as the mouth opens.
    const opacity = 1 - tracking.mouthOpen * 0.55;
    if (opacity <= 0.01) {
      return;
    }

    const finish = this.config.finish?.value ?? "matte";
    const settings = FINISH_SETTINGS[finish];
    const { r, g, b } = this.shadeRgb ?? hexToRgb(shade.hex);
    const color = `rgb(${r}, ${g}, ${b})`;

    // Lipstick mask = outer lip polygon MINUS inner mouth polygon (evenodd).
    // The hole stays transparent — teeth and tongue are never colored.
    const maskPath = this.buildMaskPath(outerPoints, innerPoints, outerCount, innerCount);
    const bounds = this.pointBounds(outerPoints, outerCount);

    // 1. Texture-preserving color passes, clipped to the exact mask.
    //    Original lip pixels stay visible through every pass: multiply tints
    //    by the lipstick color while keeping luminance detail, soft-light
    //    enriches the color without flattening highlights or shadows.
    ctx.save();
    ctx.clip(maskPath, "evenodd");
    ctx.globalCompositeOperation = "multiply";
    ctx.globalAlpha = settings.colorAlpha * opacity;
    ctx.fillStyle = color;
    ctx.fillRect(bounds.x - 8, bounds.y - 8, bounds.width + 16, bounds.height + 16);
    ctx.globalCompositeOperation = "soft-light";
    ctx.globalAlpha = settings.richnessAlpha * opacity;
    ctx.fillRect(bounds.x - 8, bounds.y - 8, bounds.width + 16, bounds.height + 16);
    ctx.restore();

    // 2. Feathered shading pass: draw through a blurred half-res mask so the
    //    outer edges soften and the mouth hole stays crisp and empty. The
    //    top-to-bottom gradient is applied with "overlay" — it shades the
    //    lips' curvature while leaving the original texture visible.
    const mask = this.getMaskCanvas(width, height);
    const maskCtx = this.maskContext;
    if (mask && maskCtx) {
      maskCtx.clearRect(0, 0, mask.width, mask.height);
      maskCtx.setTransform(MASK_SCALE, 0, 0, MASK_SCALE, 0, 0);
      maskCtx.filter = `blur(${EDGE_FEATHER_BLUR}px)`;
      maskCtx.fillStyle = "white";
      maskCtx.fill(maskPath, "evenodd");
      maskCtx.filter = "none";

      maskCtx.globalCompositeOperation = "source-in";
      const gradient = maskCtx.createLinearGradient(0, bounds.y, 0, bounds.y + bounds.height);
      const lighten = (channel: number) => Math.round(channel + (255 - channel) * 0.28);
      const darken = (channel: number) => Math.round(channel * 0.92);
      gradient.addColorStop(0, `rgb(${lighten(r)}, ${lighten(g)}, ${lighten(b)})`);
      gradient.addColorStop(1, `rgb(${darken(r)}, ${darken(g)}, ${darken(b)})`);
      maskCtx.fillStyle = gradient;
      maskCtx.fillRect(0, 0, width, height);
      maskCtx.globalCompositeOperation = "source-over";
      maskCtx.setTransform(1, 0, 0, 1, 0, 0);

      ctx.save();
      ctx.globalCompositeOperation = "overlay";
      ctx.globalAlpha = settings.shadeAlpha * opacity;
      ctx.drawImage(mask, 0, 0, width, height);
      ctx.restore();
    }

    // 3. Gloss highlight, clipped to the mask.
    if (settings.glossAlpha > 0) {
      ctx.save();
      ctx.clip(maskPath, "evenodd");
      const cx = bounds.x + bounds.width * 0.5;
      const cy = bounds.y + bounds.height * 0.32;
      const rx = bounds.width * 0.42 * settings.glossScale;
      const ry = bounds.height * 0.16 * settings.glossScale;

      const highlight = ctx.createRadialGradient(cx, cy, 0, cx, cy, rx);
      highlight.addColorStop(0, `rgba(255,255,255,${settings.glossAlpha * opacity})`);
      highlight.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = highlight;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      if (finish === "glossy") {
        ctx.fillStyle = `rgba(255,255,255,${0.5 * opacity})`;
        ctx.beginPath();
        ctx.ellipse(
          bounds.x + bounds.width * 0.3,
          bounds.y + bounds.height * 0.3,
          bounds.width * 0.07,
          bounds.height * 0.06,
          -0.35,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
      ctx.restore();
    }
  }

  /** Outer subpath + inner subpath in one Path2D, filled with "evenodd". */
  private buildMaskPath(
    outer: { x: number; y: number }[],
    inner: { x: number; y: number }[],
    outerCount: number,
    innerCount: number,
  ): Path2D {
    const path = new Path2D();
    path.moveTo(outer[0].x, outer[0].y);
    for (let i = 1; i < outerCount; i += 1) {
      path.lineTo(outer[i].x, outer[i].y);
    }
    path.closePath();
    path.moveTo(inner[0].x, inner[0].y);
    for (let i = 1; i < innerCount; i += 1) {
      path.lineTo(inner[i].x, inner[i].y);
    }
    path.closePath();
    return path;
  }

  private getMaskCanvas(width: number, height: number): HTMLCanvasElement | null {
    const maskWidth = Math.max(1, Math.round(width * MASK_SCALE));
    const maskHeight = Math.max(1, Math.round(height * MASK_SCALE));
    if (!this.maskCanvas) {
      this.maskCanvas = document.createElement("canvas");
      this.maskContext = this.maskCanvas.getContext("2d");
    }
    if (!this.maskContext) {
      return null;
    }
    if (this.maskCanvas.width !== maskWidth) {
      this.maskCanvas.width = maskWidth;
    }
    if (this.maskCanvas.height !== maskHeight) {
      this.maskCanvas.height = maskHeight;
    }
    return this.maskCanvas;
  }

  private pointBounds(points: { x: number; y: number }[], count: number) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < count; i += 1) {
      const point = points[i];
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }
}

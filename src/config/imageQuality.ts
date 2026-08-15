/**
 * Live camera image-quality configuration. Every filter can be toggled from
 * this single object — the renderer reads it per frame and no engine code
 * needs to change. All values are tuned to stay subtle and natural.
 */
export type ImageQualityConfig = {
  /** Master switch — disables the whole pass (draws the raw frame). */
  enabled: boolean;
  /** Auto exposure: adapts the gain to the scene luminance. */
  autoExposure: boolean;
  /** Mild brightness lift on top of the exposure gain. */
  brightness: boolean;
  /** Adaptive contrast around the sampled scene pivot. */
  contrast: boolean;
  /** Light edge-gated sharpening (unsharp mask). */
  sharpening: boolean;
  /** Edge-preserving noise reduction (flat areas only). */
  noiseReduction: boolean;
  /** Luminance the auto exposure tries to hold (0..1). */
  exposureTarget: number;
  /** How fast the exposure adapts (0..1, higher = snappier). */
  exposureSpeed: number;
  /** Brightness multiplier, mild (>1 lifts, <1 dims). */
  brightnessLevel: number;
  /** Contrast factor around the pivot (1 = none). */
  contrastLevel: number;
  /** Unsharp-mask strength (0 = off). */
  sharpeningAmount: number;
  /** Noise-reduction blend strength (0 = off). */
  noiseReductionAmount: number;
};

export const imageQualityConfig: ImageQualityConfig = {
  /** Camera pixels are rendered as they come from the webcam on every
   *  screen — the live try-on must match the scan-page preview exactly. */
  enabled: false,
  autoExposure: true,
  brightness: true,
  contrast: true,
  sharpening: true,
  noiseReduction: true,
  exposureTarget: 0.46,
  exposureSpeed: 0.12,
  brightnessLevel: 1.05,
  contrastLevel: 1.09,
  sharpeningAmount: 0.28,
  noiseReductionAmount: 0.16,
};

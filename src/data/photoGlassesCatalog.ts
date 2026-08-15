import { AUTO_PHOTO_GLASS_ENTRIES } from "virtual:photo-glasses-catalog";

/**
 * The photo-upload glasses catalog: 2D frame artworks rendered only
 * in the Upload Photo flow (never in live camera mode). Each entry powers
 * both the product card preview and the PNG the PhotoGlassesRenderer draws
 * over the uploaded image.
 *
 * The catalog is AUTO-GENERATED at dev/build time from the folder
 * `public/assets/2d_glasses/` by the Vite plugin
 * `vite/autoPhotoGlassesPlugin.ts`. The folder is the single source of
 * truth — drop any valid image in there and it is picked up automatically,
 * with no manual catalog edits required.
 */
export type PhotoGlassCategory =
  | "aviator"
  | "round"
  | "rectangle"
  | "square"
  | "wayfarer"
  | "hipster"
  | "classic"
  | "clear";

export type PhotoGlass = {
  id: string;
  name: string;
  /** Path to the frame artwork (transparent PNG/WebP). */
  image: string;
  category: PhotoGlassCategory;
  /** Whether a ready-made thumbnail card exists for this frame. The cropped
   *  transparent artwork itself is used as the thumbnail — no placeholder. */
  thumbnail: boolean;
  /** Always false — the photo module performs no AI recommendation. */
  recommended: boolean;
  /** Optional extra scale multiplier (1 = default) to fine-tune individual
   *  frames against faces; the base scale is derived from eye distance. */
  scale?: number;
};

const CATEGORY_BY_ID: Record<PhotoGlassCategory, PhotoGlassCategory> = {
  aviator: "aviator",
  round: "round",
  rectangle: "rectangle",
  square: "square",
  wayfarer: "wayfarer",
  hipster: "hipster",
  classic: "classic",
  clear: "clear",
};

/** The full catalog shown in the photo-upload browsers, auto-discovered. */
export const PHOTO_GLASSES: PhotoGlass[] = AUTO_PHOTO_GLASS_ENTRIES.map((entry) => ({
  id: entry.id,
  name: entry.name,
  image: entry.image,
  category: CATEGORY_BY_ID[entry.category as PhotoGlassCategory] ?? "round",
  thumbnail: true,
  recommended: false,
}));

export function findPhotoGlass(id: string): PhotoGlass | null {
  return PHOTO_GLASSES.find((entry) => entry.id === id) ?? null;
}
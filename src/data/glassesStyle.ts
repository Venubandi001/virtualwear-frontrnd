import type { FaceShapeLabel } from "../store/tryOnEngineStore";
import type { GlassesCatalogEntry } from "./glassesCatalog";

/**
 * The catalog has no first-class style field — every SKU's shape is
 * inferred here from keywords in its id/sku/name instead.
 */
export type GlassesStyle =
  | "aviator"
  | "cat-eye"
  | "clubmaster"
  | "cockpit"
  | "wayfarer"
  | "round"
  | "rectangle"
  | "square"
  | "other";

const STYLE_KEYWORDS: { style: GlassesStyle; keywords: string[] }[] = [
  { style: "aviator", keywords: ["aviator"] },
  { style: "cat-eye", keywords: ["cateye", "cat-eye", "cat_eye"] },
  { style: "clubmaster", keywords: ["clubmaster", "clubround"] },
  { style: "cockpit", keywords: ["cockpit"] },
  { style: "wayfarer", keywords: ["wayfarer", "justin", "blaze"] },
  { style: "round", keywords: ["round"] },
  { style: "rectangle", keywords: ["rectangle", "rectangul", "marshal", "boyfriend"] },
  { style: "square", keywords: ["square"] },
];

export function inferGlassesStyle(entry: GlassesCatalogEntry): GlassesStyle {
  const haystack = `${entry.id} ${entry.sku} ${entry.name}`.toLowerCase();
  for (const { style, keywords } of STYLE_KEYWORDS) {
    if (keywords.some((keyword) => haystack.includes(keyword))) {
      return style;
    }
  }
  return "other";
}

/**
 * Classic optical-shop face-shape-to-frame heuristics: round faces read
 * softer with angular frames, oblong faces want width, oval faces flatter
 * almost anything. Ordered most-to-least flattering per face shape.
 */
const FACE_SHAPE_STYLE_PRIORITY: Record<FaceShapeLabel, GlassesStyle[]> = {
  Round: ["rectangle", "square", "wayfarer", "clubmaster", "cockpit"],
  Oval: ["aviator", "wayfarer", "cat-eye", "clubmaster", "round", "rectangle"],
  Oblong: ["round", "wayfarer", "square", "cockpit", "clubmaster"],
};

export function getRecommendedStyles(faceShape: FaceShapeLabel | null): GlassesStyle[] {
  if (!faceShape) {
    return [];
  }
  return FACE_SHAPE_STYLE_PRIORITY[faceShape] ?? [];
}

/**
 * Recommended-style entries first (in catalog order), then everything else.
 * Falls back to the untouched catalog when there's no face profile yet.
 */
export function sortGlassesByFaceMatch(
  catalog: GlassesCatalogEntry[],
  faceShape: FaceShapeLabel | null,
): { entries: GlassesCatalogEntry[]; recommendedIds: Set<string> } {
  const priority = getRecommendedStyles(faceShape);
  if (priority.length === 0) {
    return { entries: catalog, recommendedIds: new Set() };
  }
  const rank = new Map(priority.map((style, index) => [style, index]));

  const matched: { entry: GlassesCatalogEntry; rank: number }[] = [];
  const rest: GlassesCatalogEntry[] = [];
  const recommendedIds = new Set<string>();

  for (const entry of catalog) {
    const styleRank = rank.get(inferGlassesStyle(entry));
    if (styleRank !== undefined) {
      matched.push({ entry, rank: styleRank });
      recommendedIds.add(entry.id);
    } else {
      rest.push(entry);
    }
  }

  matched.sort((a, b) => a.rank - b.rank);
  return { entries: [...matched.map((m) => m.entry), ...rest], recommendedIds };
}

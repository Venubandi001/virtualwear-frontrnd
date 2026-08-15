import type { LipShapeLabel, SkinToneLabel } from "../store/tryOnEngineStore";
import type { LipstickShade, ShadeCategory } from "./lipstickShades";

/**
 * Classic makeup-artist heuristics: warm undertones lean into warm color
 * families, cool undertones into cool ones, neutral stays flexible.
 * Ordered most-to-least flattering per skin tone.
 */
const SKIN_TONE_FAMILY_PRIORITY: Record<SkinToneLabel, string[]> = {
  Warm: ["Coral", "Nude", "Red", "Brown"],
  Cool: ["Wine", "Purple", "Pink"],
  Neutral: ["Nude", "Pink", "Brown"],
};

/**
 * Thin lips read fuller in brighter/glossier shades; fuller lips can carry
 * deeper tones without looking overdone. Wide/Medium have no strong lean.
 */
const LIP_SHAPE_BRIGHTNESS_BIAS: Record<LipShapeLabel, "bright-first" | "deep-first" | "neutral"> = {
  Thin: "bright-first",
  Full: "deep-first",
  Wide: "neutral",
  Medium: "neutral",
};

function relativeLuminance(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function sortLipstickByFaceMatch(
  categories: ShadeCategory[],
  skinTone: SkinToneLabel | null,
  lipShape: LipShapeLabel | null,
): { shades: LipstickShade[]; recommendedNames: Set<string> } {
  const priority = skinTone ? SKIN_TONE_FAMILY_PRIORITY[skinTone] ?? [] : [];
  const flat = categories.flatMap((category) =>
    category.shades.map((shade) => ({ shade, family: category.label })),
  );

  if (priority.length === 0) {
    return { shades: flat.map((entry) => entry.shade), recommendedNames: new Set() };
  }

  const rank = new Map(priority.map((family, index) => [family, index]));
  const bias = lipShape ? LIP_SHAPE_BRIGHTNESS_BIAS[lipShape] : "neutral";

  const matched: { shade: LipstickShade; rank: number; luminance: number }[] = [];
  const rest: LipstickShade[] = [];
  const recommendedNames = new Set<string>();

  flat.forEach(({ shade, family }) => {
    const familyRank = rank.get(family);
    if (familyRank !== undefined) {
      matched.push({ shade, rank: familyRank, luminance: relativeLuminance(shade.hex) });
      recommendedNames.add(shade.name);
    } else {
      rest.push(shade);
    }
  });

  matched.sort((a, b) => {
    if (a.rank !== b.rank) {
      return a.rank - b.rank;
    }
    if (bias === "bright-first") {
      return b.luminance - a.luminance;
    }
    if (bias === "deep-first") {
      return a.luminance - b.luminance;
    }
    return 0;
  });

  return { shades: [...matched.map((m) => m.shade), ...rest], recommendedNames };
}

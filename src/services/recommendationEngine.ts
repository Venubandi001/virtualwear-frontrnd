import type { EngineProfile } from "../store/tryOnEngineStore";

export type RecommendationCategory = "lipstick" | "glasses";

export type Recommendation = {
  id: string;
  category: RecommendationCategory;
  product: string;
  confidence: number;
  reason: string;
  accent: string;
  finish?: "matte" | "glossy" | "satin";
};

type RuleType = "skinTone" | "finish" | "faceShape" | "faceWidth" | "eyeDistance";

type RecommendationRule = {
  type: RuleType;
  value: string;
  strength: number;
};

type Candidate = {
  id: string;
  category: RecommendationCategory;
  product: string;
  accent: string;
  finish?: "Gloss" | "Matte" | "Satin";
  rules: RecommendationRule[];
  reasons: Partial<Record<RuleType, string>>;
  /** Glasses only: minimum symmetry score (0-100) this style flatters. */
  symmetryMin?: number;
  symmetryReason?: string;
};

const LIP_SHAPE_FINISH: Record<string, "Gloss" | "Matte" | "Satin"> = {
  Thin: "Gloss",
  Full: "Matte",
  Wide: "Matte",
  Medium: "Satin",
};

const CANDIDATES: Candidate[] = [
  {
    id: "lip-coral",
    category: "lipstick",
    product: "Coral",
    accent: "#ff6f61",
    finish: "Gloss",
    rules: [
      { type: "skinTone", value: "Warm", strength: 2 },
      { type: "finish", value: "Gloss", strength: 1 },
    ],
    reasons: {
      skinTone: "your warm undertone glows with sun-kissed corals",
      finish: "a gloss finish adds luminous shine to your lips",
    },
  },
  {
    id: "lip-nude",
    category: "lipstick",
    product: "Nude",
    accent: "#d9a08a",
    finish: "Satin",
    rules: [
      { type: "skinTone", value: "Warm", strength: 2 },
      { type: "finish", value: "Satin", strength: 1 },
    ],
    reasons: {
      skinTone: "your warm undertone is flattered by soft nude tones",
      finish: "a satin finish keeps your nude look effortlessly wearable",
    },
  },
  {
    id: "lip-cherry",
    category: "lipstick",
    product: "Cherry Red",
    accent: "#d21f3c",
    finish: "Matte",
    rules: [
      { type: "skinTone", value: "Warm", strength: 2 },
      { type: "finish", value: "Matte", strength: 1 },
    ],
    reasons: {
      skinTone: "your warm undertone matches vibrant reds like cherry",
      finish: "a matte cherry flatters your defined lip shape",
    },
  },
  {
    id: "lip-peach",
    category: "lipstick",
    product: "Peach",
    accent: "#ffb37e",
    finish: "Gloss",
    rules: [
      { type: "skinTone", value: "Warm", strength: 2 },
      { type: "finish", value: "Gloss", strength: 1 },
    ],
    reasons: {
      skinTone: "your warm undertone pairs beautifully with peachy shades",
      finish: "a gloss finish brightens and plumps your lips",
    },
  },
  {
    id: "lip-berry",
    category: "lipstick",
    product: "Berry",
    accent: "#8e1f5b",
    finish: "Matte",
    rules: [
      { type: "skinTone", value: "Cool", strength: 2 },
      { type: "finish", value: "Matte", strength: 1 },
    ],
    reasons: {
      skinTone: "your cool undertone is made for rich berry tones",
      finish: "a matte berry suits your defined lip shape",
    },
  },
  {
    id: "lip-wine",
    category: "lipstick",
    product: "Wine",
    accent: "#722f37",
    finish: "Matte",
    rules: [
      { type: "skinTone", value: "Cool", strength: 2 },
      { type: "finish", value: "Matte", strength: 1 },
    ],
    reasons: {
      skinTone: "your cool undertone carries deep wine hues beautifully",
      finish: "a matte finish gives wine a polished, modern edge",
    },
  },
  {
    id: "lip-pink",
    category: "lipstick",
    product: "Soft Pink",
    accent: "#f4a7b9",
    finish: "Gloss",
    rules: [
      { type: "skinTone", value: "Cool", strength: 2 },
      { type: "finish", value: "Gloss", strength: 1 },
    ],
    reasons: {
      skinTone: "your cool undertone pairs perfectly with soft pinks",
      finish: "a gloss finish makes pink feel fresh and dewy",
    },
  },
  {
    id: "lip-mauve",
    category: "lipstick",
    product: "Mauve",
    accent: "#b4788f",
    finish: "Satin",
    rules: [
      { type: "skinTone", value: "Cool", strength: 2 },
      { type: "finish", value: "Satin", strength: 1 },
    ],
    reasons: {
      skinTone: "your cool undertone is elevated by mauve's muted tones",
      finish: "a satin finish softens mauve into an everyday favorite",
    },
  },
  {
    id: "lip-rosewood",
    category: "lipstick",
    product: "Rosewood",
    accent: "#a06b6b",
    finish: "Satin",
    rules: [
      { type: "skinTone", value: "Neutral", strength: 2 },
      { type: "finish", value: "Satin", strength: 1 },
    ],
    reasons: {
      skinTone: "your neutral undertone makes rosewood universally flattering",
      finish: "a satin finish brings warmth to a balanced look",
    },
  },
  {
    id: "lip-velvet-rose",
    category: "lipstick",
    product: "Velvet Rose",
    accent: "#c2526e",
    finish: "Satin",
    rules: [
      { type: "skinTone", value: "Neutral", strength: 2 },
      { type: "finish", value: "Satin", strength: 1 },
    ],
    reasons: {
      skinTone: "your neutral undertone harmonizes with rosy velvet tones",
      finish: "a satin finish gives velvet rose a soft, rich glow",
    },
  },
  {
    id: "aviator",
    category: "glasses",
    product: "Aviator",
    accent: "#94a3b8",
    rules: [
      { type: "faceShape", value: "Oval", strength: 2 },
      { type: "eyeDistance", value: "Average", strength: 1 },
      { type: "skinTone", value: "Cool", strength: 1 },
    ],
    symmetryMin: 80,
    symmetryReason: "clean aviator lines keep your symmetrical features balanced",
    reasons: {
      faceShape: "your oval face pairs perfectly with classic aviators",
      eyeDistance: "aviators sit effortlessly on your balanced eye spacing",
      skinTone: "silver metal aviators flatter your cool undertone",
    },
  },
  {
    id: "rectangle",
    category: "glasses",
    product: "Rectangle",
    accent: "#38bdf8",
    rules: [
      { type: "faceShape", value: "Round", strength: 2 },
      { type: "faceWidth", value: "Wide", strength: 1 },
      { type: "skinTone", value: "Warm", strength: 1 },
    ],
    symmetryMin: 80,
    symmetryReason: "their even proportions suit your symmetrical face",
    reasons: {
      faceShape: "rectangle frames add angles that define your round face",
      faceWidth: "a wide rectangle frame flatters your wide face",
      skinTone: "warm undertones shine with tortoise-style rectangle frames",
    },
  },
  {
    id: "cat-eye",
    category: "glasses",
    product: "Cat Eye",
    accent: "#f472b6",
    rules: [
      { type: "faceShape", value: "Oval", strength: 2 },
      { type: "faceWidth", value: "Narrow", strength: 1 },
    ],
    symmetryMin: 85,
    symmetryReason: "your highly symmetrical features carry cat-eye drama effortlessly",
    reasons: {
      faceShape: "cat-eye frames echo the elegant lines of your oval face",
      faceWidth: "upturned cat-eye corners widen your narrow face",
    },
  },
];

export class RecommendationEngine {
  recommendForCategory(
    profile: EngineProfile | null,
    category: RecommendationCategory | null,
  ): Recommendation[] {
    if (!profile || !category) {
      return [];
    }

    return CANDIDATES.filter((candidate) => candidate.category === category)
      .map((candidate) => this.score(candidate, profile))
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, 5);
  }

  private score(candidate: Candidate, profile: EngineProfile): Recommendation {
    let matched = 0;
    let total = 0;
    const applied: { strength: number; reason: string }[] = [];

    for (const rule of candidate.rules) {
      total += rule.strength;
      if (this.matches(rule, candidate, profile)) {
        matched += rule.strength;
        applied.push({
          strength: rule.strength,
          reason: candidate.reasons[rule.type] ?? "",
        });
      }
    }

    if (candidate.symmetryMin !== undefined) {
      total += 1;
      if (profile.symmetryScore >= candidate.symmetryMin) {
        matched += 1;
        applied.push({
          strength: 1,
          reason: candidate.symmetryReason ?? "",
        });
      }
    }

    const ratio = total === 0 ? 0 : matched / total;
    const confidence = Math.round(profile.confidence * (0.55 + 0.45 * ratio));

    return {
      id: candidate.id,
      category: candidate.category,
      product: candidate.product,
      confidence,
      reason: this.buildReason(applied),
      accent: candidate.accent,
      finish: candidate.finish?.toLowerCase() as Recommendation["finish"],
    };
  }

  private matches(
    rule: RecommendationRule,
    candidate: Candidate,
    profile: EngineProfile,
  ): boolean {
    switch (rule.type) {
      case "skinTone":
        return profile.skinTone === rule.value;
      case "finish":
        return candidate.finish === LIP_SHAPE_FINISH[profile.lipShape];
      case "faceShape":
        return profile.faceShape === rule.value;
      case "faceWidth":
        return profile.faceWidth === rule.value;
      case "eyeDistance":
        return profile.eyeDistance === rule.value;
    }
  }

  private buildReason(applied: { strength: number; reason: string }[]): string {
    const top = applied
      .sort((a, b) => b.strength - a.strength)
      .slice(0, 2)
      .map((item) => item.reason);

    if (top.length === 0) {
      return "Recommended because it pairs well with your features.";
    }

    return "Recommended because " + top.join("; ");
  }
}

export const recommendationEngine = new RecommendationEngine();

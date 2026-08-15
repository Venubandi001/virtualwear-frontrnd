import type { CategoryRenderer } from "../types";
import type { TryOnCategory } from "../../store/tryOnStore";
import { LipstickRenderer } from "./LipstickRenderer";
import { PlaceholderRenderer } from "./PlaceholderRenderer";
import { GlassesRenderer } from "../../engine/GlassesRenderer";
import { EarringsRenderer } from "../../engine/EarringsRenderer";

export function createCategoryRenderer(category: TryOnCategory): CategoryRenderer {
  switch (category) {
    case "lipstick":
      return new LipstickRenderer();
    case "glasses":
      return new GlassesRenderer();
    case "earrings":
      return new EarringsRenderer();
    case "ring":
      return new PlaceholderRenderer("ring", "Ring", "💍");
    case "watch":
      return new PlaceholderRenderer("watch", "Watch", "⌚");
    case "necklace":
      return new PlaceholderRenderer("necklace", "Necklace", "📿");
  }
}

import { create } from "zustand";

export type TryOnCategory =
  | "glasses"
  | "lipstick"
  | "ring"
  | "watch"
  | "necklace"
  | "earrings";

export const CATEGORY_META: Record<TryOnCategory, { label: string; emoji: string }> = {
  glasses: { label: "Glasses", emoji: "👓" },
  lipstick: { label: "Lipstick", emoji: "💄" },
  ring: { label: "Ring", emoji: "💍" },
  watch: { label: "Watch", emoji: "⌚" },
  necklace: { label: "Necklace", emoji: "📿" },
  earrings: { label: "Earrings", emoji: "👂" },
};

export const TRY_ON_CATEGORIES = Object.keys(CATEGORY_META) as TryOnCategory[];

type TryOnState = {
  selectedCategory: TryOnCategory | null;
  selectCategory: (category: TryOnCategory) => void;
  clearCategory: () => void;
};

export const useTryOnStore = create<TryOnState>()((set) => ({
  selectedCategory: null,
  selectCategory: (category) => set({ selectedCategory: category }),
  clearCategory: () => set({ selectedCategory: null }),
}));

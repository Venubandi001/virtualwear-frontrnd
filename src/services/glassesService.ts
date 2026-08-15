import { apiClient } from "./apiClient";

export type GlassesItem = {
  id: string;
  name: string;
  style: "round" | "square" | "cat" | "aviator" | "minimal";
  frameColor: string;
  tint: number;
};

const FALLBACK_GLASSES: GlassesItem[] = [
  { id: "round", name: "Round", style: "round", frameColor: "#8b5a2b", tint: 0.06 },
  { id: "square", name: "Square", style: "square", frameColor: "#1a1a1e", tint: 0.08 },
  { id: "cat", name: "Cat-Eye", style: "cat", frameColor: "#7a1f2b", tint: 0.05 },
  { id: "aviator", name: "Aviator", style: "aviator", frameColor: "#c9a227", tint: 0.12 },
  { id: "minimal", name: "Minimal", style: "minimal", frameColor: "#c0c4cc", tint: 0.04 },
];

export async function loadGlasses(): Promise<GlassesItem[]> {
  try {
    const response = await apiClient.get<GlassesItem[]>("/api/v1/glasses", {
      timeout: 3000,
    });
    if (Array.isArray(response.data) && response.data.length > 0) {
      return response.data;
    }
  } catch {
    // Glasses API not available yet — fall back to the built-in catalog.
  }
  return FALLBACK_GLASSES;
}

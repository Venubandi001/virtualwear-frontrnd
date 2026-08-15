import { apiClient, getApiErrorMessage } from "../../services/apiClient";
import type { BodyType, Fit, HeightUnit, Size, WeightUnit } from "../config";

export type ClothingColor = { name: string; hex: string };

export type ClothingProduct = {
  id: string;
  name: string;
  brand: string;
  category: string;
  price: number;
  colors: ClothingColor[];
  sizes: Size[];
  materials: string[];
  fits: Fit[];
  imagePath: string;
};

export type ClothingCatalog = {
  products: ClothingProduct[];
  sizes: Size[];
  fits: Fit[];
  bodyTypes: BodyType[];
};

export type ClothingProfile = {
  height: number;
  heightUnit: HeightUnit;
  weight: number;
  weightUnit: WeightUnit;
  bodyType: BodyType;
  topSize: Size;
  bottomSize: Size;
  fitPreference: Fit;
  skinTone: string;
  fitNotes: string;
};

export type ClothingSelection = {
  productId: string;
  size: Size;
  fit: Fit;
  color: ClothingColor;
};

export class ClothingTryOnError extends Error {}

export async function loadClothingCatalog(): Promise<ClothingCatalog> {
  const response = await apiClient.get<ClothingCatalog>("/api/v1/clothing");
  return response.data;
}

export async function generateClothingTryOn(
  profile: ClothingProfile,
  selection: ClothingSelection,
  photos: { front: Blob; side: Blob; back: Blob },
  garment: Blob,
): Promise<string> {
  const form = new FormData();
  form.append(
    "profile",
    JSON.stringify({
      height: profile.height,
      heightUnit: profile.heightUnit,
      weight: profile.weight,
      weightUnit: profile.weightUnit,
      bodyType: profile.bodyType,
      topSize: profile.topSize,
      bottomSize: profile.bottomSize,
      fitPreference: profile.fitPreference,
      skinTone: profile.skinTone,
      fitNotes: profile.fitNotes,
    }),
  );
  form.append(
    "product",
    JSON.stringify({
      id: selection.productId,
      size: selection.size,
      fit: selection.fit,
      color: selection.color.name,
      colorHex: selection.color.hex,
    }),
  );
  form.append("front", photos.front, "front.jpg");
  form.append("side", photos.side, "side.jpg");
  form.append("back", photos.back, "back.jpg");
  form.append("garment", garment, `${selection.productId}.jpg`);

  try {
    const response = await apiClient.post<{ image: string }>("/api/v1/tryon/clothing", form, {
      timeout: 120000,
    });
    return response.data.image;
  } catch (error) {
    throw new ClothingTryOnError(getApiErrorMessage(error));
  }
}

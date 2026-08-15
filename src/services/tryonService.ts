import { apiClient } from "./apiClient";

export type LipstickFinish = "matte" | "glossy" | "satin";

export type RecommendedLipstick = {
  id: number;
  brand: string;
  name: string;
  hex_color: string;
  finish: LipstickFinish;
  price: number;
  thumbnail: string | null;
  category: string;
};

export type RecommendationResponse = {
  skin_tone: "warm" | "cool" | "neutral";
  lipsticks: RecommendedLipstick[];
};

export async function dataUrlToFile(
  dataUrl: string,
  fileName: string,
  mimeType: string,
): Promise<File> {
  const blob = await (await fetch(dataUrl)).blob();
  return new File([blob], fileName, { type: mimeType });
}

export async function applyLipstick(
  image: File,
  hexColor: string,
  finish: LipstickFinish,
): Promise<string> {
  const formData = new FormData();
  formData.append("image", image);
  formData.append("hex_color", hexColor);
  formData.append("finish", finish);

  const response = await apiClient.post<Blob>("/api/v1/apply-lipstick", formData, {
    responseType: "blob",
  });
  return URL.createObjectURL(response.data);
}

export async function recommendLipsticks(
  image: File,
): Promise<RecommendationResponse> {
  const formData = new FormData();
  formData.append("image", image);

  const response = await apiClient.post<RecommendationResponse>("/recommend", formData);
  return response.data;
}

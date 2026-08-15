import { create } from "zustand";
import { LIPSTICK_FINISHES, LIPSTICK_SHADE_CATEGORIES } from "../data/lipstickShades";
import type { LipstickFinishOption } from "../data/lipstickShades";
import type { Vec3 } from "../live/types";
import type { TryOnCategory } from "./tryOnStore";

export type InputMode = "camera" | "upload";

export type EngineBoundingBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type EngineHeadRotation = {
  pitch: number;
  roll: number;
  yaw: number;
};

export type EngineFaceAnalysis = {
  boundingBox: EngineBoundingBox | null;
  confidence: number | null;
  headRotation: EngineHeadRotation | null;
};

export type EngineLipLandmarks = {
  outer: Vec3[];
  inner: Vec3[];
};

export type SkinToneLabel = "Warm" | "Cool" | "Neutral";
export type FaceShapeLabel = "Round" | "Oval" | "Oblong";
export type LipShapeLabel = "Wide" | "Full" | "Medium" | "Thin";
export type EyeDistanceLabel = "Wide" | "Average" | "Close";
export type FaceWidthLabel = "Wide" | "Medium" | "Narrow";

export type EngineProfile = {
  skinTone: SkinToneLabel;
  faceShape: FaceShapeLabel;
  lipShape: LipShapeLabel;
  eyeDistance: EyeDistanceLabel;
  faceWidth: FaceWidthLabel;
  symmetryScore: number;
  confidence: number;
  detectedAt: number;
};

export type UploadAnalysis = {
  faceLandmarks: Vec3[];
  lipLandmarks: EngineLipLandmarks;
  faceAnalysis: EngineFaceAnalysis;
  skinTone: SkinToneLabel;
};

export type OnboardingScanResult = {
  inputMode: InputMode;
  originalImage: string;
  faceLandmarks: Vec3[];
  lipLandmarks: EngineLipLandmarks;
  faceAnalysis: EngineFaceAnalysis;
  skinTone: SkinToneLabel;
  faceShape: FaceShapeLabel;
  lipShape: LipShapeLabel;
  eyeDistance: EyeDistanceLabel;
  faceWidth: FaceWidthLabel;
  symmetryScore: number;
  confidence: number;
};

type CameraState = {
  started: boolean;
  status: "idle" | "starting" | "ready" | "error";
  error: string | null;
  attempt: number;
};

type UploadState = {
  active: boolean;
  fileName: string | null;
  imageData: string | null;
};

type EngineStoreFields = {
  inputMode: InputMode | null;
  camera: CameraState;
  upload: UploadState;
  originalImage: string | null;
  sourceImage: string | null;
  processedImage: string | null;
  faceLandmarks: Vec3[] | null;
  lipLandmarks: EngineLipLandmarks | null;
  faceBoundingBox: EngineBoundingBox | null;
  faceAnalysis: EngineFaceAnalysis | null;
  skinTone: SkinToneLabel | null;
  faceShape: FaceShapeLabel | null;
  lipShape: LipShapeLabel | null;
  aiProfile: EngineProfile | null;
  currentCategory: TryOnCategory;
  currentShade: { name: string; hex: string } | null;
  finish: LipstickFinishOption;
  debugMode: boolean;
  debugReactRenders: number;
};

type TryOnEngineState = EngineStoreFields & {
  startCamera: () => void;
  stopCamera: () => void;
  retryCamera: () => void;
  setCameraStatus: (status: CameraState["status"], error?: string | null) => void;
  completeOnboarding: (result: OnboardingScanResult) => void;
  resetUploadSession: () => void;
  setCategory: (category: TryOnCategory) => void;
  setShade: (shade: { name: string; hex: string } | null) => void;
  setFinish: (finish: LipstickFinishOption) => void;
  setProcessedImage: (imageDataUrl: string) => void;
  toggleDebug: () => void;
  setDebugReactRenders: (count: number) => void;
};

const initialState: EngineStoreFields = {
  inputMode: null,
  camera: { started: false, status: "idle", error: null, attempt: 0 },
  upload: { active: false, fileName: null, imageData: null },
  originalImage: null,
  sourceImage: null,
  processedImage: null,
  faceLandmarks: null,
  lipLandmarks: null,
  faceBoundingBox: null,
  faceAnalysis: null,
  skinTone: null,
  faceShape: null,
  lipShape: null,
  aiProfile: null,
  currentCategory: "glasses",
  currentShade: LIPSTICK_SHADE_CATEGORIES[0].shades[0],
  finish: LIPSTICK_FINISHES[0],
  debugMode: false,
  debugReactRenders: 0,
};

export const useTryOnEngineStore = create<TryOnEngineState>()((set) => ({
  ...initialState,

  startCamera: () =>
    set((state) => ({
      camera: { ...state.camera, started: true, status: "idle", error: null },
    })),

  stopCamera: () =>
    set((state) => ({
      camera: { ...state.camera, started: false, status: "idle", error: null },
    })),

  retryCamera: () =>
    set((state) => ({
      camera: {
        ...state.camera,
        status: "idle",
        error: null,
        attempt: state.camera.attempt + 1,
      },
    })),

  setCameraStatus: (status, error = null) =>
    set((state) => ({ camera: { ...state.camera, status, error } })),

  completeOnboarding: (result) =>
    set(() => ({
      inputMode: result.inputMode,
      originalImage: result.originalImage,
      sourceImage: result.inputMode === "upload" ? result.originalImage : null,
      upload:
        result.inputMode === "upload"
          ? { active: true, fileName: "ai-scan-photo.jpg", imageData: result.originalImage }
          : { active: false, fileName: null, imageData: null },
      processedImage: null,
      faceLandmarks: result.faceLandmarks,
      lipLandmarks: result.lipLandmarks,
      faceBoundingBox: result.faceAnalysis.boundingBox,
      faceAnalysis: result.faceAnalysis,
      skinTone: result.skinTone,
      faceShape: result.faceShape,
      lipShape: result.lipShape,
      aiProfile: {
        skinTone: result.skinTone,
        faceShape: result.faceShape,
        lipShape: result.lipShape,
        eyeDistance: result.eyeDistance,
        faceWidth: result.faceWidth,
        symmetryScore: result.symmetryScore,
        confidence: result.confidence,
        detectedAt: Date.now(),
      },
    })),

  // Fully resets the "which input did the user pick, and what came from it"
  // slice of state — everything that must NOT survive an Exit / navigate-away
  // / route unmount. Deliberately leaves `camera` alone (stopCamera() is
  // called separately right alongside this) and leaves currentCategory/
  // currentShade/finish/debugMode untouched — those are UI preferences, not
  // upload-derived data, and resetting them isn't part of this bug.
  resetUploadSession: () =>
    set((state) => {
      // Defensive: today upload photos are stored as data URLs (readAsDataURL),
      // never object URLs, so this is a no-op — but if that ever changes,
      // don't leak a blob: URL across sessions.
      for (const value of [state.originalImage, state.sourceImage, state.upload.imageData]) {
        if (value?.startsWith("blob:")) {
          URL.revokeObjectURL(value);
        }
      }

      return {
        inputMode: null,
        upload: { active: false, fileName: null, imageData: null },
        originalImage: null,
        sourceImage: null,
        processedImage: null,
        faceLandmarks: null,
        lipLandmarks: null,
        faceBoundingBox: null,
        faceAnalysis: null,
        skinTone: null,
        faceShape: null,
        lipShape: null,
        aiProfile: null,
      };
    }),

  setCategory: (category) => set({ currentCategory: category }),

  setShade: (shade) => set({ currentShade: shade }),

  setFinish: (finish) => set({ finish }),

  setProcessedImage: (imageDataUrl) => set({ processedImage: imageDataUrl }),

  toggleDebug: () => set((state) => ({ debugMode: !state.debugMode })),

  setDebugReactRenders: (count) => set({ debugReactRenders: count }),
}));

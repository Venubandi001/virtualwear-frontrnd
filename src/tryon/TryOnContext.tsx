import { createContext, memo, useContext, useMemo, type ReactNode } from "react";
import type { LipstickFinishOption } from "../data/lipstickShades";
import type { TryOnCategory } from "../store/tryOnStore";
import {
  useTryOnEngineStore,
  type EngineFaceAnalysis,
  type EngineProfile,
} from "../store/tryOnEngineStore";

/**
 * Try-On state is split into two contexts so high-frequency writes never
 * re-render the whole studio:
 *  - TryOnActionsContext: stable setters (never changes).
 *  - TryOnDataContext: current input/selection. Notably `processedImage`
 *    (written every ~300ms by the upload paint loop) is NOT part of it —
 *    nothing in the UI reads it, so the studio never re-renders on those
 *    writes.
 */

type TryOnActions = {
  setCategory: (category: TryOnCategory) => void;
  setShade: (shade: { name: string; hex: string } | null) => void;
  setFinish: (finish: LipstickFinishOption) => void;
  setProcessedImage: (imageDataUrl: string) => void;
};

type TryOnData = {
  sourceType: "camera" | "upload" | null;
  sourceImage: string | null;
  faceAnalysis: EngineFaceAnalysis | null;
  currentCategory: TryOnCategory;
  currentShade: { name: string; hex: string } | null;
  finish: LipstickFinishOption;
  aiProfile: EngineProfile | null;
};

const TryOnActionsContext = createContext<TryOnActions | null>(null);
const TryOnDataContext = createContext<TryOnData | null>(null);

function TryOnProviderInner({ children }: { children: ReactNode }) {
  const sourceType = useTryOnEngineStore((state) => state.inputMode);
  const sourceImage = useTryOnEngineStore((state) => state.sourceImage);
  const faceAnalysis = useTryOnEngineStore((state) => state.faceAnalysis);
  const currentCategory = useTryOnEngineStore((state) => state.currentCategory);
  const currentShade = useTryOnEngineStore((state) => state.currentShade);
  const finish = useTryOnEngineStore((state) => state.finish);
  const aiProfile = useTryOnEngineStore((state) => state.aiProfile);

  const setCategory = useTryOnEngineStore((state) => state.setCategory);
  const setShade = useTryOnEngineStore((state) => state.setShade);
  const setFinish = useTryOnEngineStore((state) => state.setFinish);
  const setProcessedImage = useTryOnEngineStore((state) => state.setProcessedImage);

  const actions = useMemo<TryOnActions>(
    () => ({ setCategory, setShade, setFinish, setProcessedImage }),
    [setCategory, setShade, setFinish, setProcessedImage],
  );

  const data = useMemo<TryOnData>(
    () => ({
      sourceType,
      sourceImage,
      faceAnalysis,
      currentCategory,
      currentShade,
      finish,
      aiProfile,
    }),
    [
      sourceType,
      sourceImage,
      faceAnalysis,
      currentCategory,
      currentShade,
      finish,
      aiProfile,
    ],
  );

  return (
    <TryOnActionsContext.Provider value={actions}>
      <TryOnDataContext.Provider value={data}>{children}</TryOnDataContext.Provider>
    </TryOnActionsContext.Provider>
  );
}

export const TryOnProvider = memo(TryOnProviderInner);

function useTryOnActions(): TryOnActions {
  const value = useContext(TryOnActionsContext);
  if (!value) {
    throw new Error("useTryOnActions must be used inside TryOnProvider");
  }
  return value;
}

function useTryOnData(): TryOnData {
  const value = useContext(TryOnDataContext);
  if (!value) {
    throw new Error("useTryOnData must be used inside TryOnProvider");
  }
  return value;
}

/** Full state for consumers that need both data and setters. */
export function useTryOn(): TryOnData & TryOnActions {
  return { ...useTryOnData(), ...useTryOnActions() };
}

/** Setters only — never re-renders when the try-on data changes. */
export function useTryOnActionsOnly(): TryOnActions {
  return useTryOnActions();
}

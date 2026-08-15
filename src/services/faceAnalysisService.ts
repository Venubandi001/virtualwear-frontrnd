import type { Vec3, HeadRotation } from "../live/types";
import type {
  EyeDistanceLabel,
  FaceShapeLabel,
  FaceWidthLabel,
  LipShapeLabel,
} from "../store/tryOnEngineStore";

const FACE_TOP = 10;
const FACE_BOTTOM = 152;
const CHEEK_RIGHT = 234;
const CHEEK_LEFT = 454;
const JAW_RIGHT = 172;
const JAW_LEFT = 397;
const TEMPLE_RIGHT = 54;
const TEMPLE_LEFT = 284;
const IRIS_RIGHT = 468;
const IRIS_LEFT = 473;
const LIP_CORNER_RIGHT = 61;
const LIP_CORNER_LEFT = 291;
const LIP_TOP = 0;
const LIP_BOTTOM = 17;
const NOSE_MID = 168;

const SYMMETRY_PAIRS: ReadonlyArray<readonly [number, number]> = [
  [33, 263],
  [133, 362],
  [61, 291],
  [172, 397],
  [234, 454],
  [105, 334],
];

export type FaceGeometryMetrics = {
  faceHeight: number;
  cheekWidth: number;
  jawWidth: number;
  foreheadWidth: number;
  interIrisDistance: number;
  lipWidth: number;
  lipHeight: number;
};

function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pairDistance(landmarks: Vec3[], first: number, second: number): number {
  const a = landmarks[first];
  const b = landmarks[second];
  if (!a || !b) {
    return 0;
  }
  return distance(a, b);
}

export function analyzeFaceGeometry(landmarks: Vec3[]): FaceGeometryMetrics {
  return {
    faceHeight: pairDistance(landmarks, FACE_TOP, FACE_BOTTOM),
    cheekWidth: pairDistance(landmarks, CHEEK_RIGHT, CHEEK_LEFT),
    jawWidth: pairDistance(landmarks, JAW_RIGHT, JAW_LEFT),
    foreheadWidth: pairDistance(landmarks, TEMPLE_RIGHT, TEMPLE_LEFT),
    interIrisDistance: pairDistance(landmarks, IRIS_RIGHT, IRIS_LEFT),
    lipWidth: pairDistance(landmarks, LIP_CORNER_RIGHT, LIP_CORNER_LEFT),
    lipHeight: pairDistance(landmarks, LIP_TOP, LIP_BOTTOM),
  };
}

export function classifyFaceShape(landmarks: Vec3[]): FaceShapeLabel {
  const { faceHeight, cheekWidth, jawWidth } = analyzeFaceGeometry(landmarks);
  if (faceHeight <= 0 || cheekWidth <= 0 || jawWidth <= 0) {
    return "Oval";
  }

  const cheekRatio = cheekWidth / faceHeight;
  const jawRatio = jawWidth / cheekWidth;

  if (jawRatio >= 0.9 && cheekRatio >= 0.68) {
    return "Round";
  }

  if (cheekRatio >= 0.62) {
    return "Oval";
  }

  return "Oblong";
}

export function classifyLipShape(landmarks: Vec3[]): LipShapeLabel {
  const { lipWidth, lipHeight } = analyzeFaceGeometry(landmarks);
  if (lipWidth <= 0 || lipHeight <= 0) {
    return "Medium";
  }

  const ratio = lipWidth / lipHeight;

  if (ratio >= 2.3) {
    return "Wide";
  }

  if (ratio >= 2.0) {
    return "Full";
  }

  if (ratio >= 1.75) {
    return "Medium";
  }

  return "Thin";
}

export function classifyEyeDistance(landmarks: Vec3[]): EyeDistanceLabel {
  const { interIrisDistance, cheekWidth } = analyzeFaceGeometry(landmarks);
  if (interIrisDistance <= 0 || cheekWidth <= 0) {
    return "Average";
  }

  const ratio = interIrisDistance / cheekWidth;

  if (ratio >= 0.5) {
    return "Wide";
  }

  if (ratio >= 0.42) {
    return "Average";
  }

  return "Close";
}

export function classifyFaceWidth(landmarks: Vec3[]): FaceWidthLabel {
  const { cheekWidth, faceHeight } = analyzeFaceGeometry(landmarks);
  if (cheekWidth <= 0 || faceHeight <= 0) {
    return "Medium";
  }

  const ratio = cheekWidth / faceHeight;

  if (ratio >= 0.72) {
    return "Wide";
  }

  if (ratio >= 0.6) {
    return "Medium";
  }

  return "Narrow";
}

export function computeSymmetryScore(landmarks: Vec3[]): number {
  const center = landmarks[NOSE_MID];
  const { cheekWidth, faceHeight } = analyzeFaceGeometry(landmarks);
  if (!center || cheekWidth <= 0 || faceHeight <= 0) {
    return 80;
  }

  let errorSum = 0;
  let validPairs = 0;
  for (const [left, right] of SYMMETRY_PAIRS) {
    const a = landmarks[left];
    const b = landmarks[right];
    if (!a || !b) {
      continue;
    }
    const mirroredX = 2 * center.x - a.x;
    errorSum += Math.abs(mirroredX - b.x) / cheekWidth;
    errorSum += Math.abs(a.y - b.y) / faceHeight;
    validPairs += 1;
  }

  if (validPairs === 0) {
    return 80;
  }

  const averageError = errorSum / validPairs;
  const score = Math.round(
    Math.max(0, Math.min(1, 1 - averageError * 2)) * 100,
  );
  return score;
}

export function estimateConfidence(
  landmarks: Vec3[],
  headRotation: HeadRotation | null,
  symmetryScore: number,
): number {
  const completeness = Math.min(1, landmarks.length / 478);

  let frontal = 1;
  if (headRotation) {
    const yawPenalty = Math.min(1, Math.abs(headRotation.yaw) / 60);
    const pitchPenalty = Math.min(1, Math.abs(headRotation.pitch) / 45);
    frontal = 1 - (yawPenalty + pitchPenalty) / 2;
  }

  const confidence = Math.round(
    (0.4 * completeness + 0.3 * (symmetryScore / 100) + 0.3 * frontal) * 100,
  );

  return Math.max(50, Math.min(99, confidence));
}

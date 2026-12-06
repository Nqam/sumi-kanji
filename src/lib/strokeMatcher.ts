import type { Point } from '../types/kanji';
import { resamplePolyline, sampleSvgPath } from './svgPathSampler';

export type StrokeGrade = 'good' | 'warn' | 'bad';

export interface StrokeMatchDetail {
  index: number;
  score: number;
  status: StrokeGrade;
}

export interface StrokeVerifyResult {
  passed: boolean;
  strokeCountMatch: boolean;
  orderMismatch: boolean;
  drawnCount: number;
  expectedCount: number;
  score: number;
  strokeResults: StrokeMatchDetail[];
  feedback: string;
}

const SAMPLE_POINTS = 24;
const VIEWBOX_SIZE = 109;
const VIEWBOX_CENTER = VIEWBOX_SIZE / 2;

interface BBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  cx: number;
  cy: number;
  scale: number;
}

function computeBBox(strokes: Point[][]): BBox {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const stroke of strokes) {
    for (const p of stroke) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }

  if (!Number.isFinite(minX)) {
    return {
      minX: 0,
      maxX: VIEWBOX_SIZE,
      minY: 0,
      maxY: VIEWBOX_SIZE,
      cx: VIEWBOX_CENTER,
      cy: VIEWBOX_CENTER,
      scale: VIEWBOX_SIZE,
    };
  }

  const w = maxX - minX;
  const h = maxY - minY;
  // Minimum scale of 32 preserves aspect ratio for single horizontal/vertical strokes
  const scale = Math.max(w, h, 32);
  return {
    minX,
    maxX,
    minY,
    maxY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    scale,
  };
}

function blendNormalizedStrokes(strokes: Point[][], refBox: BBox): Point[][] {
  const userBox = computeBBox(strokes);
  return strokes.map((stroke) =>
    stroke.map((p) => {
      const normX = refBox.cx + ((p.x - userBox.cx) / userBox.scale) * refBox.scale;
      const normY = refBox.cy + ((p.y - userBox.cy) / userBox.scale) * refBox.scale;
      return {
        x: 0.4 * p.x + 0.6 * normX,
        y: 0.4 * p.y + 0.6 * normY,
      };
    })
  );
}

function cosineSim(ax: number, ay: number, bx: number, by: number): number {
  const magA = Math.hypot(ax, ay);
  const magB = Math.hypot(bx, by);
  if (magA < 1e-4 || magB < 1e-4) return 1;
  return (ax * bx + ay * by) / (magA * magB);
}

function scoreStrokePair(user: Point[], ref: Point[]): number {
  if (user.length === 0 || ref.length === 0) return 0;

  // 1. Mean Euclidean point-to-point distance in 109x109 space
  let distSum = 0;
  const n = Math.min(user.length, ref.length);
  for (let i = 0; i < n; i++) {
    distSum += Math.hypot(user[i].x - ref[i].x, user[i].y - ref[i].y);
  }
  const meanDist = distSum / n;

  // 2. Overall start->end direction cosine similarity
  const uDx = user[user.length - 1].x - user[0].x;
  const uDy = user[user.length - 1].y - user[0].y;
  const rDx = ref[ref.length - 1].x - ref[0].x;
  const rDy = ref[ref.length - 1].y - ref[0].y;
  const endDirCos = cosineSim(uDx, uDy, rDx, rDy);

  // 3. Local segment tangent cosine similarity (catches curved/hooked strokes drawn backwards)
  let segCosSum = 0;
  let segCount = 0;
  const step = 4;
  for (let i = 0; i + step < n; i += step) {
    const ux = user[i + step].x - user[i].x;
    const uy = user[i + step].y - user[i].y;
    const rx = ref[i + step].x - ref[i].x;
    const ry = ref[i + step].y - ref[i].y;
    segCosSum += cosineSim(ux, uy, rx, ry);
    segCount++;
  }
  const segDirCos = segCount > 0 ? segCosSum / segCount : endDirCos;
  const dirCos = 0.55 * endDirCos + 0.45 * segDirCos;

  // Distance score: ~100 at 0px, ~65 at 14px, ~36 at 20px, ~12 at 30px
  const distScore = 100 * Math.exp(-Math.pow(meanDist / 20, 1.7));

  // Direction multiplier: strongly penalize reversed or perpendicular strokes
  let dirFactor = 1;
  if (dirCos < -0.15) {
    dirFactor = 0.2;
  } else if (dirCos < 0.35) {
    dirFactor = 0.45 + 0.55 * Math.max(0, dirCos);
  } else {
    dirFactor = 0.72 + 0.28 * dirCos;
  }

  return Math.round(Math.max(0, Math.min(100, distScore * dirFactor)));
}

function gradeFromScore(score: number): StrokeGrade {
  if (score >= 65) return 'good';
  if (score >= 42) return 'warn';
  return 'bad';
}

/**
 * Verify user-drawn strokes (in 109x109 coordinates) against KanjiVG SVG path strings.
 */
export function verifyKanjiDrawing(
  drawnStrokes: Point[][],
  expectedPaths: string[]
): StrokeVerifyResult {
  const drawnCount = drawnStrokes.length;
  const expectedCount = expectedPaths.length;

  if (expectedCount === 0) {
    return {
      passed: drawnCount > 0,
      strokeCountMatch: true,
      orderMismatch: false,
      drawnCount,
      expectedCount,
      score: drawnCount > 0 ? 80 : 0,
      strokeResults: drawnStrokes.map((_, index) => ({ index, score: 80, status: 'good' })),
      feedback: 'Принято',
    };
  }

  if (drawnCount === 0) {
    return {
      passed: false,
      strokeCountMatch: false,
      orderMismatch: false,
      drawnCount: 0,
      expectedCount,
      score: 0,
      strokeResults: [],
      feedback: `Нарисуйте иероглиф (${expectedCount} черт)`,
    };
  }

  // Sample reference paths
  const refSampled = expectedPaths.map((d) => sampleSvgPath(d, SAMPLE_POINTS));
  const refBox = computeBBox(refSampled);

  // Resample user strokes & apply blended bbox normalization
  const userResampled = drawnStrokes.map((s) => resamplePolyline(s, SAMPLE_POINTS));
  const userNorm = blendNormalizedStrokes(userResampled, refBox);

  // Check stroke count first
  if (drawnCount !== expectedCount) {
    const diff = expectedCount - drawnCount;
    const feedback =
      diff > 0
        ? `Нарисовано ${drawnCount} из ${expectedCount} черт (не хватает ${diff})`
        : `Лишние черты: ${drawnCount} вместо ${expectedCount}`;

    const partialCount = Math.min(drawnCount, expectedCount);
    const strokeResults: StrokeMatchDetail[] = userNorm.map((u, idx) => {
      if (idx >= partialCount) return { index: idx, score: 20, status: 'bad' };
      const sc = scoreStrokePair(u, refSampled[idx]);
      return { index: idx, score: sc, status: gradeFromScore(sc) };
    });

    const avg =
      strokeResults.reduce((acc, r) => acc + r.score, 0) / Math.max(1, strokeResults.length);
    const penalizedScore = Math.round(Math.min(45, avg * 0.55));

    return {
      passed: false,
      strokeCountMatch: false,
      orderMismatch: false,
      drawnCount,
      expectedCount,
      score: penalizedScore,
      strokeResults,
      feedback,
    };
  }

  // In-order matching
  const inOrderScores = userNorm.map((u, i) => scoreStrokePair(u, refSampled[i]));
  const inOrderAvg = inOrderScores.reduce((a, b) => a + b, 0) / expectedCount;
  const inOrderMin = Math.min(...inOrderScores);

  // Greedy best-assignment matching to detect swapped stroke order
  const usedRef = new Set<number>();
  const bestOrderScores: number[] = [];
  for (let i = 0; i < drawnCount; i++) {
    let bestScore = -1;
    let bestJ = -1;
    for (let j = 0; j < expectedCount; j++) {
      if (usedRef.has(j)) continue;
      const sc = scoreStrokePair(userNorm[i], refSampled[j]);
      if (sc > bestScore) {
        bestScore = sc;
        bestJ = j;
      }
    }
    if (bestJ !== -1) usedRef.add(bestJ);
    bestOrderScores.push(Math.max(0, bestScore));
  }
  const bestOrderAvg = bestOrderScores.reduce((a, b) => a + b, 0) / expectedCount;

  const isOrderSwapped = bestOrderAvg - inOrderAvg >= 12 && bestOrderAvg >= 68;
  const finalScores = isOrderSwapped ? bestOrderScores : inOrderScores;
  const finalAvg = Math.round(isOrderSwapped ? bestOrderAvg : inOrderAvg);
  const finalMin = Math.min(...finalScores);

  const passed = isOrderSwapped
    ? bestOrderAvg >= 68 && finalMin >= 35
    : inOrderAvg >= 60 && inOrderMin >= 32;

  const strokeResults: StrokeMatchDetail[] = finalScores.map((sc, index) => ({
    index,
    score: sc,
    status: gradeFromScore(sc),
  }));

  let feedback: string;
  if (passed && isOrderSwapped) {
    feedback = `Форма верная (${finalAvg}%)! Обратите внимание на порядок черт`;
  } else if (passed && finalAvg >= 85) {
    feedback = `Отлично! Точность ${finalAvg}%`;
  } else if (passed) {
    feedback = `Верно! Точность ${finalAvg}%`;
  } else {
    feedback = `Попробуйте точнее (${finalAvg}%). Обратите внимание на форму и направление черт`;
  }

  return {
    passed,
    strokeCountMatch: true,
    orderMismatch: isOrderSwapped,
    drawnCount,
    expectedCount,
    score: finalAvg,
    strokeResults,
    feedback,
  };
}

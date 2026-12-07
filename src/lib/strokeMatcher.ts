import type { Point } from '../types/kanji';
import { formatStrokes } from './formatRu';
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

function polylineLength(pts: Point[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  return len;
}

function cosineSim(ax: number, ay: number, bx: number, by: number): number {
  const magA = Math.hypot(ax, ay);
  const magB = Math.hypot(bx, by);
  if (magA < 1e-4 && magB < 1e-4) return 1;
  if (magA < 1e-4 || magB < 1e-4) return Math.max(magA, magB) >= 4 ? 0 : 0.7;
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

  // 2. Distance score: ~100 at 0px, ~65 at 14px, ~36 at 20px, ~12 at 30px
  const distScore = 100 * Math.exp(-Math.pow(meanDist / 20, 1.7));

  // 3. Anti-dot & stroke length ratio check
  const userLen = polylineLength(user);
  const refLen = polylineLength(ref);
  if (refLen >= 8 && userLen < Math.max(4, refLen * 0.22)) {
    return Math.min(15, Math.round(distScore * 0.15));
  }

  // 4. Overall start->end direction cosine similarity
  const uDx = user[user.length - 1].x - user[0].x;
  const uDy = user[user.length - 1].y - user[0].y;
  const rDx = ref[ref.length - 1].x - ref[0].x;
  const rDy = ref[ref.length - 1].y - ref[0].y;
  const endDirCos = cosineSim(uDx, uDy, rDx, rDy);

  // 5. Local segment tangent cosine similarity (catches curved/hooked strokes drawn backwards)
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

  // Direction multiplier: strongly penalize reversed or perpendicular strokes (skip harsh penalty on tiny <9px ticks/dots)
  let dirFactor = 1;
  if (refLen >= 9) {
    if (dirCos < -0.15) {
      dirFactor = 0.2;
    } else if (dirCos < 0.35) {
      dirFactor = 0.45 + 0.55 * Math.max(0, dirCos);
    } else {
      dirFactor = 0.72 + 0.28 * dirCos;
    }
  } else {
    dirFactor = 0.68 + 0.32 * Math.max(0, dirCos);
  }

  let lengthFactor = 1;
  if (refLen >= 16) {
    const ratio = userLen / Math.max(refLen, 1e-4);
    if (ratio < 0.68) {
      lengthFactor = Math.max(0.25, Math.pow(ratio / 0.68, 1.5));
    } else if (ratio > 1.45) {
      lengthFactor = Math.max(0.3, Math.pow(1.45 / ratio, 1.5));
    }
  } else if (refLen >= 8) {
    const ratio = userLen / Math.max(refLen, 1e-4);
    if (ratio < 0.45) {
      lengthFactor = Math.max(0.25, ratio / 0.45);
    } else if (ratio > 2.3) {
      lengthFactor = Math.max(0.35, 2.3 / ratio);
    }
  }

  return Math.round(Math.max(0, Math.min(100, distScore * dirFactor * lengthFactor)));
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
      feedback: `Нарисуйте иероглиф (${formatStrokes(expectedCount)})`,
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
  const finalAvg = isOrderSwapped
    ? Math.min(82, Math.round(bestOrderAvg * 0.88))
    : Math.round(inOrderAvg);
  const sortedScores = [...finalScores].sort((a, b) => a - b);
  const finalMin = sortedScores[0] ?? 0;
  const robustMin = expectedCount >= 10 ? (sortedScores[1] ?? finalMin) : finalMin;

  const passed = isOrderSwapped
    ? bestOrderAvg >= 68 && robustMin >= 35
    : expectedCount >= 10
    ? inOrderAvg >= 60 && (finalMin >= 32 || (inOrderAvg >= 62 && robustMin >= 32))
    : inOrderAvg >= 60 && finalMin >= 32;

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

/**
 * Compute start, direction endpoint, and midpoint of a KanjiVG SVG path in 109x109 coordinates.
 */
export function getStrokeGuideInfo(d: string): {
  start: Point;
  dirEnd: Point;
  mid: Point;
} {
  const pts = sampleSvgPath(d, 12);
  if (pts.length === 0) {
    const center = { x: VIEWBOX_CENTER, y: VIEWBOX_CENTER };
    return { start: center, dirEnd: center, mid: center };
  }
  const start = pts[0];
  const dirEnd = pts[Math.min(2, pts.length - 1)];
  const mid = pts[Math.floor(pts.length / 2)];
  return { start, dirEnd, mid };
}

/**
 * Verify a single user-drawn stroke against one KanjiVG stroke in absolute 109x109 coordinates.
 */
export function verifySingleStroke(
  drawnStroke: Point[],
  expectedPath: string
): { passed: boolean; score: number; feedback: string } {
  if (drawnStroke.length === 0) {
    return { passed: false, score: 0, feedback: 'Проведите черту по выделенной линии' };
  }

  const ref = sampleSvgPath(expectedPath, SAMPLE_POINTS);
  const user = resamplePolyline(drawnStroke, SAMPLE_POINTS);
  const score = scoreStrokePair(user, ref);

  const refLen = polylineLength(ref);
  const uDx = user[user.length - 1].x - user[0].x;
  const uDy = user[user.length - 1].y - user[0].y;
  const rDx = ref[ref.length - 1].x - ref[0].x;
  const rDy = ref[ref.length - 1].y - ref[0].y;
  const endCos = cosineSim(uDx, uDy, rDx, rDy);

  const passed = score >= 52;
  let feedback = 'Точно!';
  if (!passed) {
    if (refLen >= 9 && endCos < 0.1) {
      feedback = 'Проверьте направление черты';
    } else {
      feedback = 'Проведите черту по выделенной линии';
    }
  }

  return { passed, score, feedback };
}

/**
 * Verify only the remaining strokes of a partially pre-filled kanji in absolute 109x109 coordinates.
 */
export function verifyPartialKanjiDrawing(
  drawnStrokes: Point[][],
  allExpectedPaths: string[],
  prefilledCount: number
): StrokeVerifyResult {
  const remainingExpected = allExpectedPaths.slice(prefilledCount);
  const expectedCount = remainingExpected.length;
  const drawnCount = drawnStrokes.length;

  if (expectedCount === 0) {
    return {
      passed: true,
      strokeCountMatch: true,
      orderMismatch: false,
      drawnCount,
      expectedCount: 0,
      score: 100,
      strokeResults: [],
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
      feedback: `Дорисуйте ещё ${formatStrokes(expectedCount)}`,
    };
  }

  const refSampled = remainingExpected.map((d) => sampleSvgPath(d, SAMPLE_POINTS));
  const userResampled = drawnStrokes.map((s) => resamplePolyline(s, SAMPLE_POINTS));

  if (drawnCount !== expectedCount) {
    const diff = expectedCount - drawnCount;
    const feedback =
      diff > 0
        ? `Дорисовано ${drawnCount} из ${expectedCount} черт (не хватает ${diff})`
        : `Лишние черты: ${drawnCount} вместо ${expectedCount}`;
    const partialCount = Math.min(drawnCount, expectedCount);
    const strokeResults: StrokeMatchDetail[] = userResampled.map((u, idx) => {
      if (idx >= partialCount) return { index: idx, score: 20, status: 'bad' };
      const sc = scoreStrokePair(u, refSampled[idx]);
      return { index: idx, score: sc, status: gradeFromScore(sc) };
    });
    const avg =
      strokeResults.reduce((acc, r) => acc + r.score, 0) / Math.max(1, strokeResults.length);
    return {
      passed: false,
      strokeCountMatch: false,
      orderMismatch: false,
      drawnCount,
      expectedCount,
      score: Math.round(Math.min(45, avg * 0.55)),
      strokeResults,
      feedback,
    };
  }

  const scores = userResampled.map((u, idx) => scoreStrokePair(u, refSampled[idx]));
  const avg = Math.round(scores.reduce((a, b) => a + b, 0) / expectedCount);
  const minScore = Math.min(...scores);
  const passed = avg >= 52 && minScore >= 32;

  const strokeResults: StrokeMatchDetail[] = scores.map((sc, index) => ({
    index,
    score: sc,
    status: gradeFromScore(sc),
  }));

  const feedback = passed
    ? avg >= 80
      ? `Отлично! Дорисовано точно (${avg}%)`
      : `Верно! Точность ${avg}%`
    : `Попробуйте точнее (${avg}%). Сравните с недостающими чертами`;

  return {
    passed,
    strokeCountMatch: true,
    orderMismatch: false,
    drawnCount,
    expectedCount,
    score: avg,
    strokeResults,
    feedback,
  };
}

import type { KanjiProgress } from '../types/kanji';

export interface KanjiAccuracyInfo {
  studied: boolean;
  percent: number | null;
  attempts: number;
  correct: number;
  drawAttempts: number;
  drawSuccess: number;
  quizAttempts: number;
  quizSuccess: number;
}

export function computeKanjiAccuracy(progress?: KanjiProgress): KanjiAccuracyInfo {
  const drawAttempts = progress?.drawAttempts ?? 0;
  const drawSuccess = progress?.drawSuccess ?? 0;
  const quizAttempts = progress?.quizAttempts ?? 0;
  const quizSuccess = progress?.quizSuccess ?? 0;
  const attempts = drawAttempts + quizAttempts;
  const correct = drawSuccess + quizSuccess;

  if (attempts > 0) {
    const rawPct = Math.round((correct / attempts) * 100);
    return {
      studied: true,
      percent: Math.max(0, Math.min(100, rawPct)),
      attempts,
      correct,
      drawAttempts,
      drawSuccess,
      quizAttempts,
      quizSuccess,
    };
  }

  if (progress && (progress.status === 'known' || progress.status === 'mastered')) {
    return {
      studied: true,
      percent: 100,
      attempts: 0,
      correct: 0,
      drawAttempts: 0,
      drawSuccess: 0,
      quizAttempts: 0,
      quizSuccess: 0,
    };
  }

  return {
    studied: false,
    percent: null,
    attempts: 0,
    correct: 0,
    drawAttempts: 0,
    drawSuccess: 0,
    quizAttempts: 0,
    quizSuccess: 0,
  };
}

/**
 * Maps accuracy percentage (0..100) to a smooth red -> yellow -> green HSL hue.
 */
export function accuracyToHue(percent: number): number {
  const clamped = Math.max(0, Math.min(100, percent));
  if (clamped <= 50) {
    return Math.round(2 + (clamped / 50) * (46 - 2));
  }
  return Math.round(46 + ((clamped - 50) / 50) * (142 - 46));
}

/**
 * Returns 0..1 factor to soften the green end (50..100%) by ~30% while keeping red/yellow vivid.
 */
export function accuracyToSoften(percent: number): number {
  const clamped = Math.max(0, Math.min(100, percent));
  if (clamped <= 50) return 0;
  return Number(((clamped - 50) / 50).toFixed(2));
}

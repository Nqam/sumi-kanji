import { describe, expect, it } from 'vitest';
import { accuracyToHue, accuracyToSoften, computeKanjiAccuracy } from '../kanjiAccuracy';
import type { KanjiProgress } from '../../types/kanji';

function makeProgress(patch: Partial<KanjiProgress>): KanjiProgress {
  return {
    status: 'learning',
    drawAttempts: 0,
    drawSuccess: 0,
    drawBestScore: 0,
    quizAttempts: 0,
    quizSuccess: 0,
    streak: 0,
    lastReviewed: 0,
    updatedAt: 0,
    ...patch,
  };
}

describe('kanjiAccuracy', () => {
  it('marks unstudied kanji when progress is missing or has zero attempts', () => {
    expect(computeKanjiAccuracy(undefined)).toEqual({
      studied: false,
      percent: null,
      attempts: 0,
      correct: 0,
      drawAttempts: 0,
      drawSuccess: 0,
      quizAttempts: 0,
      quizSuccess: 0,
    });

    expect(computeKanjiAccuracy(makeProgress({ status: 'new' })).studied).toBe(false);
    expect(computeKanjiAccuracy(makeProgress({ status: 'learning' })).studied).toBe(false);
  });

  it('computes combined draw + quiz accuracy percentage', () => {
    const info = computeKanjiAccuracy(
      makeProgress({
        drawAttempts: 3,
        drawSuccess: 2,
        quizAttempts: 1,
        quizSuccess: 0,
      }),
    );
    expect(info.studied).toBe(true);
    expect(info.attempts).toBe(4);
    expect(info.correct).toBe(2);
    expect(info.percent).toBe(50);
  });

  it('treats known and mastered kanji without recorded attempts as 100%', () => {
    expect(computeKanjiAccuracy(makeProgress({ status: 'known' }))).toMatchObject({
      studied: true,
      percent: 100,
    });
    expect(computeKanjiAccuracy(makeProgress({ status: 'mastered' }))).toMatchObject({
      studied: true,
      percent: 100,
    });
  });

  it('maps accuracy to smooth red -> yellow -> green hues and clamps out-of-range values', () => {
    expect(accuracyToHue(-10)).toBe(2);
    expect(accuracyToHue(0)).toBe(2);
    expect(accuracyToHue(50)).toBe(46);
    expect(accuracyToHue(100)).toBe(142);
    expect(accuracyToHue(150)).toBe(142);
    expect(accuracyToHue(25)).toBe(24);
    expect(accuracyToHue(75)).toBe(94);
  });

  it('computes green soften factor only above 50% and clamps bounds', () => {
    expect(accuracyToSoften(-10)).toBe(0);
    expect(accuracyToSoften(0)).toBe(0);
    expect(accuracyToSoften(50)).toBe(0);
    expect(accuracyToSoften(75)).toBe(0.5);
    expect(accuracyToSoften(100)).toBe(1);
    expect(accuracyToSoften(140)).toBe(1);
  });

  it('clamps computeKanjiAccuracy percent to [0, 100] on corrupted counts', () => {
    expect(
      computeKanjiAccuracy(makeProgress({ drawAttempts: 2, drawSuccess: 5 })).percent,
    ).toBe(100);
    expect(
      computeKanjiAccuracy(makeProgress({ drawAttempts: 4, drawSuccess: -2 })).percent,
    ).toBe(0);
  });
});

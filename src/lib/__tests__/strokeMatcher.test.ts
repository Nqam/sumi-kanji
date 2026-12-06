import { describe, expect, it } from 'vitest';
import { verifyKanjiDrawing } from '../strokeMatcher';
import { sampleSvgPath } from '../svgPathSampler';

// Real KanjiVG paths for 日 (4 strokes) and 二 (2 strokes) and 人 (2 strokes)
const KANJI_NI = [
  'M25.25,32.4c1.77,0.37,4.78,0.53,6.55,0.37c12.45-1.14,29.7-3.39,43.24-3.76c2.95-0.08,4.73,0.18,6.21,0.36',
  'M12.5,80.25c2.37,0.5,6.73,0.68,9.09,0.5c22.41-1.75,45.66-4.5,66.22-4.74c3.95-0.05,6.32,0.24,8.3,0.49',
];

const KANJI_HITO = [
  'M54.5,20c0.37,2.12,0.23,4.03-0.22,6.27C51.68,39.48,38.25,72.25,16.5,87.25',
  'M46,54.25c6.12,6,25.51,22.24,35.52,29.72c3.66,2.73,6.94,4.64,11.48,5.53',
];

const KANJI_HI = [
  'M31.5,24.5c1.12,1.12,1.72,2.76,1.72,4.25c0,1.49-0.22,52.25-0.22,55.5',
  'M34.23,26.92c7.52-0.67,33.65-3.42,37.82-3.68c3.47-0.22,5.69,1.25,5.69,4.26c0,5.25-0.19,35.74-0.19,53.75',
  'M34.23,53.75c9.64-0.75,33.02-2.75,42.3-2.99',
  'M34.11,81.48c10.77-0.73,30.64-2.23,42.42-2.7',
];

describe('strokeMatcher', () => {
  it('passes when user draws exact KanjiVG strokes', () => {
    const user = KANJI_HI.map((d) => sampleSvgPath(d, 24));
    const res = verifyKanjiDrawing(user, KANJI_HI);
    expect(res.passed).toBe(true);
    expect(res.strokeCountMatch).toBe(true);
    expect(res.score).toBeGreaterThan(90);
  });

  it('passes realistic shifted and slightly scaled finger drawing', () => {
    const user = KANJI_HI.map((d) =>
      sampleSvgPath(d, 24).map((p) => ({
        x: p.x * 0.78 + 12,
        y: p.y * 0.78 + 8,
      }))
    );
    const res = verifyKanjiDrawing(user, KANJI_HI);
    expect(res.passed).toBe(true);
    expect(res.strokeCountMatch).toBe(true);
    expect(res.score).toBeGreaterThan(65);
  });

  it('fails when stroke count is wrong (missing or extra stroke)', () => {
    const userMissing = KANJI_HI.slice(0, 3).map((d) => sampleSvgPath(d, 24));
    const res = verifyKanjiDrawing(userMissing, KANJI_HI);
    expect(res.passed).toBe(false);
    expect(res.strokeCountMatch).toBe(false);
    expect(res.drawnCount).toBe(3);
    expect(res.expectedCount).toBe(4);
  });

  it('fails when drawing a completely different kanji with same stroke count (人 vs 二)', () => {
    const userHito = KANJI_HITO.map((d) => sampleSvgPath(d, 24));
    const res = verifyKanjiDrawing(userHito, KANJI_NI);
    expect(res.strokeCountMatch).toBe(true);
    expect(res.passed).toBe(false);
  });

  it('penalizes reversed stroke direction', () => {
    const reversedNi = KANJI_NI.map((d) => sampleSvgPath(d, 24).reverse());
    const res = verifyKanjiDrawing(reversedNi, KANJI_NI);
    expect(res.passed).toBe(false);
  });
});

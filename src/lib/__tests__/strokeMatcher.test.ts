import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { KanjiEntry } from '../../types/kanji';
import {
  getStrokeGuideInfo,
  verifyKanjiDrawing,
  verifyPartialKanjiDrawing,
  verifySingleStroke,
} from '../strokeMatcher';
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

  it('passes all 2136 kanji on exact & wobbled draws and rejects single-dot taps', () => {
    const dataDir = path.resolve(__dirname, '../../../public/data');
    const entries = JSON.parse(
      fs.readFileSync(path.join(dataDir, 'kanji.json'), 'utf8')
    ) as KanjiEntry[];
    const chunks: Record<number, Record<string, string[]>> = {};
    for (const g of [1, 2, 3, 4, 5, 6, 8]) {
      chunks[g] = JSON.parse(
        fs.readFileSync(path.join(dataDir, `strokes-g${g}.json`), 'utf8')
      );
    }

    let exactFailures = 0;
    let wobbleFailures = 0;
    let dotFalsePositives = 0;

    for (const e of entries) {
      const paths = chunks[e.g][e.k];
      const sampled = paths.map((d) => sampleSvgPath(d, 24));

      if (!verifyKanjiDrawing(sampled, paths).passed) exactFailures++;

      const wobbled = sampled.map((s, si) =>
        s.map((p, pi) => ({
          x: p.x * 0.82 + 9 + Math.sin(pi * 0.25 + si) * 2.2,
          y: p.y * 0.82 + 7 + Math.cos(pi * 0.25 + si) * 2.2,
        }))
      );
      if (!verifyKanjiDrawing(wobbled, paths).passed) wobbleFailures++;

      const dots = sampled.map((s) => [s[12]]);
      if (verifyKanjiDrawing(dots, paths).passed) dotFalsePositives++;
    }

    expect(exactFailures).toBe(0);
    expect(wobbleFailures).toBe(0);
    expect(dotFalsePositives).toBe(0);
  });

  it('maintains high recognition quality across 2136 kanji under natural/thumb draws while blocking unfair mastery', () => {
    const dataDir = path.resolve(__dirname, '../../../public/data');
    const entries = JSON.parse(
      fs.readFileSync(path.join(dataDir, 'kanji.json'), 'utf8')
    ) as KanjiEntry[];
    const chunks: Record<number, Record<string, string[]>> = {};
    for (const g of [1, 2, 3, 4, 5, 6, 8]) {
      chunks[g] = JSON.parse(
        fs.readFileSync(path.join(dataDir, `strokes-g${g}.json`), 'utf8')
      );
    }

    let naturalPass = 0;
    let natural85 = 0;
    let thumbPass = 0;
    let thumb85 = 0;
    let reversedFalsePass = 0;
    let swappedOver85 = 0;

    for (const e of entries) {
      const paths = chunks[e.g][e.k];
      const sampled = paths.map((d) => sampleSvgPath(d, 24));

      // Natural finger drawing: 0.88x scale, slight shift, +-2.5px wobble
      const natural = sampled.map((s, si) =>
        s.map((p, pi) => ({
          x: p.x * 0.88 + 6 + Math.sin(pi * 0.4 + si * 1.7) * 2.5,
          y: p.y * 0.88 + 4 + Math.cos(pi * 0.35 + si * 2.1) * 2.5,
        }))
      );
      const rNat = verifyKanjiDrawing(natural, paths);
      if (rNat.passed) naturalPass++;
      if (rNat.passed && rNat.score >= 85) natural85++;

      // Small shifted thumb draw: 0.70x scale, (+18, +14), +-2px wobble
      const thumb = sampled.map((s, si) =>
        s.map((p, pi) => ({
          x: p.x * 0.7 + 18 + Math.sin(pi * 0.3 + si) * 2.0,
          y: p.y * 0.7 + 14 + Math.cos(pi * 0.3 + si) * 2.0,
        }))
      );
      const rThumb = verifyKanjiDrawing(thumb, paths);
      if (rThumb.passed) thumbPass++;
      if (rThumb.passed && rThumb.score >= 85) thumb85++;

      // Reversed direction on all strokes
      const reversed = sampled.map((s) => [...s].reverse());
      if (verifyKanjiDrawing(reversed, paths).passed) reversedFalsePass++;

      // Swapped first & last strokes: must never award 85%+ mastery
      if (sampled.length >= 2) {
        const swapped = [...sampled];
        [swapped[0], swapped[swapped.length - 1]] = [swapped[swapped.length - 1], swapped[0]];
        const rSwapped = verifyKanjiDrawing(swapped, paths);
        if (rSwapped.orderMismatch && rSwapped.score >= 85) swappedOver85++;
      }
    }

    expect(naturalPass).toBe(entries.length);
    expect(natural85 / entries.length).toBeGreaterThanOrEqual(0.99);
    expect(thumbPass / entries.length).toBeGreaterThanOrEqual(0.99);
    expect(thumb85 / entries.length).toBeGreaterThanOrEqual(0.98);
    expect(reversedFalsePass).toBe(0);
    expect(swappedOver85).toBe(0);

    // Confusable same-stroke-count pairs must either fail or stay strictly below 85% mastery
    const map = new Map<string, string[]>();
    for (const e of entries) map.set(e.k, chunks[e.g][e.k]);
    const mustFail: Array<[string, string]> = [
      ['人', '八'],
      ['人', '入'],
      ['十', '二'],
      ['大', '山'],
      ['大', '川'],
      ['日', '月'],
      ['日', '木'],
      ['日', '火'],
      ['日', '中'],
      ['白', '目'],
    ];
    for (const [a, b] of mustFail) {
      const drawn = map.get(a)!.map((d) => sampleSvgPath(d, 24));
      expect(verifyKanjiDrawing(drawn, map.get(b)!).passed).toBe(false);
    }

    for (const [a, b] of [
      ['右', '左'],
      ['田', '由'],
    ] as const) {
      const drawn = map.get(a)!.map((d) => sampleSvgPath(d, 24));
      expect(verifyKanjiDrawing(drawn, map.get(b)!).score).toBeLessThan(75);
    }
  });

  it('accepts off-center corner and loose human handwriting across all 2136 kanji', () => {
    const dataDir = path.resolve(__dirname, '../../../public/data');
    const entries = JSON.parse(
      fs.readFileSync(path.join(dataDir, 'kanji.json'), 'utf8')
    ) as KanjiEntry[];
    const chunks: Record<number, Record<string, string[]>> = {};
    for (const g of [1, 2, 3, 4, 5, 6, 8]) {
      chunks[g] = JSON.parse(
        fs.readFileSync(path.join(dataDir, `strokes-g${g}.json`), 'utf8')
      );
    }

    let cornerPass = 0;
    let corner85 = 0;
    let loosePass = 0;

    for (const e of entries) {
      const paths = chunks[e.g][e.k];
      const sampled = paths.map((d) => sampleSvgPath(d, 24));

      // Small off-center corner drawing (0.48x at bottom-right +48,+46)
      const corner = sampled.map((s, si) =>
        s.map((p, pi) => ({
          x: p.x * 0.48 + 48 + Math.sin(pi * 0.4 + si) * 1.8,
          y: p.y * 0.48 + 46 + Math.cos(pi * 0.4 + si) * 1.8,
        }))
      );
      const rCorner = verifyKanjiDrawing(corner, paths);
      if (rCorner.passed) cornerPass++;
      if (rCorner.passed && rCorner.score >= 85) corner85++;

      // Loose off-center human drawing with per-stroke drift & aspect drift
      const loose = sampled.map((s, si) => {
        const dx = Math.sin(si * 2.3) * 3.5;
        const dy = Math.cos(si * 1.9) * 3.5;
        return s.map((p, pi) => ({
          x: 10 + p.x * 0.68 + dx + Math.sin(pi * 0.5 + si) * 2.5,
          y: 22 + p.y * 0.8 + dy + Math.cos(pi * 0.45 + si) * 2.5,
        }));
      });
      if (verifyKanjiDrawing(loose, paths).passed) loosePass++;
    }

    expect(cornerPass / entries.length).toBeGreaterThanOrEqual(0.99);
    expect(corner85 / entries.length).toBeGreaterThanOrEqual(0.95);
    expect(loosePass / entries.length).toBeGreaterThanOrEqual(0.99);
  });

  it('verifies single strokes and rejects reversed or misplaced strokes', () => {
    const path = KANJI_NI[1];
    const sampled = sampleSvgPath(path, 24);
    expect(verifySingleStroke(sampled, path).passed).toBe(true);
    expect(verifySingleStroke([...sampled].reverse(), path).passed).toBe(false);
    expect(verifySingleStroke(sampled.map((p) => ({ x: p.x, y: 12 })), path).passed).toBe(false);

    const guide = getStrokeGuideInfo(path);
    expect(guide.start.x).toBeGreaterThan(0);
    expect(guide.mid.y).toBeGreaterThan(50);
  });

  it('verifies partial kanji drawings for remaining strokes', () => {
    const fourStrokes = [
      'M 20,20 L 80,20',
      'M 50,20 L 50,80',
      'M 25,50 L 75,50',
      'M 15,85 L 90,85',
    ];
    const remaining = fourStrokes.slice(2).map((d) => sampleSvgPath(d, 24));
    expect(verifyPartialKanjiDrawing(remaining, fourStrokes, 2).passed).toBe(true);
    expect(verifyPartialKanjiDrawing([remaining[0]], fourStrokes, 2).passed).toBe(false);
  });
});

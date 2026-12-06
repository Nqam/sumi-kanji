import { describe, expect, it } from 'vitest';
import { sampleSvgPath } from '../svgPathSampler';

describe('svgPathSampler', () => {
  it('samples a simple horizontal KanjiVG stroke into 24 points', () => {
    const pts = sampleSvgPath('M11,54.25c3.19,0.62,6.25,0.75,9.73,0.5c20.64-1.5,50.39-5.12,68.58-5.24', 24);
    expect(pts).toHaveLength(24);
    expect(pts[0].x).toBeCloseTo(11, 1);
    expect(pts[pts.length - 1].x).toBeGreaterThan(80);
    for (const p of pts) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(109);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(109);
    }
  });

  it('handles relative l, h, v and implicit coordinate pairs', () => {
    const pts = sampleSvgPath('M10,10l20,0 0,30 h10 v20', 20);
    expect(pts).toHaveLength(20);
    expect(pts[0]).toEqual({ x: 10, y: 10 });
    expect(pts[pts.length - 1].x).toBeCloseTo(40, 1);
    expect(pts[pts.length - 1].y).toBeCloseTo(60, 1);
  });
});

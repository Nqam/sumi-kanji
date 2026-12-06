import type { Point } from '../types/kanji';

/**
 * Tokenize an SVG path `d` string into commands and numeric arguments.
 * Handles compact syntax like `M10-5c1.5.2,3-4.1,5,6` and scientific notation.
 */
function tokenizePath(d: string): Array<string | number> {
  const tokens: Array<string | number> = [];
  const re = /([a-zA-Z])|([-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(d)) !== null) {
    if (match[1]) {
      tokens.push(match[1]);
    } else if (match[2]) {
      tokens.push(parseFloat(match[2]));
    }
  }
  return tokens;
}

function evalCubic(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
  };
}

function evalQuad(p0: Point, p1: Point, p2: Point, t: number): Point {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
    y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
  };
}

/**
 * Resample a polyline into `numPoints` equidistant points.
 */
export function resamplePolyline(points: Point[], numPoints = 24): Point[] {
  if (points.length === 0) return [];
  if (points.length === 1 || numPoints <= 1) {
    return Array.from({ length: numPoints }, () => ({ ...points[0] }));
  }

  const cumDist: number[] = [0];
  let totalLen = 0;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - points[i - 1].x;
    const dy = points[i].y - points[i - 1].y;
    totalLen += Math.hypot(dx, dy);
    cumDist.push(totalLen);
  }

  if (totalLen < 1e-6) {
    return Array.from({ length: numPoints }, () => ({ ...points[0] }));
  }

  const out: Point[] = [];
  let segIdx = 0;
  for (let i = 0; i < numPoints; i++) {
    const target = (i / (numPoints - 1)) * totalLen;
    while (segIdx < cumDist.length - 2 && cumDist[segIdx + 1] < target) {
      segIdx++;
    }
    const d0 = cumDist[segIdx];
    const d1 = cumDist[segIdx + 1];
    const span = d1 - d0;
    const t = span > 1e-6 ? (target - d0) / span : 0;
    const a = points[segIdx];
    const b = points[segIdx + 1];
    out.push({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    });
  }
  return out;
}

/**
 * Parse an SVG `d` path (in KanjiVG 109x109 space) and sample it into `numPoints` equidistant points.
 */
export function sampleSvgPath(d: string, numPoints = 24): Point[] {
  const tokens = tokenizePath(d);
  const raw: Point[] = [];
  let idx = 0;
  let cmd = '';
  let cur: Point = { x: 0, y: 0 };
  let start: Point = { x: 0, y: 0 };
  let lastCubicCtrl: Point | null = null;
  let lastQuadCtrl: Point | null = null;

  const nextNum = (): number => {
    const v = tokens[idx++];
    return typeof v === 'number' ? v : 0;
  };
  const hasNum = (): boolean => idx < tokens.length && typeof tokens[idx] === 'number';

  while (idx < tokens.length) {
    if (typeof tokens[idx] === 'string') {
      cmd = tokens[idx++] as string;
    }

    const isRel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();

    if (upper === 'M') {
      const x = nextNum() + (isRel ? cur.x : 0);
      const y = nextNum() + (isRel ? cur.y : 0);
      cur = { x, y };
      start = { x, y };
      raw.push({ ...cur });
      lastCubicCtrl = null;
      lastQuadCtrl = null;
      // Subsequent coordinate pairs after M/m are treated as implicit L/l
      cmd = isRel ? 'l' : 'L';
    } else if (upper === 'L') {
      while (hasNum()) {
        const x = nextNum() + (isRel ? cur.x : 0);
        const y = nextNum() + (isRel ? cur.y : 0);
        cur = { x, y };
        raw.push({ ...cur });
      }
      lastCubicCtrl = null;
      lastQuadCtrl = null;
    } else if (upper === 'H') {
      while (hasNum()) {
        const x = nextNum() + (isRel ? cur.x : 0);
        cur = { x, y: cur.y };
        raw.push({ ...cur });
      }
      lastCubicCtrl = null;
      lastQuadCtrl = null;
    } else if (upper === 'V') {
      while (hasNum()) {
        const y = nextNum() + (isRel ? cur.y : 0);
        cur = { x: cur.x, y };
        raw.push({ ...cur });
      }
      lastCubicCtrl = null;
      lastQuadCtrl = null;
    } else if (upper === 'C') {
      while (hasNum()) {
        const p1 = { x: nextNum() + (isRel ? cur.x : 0), y: nextNum() + (isRel ? cur.y : 0) };
        const p2 = { x: nextNum() + (isRel ? cur.x : 0), y: nextNum() + (isRel ? cur.y : 0) };
        const p3 = { x: nextNum() + (isRel ? cur.x : 0), y: nextNum() + (isRel ? cur.y : 0) };
        const steps = 12;
        for (let s = 1; s <= steps; s++) {
          raw.push(evalCubic(cur, p1, p2, p3, s / steps));
        }
        lastCubicCtrl = p2;
        lastQuadCtrl = null;
        cur = p3;
      }
    } else if (upper === 'S') {
      while (hasNum()) {
        const p1 = lastCubicCtrl
          ? { x: 2 * cur.x - lastCubicCtrl.x, y: 2 * cur.y - lastCubicCtrl.y }
          : { ...cur };
        const p2 = { x: nextNum() + (isRel ? cur.x : 0), y: nextNum() + (isRel ? cur.y : 0) };
        const p3 = { x: nextNum() + (isRel ? cur.x : 0), y: nextNum() + (isRel ? cur.y : 0) };
        const steps = 12;
        for (let s = 1; s <= steps; s++) {
          raw.push(evalCubic(cur, p1, p2, p3, s / steps));
        }
        lastCubicCtrl = p2;
        lastQuadCtrl = null;
        cur = p3;
      }
    } else if (upper === 'Q') {
      while (hasNum()) {
        const p1 = { x: nextNum() + (isRel ? cur.x : 0), y: nextNum() + (isRel ? cur.y : 0) };
        const p2 = { x: nextNum() + (isRel ? cur.x : 0), y: nextNum() + (isRel ? cur.y : 0) };
        const steps = 10;
        for (let s = 1; s <= steps; s++) {
          raw.push(evalQuad(cur, p1, p2, s / steps));
        }
        lastQuadCtrl = p1;
        lastCubicCtrl = null;
        cur = p2;
      }
    } else if (upper === 'T') {
      while (hasNum()) {
        const p1: Point = lastQuadCtrl
          ? { x: 2 * cur.x - lastQuadCtrl.x, y: 2 * cur.y - lastQuadCtrl.y }
          : { ...cur };
        const p2: Point = { x: nextNum() + (isRel ? cur.x : 0), y: nextNum() + (isRel ? cur.y : 0) };
        const steps = 10;
        for (let s = 1; s <= steps; s++) {
          raw.push(evalQuad(cur, p1, p2, s / steps));
        }
        lastQuadCtrl = p1;
        lastCubicCtrl = null;
        cur = p2;
      }
    } else if (upper === 'Z') {
      cur = { ...start };
      raw.push({ ...cur });
      lastCubicCtrl = null;
      lastQuadCtrl = null;
    } else {
      // Unknown command, skip any trailing numbers safely
      while (hasNum()) idx++;
    }
  }

  return resamplePolyline(raw, numPoints);
}

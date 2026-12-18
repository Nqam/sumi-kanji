import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, RotateCcw } from 'lucide-react';
import type { Point } from '../types/kanji';
import {
  getStrokeGuideInfo,
  verifySingleStroke,
  type StrokeVerifyResult,
} from '../lib/strokeMatcher';

interface StepByStepCanvasProps {
  expectedPaths: string[];
  showStrokeCountHint?: boolean;
  hapticsEnabled?: boolean;
  onVerified: (result: StrokeVerifyResult) => void;
  onContinue?: () => void;
  continueLabel?: string;
}

const VIEWBOX = 109;

export function StepByStepCanvas({
  expectedPaths,
  showStrokeCountHint = true,
  hapticsEnabled = true,
  onVerified,
  onContinue,
  continueLabel = 'Далее',
}: StepByStepCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeStrokeRef = useRef<Point[] | null>(null);
  const errorStrokeRef = useRef<Point[] | null>(null);
  const activePointerId = useRef<number | null>(null);
  const errorTimerRef = useRef<number | null>(null);
  const rectRef = useRef<{ left: number; top: number; width: number; height: number } | null>(
    null
  );
  const colorsRef = useRef({ accent: '#C9382B', bad: '#C83E3B' });

  const refreshColors = useCallback(() => {
    const styles = getComputedStyle(document.documentElement);
    colorsRef.current = {
      accent: styles.getPropertyValue('--accent').trim() || '#C9382B',
      bad: styles.getPropertyValue('--danger').trim() || '#C83E3B',
    };
  }, []);

  const refreshRect = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const r = canvas.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      rectRef.current = { left: r.left, top: r.top, width: r.width, height: r.height };
    }
  }, []);

  const [stepIdx, setStepIdx] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [scores, setScores] = useState<number[]>([]);
  const [showGhost, setShowGhost] = useState(true);
  const [feedback, setFeedback] = useState<{ text: string; ok: boolean } | null>(null);
  const [doneResult, setDoneResult] = useState<StrokeVerifyResult | null>(null);

  useEffect(() => {
    activeStrokeRef.current = null;
    errorStrokeRef.current = null;
    activePointerId.current = null;
    if (errorTimerRef.current !== null) {
      window.clearTimeout(errorTimerRef.current);
      errorTimerRef.current = null;
    }
    setStepIdx(0);
    setMistakes(0);
    setScores([]);
    setShowGhost(true);
    setFeedback(null);
    setDoneResult(null);
    return () => {
      if (errorTimerRef.current !== null) {
        window.clearTimeout(errorTimerRef.current);
      }
    };
  }, [expectedPaths]);

  const activeGuide = useMemo(() => {
    if (stepIdx >= expectedPaths.length) return null;
    return getStrokeGuideInfo(expectedPaths[stepIdx]);
  }, [expectedPaths, stepIdx]);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = rectRef.current ?? canvas.getBoundingClientRect();
    if (!rectRef.current && rect.width > 0 && rect.height > 0) {
      rectRef.current = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    }
    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const scale = rect.width / VIEWBOX;
    const { accent: accentColor, bad: badColor } = colorsRef.current;

    const drawPts = (pts: Point[], color: string) => {
      if (pts.length === 0) return;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(5.5, 4.4 * scale);

      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0].x * scale, pts[0].y * scale, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();
        return;
      }

      ctx.beginPath();
      ctx.moveTo(pts[0].x * scale, pts[0].y * scale);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = ((pts[i].x + pts[i + 1].x) / 2) * scale;
        const my = ((pts[i].y + pts[i + 1].y) / 2) * scale;
        ctx.quadraticCurveTo(pts[i].x * scale, pts[i].y * scale, mx, my);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x * scale, last.y * scale);
      ctx.stroke();
    };

    if (errorStrokeRef.current) drawPts(errorStrokeRef.current, badColor);
    if (activeStrokeRef.current) drawPts(activeStrokeRef.current, accentColor);

    ctx.restore();
  }, []);

  useEffect(() => {
    redraw();
  }, [redraw, stepIdx, feedback, doneResult]);

  useEffect(() => {
    refreshColors();
    refreshRect();
    const onResize = () => {
      refreshRect();
      redraw();
    };
    window.addEventListener('resize', onResize);
    const canvas = canvasRef.current;
    const ro =
      typeof ResizeObserver !== 'undefined' && canvas
        ? new ResizeObserver(() => {
            refreshRect();
            redraw();
          })
        : null;
    if (ro && canvas) ro.observe(canvas);
    const mo =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            refreshColors();
            redraw();
          })
        : null;
    mo?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => {
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
      mo?.disconnect();
    };
  }, [redraw, refreshColors, refreshRect]);

  const toViewBoxPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = rectRef.current ?? e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(VIEWBOX, ((e.clientX - rect.left) / rect.width) * VIEWBOX)),
      y: Math.max(0, Math.min(VIEWBOX, ((e.clientY - rect.top) / rect.height) * VIEWBOX)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (doneResult || stepIdx >= expectedPaths.length) return;
    if (activePointerId.current !== null) return;
    refreshRect();
    refreshColors();
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointerId.current = e.pointerId;
    errorStrokeRef.current = null;
    activeStrokeRef.current = [toViewBoxPoint(e)];
    redraw();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerId.current !== e.pointerId || !activeStrokeRef.current) return;
    const pt = toViewBoxPoint(e);
    const prev = activeStrokeRef.current[activeStrokeRef.current.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 0.7) {
      activeStrokeRef.current.push(pt);
      redraw();
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    activePointerId.current = null;
    const drawn = activeStrokeRef.current;
    activeStrokeRef.current = null;
    if (e.type === 'pointercancel' || !drawn || drawn.length === 0 || stepIdx >= expectedPaths.length) {
      redraw();
      return;
    }

    const res = verifySingleStroke(drawn, expectedPaths[stepIdx]);
    if (res.passed) {
      if (hapticsEnabled && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(10);
      }
      const nextScores = [...scores, res.score];
      setScores(nextScores);
      setFeedback({ text: `Черта ${stepIdx + 1}: ${res.feedback}`, ok: true });
      const nextIdx = stepIdx + 1;
      setStepIdx(nextIdx);

      if (nextIdx >= expectedPaths.length) {
        const avg = Math.round(
          nextScores.reduce((a, b) => a + b, 0) / Math.max(1, nextScores.length)
        );
        const penalty = Math.min(25, mistakes * 6);
        const finalScore = Math.max(40, avg - penalty);
        const summary: StrokeVerifyResult = {
          passed: true,
          strokeCountMatch: true,
          orderMismatch: false,
          drawnCount: expectedPaths.length,
          expectedCount: expectedPaths.length,
          score: finalScore,
          strokeResults: nextScores.map((s, idx) => ({
            index: idx,
            score: s,
            status: s >= 65 ? 'good' : 'warn',
          })),
          feedback:
            mistakes === 0
              ? `Идеальный порядок черт! (${finalScore}%)`
              : `Пройдено (${finalScore}%, поправок: ${mistakes})`,
        };
        setDoneResult(summary);
        onVerified(summary);
      }
    } else {
      if (hapticsEnabled && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([16, 28, 16]);
      }
      setMistakes((m) => m + 1);
      setFeedback({ text: res.feedback, ok: false });
      errorStrokeRef.current = drawn;
      if (errorTimerRef.current !== null) window.clearTimeout(errorTimerRef.current);
      errorTimerRef.current = window.setTimeout(() => {
        errorStrokeRef.current = null;
        redraw();
      }, 450);
    }
    redraw();
  };

  const handleRestart = () => {
    activeStrokeRef.current = null;
    errorStrokeRef.current = null;
    setStepIdx(0);
    setMistakes(0);
    setScores([]);
    setFeedback(null);
    setDoneResult(null);
  };

  const dx = activeGuide ? activeGuide.dirEnd.x - activeGuide.start.x : 0;
  const dy = activeGuide ? activeGuide.dirEnd.y - activeGuide.start.y : 0;
  const dirAngle = Math.atan2(dy, dx) * (180 / Math.PI);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="row-between" style={{ padding: '0 4px' }}>
        <span className="pill">
          Черта: {Math.min(stepIdx + (doneResult ? 0 : 1), expectedPaths.length)}
          {showStrokeCountHint ? ` / ${expectedPaths.length}` : ''}
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => setShowGhost((g) => !g)}
        >
          {showGhost ? <EyeOff size={15} /> : <Eye size={15} />}
          <span>{showGhost ? 'Скрыть фон' : 'Показать фон'}</span>
        </button>
      </div>

      <div className="canvas-frame">
        <svg className="canvas-grid-svg" viewBox="0 0 109 109">
          <line x1="54.5" y1="0" x2="54.5" y2="109" stroke="var(--border)" strokeWidth="0.7" strokeDasharray="3 3" />
          <line x1="0" y1="54.5" x2="109" y2="54.5" stroke="var(--border)" strokeWidth="0.7" strokeDasharray="3 3" />

          {/* Faint full silhouette */}
          {showGhost &&
            expectedPaths.map((d, idx) =>
              idx > stepIdx ? (
                <path
                  key={`bg-${idx}`}
                  d={d}
                  fill="none"
                  stroke="var(--ink-tertiary)"
                  strokeOpacity={0.18}
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : null
            )}

          {/* Completed strokes */}
          {expectedPaths.slice(0, stepIdx).map((d, idx) => (
            <path
              key={`done-${idx}`}
              d={d}
              fill="none"
              stroke="var(--ink)"
              strokeWidth="4.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}

          {/* Current target stroke */}
          {!doneResult && stepIdx < expectedPaths.length && (
            <path
              d={expectedPaths[stepIdx]}
              fill="none"
              stroke="var(--accent)"
              strokeOpacity={0.75}
              strokeWidth="4.6"
              strokeDasharray="4 3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Start dot & direction indicator */}
          {!doneResult && activeGuide && (
            <g>
              <circle
                cx={activeGuide.start.x}
                cy={activeGuide.start.y}
                r="4.2"
                fill="var(--accent)"
                stroke="var(--surface)"
                strokeWidth="1.2"
              />
              {Math.hypot(dx, dy) > 1.5 && (
                <polygon
                  points="0,-2.4 4.8,0 0,2.4"
                  fill="var(--accent)"
                  transform={`translate(${activeGuide.dirEnd.x}, ${activeGuide.dirEnd.y}) rotate(${dirAngle})`}
                />
              )}
            </g>
          )}
        </svg>

        <canvas
          ref={canvasRef}
          className="canvas-el"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishPointer}
          onPointerCancel={finishPointer}
          onLostPointerCapture={finishPointer}
        />
      </div>

      {doneResult ? (
        <div
          className="card"
          style={{
            padding: '10px 12px',
            borderColor: 'var(--success)',
            background: 'var(--success-soft)',
          }}
        >
          <div className="row-between">
            <strong style={{ fontSize: 13.5, color: 'var(--success)' }}>
              {doneResult.feedback}
            </strong>
            <span className="pill success">
              {expectedPaths.length}/{expectedPaths.length} черт
            </span>
          </div>
        </div>
      ) : (
        feedback && (
          <div
            className="small"
            style={{
              textAlign: 'center',
              fontWeight: 600,
              color: feedback.ok ? 'var(--success)' : 'var(--danger)',
            }}
          >
            {feedback.text}
          </div>
        )
      )}

      {!doneResult ? (
        <div className="row" style={{ gap: 8 }}>
          <button
            type="button"
            className="btn btn-secondary btn-full"
            onClick={handleRestart}
            disabled={stepIdx === 0 && mistakes === 0}
          >
            <RotateCcw size={16} />
            <span>Начать заново</span>
          </button>
        </div>
      ) : (
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn btn-secondary" onClick={handleRestart}>
            <RotateCcw size={16} />
            <span>Ещё раз</span>
          </button>
          {onContinue && (
            <button type="button" className="btn btn-success" style={{ flex: 1 }} onClick={onContinue}>
              <span>{continueLabel}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

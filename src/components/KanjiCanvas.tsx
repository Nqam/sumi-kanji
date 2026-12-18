import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Eye, EyeOff, RotateCcw, Sparkles, Trash2, Undo2 } from 'lucide-react';
import type { Point } from '../types/kanji';
import {
  verifyKanjiDrawing,
  verifyPartialKanjiDrawing,
  type StrokeVerifyResult,
} from '../lib/strokeMatcher';

interface KanjiCanvasProps {
  expectedPaths: string[];
  initialGhost?: boolean;
  prefilledCount?: number;
  flashMode?: boolean;
  showStrokeCountHint?: boolean;
  hapticsEnabled?: boolean;
  onVerified: (result: StrokeVerifyResult, usedHint?: boolean) => void;
  onContinue?: () => void;
  continueLabel?: string;
}

const VIEWBOX = 109;

export function KanjiCanvas({
  expectedPaths,
  initialGhost = false,
  prefilledCount = 0,
  flashMode = false,
  showStrokeCountHint = true,
  hapticsEnabled = true,
  onVerified,
  onContinue,
  continueLabel = 'Далее',
}: KanjiCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<Point[][]>([]);
  const currentStrokeRef = useRef<Point[] | null>(null);
  const activePointerId = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  const [strokeCount, setStrokeCount] = useState(0);
  const [showGhost, setShowGhost] = useState(initialGhost);
  const [flashVisible, setFlashVisible] = useState(flashMode);
  const [result, setResult] = useState<StrokeVerifyResult | null>(null);

  const safePrefilled = Math.max(0, Math.min(prefilledCount, Math.max(0, expectedPaths.length - 1)));
  const remainingTarget = Math.max(0, expectedPaths.length - safePrefilled);
  const hintUsedRef = useRef(initialGhost || flashMode || safePrefilled > 0);

  const rectRef = useRef<{ left: number; top: number; width: number; height: number } | null>(
    null
  );
  const colorsRef = useRef({
    ink: '#1A1A1D',
    good: '#2F7A54',
    warn: '#B87B22',
    bad: '#C83E3B',
  });

  const refreshColors = useCallback(() => {
    const styles = getComputedStyle(document.documentElement);
    colorsRef.current = {
      ink: styles.getPropertyValue('--ink').trim() || '#1A1A1D',
      good: styles.getPropertyValue('--success').trim() || '#2F7A54',
      warn: styles.getPropertyValue('--warn').trim() || '#B87B22',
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

  // Reset when expectedPaths or mode props change (new question)
  useEffect(() => {
    strokesRef.current = [];
    currentStrokeRef.current = null;
    activePointerId.current = null;
    hintUsedRef.current = initialGhost || flashMode || safePrefilled > 0;
    setStrokeCount(0);
    setResult(null);
    setShowGhost(initialGhost);
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
    if (flashMode) {
      setFlashVisible(true);
      flashTimerRef.current = window.setTimeout(() => {
        setFlashVisible(false);
        flashTimerRef.current = null;
      }, 2000);
    } else {
      setFlashVisible(false);
    }
    return () => {
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
        flashTimerRef.current = null;
      }
    };
  }, [expectedPaths, initialGhost, flashMode, safePrefilled]);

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
    const { ink: inkColor, good: goodColor, warn: warnColor, bad: badColor } = colorsRef.current;

    const drawStroke = (pts: Point[], color: string) => {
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

    strokesRef.current.forEach((stroke, idx) => {
      let color = inkColor;
      if (result) {
        const detail = result.strokeResults[idx];
        if (detail?.status === 'good') color = goodColor;
        else if (detail?.status === 'warn') color = warnColor;
        else color = badColor;
      }
      drawStroke(stroke, color);
    });

    if (currentStrokeRef.current) {
      drawStroke(currentStrokeRef.current, inkColor);
    }

    ctx.restore();
  }, [result]);

  useEffect(() => {
    redraw();
  }, [redraw, strokeCount, result]);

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
    const x = ((e.clientX - rect.left) / rect.width) * VIEWBOX;
    const y = ((e.clientY - rect.top) / rect.height) * VIEWBOX;
    return {
      x: Math.max(0, Math.min(VIEWBOX, x)),
      y: Math.max(0, Math.min(VIEWBOX, y)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (result) return;
    if (activePointerId.current !== null) return;
    refreshRect();
    refreshColors();
    if (flashVisible) {
      setFlashVisible(false);
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
        flashTimerRef.current = null;
      }
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointerId.current = e.pointerId;
    currentStrokeRef.current = [toViewBoxPoint(e)];
    redraw();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerId.current !== e.pointerId || !currentStrokeRef.current) return;
    const pt = toViewBoxPoint(e);
    const prev = currentStrokeRef.current[currentStrokeRef.current.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 0.7) {
      currentStrokeRef.current.push(pt);
      redraw();
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    activePointerId.current = null;
    if (e.type === 'pointercancel') {
      currentStrokeRef.current = null;
      redraw();
      return;
    }
    if (currentStrokeRef.current && currentStrokeRef.current.length > 0) {
      strokesRef.current = [...strokesRef.current, currentStrokeRef.current];
      currentStrokeRef.current = null;
      setStrokeCount(strokesRef.current.length);
    }
    redraw();
  };

  const handleUndo = () => {
    if (result || strokesRef.current.length === 0) return;
    strokesRef.current = strokesRef.current.slice(0, -1);
    setStrokeCount(strokesRef.current.length);
  };

  const handleClear = () => {
    if (result !== null) {
      hintUsedRef.current = true;
    }
    strokesRef.current = [];
    currentStrokeRef.current = null;
    setStrokeCount(0);
    setResult(null);
  };

  const handleCheck = () => {
    const res =
      safePrefilled > 0
        ? verifyPartialKanjiDrawing(strokesRef.current, expectedPaths, safePrefilled)
        : verifyKanjiDrawing(strokesRef.current, expectedPaths);
    setResult(res);
    if (hapticsEnabled && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(res.passed ? 14 : [20, 35, 20]);
    }
    onVerified(res, hintUsedRef.current);
  };

  const triggerPeek = () => {
    hintUsedRef.current = true;
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
    }
    setFlashVisible(true);
    flashTimerRef.current = window.setTimeout(() => {
      setFlashVisible(false);
      flashTimerRef.current = null;
    }, 1000);
  };

  const showReference = showGhost || result !== null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Stroke counter & hint bar */}
      <div className="row-between" style={{ padding: '0 4px' }}>
        <span className="pill">
          {safePrefilled > 0 ? 'Дорисовать' : 'Черт'}: {strokeCount}
          {showStrokeCountHint ? ` / ${safePrefilled > 0 ? remainingTarget : expectedPaths.length}` : ''}
        </span>
        {flashMode ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={triggerPeek}
            disabled={flashVisible || result !== null}
          >
            <Sparkles size={15} />
            <span>{flashVisible ? 'Запоминаем…' : 'Подсмотреть (1с)'}</span>
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={result !== null}
            onClick={() =>
              setShowGhost((g) => {
                const next = !g;
                if (next) hintUsedRef.current = true;
                return next;
              })
            }
          >
            {showGhost ? <EyeOff size={15} /> : <Eye size={15} />}
            <span>{showGhost ? 'Скрыть контур' : 'Подсказка'}</span>
          </button>
        )}
      </div>

      {flashMode && flashVisible && (
        <div className="flash-bar-track" aria-hidden="true">
          <div className="flash-bar-fill" />
        </div>
      )}

      {/* Drawing box */}
      <div className="canvas-frame">
        <svg className="canvas-grid-svg" viewBox="0 0 109 109">
          <line
            x1="54.5"
            y1="0"
            x2="54.5"
            y2="109"
            stroke="var(--border)"
            strokeWidth="0.7"
            strokeDasharray="3 3"
          />
          <line
            x1="0"
            y1="54.5"
            x2="109"
            y2="54.5"
            stroke="var(--border)"
            strokeWidth="0.7"
            strokeDasharray="3 3"
          />
          {expectedPaths.map((d, idx) => {
            const isPrefilled = idx < safePrefilled;
            const visible = isPrefilled || flashVisible || showReference;
            if (!visible) return null;
            return (
              <path
                key={idx}
                d={d}
                fill="none"
                stroke={isPrefilled ? 'var(--ink)' : flashVisible ? 'var(--accent)' : 'var(--ink-tertiary)'}
                strokeOpacity={isPrefilled ? 0.88 : flashVisible ? 0.82 : result ? 0.32 : 0.22}
                strokeWidth="4.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            );
          })}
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

      {/* Verification feedback */}
      {result && (
        <div
          className="card"
          style={{
            padding: '10px 12px',
            borderColor: result.passed ? 'var(--success)' : 'var(--danger)',
            background: result.passed ? 'var(--success-soft)' : 'var(--danger-soft)',
          }}
        >
          <div className="row-between">
            <strong style={{ fontSize: 13.5, color: result.passed ? 'var(--success)' : 'var(--danger)' }}>
              {result.feedback}
            </strong>
            <span className={`pill ${result.passed ? 'success' : 'danger'}`}>
              {result.drawnCount}/{result.expectedCount} черт
            </span>
          </div>
        </div>
      )}

      {/* Action buttons */}
      {!result ? (
        <div className="row" style={{ gap: 8 }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleUndo}
            disabled={strokeCount === 0}
            aria-label="Отменить черту"
          >
            <Undo2 size={17} />
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleClear}
            disabled={strokeCount === 0}
            aria-label="Очистить"
          >
            <Trash2 size={17} />
          </button>
          <button
            type="button"
            className="btn btn-primary"
            style={{ flex: 1 }}
            onClick={handleCheck}
            disabled={strokeCount === 0}
          >
            <Check size={17} />
            <span>Проверить</span>
          </button>
        </div>
      ) : (
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn btn-secondary" onClick={handleClear}>
            <RotateCcw size={16} />
            <span>Ещё раз</span>
          </button>
          {onContinue && (
            <button
              type="button"
              className={`btn ${result.passed ? 'btn-success' : 'btn-primary'}`}
              style={{ flex: 1 }}
              onClick={onContinue}
            >
              <span>{continueLabel}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

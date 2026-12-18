import { useEffect, useState } from 'react';
import { Play, RotateCcw, SkipForward } from 'lucide-react';

interface StrokePlayerProps {
  paths: string[];
  size?: number;
  autoPlay?: boolean;
  showNumbers?: boolean;
  speed?: 'slow' | 'normal' | 'fast';
}

const SPEED_MS = {
  slow: 720,
  normal: 460,
  fast: 260,
};

function getPathStartPoint(d: string): { x: number; y: number } | null {
  const m = d.match(/^[Mm]\s*([-+]?\d*\.?\d+)[\s,]*([-+]?\d*\.?\d+)/);
  if (!m) return null;
  return { x: parseFloat(m[1]), y: parseFloat(m[2]) };
}

export function StrokePlayer({
  paths,
  size = 156,
  autoPlay = true,
  showNumbers = true,
  speed = 'normal',
}: StrokePlayerProps) {
  const [visibleCount, setVisibleCount] = useState<number>(() =>
    autoPlay ? (paths.length > 0 ? 1 : 0) : paths.length
  );
  const [playing, setPlaying] = useState<boolean>(autoPlay && paths.length > 0);
  const [animateStrokes, setAnimateStrokes] = useState<boolean>(autoPlay && paths.length > 0);
  const stepMs = SPEED_MS[speed];

  useEffect(() => {
    setVisibleCount(autoPlay ? (paths.length > 0 ? 1 : 0) : paths.length);
    setPlaying(autoPlay && paths.length > 0);
    setAnimateStrokes(autoPlay && paths.length > 0);
  }, [paths, autoPlay]);

  useEffect(() => {
    if (!playing || paths.length === 0) return;
    if (visibleCount >= paths.length) {
      const doneTimer = window.setTimeout(() => {
        setPlaying(false);
      }, stepMs);
      return () => window.clearTimeout(doneTimer);
    }
    const timer = window.setTimeout(() => {
      setVisibleCount((c) => c + 1);
    }, stepMs);
    return () => window.clearTimeout(timer);
  }, [playing, visibleCount, paths.length, stepMs]);

  const handleReplay = () => {
    if (paths.length === 0) return;
    setAnimateStrokes(true);
    setVisibleCount(1);
    setPlaying(true);
  };

  const handleStep = () => {
    if (paths.length === 0) return;
    setPlaying(false);
    setAnimateStrokes(true);
    setVisibleCount((c) => (c >= paths.length ? 1 : c + 1));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
      <div
        style={{
          width: size,
          height: size,
          borderRadius: 16,
          background: 'var(--surface-muted)',
          border: '1px solid var(--border)',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <svg viewBox="0 0 109 109" width="100%" height="100%">
          {/* Subtle 4-quadrant guide */}
          <line
            x1="54.5"
            y1="0"
            x2="54.5"
            y2="109"
            stroke="var(--border)"
            strokeWidth="0.8"
            strokeDasharray="3 3"
          />
          <line
            x1="0"
            y1="54.5"
            x2="109"
            y2="54.5"
            stroke="var(--border)"
            strokeWidth="0.8"
            strokeDasharray="3 3"
          />

          {/* Ghost base */}
          {paths.map((d, i) => (
            <path
              key={`bg-${i}`}
              d={d}
              fill="none"
              stroke="var(--border)"
              strokeWidth="4.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}

          {/* Animated active strokes */}
          {paths.slice(0, visibleCount).map((d, i) => {
            const isLatest = i === visibleCount - 1 && (playing || animateStrokes);
            const shouldAnimate = animateStrokes && i === visibleCount - 1;
            return (
              <path
                key={`fg-${i}`}
                d={d}
                fill="none"
                stroke={isLatest && playing ? 'var(--accent)' : 'var(--ink)'}
                strokeWidth="4.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                pathLength={100}
                strokeDasharray="100"
                strokeDashoffset={shouldAnimate ? 100 : 0}
                style={
                  shouldAnimate
                    ? {
                        animation: `sumiStrokeDraw ${Math.round(stepMs * 0.9)}ms ease-out forwards`,
                      }
                    : undefined
                }
              />
            );
          })}

          {/* Stroke numbers */}
          {showNumbers &&
            paths.map((d, i) => {
              const pt = getPathStartPoint(d);
              if (!pt) return null;
              return (
                <text
                  key={`num-${i}`}
                  x={Math.max(6, Math.min(101, pt.x - 2))}
                  y={Math.max(9, Math.min(104, pt.y - 2))}
                  fontSize="6.8"
                  fontWeight="700"
                  fill={i < visibleCount ? 'var(--accent)' : 'var(--ink-tertiary)'}
                  style={{
                    paintOrder: 'stroke',
                    stroke: 'var(--surface-muted)',
                    strokeWidth: 2.6,
                    strokeLinejoin: 'round',
                  }}
                >
                  {i + 1}
                </text>
              );
            })}
        </svg>
      </div>

      <div className="row" style={{ gap: 6 }}>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={handleReplay}
          disabled={paths.length === 0}
        >
          {playing ? <RotateCcw size={14} /> : <Play size={14} />}
          <span>{playing ? 'Заново' : 'Показать'}</span>
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={handleStep}
          disabled={paths.length === 0}
        >
          <SkipForward size={14} />
          <span>
            {visibleCount}/{paths.length}
          </span>
        </button>
      </div>
    </div>
  );
}

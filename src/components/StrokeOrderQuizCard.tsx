import { useMemo, useState } from 'react';
import { getStrokeGuideInfo } from '../lib/strokeMatcher';

interface StrokeOrderQuizCardProps {
  expectedPaths: string[];
  hapticsEnabled?: boolean;
  onAnswer: (passed: boolean) => void;
}

const CANDIDATE_COLORS = ['#C9382B', '#2B6CB0', '#B7791F', '#7B3FE4'];

export function StrokeOrderQuizCard({
  expectedPaths,
  hapticsEnabled = true,
  onAnswer,
}: StrokeOrderQuizCardProps) {
  const setup = useMemo(() => {
    const total = expectedPaths.length;
    const targetIdx = Math.max(1, Math.min(total - 1, Math.floor(total / 2)));
    const remaining = Array.from({ length: total - targetIdx }, (_, i) => targetIdx + i);
    const others = remaining.filter((i) => i !== targetIdx);
    // Pick up to 3 other remaining strokes
    const picked = [targetIdx, ...others.slice(0, 3)];
    // Deterministic-friendly shuffle based on stroke count + targetIdx
    for (let i = picked.length - 1; i > 0; i--) {
      const j = (i * 7 + total) % (i + 1);
      [picked[i], picked[j]] = [picked[j], picked[i]];
    }
    return { targetIdx, candidates: picked };
  }, [expectedPaths]);

  const [pickedStrokeIdx, setPickedStrokeIdx] = useState<number | null>(null);

  const handlePick = (strokeIdx: number) => {
    if (pickedStrokeIdx !== null) return;
    setPickedStrokeIdx(strokeIdx);
    const isCorrect = strokeIdx === setup.targetIdx;
    if (hapticsEnabled && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(isCorrect ? 12 : [18, 30, 18]);
    }
    onAnswer(isCorrect);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="canvas-frame" style={{ maxWidth: 260 }}>
        <svg className="canvas-grid-svg" viewBox="0 0 109 109" style={{ pointerEvents: 'auto' }}>
          <line x1="54.5" y1="0" x2="54.5" y2="109" stroke="var(--border)" strokeWidth="0.7" strokeDasharray="3 3" />
          <line x1="0" y1="54.5" x2="109" y2="54.5" stroke="var(--border)" strokeWidth="0.7" strokeDasharray="3 3" />

          {/* Non-candidate remaining strokes faintly */}
          {expectedPaths.map((d, idx) => {
            if (idx < setup.targetIdx || setup.candidates.includes(idx)) return null;
            return (
              <path
                key={`rest-${idx}`}
                d={d}
                fill="none"
                stroke="var(--ink-tertiary)"
                strokeOpacity={0.14}
                strokeWidth="3.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            );
          })}

          {/* Already drawn strokes */}
          {expectedPaths.slice(0, setup.targetIdx).map((d, idx) => (
            <path
              key={`pre-${idx}`}
              d={d}
              fill="none"
              stroke="var(--ink)"
              strokeWidth="4.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}

          {/* Candidate strokes (clickable directly on SVG) */}
          {setup.candidates.map((strokeIdx, cIdx) => {
            const d = expectedPaths[strokeIdx];
            const guide = getStrokeGuideInfo(d);
            let color = CANDIDATE_COLORS[cIdx % CANDIDATE_COLORS.length];
            let opacity = 0.9;
            if (pickedStrokeIdx !== null) {
              if (strokeIdx === setup.targetIdx) {
                color = 'var(--success)';
                opacity = 1;
              } else if (strokeIdx === pickedStrokeIdx) {
                color = 'var(--danger)';
                opacity = 1;
              } else {
                opacity = 0.22;
              }
            }

            return (
              <g
                key={`cand-${strokeIdx}`}
                style={{ cursor: pickedStrokeIdx === null ? 'pointer' : 'default' }}
                onClick={() => handlePick(strokeIdx)}
              >
                <path
                  d={d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth="13"
                  strokeLinecap="round"
                />
                <path
                  d={d}
                  fill="none"
                  stroke={color}
                  strokeOpacity={opacity}
                  strokeWidth="4.8"
                  strokeDasharray={pickedStrokeIdx === null ? '4 2.5' : undefined}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle
                  cx={guide.mid.x}
                  cy={guide.mid.y}
                  r="6.2"
                  fill={color}
                  fillOpacity={opacity}
                  stroke="var(--surface)"
                  strokeWidth="1.2"
                />
                <text
                  x={guide.mid.x}
                  y={guide.mid.y + 0.5}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#FFFFFF"
                  fontSize="7"
                  fontWeight="700"
                >
                  {cIdx + 1}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="stroke-order-options">
        {setup.candidates.map((strokeIdx, cIdx) => {
          const isPicked = pickedStrokeIdx === strokeIdx;
          const isCorrect = strokeIdx === setup.targetIdx;
          let cls = 'choice-btn';
          if (pickedStrokeIdx !== null) {
            if (isCorrect) cls += ' correct';
            else if (isPicked) cls += ' wrong';
          }
          return (
            <button
              key={strokeIdx}
              type="button"
              className={cls}
              style={{ minHeight: 48, fontSize: 15 }}
              disabled={pickedStrokeIdx !== null}
              onClick={() => handlePick(strokeIdx)}
            >
              <span
                className="stroke-order-dot"
                style={{ background: CANDIDATE_COLORS[cIdx % CANDIDATE_COLORS.length] }}
              >
                {cIdx + 1}
              </span>
              <span>Черта №{cIdx + 1}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

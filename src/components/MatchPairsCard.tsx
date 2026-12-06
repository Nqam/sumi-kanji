import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { KanjiEntry } from '../types/kanji';

interface MatchPairsCardProps {
  items: KanjiEntry[];
  hapticsEnabled?: boolean;
  onComplete: (stats: { total: number; mistakes: number; elapsedMs: number }) => void;
  onContinue?: () => void;
  continueLabel?: string;
}

function shuffleArr<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function MatchPairsCard({
  items,
  hapticsEnabled = true,
  onComplete,
  onContinue,
  continueLabel = 'Далее',
}: MatchPairsCardProps) {
  const leftItems = useMemo(() => shuffleArr(items), [items]);
  const rightItems = useMemo(() => shuffleArr(items), [items]);

  const [selectedLeft, setSelectedLeft] = useState<string | null>(null);
  const [selectedRight, setSelectedRight] = useState<string | null>(null);
  const [matchedLeft, setMatchedLeft] = useState<Set<string>>(() => new Set());
  const [matchedRight, setMatchedRight] = useState<Set<string>>(() => new Set());
  const [wrongPair, setWrongPair] = useState<{ left: string; right: string } | null>(null);
  const [mistakes, setMistakes] = useState(0);
  const [done, setDone] = useState(false);

  const startedAtRef = useRef<number>(Date.now());
  const wrongTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setSelectedLeft(null);
    setSelectedRight(null);
    setMatchedLeft(new Set());
    setMatchedRight(new Set());
    setWrongPair(null);
    setMistakes(0);
    setDone(false);
    startedAtRef.current = Date.now();
    return () => {
      if (wrongTimerRef.current !== null) window.clearTimeout(wrongTimerRef.current);
    };
  }, [items]);

  const tryMatch = (leftK: string, rightK: string) => {
    const leftItem = items.find((i) => i.k === leftK);
    const rightItem = items.find((i) => i.k === rightK);
    const sameMeaning =
      leftItem &&
      rightItem &&
      leftItem.ru.slice(0, 2).join(', ').toLowerCase() ===
        rightItem.ru.slice(0, 2).join(', ').toLowerCase();

    if (leftK === rightK || sameMeaning) {
      if (hapticsEnabled && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(10);
      }
      const nextL = new Set(matchedLeft);
      const nextR = new Set(matchedRight);
      nextL.add(leftK);
      nextR.add(rightK);
      setMatchedLeft(nextL);
      setMatchedRight(nextR);
      setSelectedLeft(null);
      setSelectedRight(null);

      if (nextL.size === items.length && !done) {
        setDone(true);
        onComplete({
          total: items.length,
          mistakes,
          elapsedMs: Date.now() - startedAtRef.current,
        });
      }
    } else {
      if (hapticsEnabled && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([18, 28, 18]);
      }
      setMistakes((m) => m + 1);
      setWrongPair({ left: leftK, right: rightK });
      setSelectedLeft(null);
      setSelectedRight(null);
      if (wrongTimerRef.current !== null) window.clearTimeout(wrongTimerRef.current);
      wrongTimerRef.current = window.setTimeout(() => setWrongPair(null), 420);
    }
  };

  const handleLeftClick = (k: string) => {
    if (matchedLeft.has(k) || done) return;
    if (selectedRight) {
      tryMatch(k, selectedRight);
    } else {
      setSelectedLeft((prev) => (prev === k ? null : k));
    }
  };

  const handleRightClick = (k: string) => {
    if (matchedRight.has(k) || done) return;
    if (selectedLeft) {
      tryMatch(selectedLeft, k);
    } else {
      setSelectedRight((prev) => (prev === k ? null : k));
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="row-between small muted" style={{ padding: '0 4px' }}>
        <span>Найдено пар: {matchedLeft.size} / {items.length}</span>
        <span>Ошибок: {mistakes}</span>
      </div>

      <div className="match-columns">
        <div className="match-col">
          {leftItems.map((item) => {
            const isMatched = matchedLeft.has(item.k);
            const isSelected = selectedLeft === item.k;
            const isWrong = wrongPair?.left === item.k;
            return (
              <button
                key={`L-${item.k}`}
                type="button"
                disabled={isMatched}
                className={`match-tile match-tile-kanji jp ${isMatched ? 'matched' : ''} ${isSelected ? 'selected' : ''} ${isWrong ? 'wrong' : ''}`}
                onClick={() => handleLeftClick(item.k)}
              >
                {item.k}
              </button>
            );
          })}
        </div>

        <div className="match-col">
          {rightItems.map((item) => {
            const isMatched = matchedRight.has(item.k);
            const isSelected = selectedRight === item.k;
            const isWrong = wrongPair?.right === item.k;
            return (
              <button
                key={`R-${item.k}`}
                type="button"
                disabled={isMatched}
                className={`match-tile match-tile-meaning ${isMatched ? 'matched' : ''} ${isSelected ? 'selected' : ''} ${isWrong ? 'wrong' : ''}`}
                onClick={() => handleRightClick(item.k)}
              >
                {item.ru.slice(0, 2).join(', ')}
              </button>
            );
          })}
        </div>
      </div>

      {done && (
        <div
          className="card"
          style={{
            padding: '10px 12px',
            borderColor: 'var(--success)',
            background: 'var(--success-soft)',
          }}
        >
          <div className="row-between">
            <span className="row" style={{ gap: 8, color: 'var(--success)', fontWeight: 600, fontSize: 13.5 }}>
              <CheckCircle2 size={17} />
              <span>
                {mistakes === 0 ? 'Все пары соединены без ошибок!' : `Готово! Ошибок: ${mistakes}`}
              </span>
            </span>
          </div>
        </div>
      )}

      {done && onContinue && (
        <button type="button" className="btn btn-success btn-full" onClick={onContinue}>
          {continueLabel}
        </button>
      )}
    </div>
  );
}

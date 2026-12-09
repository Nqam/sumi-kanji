import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Flame, RotateCcw, SkipForward, Sparkles, Timer, Trophy, X } from 'lucide-react';
import type { KanjiEntry, MiniGameType, UserSettings } from '../types/kanji';
import { loadStrokesForKanjiList } from '../lib/dataLoader';
import { pickSimilarKanji } from '../lib/sessionBuilder';
import type { StrokeVerifyResult } from '../lib/strokeMatcher';
import { MatchPairsCard } from '../components/MatchPairsCard';
import { KanjiCanvas } from '../components/KanjiCanvas';

interface MiniGameScreenProps {
  gameType: MiniGameType;
  pool: KanjiEntry[];
  allKanji: KanjiEntry[];
  title: string;
  questionCount?: number;
  blitzBestScore: number;
  settings: Pick<UserSettings, 'hapticsEnabled' | 'showStrokeCountHint'>;
  onRecordResult: (
    kanjiChar: string,
    kind: 'draw' | 'quiz',
    passed: boolean,
    drawScore?: number,
    usedHint?: boolean,
    countsForMastery?: boolean
  ) => void;
  onRecordBlitzBest: (score: number) => void;
  onSessionFlush?: () => void;
  onClose: () => void;
}

function shuffleArr<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function dedupeByMeaning(items: KanjiEntry[]): KanjiEntry[] {
  const seen = new Set<string>();
  const out: KanjiEntry[] = [];
  for (const item of items) {
    const key = item.ru.slice(0, 2).join(', ').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function getBlitzMultiplier(combo: number, mode: 'choice' | 'draw'): number {
  if (mode === 'draw') {
    return combo >= 6 ? 5 : combo >= 3 ? 3 : combo >= 2 ? 2 : 1;
  }
  return combo >= 8 ? 5 : combo >= 5 ? 3 : combo >= 2 ? 2 : 1;
}

const GAME_TITLES: Record<MiniGameType, string> = {
  pairs: 'Соедини пары',
  memory: 'Мемори',
  sharp_eye: 'Зоркий глаз',
  blitz_choice: 'Кандзи-блиц (Выбор)',
  blitz_draw: 'Кандзи-блиц (Рисование)',
};

export function MiniGameScreen({
  gameType,
  pool,
  allKanji,
  title,
  questionCount,
  blitzBestScore,
  settings,
  onRecordResult,
  onRecordBlitzBest,
  onSessionFlush,
  onClose,
}: MiniGameScreenProps) {
  const [runSeed, setRunSeed] = useState(0);
  const restart = () => setRunSeed((s) => s + 1);

  return (
    <div className="session-shell">
      <div className="session-topbar">
        <button
          type="button"
          className="session-close-btn"
          onClick={onClose}
          aria-label="Выйти"
        >
          <X size={20} />
        </button>
        <div style={{ flex: 1, fontWeight: 700, fontSize: 15 }}>
          {GAME_TITLES[gameType]}
        </div>
        <span className="pill" style={{ fontSize: 11 }}>
          {title}
        </span>
      </div>

      {gameType === 'pairs' && (
        <PairsMiniGame
          key={`pairs-${runSeed}`}
          pool={pool}
          questionCount={questionCount}
          hapticsEnabled={settings.hapticsEnabled}
          onRecordResult={onRecordResult}
          onSessionFlush={onSessionFlush}
          onRestart={restart}
          onClose={onClose}
        />
      )}

      {gameType === 'memory' && (
        <MemoryMiniGame
          key={`mem-${runSeed}`}
          pool={pool}
          questionCount={questionCount}
          hapticsEnabled={settings.hapticsEnabled}
          onRecordResult={onRecordResult}
          onSessionFlush={onSessionFlush}
          onRestart={restart}
          onClose={onClose}
        />
      )}

      {gameType === 'sharp_eye' && (
        <SharpEyeMiniGame
          key={`eye-${runSeed}`}
          pool={pool}
          allKanji={allKanji}
          questionCount={questionCount}
          hapticsEnabled={settings.hapticsEnabled}
          onRecordResult={onRecordResult}
          onSessionFlush={onSessionFlush}
          onRestart={restart}
          onClose={onClose}
        />
      )}

      {(gameType === 'blitz_choice' || gameType === 'blitz_draw') && (
        <BlitzMiniGame
          key={`blitz-${gameType}-${runSeed}`}
          mode={gameType === 'blitz_choice' ? 'choice' : 'draw'}
          pool={pool}
          allKanji={allKanji}
          questionCount={questionCount}
          blitzBestScore={blitzBestScore}
          settings={settings}
          onRecordResult={onRecordResult}
          onRecordBlitzBest={onRecordBlitzBest}
          onSessionFlush={onSessionFlush}
          onRestart={restart}
          onClose={onClose}
        />
      )}
    </div>
  );
}

/* ---------------- 1. PAIRS MINI-GAME ---------------- */

function PairsMiniGame({
  pool,
  questionCount,
  hapticsEnabled,
  onRecordResult,
  onSessionFlush,
  onRestart,
  onClose,
}: {
  pool: KanjiEntry[];
  questionCount?: number;
  hapticsEnabled: boolean;
  onRecordResult: MiniGameScreenProps['onRecordResult'];
  onSessionFlush?: () => void;
  onRestart: () => void;
  onClose: () => void;
}) {
  const rounds = useMemo(() => {
    const deduped = dedupeByMeaning(shuffleArr(pool));
    const source = deduped.length >= 3 ? deduped : shuffleArr(pool);
    const desiredPairs = questionCount ?? 15;
    const totalRounds = Math.max(1, Math.ceil(desiredPairs / 5));
    const chunks: KanjiEntry[][] = [];
    for (let r = 0; r < totalRounds; r++) {
      const start = (r * 5) % source.length;
      const slice = source.slice(start, start + 5);
      if (slice.length < 3 && source.length >= 3) {
        const padded = [...slice];
        for (const item of source) {
          if (padded.length >= Math.min(5, source.length)) break;
          if (!padded.some((p) => p.k === item.k)) padded.push(item);
        }
        chunks.push(padded);
      } else {
        chunks.push(slice);
      }
    }
    return chunks;
  }, [pool, questionCount]);

  const [roundIdx, setRoundIdx] = useState(0);
  const [totalMistakes, setTotalMistakes] = useState(0);
  const [totalPairs, setTotalPairs] = useState(0);
  const [finished, setFinished] = useState(false);

  const currentRound = rounds[roundIdx] || [];

  const handleRoundComplete = (stats: { total: number; mistakes: number }) => {
    setTotalMistakes((m) => m + stats.mistakes);
    setTotalPairs((p) => p + stats.total);
    currentRound.forEach((k) => onRecordResult(k.k, 'quiz', stats.mistakes <= 2));
  };

  const handleNext = () => {
    if (roundIdx + 1 >= rounds.length) {
      setFinished(true);
    } else {
      setRoundIdx((i) => i + 1);
    }
  };

  if (finished) {
    return (
      <MiniGameSummary
        title="Пары собраны!"
        subtitle={`Раундов: ${rounds.length} · Пар: ${totalPairs}`}
        stats={[
          { label: 'Пар', value: String(totalPairs) },
          { label: 'Ошибок', value: String(totalMistakes) },
        ]}
        onMount={onSessionFlush}
        onRestart={onRestart}
        onClose={onClose}
      />
    );
  }

  return (
    <div className="card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="row-between">
        <span className="pill">
          Раунд {roundIdx + 1} / {rounds.length}
        </span>
        <span className="small muted">Соедините кандзи и значение</span>
      </div>
      <MatchPairsCard
        key={`r-${roundIdx}`}
        items={currentRound}
        hapticsEnabled={hapticsEnabled}
        onComplete={handleRoundComplete}
        onContinue={handleNext}
        continueLabel={roundIdx + 1 >= rounds.length ? 'Итоги' : 'Следующий раунд'}
      />
    </div>
  );
}

/* ---------------- 2. MEMORY MINI-GAME ---------------- */

interface MemoryCardItem {
  uid: string;
  kanjiChar: string;
  kind: 'kanji' | 'meaning';
  label: string;
}

function MemoryMiniGame({
  pool,
  questionCount,
  hapticsEnabled,
  onRecordResult,
  onSessionFlush,
  onRestart,
  onClose,
}: {
  pool: KanjiEntry[];
  questionCount?: number;
  hapticsEnabled: boolean;
  onRecordResult: MiniGameScreenProps['onRecordResult'];
  onSessionFlush?: () => void;
  onRestart: () => void;
  onClose: () => void;
}) {
  const { chosenKanji, cards } = useMemo(() => {
    const deduped = dedupeByMeaning(shuffleArr(pool));
    const source = deduped.length >= 4 ? deduped : shuffleArr(pool);
    const targetPairs = Math.min(questionCount ?? 6, source.length);
    const picked = source.slice(0, Math.max(4, targetPairs));
    const list: MemoryCardItem[] = [];
    picked.forEach((k) => {
      list.push({ uid: `k-${k.k}`, kanjiChar: k.k, kind: 'kanji', label: k.k });
      list.push({
        uid: `m-${k.k}`,
        kanjiChar: k.k,
        kind: 'meaning',
        label: k.ru.slice(0, 2).join(', '),
      });
    });
    return { chosenKanji: picked, cards: shuffleArr(list) };
  }, [pool, questionCount]);

  const [flipped, setFlipped] = useState<string[]>([]);
  const [matchedChars, setMatchedChars] = useState<Set<string>>(() => new Set());
  const [moves, setMoves] = useState(0);
  const [locked, setLocked] = useState(false);
  const [finished, setFinished] = useState(false);
  const startedRef = useRef(Date.now());
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleCardTap = (card: MemoryCardItem) => {
    if (locked || finished || matchedChars.has(card.kanjiChar) || flipped.includes(card.uid)) {
      return;
    }

    const nextFlipped = [...flipped, card.uid];
    setFlipped(nextFlipped);

    if (nextFlipped.length === 2) {
      setMoves((m) => m + 1);
      const first = cards.find((c) => c.uid === nextFlipped[0]);
      const second = cards.find((c) => c.uid === nextFlipped[1]);
      if (first && second && first.kanjiChar === second.kanjiChar) {
        if (hapticsEnabled && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(12);
        }
        const nextMatched = new Set(matchedChars);
        nextMatched.add(first.kanjiChar);
        setMatchedChars(nextMatched);
        setFlipped([]);
        onRecordResult(first.kanjiChar, 'quiz', true);

        if (nextMatched.size === chosenKanji.length) {
          timerRef.current = window.setTimeout(() => setFinished(true), 350);
        }
      } else {
        setLocked(true);
        timerRef.current = window.setTimeout(() => {
          setFlipped([]);
          setLocked(false);
        }, 700);
      }
    }
  };

  if (finished) {
    const secs = Math.max(1, Math.round((Date.now() - startedRef.current) / 1000));
    return (
      <MiniGameSummary
        title="Мемори пройдено!"
        subtitle={`Найдено пар: ${chosenKanji.length}`}
        stats={[
          { label: 'Ходов', value: String(moves) },
          { label: 'Время', value: `${secs}с` },
        ]}
        onMount={onSessionFlush}
        onRestart={onRestart}
        onClose={onClose}
      />
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="row-between small muted" style={{ padding: '0 4px' }}>
        <span>Найдено: {matchedChars.size} / {chosenKanji.length}</span>
        <span>Ходов: {moves}</span>
      </div>

      <div className="memory-grid">
        {cards.map((card) => {
          const isMatched = matchedChars.has(card.kanjiChar);
          const isOpen = isMatched || flipped.includes(card.uid);
          return (
            <button
              key={card.uid}
              type="button"
              className={`memory-card ${isOpen ? 'open' : ''} ${isMatched ? 'matched' : ''}`}
              onClick={() => handleCardTap(card)}
              disabled={isMatched}
            >
              <div className="memory-card-inner">
                <div className="memory-card-face memory-card-back">
                  <span className="jp" style={{ fontSize: 18, opacity: 0.45 }}>墨</span>
                </div>
                <div className="memory-card-face memory-card-front">
                  {card.kind === 'kanji' ? (
                    <span className="jp" style={{ fontSize: 30, fontWeight: 600 }}>
                      {card.label}
                    </span>
                  ) : (
                    <span style={{ fontSize: 12.5, fontWeight: 600, lineHeight: 1.2 }}>
                      {card.label}
                    </span>
                  )}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------- 3. SHARP EYE MINI-GAME ---------------- */

function SharpEyeMiniGame({
  pool,
  allKanji,
  questionCount,
  hapticsEnabled,
  onRecordResult,
  onSessionFlush,
  onRestart,
  onClose,
}: {
  pool: KanjiEntry[];
  allKanji: KanjiEntry[];
  questionCount?: number;
  hapticsEnabled: boolean;
  onRecordResult: MiniGameScreenProps['onRecordResult'];
  onSessionFlush?: () => void;
  onRestart: () => void;
  onClose: () => void;
}) {
  const rounds = useMemo(() => {
    const shuffled = shuffleArr(pool);
    const desired = Math.max(1, questionCount ?? 8);
    const targets: KanjiEntry[] = [];
    for (let i = 0; i < desired; i++) {
      targets.push(shuffled[i % shuffled.length]);
    }
    return targets.map((target) => ({
      target,
      grid: shuffleArr([target, ...pickSimilarKanji(target, allKanji, 8)]),
    }));
  }, [pool, allKanji, questionCount]);

  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [correctCount, setCorrectCount] = useState(0);
  const [finished, setFinished] = useState(false);
  const startedRef = useRef(Date.now());
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const current = rounds[idx];

  const handlePick = (char: string) => {
    if (picked !== null || !current) return;
    setPicked(char);
    const ok = char === current.target.k;
    if (ok) setCorrectCount((c) => c + 1);
    onRecordResult(current.target.k, 'quiz', ok);
    if (hapticsEnabled && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ok ? 12 : [18, 28, 18]);
    }
    timerRef.current = window.setTimeout(() => {
      setPicked(null);
      if (idx + 1 >= rounds.length) {
        setFinished(true);
      } else {
        setIdx((i) => i + 1);
      }
    }, 550);
  };

  if (finished || !current) {
    const secs = Math.max(1, Math.round((Date.now() - startedRef.current) / 1000));
    const acc = rounds.length > 0 ? Math.round((correctCount / rounds.length) * 100) : 100;
    return (
      <MiniGameSummary
        title="Зоркий глаз"
        subtitle={`Точность: ${acc}%`}
        stats={[
          { label: 'Верно', value: `${correctCount}/${rounds.length}` },
          { label: 'Время', value: `${secs}с` },
        ]}
        onMount={onSessionFlush}
        onRestart={onRestart}
        onClose={onClose}
      />
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="card sharp-eye-prompt-card" style={{ textAlign: 'center', padding: '16px 14px' }}>
        <div className="row-between" style={{ marginBottom: 6 }}>
          <span className="pill">Раунд {idx + 1} / {rounds.length}</span>
          <span className="pill success">Верно: {correctCount}</span>
        </div>
        <div className="small muted">Найдите иероглиф:</div>
        <div style={{ fontSize: 21, fontWeight: 700, textTransform: 'capitalize', marginTop: 2 }}>
          {current.target.ru.slice(0, 3).join(', ')}
        </div>
      </div>

      <div className="sharp-eye-grid">
        {current.grid.map((item) => {
          const isTarget = item.k === current.target.k;
          const isPicked = picked === item.k;
          let cls = 'choice-btn sharp-eye-cell';
          if (picked !== null) {
            if (isTarget) cls += ' correct';
            else if (isPicked) cls += ' wrong';
          }
          return (
            <button
              key={item.k}
              type="button"
              className={cls}
              disabled={picked !== null}
              onClick={() => handlePick(item.k)}
            >
              <span className="jp" style={{ fontSize: 36, fontWeight: 500 }}>
                {item.k}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------- 4. BLITZ 60s MINI-GAME ---------------- */

function BlitzMiniGame({
  mode,
  pool,
  allKanji,
  questionCount,
  blitzBestScore,
  settings,
  onRecordResult,
  onRecordBlitzBest,
  onSessionFlush,
  onRestart,
  onClose,
}: {
  mode: 'choice' | 'draw';
  pool: KanjiEntry[];
  allKanji: KanjiEntry[];
  questionCount?: number;
  blitzBestScore: number;
  settings: Pick<UserSettings, 'hapticsEnabled' | 'showStrokeCountHint'>;
  onRecordResult: MiniGameScreenProps['onRecordResult'];
  onRecordBlitzBest: (score: number) => void;
  onSessionFlush?: () => void;
  onRestart: () => void;
  onClose: () => void;
}) {
  const fixedLimit = questionCount && questionCount > 0 ? questionCount : 0;
  const isFixedMode = fixedLimit > 0;
  const [timeLeft, setTimeLeft] = useState(60);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [answered, setAnswered] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [finished, setFinished] = useState(false);

  const [qIdx, setQIdx] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [strokesMap, setStrokesMap] = useState<Record<string, string[]>>({});
  const [loadingStrokes, setLoadingStrokes] = useState(mode === 'draw');

  const shuffledPool = useMemo(
    () => (mode === 'draw' ? shuffleArr(pool).slice(0, Math.max(30, fixedLimit)) : shuffleArr(pool)),
    [mode, pool, fixedLimit]
  );
  const currentKanji = shuffledPool[qIdx % shuffledPool.length];
  const nextTimerRef = useRef<number | null>(null);
  const bestRecordedRef = useRef(false);
  const initialBestRef = useRef(blitzBestScore);
  const scoredDrawIdxRef = useRef<Set<number>>(new Set());
  const masteryCreditedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (mode !== 'draw') return;
    let active = true;
    setLoadingStrokes(true);
    loadStrokesForKanjiList(shuffledPool)
      .then((map) => {
        if (active) {
          setStrokesMap(map);
          setLoadingStrokes(false);
        }
      })
      .catch(() => {
        if (active) setLoadingStrokes(false);
      });
    return () => {
      active = false;
    };
  }, [mode, shuffledPool]);

  useEffect(() => {
    if (finished || loadingStrokes || isFixedMode) return;
    const id = window.setInterval(() => {
      setTimeLeft((t) => {
        if (t <= 1) {
          setFinished(true);
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [finished, loadingStrokes, isFixedMode]);

  useEffect(() => {
    if (finished && !isFixedMode && !bestRecordedRef.current) {
      bestRecordedRef.current = true;
      onRecordBlitzBest(score);
    }
  }, [finished, isFixedMode, score, onRecordBlitzBest]);

  useEffect(() => {
    return () => {
      if (nextTimerRef.current !== null) window.clearTimeout(nextTimerRef.current);
    };
  }, []);

  const choiceQuestion = useMemo(() => {
    if (mode !== 'choice' || !currentKanji) return null;
    const isMeaningToKanji = qIdx % 2 === 0;
    const candidates = pickSimilarKanji(currentKanji, allKanji, 12);
    const usedMeanings = new Set<string>([currentKanji.ru.slice(0, 2).join(', ').toLowerCase()]);
    const distractors: KanjiEntry[] = [];
    for (const cand of candidates) {
      const m = cand.ru.slice(0, 2).join(', ').toLowerCase();
      if (usedMeanings.has(m)) continue;
      usedMeanings.add(m);
      distractors.push(cand);
      if (distractors.length === 3) break;
    }
    if (distractors.length < 3) {
      for (const cand of candidates) {
        if (distractors.some((d) => d.k === cand.k)) continue;
        distractors.push(cand);
        if (distractors.length === 3) break;
      }
    }
    const options = shuffleArr([currentKanji, ...distractors]);
    return { isMeaningToKanji, options };
  }, [mode, currentKanji, allKanji, qIdx]);

  const advanceQuestion = useCallback(() => {
    if (nextTimerRef.current !== null) {
      window.clearTimeout(nextTimerRef.current);
      nextTimerRef.current = null;
    }
    setPicked(null);
    if (isFixedMode && qIdx + 1 >= fixedLimit) {
      setFinished(true);
    } else {
      setQIdx((i) => i + 1);
    }
  }, [isFixedMode, qIdx, fixedLimit]);

  const handleChoiceTap = (opt: KanjiEntry) => {
    if (picked !== null || finished || !currentKanji) return;
    setPicked(opt.k);
    const ok = opt.k === currentKanji.k;
    setAnswered((a) => a + 1);
    onRecordResult(currentKanji.k, 'quiz', ok);
    if (ok) {
      const nextCombo = combo + 1;
      const mult = getBlitzMultiplier(nextCombo, 'choice');
      setCombo(nextCombo);
      setMaxCombo((m) => Math.max(m, nextCombo));
      setCorrect((c) => c + 1);
      setScore((s) => s + 10 * mult);
    } else {
      setCombo(0);
    }
    if (settings.hapticsEnabled && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ok ? 10 : [16, 28, 16]);
    }
    if (nextTimerRef.current !== null) window.clearTimeout(nextTimerRef.current);
    nextTimerRef.current = window.setTimeout(advanceQuestion, 280);
  };

  const handleBlitzDrawVerified = (res: StrokeVerifyResult, usedHint = false) => {
    if (finished || !currentKanji || scoredDrawIdxRef.current.has(qIdx)) return;
    scoredDrawIdxRef.current.add(qIdx);
    setAnswered((a) => a + 1);
    const eligibleForMastery = !masteryCreditedRef.current.has(currentKanji.k);
    if (eligibleForMastery && res.passed && res.score >= 85 && !usedHint) {
      masteryCreditedRef.current.add(currentKanji.k);
    }
    onRecordResult(currentKanji.k, 'draw', res.passed, res.score, usedHint, eligibleForMastery);
    if (res.passed) {
      const nextCombo = combo + 1;
      const mult = getBlitzMultiplier(nextCombo, 'draw');
      setCombo(nextCombo);
      setMaxCombo((m) => Math.max(m, nextCombo));
      setCorrect((c) => c + 1);
      setScore((s) => s + 25 * mult);
      setTimeLeft((t) => Math.min(75, t + 5));
      if (nextTimerRef.current !== null) window.clearTimeout(nextTimerRef.current);
      nextTimerRef.current = window.setTimeout(advanceQuestion, 450);
    } else {
      setCombo(0);
    }
  };

  if (finished) {
    if (isFixedMode) {
      const acc = answered > 0 ? Math.round((correct / answered) * 100) : 100;
      return (
        <MiniGameSummary
          title="Блиц завершён!"
          subtitle={`Точность: ${acc}%`}
          stats={[
            { label: 'Очки', value: String(score) },
            { label: 'Верно', value: `${correct}/${answered}` },
            { label: 'Макс. комбо', value: `×${maxCombo}` },
          ]}
          onMount={onSessionFlush}
          onRestart={onRestart}
          onClose={onClose}
        />
      );
    }
    const newRecord = score > initialBestRef.current && score > 0;
    return (
      <MiniGameSummary
        title={newRecord ? 'Новый рекорд!' : 'Время вышло!'}
        subtitle={
          newRecord
            ? `Предыдущий рекорд (${initialBestRef.current}) побит`
            : `Лучший результат: ${Math.max(initialBestRef.current, score)}`
        }
        stats={[
          { label: 'Очки', value: String(score) },
          { label: 'Верно', value: `${correct}/${answered}` },
          { label: 'Макс. комбо', value: `×${maxCombo}` },
        ]}
        onMount={onSessionFlush}
        onRestart={onRestart}
        onClose={onClose}
      />
    );
  }

  const mult = getBlitzMultiplier(combo, mode);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="card blitz-header">
        <div className="row" style={{ gap: 6 }}>
          {isFixedMode ? (
            <span className="pill">
              Вопрос {Math.min(qIdx + 1, fixedLimit)} / {fixedLimit}
            </span>
          ) : (
            <>
              <Timer size={16} color={timeLeft <= 10 ? 'var(--danger)' : 'var(--accent)'} />
              <span
                style={{
                  fontWeight: 700,
                  fontSize: 17,
                  color: timeLeft <= 10 ? 'var(--danger)' : 'var(--ink)',
                }}
              >
                {timeLeft}с
              </span>
            </>
          )}
        </div>
        <div className="row" style={{ gap: 8 }}>
          {combo >= 2 && (
            <span className="pill combo-pill">
              <Flame size={13} />
              <span>×{mult}</span>
            </span>
          )}
          <span className="pill success" style={{ fontWeight: 700 }}>
            <Trophy size={13} />
            <span>{score}</span>
          </span>
        </div>
      </div>

      {mode === 'choice' && choiceQuestion && currentKanji && (
        <div className="session-split">
          <div className="card blitz-prompt-card" style={{ textAlign: 'center', padding: '18px 16px' }}>
            <div className="small muted" style={{ marginBottom: 6 }}>
              {choiceQuestion.isMeaningToKanji ? 'Выберите иероглиф' : 'Выберите значение'}
            </div>
            {choiceQuestion.isMeaningToKanji ? (
              <div style={{ fontSize: 22, fontWeight: 700, textTransform: 'capitalize' }}>
                {currentKanji.ru.slice(0, 3).join(', ')}
              </div>
            ) : (
              <div className="jp" style={{ fontSize: 64, fontWeight: 500, lineHeight: 1 }}>
                {currentKanji.k}
              </div>
            )}
          </div>

          <div className="choice-grid">
            {choiceQuestion.options.map((opt) => {
              const isTarget = opt.k === currentKanji.k;
              const isPicked = picked === opt.k;
              let cls = 'choice-btn';
              if (picked !== null) {
                if (isTarget) cls += ' correct';
                else if (isPicked) cls += ' wrong';
              }
              return (
                <button
                  key={opt.k}
                  type="button"
                  className={cls}
                  disabled={picked !== null}
                  onClick={() => handleChoiceTap(opt)}
                >
                  {choiceQuestion.isMeaningToKanji ? (
                    <span className="jp" style={{ fontSize: 38, fontWeight: 500 }}>
                      {opt.k}
                    </span>
                  ) : (
                    <span style={{ fontSize: 14.5, fontWeight: 600, textTransform: 'capitalize' }}>
                      {opt.ru.slice(0, 2).join(', ')}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {mode === 'draw' && currentKanji && (
        <div className="session-split">
          <div className="card" style={{ textAlign: 'center', padding: '14px 16px' }}>
            <div className="row-between">
              <span className="small muted">
                {isFixedMode ? 'Нарисуйте иероглиф' : 'Нарисуйте (+5с за успех)'}
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={advanceQuestion}>
                <SkipForward size={14} />
                <span>Пропустить</span>
              </button>
            </div>
            <div style={{ fontSize: 20, fontWeight: 700, textTransform: 'capitalize', marginTop: 4 }}>
              {currentKanji.ru.slice(0, 3).join(', ')}
            </div>
          </div>

          {loadingStrokes ? (
            <div className="card muted" style={{ textAlign: 'center', padding: 36 }}>
              Загрузка черт...
            </div>
          ) : (
            <KanjiCanvas
              key={`bd-${qIdx}-${currentKanji.k}`}
              expectedPaths={strokesMap[currentKanji.k] || []}
              showStrokeCountHint={settings.showStrokeCountHint}
              hapticsEnabled={settings.hapticsEnabled}
              onVerified={handleBlitzDrawVerified}
              onContinue={advanceQuestion}
              continueLabel="Дальше"
            />
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- SUMMARY CARD ---------------- */

function MiniGameSummary({
  title,
  subtitle,
  stats,
  onMount,
  onRestart,
  onClose,
}: {
  title: string;
  subtitle: string;
  stats: Array<{ label: string; value: string }>;
  onMount?: () => void;
  onRestart: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    onMount?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="card session-summary-card" style={{ marginTop: 18 }}>
      <div style={{ textAlign: 'center' }}>
        <div
          style={{
            width: 54,
            height: 54,
            borderRadius: 16,
            background: 'var(--success-soft)',
            color: 'var(--success)',
            display: 'grid',
            placeItems: 'center',
            margin: '0 auto 12px',
          }}
        >
          <Sparkles size={26} />
        </div>
        <h2 style={{ margin: '0 0 4px', fontSize: 22 }}>{title}</h2>
        <div className="small muted">{subtitle}</div>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${stats.length}, 1fr)`,
          gap: 8,
        }}
      >
        {stats.map((st) => (
          <div
            key={st.label}
            className="card"
            style={{ background: 'var(--surface-muted)', textAlign: 'center', padding: 10 }}
          >
            <div style={{ fontSize: 20, fontWeight: 700 }}>{st.value}</div>
            <div className="small muted">{st.label}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <button type="button" className="btn btn-primary btn-full" onClick={onRestart}>
          <RotateCcw size={16} />
          <span>Сыграть ещё</span>
        </button>
        <button type="button" className="btn btn-secondary btn-full" onClick={onClose}>
          <span>Назад</span>
        </button>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, CheckCircle2, Cloud, HardDrive, Sparkles, X } from 'lucide-react';
import type { KanjiEntry, KanjiExample, UserSettings } from '../types/kanji';
import {
  buildRemedialStepsForKanji,
  type SessionStep,
  type StudySession,
} from '../lib/sessionBuilder';
import { loadExamplesForKanjiList, loadStrokesForKanjiList } from '../lib/dataLoader';
import type { StrokeVerifyResult } from '../lib/strokeMatcher';
import type { SyncStatusState } from '../lib/syncManager';
import { formatStrokes } from '../lib/formatRu';
import { ExampleWordsList } from '../components/ExampleWordsList';
import { StrokePlayer } from '../components/StrokePlayer';
import { KanjiCanvas } from '../components/KanjiCanvas';
import { StepByStepCanvas } from '../components/StepByStepCanvas';
import { StrokeOrderQuizCard } from '../components/StrokeOrderQuizCard';
import { MatchPairsCard } from '../components/MatchPairsCard';

const EMPTY_PATHS: string[] = [];
const EMPTY_EXAMPLES: KanjiExample[] = [];

function KanjiReadingsBlock({ kanji }: { kanji: KanjiEntry }) {
  if (kanji.on.length === 0 && kanji.kun.length === 0) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 8 }}>
      {kanji.on.length > 0 && (
        <div className="jp muted study-card-reading">
          Он: {kanji.on.slice(0, 3).join('・')}
        </div>
      )}
      {kanji.kun.length > 0 && (
        <div className="jp muted study-card-reading">
          Кун: {kanji.kun.slice(0, 3).join('・')}
        </div>
      )}
    </div>
  );
}

function pickWordExampleForKanji(
  kanjiChar: string,
  examples: KanjiExample[]
): { maskedWord: string; example: KanjiExample } | null {
  const compound = examples.find((ex) => ex.w.includes(kanjiChar) && ex.w.length >= 2);
  const chosen = compound || examples.find((ex) => ex.w.includes(kanjiChar));
  if (!chosen) return null;
  const maskedWord = chosen.w.split(kanjiChar).join('＿');
  return { maskedWord, example: chosen };
}

interface StudySessionScreenProps {
  session: StudySession;
  allKanji: KanjiEntry[];
  settings: Pick<
    UserSettings,
    | 'showStrokeCountHint'
    | 'showGhostInPractice'
    | 'showReadingsInDraw'
    | 'autoAdvanceChoice'
    | 'strokeAnimSpeed'
    | 'hapticsEnabled'
    | 'studyFontScale'
  >;
  sync: SyncStatusState;
  onRecordResult: (
    kanjiChar: string,
    kind: 'draw' | 'quiz',
    passed: boolean,
    drawScore?: number,
    usedHint?: boolean,
    countsForMastery?: boolean
  ) => void;
  onMarkKnown: (kanjiChar: string) => void;
  onCompleteSession: (countAsLesson: boolean) => Promise<void>;
  onChangeStudyFontScale?: (scale: UserSettings['studyFontScale']) => void;
  onClose: (hadProgress?: boolean) => void;
  onNextLesson?: () => void;
}

export function StudySessionScreen({
  session,
  allKanji,
  settings,
  sync,
  onRecordResult,
  onMarkKnown,
  onCompleteSession,
  onChangeStudyFontScale,
  onClose,
  onNextLesson,
}: StudySessionScreenProps) {
  const [steps, setSteps] = useState<SessionStep[]>(session.steps);
  const [index, setIndex] = useState(0);
  const [strokesMap, setStrokesMap] = useState<Record<string, string[]>>({});
  const [examplesMap, setExamplesMap] = useState<Record<string, KanjiExample[]>>({});
  const [loadingStrokes, setLoadingStrokes] = useState(true);

  // Choice state
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);
  const [choiceCorrect, setChoiceCorrect] = useState<boolean | null>(null);

  // Session summary stats
  const [tasksDone, setTasksDone] = useState(0);
  const [tasksCorrect, setTasksCorrect] = useState(0);
  const [drawScores, setDrawScores] = useState<number[]>([]);
  const [finished, setFinished] = useState(false);

  // Prevent "Ещё раз" re-checks or multiple steps from awarding >1 mastery credit per kanji per session
  const scoredStepIdsRef = useRef<Set<string>>(new Set());
  const masteryCreditedRef = useRef<Set<string>>(new Set());
  const tasksDoneRef = useRef(0);
  const autoAdvanceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setSteps(session.steps);
    setIndex(0);
    setSelectedChoice(null);
    setChoiceCorrect(null);
    setTasksDone(0);
    tasksDoneRef.current = 0;
    setTasksCorrect(0);
    setDrawScores([]);
    setFinished(false);
    scoredStepIdsRef.current.clear();
    masteryCreditedRef.current.clear();
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }

    let active = true;
    setLoadingStrokes(true);
    const preloadKanji = [...session.kanjiList, ...(session.warmupKanjiList ?? [])];
    loadStrokesForKanjiList(preloadKanji)
      .then((map) => {
        if (active) {
          setStrokesMap(map);
          setLoadingStrokes(false);
        }
      })
      .catch(() => {
        if (active) setLoadingStrokes(false);
      });
    loadExamplesForKanjiList(preloadKanji)
      .then((map) => {
        if (active) setExamplesMap(map);
      })
      .catch(() => {});
    return () => {
      active = false;
      if (autoAdvanceTimerRef.current !== null) {
        window.clearTimeout(autoAdvanceTimerRef.current);
        autoAdvanceTimerRef.current = null;
      }
    };
  }, [session]);

  const currentStep = steps[index];
  const progressPct = steps.length > 0 ? Math.round((index / steps.length) * 100) : 100;

  const advance = useCallback(async () => {
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
    setSelectedChoice(null);
    setChoiceCorrect(null);
    if (index + 1 >= steps.length) {
      setFinished(true);
      await onCompleteSession(session.mode === 'lesson' && tasksDoneRef.current > 0);
    } else {
      setIndex((i) => i + 1);
    }
  }, [index, steps.length, onCompleteSession, session.mode]);

  const enqueueRetryIfNeeded = (step: SessionStep) => {
    const attempt = step.retryAttempt ?? (step.isRetry ? 1 : 0);
    if (session.mode === 'lesson') {
      if (attempt >= 6) return;
      const followUps = buildRemedialStepsForKanji(step, allKanji);
      setSteps((prev) => {
        const next = [...prev];
        const hasMatchPairsEnd = next[next.length - 1]?.type === 'match_pairs';
        let cursor = index + 2;
        followUps.forEach((fStep) => {
          const currentMaxInsert = hasMatchPairsEnd ? next.length - 1 : next.length;
          const pos = Math.min(currentMaxInsert, cursor);
          next.splice(pos, 0, fStep);
          cursor = pos + 2;
        });
        return next;
      });
      return;
    }

    if (attempt >= 4) return;
    setSteps((prev) => {
      const insertAt = Math.min(prev.length, index + 3);
      const retryStep: SessionStep = {
        ...step,
        id: `${step.id}-retry-${Date.now()}`,
        isRetry: true,
        retryAttempt: attempt + 1,
      };
      return [...prev.slice(0, insertAt), retryStep, ...prev.slice(insertAt)];
    });
  };

  const handleMarkKnownInSession = async () => {
    if (!currentStep) return;
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
    const targetChar = currentStep.kanji.k;
    onMarkKnown(targetChar);

    // Filter out remaining steps for this kanji after current index
    const remaining = steps
      .slice(index + 1)
      .map((s) => {
        if (s.type === 'match_pairs' && s.matchKanjiList) {
          return { ...s, matchKanjiList: s.matchKanjiList.filter((k) => k.k !== targetChar) };
        }
        return s;
      })
      .filter((s) => {
        if (s.type === 'match_pairs') return (s.matchKanjiList?.length ?? 0) >= 2;
        return s.kanji.k !== targetChar;
      });
    const updated = [...steps.slice(0, index + 1), ...remaining];
    setSteps(updated);
    setSelectedChoice(null);
    setChoiceCorrect(null);

    if (index + 1 >= updated.length) {
      setFinished(true);
      await onCompleteSession(session.mode === 'lesson' && tasksDoneRef.current > 0);
    } else {
      setIndex((i) => i + 1);
    }
  };

  const handleChoiceSelect = (opt: KanjiEntry) => {
    if (!currentStep || selectedChoice !== null) return;
    const isCorrect = opt.k === currentStep.kanji.k;
    setSelectedChoice(opt.k);
    setChoiceCorrect(isCorrect);

    if (!scoredStepIdsRef.current.has(currentStep.id)) {
      scoredStepIdsRef.current.add(currentStep.id);
      tasksDoneRef.current += 1;
      setTasksDone((d) => d + 1);
      if (isCorrect) setTasksCorrect((c) => c + 1);
      else enqueueRetryIfNeeded(currentStep);

      onRecordResult(currentStep.kanji.k, 'quiz', isCorrect);
    }

    if (isCorrect && settings.autoAdvanceChoice) {
      autoAdvanceTimerRef.current = window.setTimeout(() => {
        void advance();
      }, 650);
    }
  };

  const handleReadingSelect = (reading: string) => {
    if (!currentStep || selectedChoice !== null) return;
    const isCorrect = reading === currentStep.correctReading;
    setSelectedChoice(reading);
    setChoiceCorrect(isCorrect);

    if (!scoredStepIdsRef.current.has(currentStep.id)) {
      scoredStepIdsRef.current.add(currentStep.id);
      tasksDoneRef.current += 1;
      setTasksDone((d) => d + 1);
      if (isCorrect) setTasksCorrect((c) => c + 1);
      else enqueueRetryIfNeeded(currentStep);

      onRecordResult(currentStep.kanji.k, 'quiz', isCorrect);
    }

    if (isCorrect && settings.autoAdvanceChoice) {
      autoAdvanceTimerRef.current = window.setTimeout(() => {
        void advance();
      }, 650);
    }
  };

  const handleStrokeOrderAnswer = (isCorrect: boolean) => {
    if (!currentStep || selectedChoice !== null) return;
    setSelectedChoice(isCorrect ? 'ok' : 'bad');
    setChoiceCorrect(isCorrect);

    if (!scoredStepIdsRef.current.has(currentStep.id)) {
      scoredStepIdsRef.current.add(currentStep.id);
      tasksDoneRef.current += 1;
      setTasksDone((d) => d + 1);
      if (isCorrect) setTasksCorrect((c) => c + 1);
      else enqueueRetryIfNeeded(currentStep);

      onRecordResult(currentStep.kanji.k, 'quiz', isCorrect);
    }

    if (isCorrect && settings.autoAdvanceChoice) {
      autoAdvanceTimerRef.current = window.setTimeout(() => {
        void advance();
      }, 750);
    }
  };

  const handleMatchPairsComplete = (stats: { total: number; mistakes: number }) => {
    if (!currentStep || scoredStepIdsRef.current.has(currentStep.id)) return;
    scoredStepIdsRef.current.add(currentStep.id);
    const passed = stats.mistakes <= 2;
    tasksDoneRef.current += 1;
    setTasksDone((d) => d + 1);
    if (passed) setTasksCorrect((c) => c + 1);
    const list = currentStep.matchKanjiList || session.kanjiList;
    list.forEach((item) => onRecordResult(item.k, 'quiz', passed));
  };

  const handleDrawVerified = (res: StrokeVerifyResult, usedHint = false) => {
    if (!currentStep) return;
    if (scoredStepIdsRef.current.has(currentStep.id)) {
      // Subsequent "Ещё раз" practice on the same step does not inflate stats
      return;
    }
    scoredStepIdsRef.current.add(currentStep.id);
    tasksDoneRef.current += 1;
    setTasksDone((d) => d + 1);
    setDrawScores((arr) => [...arr, res.score]);
    if (res.passed) setTasksCorrect((c) => c + 1);
    else enqueueRetryIfNeeded(currentStep);

    const stepUsedHint =
      usedHint ||
      currentStep.type === 'draw_step_by_step' ||
      currentStep.type === 'draw_guided' ||
      currentStep.type === 'draw_complete' ||
      currentStep.type === 'draw_flash';

    const eligibleForMastery =
      !currentStep.isRetry &&
      !masteryCreditedRef.current.has(currentStep.kanji.k) &&
      (session.mode === 'review' ||
        Boolean(currentStep.isWarmupReview) ||
        Boolean(currentStep.countsForMastery));

    if (eligibleForMastery && res.passed && res.score >= 85 && !stepUsedHint) {
      masteryCreditedRef.current.add(currentStep.kanji.k);
    }

    onRecordResult(
      currentStep.kanji.k,
      'draw',
      res.passed,
      res.score,
      stepUsedHint,
      eligibleForMastery
    );
  };

  if (finished) {
    const accuracy = tasksDone > 0 ? Math.round((tasksCorrect / tasksDone) * 100) : 100;
    const avgDraw =
      drawScores.length > 0
        ? Math.round(drawScores.reduce((a, b) => a + b, 0) / drawScores.length)
        : null;

    return (
      <div className="session-shell" style={{ justifyContent: 'center' }}>
        <div className="card session-summary-card">
          <div style={{ textAlign: 'center' }}>
            <div
              style={{
                width: 56,
                height: 56,
                borderRadius: 16,
                background: 'var(--success-soft)',
                color: 'var(--success)',
                display: 'grid',
                placeItems: 'center',
                margin: '0 auto 12px',
              }}
            >
              <Sparkles size={28} />
            </div>
            <h2 style={{ margin: '0 0 4px', fontSize: 22 }}>
              {session.mode === 'lesson' ? 'Урок завершён!' : 'Повторение завершено!'}
            </h2>
            <div className="small muted">{session.title}</div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: avgDraw !== null ? 'repeat(3, 1fr)' : 'repeat(2, 1fr)',
              gap: 8,
            }}
          >
            <div className="card" style={{ background: 'var(--surface-muted)', textAlign: 'center', padding: 10 }}>
              <div style={{ fontSize: 20, fontWeight: 700 }}>{accuracy}%</div>
              <div className="small muted">Точность</div>
            </div>
            <div className="card" style={{ background: 'var(--surface-muted)', textAlign: 'center', padding: 10 }}>
              <div style={{ fontSize: 20, fontWeight: 700 }}>
                {tasksCorrect}/{tasksDone}
              </div>
              <div className="small muted">Заданий</div>
            </div>
            {avgDraw !== null && (
              <div className="card" style={{ background: 'var(--surface-muted)', textAlign: 'center', padding: 10 }}>
                <div style={{ fontSize: 20, fontWeight: 700 }}>{avgDraw}%</div>
                <div className="small muted">Рисование</div>
              </div>
            )}
          </div>

          {/* Live sync status */}
          <div className="card" style={{ background: 'var(--surface-muted)', padding: '10px 12px' }}>
            <div className="small muted" style={{ marginBottom: 6, fontWeight: 600 }}>
              Автосохранение прогресса
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
              <div className="row-between">
                <span className="row">
                  <HardDrive size={15} />
                  <span>Локальный файл</span>
                </span>
                <span className={sync.localFileStatus === 'granted' ? 'pill success' : 'pill'}>
                  {sync.localFileStatus === 'granted' ? 'Обновлён' : 'На устройстве'}
                </span>
              </div>
              <div className="row-between">
                <span className="row">
                  <Cloud size={15} />
                  <span>Google Диск</span>
                </span>
                <span className={sync.driveConnected && !sync.driveOffline ? 'pill success' : 'pill'}>
                  {sync.driveConnected && !sync.driveOffline
                    ? sync.drivePending
                      ? 'В очереди'
                      : 'Синхронизирован'
                    : sync.driveOffline
                      ? 'Недоступен'
                      : 'Не подключён'}
                </span>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {onNextLesson && session.mode === 'lesson' && (
              <button type="button" className="btn btn-primary btn-full" onClick={onNextLesson}>
                <span>Следующий урок</span>
              </button>
            )}
            <button type="button" className="btn btn-secondary btn-full" onClick={() => onClose(false)}>
              <span>На главную</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!currentStep) {
    return (
      <div className="session-shell" style={{ justifyContent: 'center' }}>
        <div className="card" style={{ padding: 22, textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontWeight: 700, fontSize: 17 }}>Нет заданий в сессии</div>
          <div className="small muted">В выбранном разделе пока нет доступных иероглифов.</div>
          <button type="button" className="btn btn-primary btn-full" onClick={() => onClose(false)}>
            На главную
          </button>
        </div>
      </div>
    );
  }

  const kanji = currentStep.kanji;
  const expectedPaths = strokesMap[kanji.k] ?? EMPTY_PATHS;
  const kanjiExamples = examplesMap[kanji.k] ?? EMPTY_EXAMPLES;
  const wordGapInfo = pickWordExampleForKanji(kanji.k, kanjiExamples);

  const isKanjiChoice =
    currentStep.type === 'choice_meaning_to_kanji' ||
    currentStep.type === 'choice_kanji_to_meaning' ||
    currentStep.type === 'choice_word_gap';

  const isStandardDraw =
    currentStep.type === 'draw_guided' ||
    currentStep.type === 'draw_complete' ||
    currentStep.type === 'draw_flash' ||
    currentStep.type === 'draw_in_word' ||
    currentStep.type === 'draw_recall';

  const prefilledCount =
    currentStep.type === 'draw_complete' && expectedPaths.length >= 3
      ? Math.max(1, Math.min(expectedPaths.length - 1, Math.floor(expectedPaths.length * 0.55)))
      : 0;

  const studyScale = settings.studyFontScale ?? 'normal';
  const cycleStudyFontScale = () => {
    if (!onChangeStudyFontScale) return;
    const next =
      studyScale === 'normal' ? 'large' : studyScale === 'large' ? 'xlarge' : 'normal';
    onChangeStudyFontScale(next);
  };
  const studyScaleLabel =
    studyScale === 'normal' ? 'Аа' : studyScale === 'large' ? 'Аа+' : 'Аа++';

  return (
    <div className="session-shell" data-study-scale={studyScale}>
      {/* Top Bar */}
      <div className="session-topbar">
        <button
          type="button"
          className="session-close-btn"
          onClick={() => onClose(tasksDone > 0 && !finished)}
          aria-label="Выйти"
        >
          <X size={20} />
        </button>
        <div className="progress-track" style={{ flex: 1 }}>
          <div className="progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
        <span className="small muted" style={{ fontWeight: 600, minWidth: 38, textAlign: 'right' }}>
          {index + 1}/{steps.length}
        </span>
        {onChangeStudyFontScale && (
          <button
            type="button"
            className={`study-font-btn ${studyScale !== 'normal' ? 'active' : ''}`}
            onClick={cycleStudyFontScale}
            aria-label="Размер шрифта карточки"
            title="Увеличить шрифт в карточках"
          >
            {studyScaleLabel}
          </button>
        )}
        {currentStep.type !== 'match_pairs' && (
          <button
            type="button"
            className="pill known"
            style={{ cursor: 'pointer', border: 'none' }}
            onClick={handleMarkKnownInSession}
            title="Пометить как «Уже знаю» и пропустить"
          >
            <CheckCircle2 size={13} />
            <span>Знаю</span>
          </button>
        )}
      </div>

      {/* Step Content */}
      {currentStep.type === 'intro' && (
        <div className="card session-split" style={{ padding: 18 }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <div className="row-between" style={{ width: '100%' }}>
              <span className="pill">Знакомство с иероглифом</span>
              <span className="pill">{formatStrokes(kanji.s)}</span>
            </div>

            {loadingStrokes ? (
              <div className="jp" style={{ fontSize: 72, padding: 24 }}>
                {kanji.k}
              </div>
            ) : (
              <StrokePlayer
                key={currentStep.id}
                paths={expectedPaths}
                size={168}
                autoPlay
                speed={settings.strokeAnimSpeed}
              />
            )}
          </div>

          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ textAlign: 'center' }}>
              <div className="study-card-meaning">
                {kanji.ru.join(', ')}
              </div>
              {kanji.on.length > 0 && (
                <div className="jp muted study-card-reading" style={{ marginTop: 6 }}>
                  Он: {kanji.on.join('・')}
                </div>
              )}
              {kanji.kun.length > 0 && (
                <div className="jp muted study-card-reading" style={{ marginTop: 2 }}>
                  Кун: {kanji.kun.join('・')}
                </div>
              )}
            </div>

            {kanjiExamples.length > 0 && (
              <ExampleWordsList
                targetKanji={kanji.k}
                examples={kanjiExamples}
                maxItems={3}
                compact
              />
            )}

            <div className="row" style={{ gap: 8, marginTop: 'auto', paddingTop: 4 }}>
              <button type="button" className="btn btn-secondary" onClick={handleMarkKnownInSession}>
                <CheckCircle2 size={16} />
                <span>Уже знаю</span>
              </button>
              <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={advance}>
                <span>Запомнил, далее</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {isKanjiChoice && (
        <div className="session-split">
          <div className="card" style={{ textAlign: 'center', padding: '22px 16px' }}>
            {currentStep.isRetry && (
              <div style={{ marginBottom: 6 }}>
                <span className="pill learning">Закрепление</span>
              </div>
            )}
            <div className="muted study-card-label" style={{ marginBottom: 8 }}>
              {currentStep.type === 'choice_word_gap' && wordGapInfo
                ? 'Вставьте пропущенный кандзи в слово'
                : currentStep.type === 'choice_meaning_to_kanji' ||
                    currentStep.type === 'choice_word_gap'
                  ? 'Выберите иероглиф по значению'
                  : 'Выберите правильное значение'}
            </div>

            {currentStep.type === 'choice_word_gap' && wordGapInfo ? (
              <div>
                <div className="jp study-card-word">
                  {wordGapInfo.maskedWord}
                </div>
                <div className="jp muted study-card-reading" style={{ marginTop: 6 }}>
                  {wordGapInfo.example.r}
                </div>
                <div className="study-card-word-ru" style={{ marginTop: 4 }}>
                  {wordGapInfo.example.ru}
                </div>
              </div>
            ) : currentStep.type === 'choice_meaning_to_kanji' ||
              currentStep.type === 'choice_word_gap' ? (
              <div className="study-card-meaning">
                {kanji.ru.slice(0, 3).join(', ')}
              </div>
            ) : (
              <div className="jp study-card-kanji">
                {kanji.k}
              </div>
            )}

            {selectedChoice !== null && <KanjiReadingsBlock kanji={kanji} />}
            {selectedChoice !== null && kanjiExamples.length > 0 && (
              <div style={{ marginTop: 10, textAlign: 'left' }}>
                <ExampleWordsList
                  targetKanji={kanji.k}
                  examples={kanjiExamples}
                  maxItems={2}
                  compact
                />
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="choice-grid">
              {(currentStep.options || []).map((opt) => {
                const isSelected = selectedChoice === opt.k;
                const isTarget = opt.k === kanji.k;
                let cls = 'choice-btn';
                if (selectedChoice !== null) {
                  if (isTarget) cls += ' correct';
                  else if (isSelected) cls += ' wrong';
                }

                return (
                  <button
                    key={opt.k}
                    type="button"
                    className={cls}
                    disabled={selectedChoice !== null}
                    onClick={() => handleChoiceSelect(opt)}
                  >
                    {currentStep.type === 'choice_kanji_to_meaning' ? (
                      <span style={{ fontSize: 14.5, fontWeight: 600, textTransform: 'capitalize' }}>
                        {opt.ru.slice(0, 2).join(', ')}
                      </span>
                    ) : (
                      <span className="jp" style={{ fontSize: 38, fontWeight: 500 }}>
                        {opt.k}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div style={{ minHeight: 48 }}>
              {selectedChoice !== null && (
                <button
                  type="button"
                  className={`btn btn-full ${choiceCorrect ? 'btn-success' : 'btn-primary'}`}
                  onClick={advance}
                >
                  <Check size={17} />
                  <span>Далее</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {currentStep.type === 'choice_reading' && (
        <div className="session-split">
          <div className="card" style={{ textAlign: 'center', padding: '22px 16px' }}>
            {currentStep.isRetry && (
              <div style={{ marginBottom: 6 }}>
                <span className="pill learning">Закрепление</span>
              </div>
            )}
            <div className="muted study-card-label" style={{ marginBottom: 8 }}>
              {currentStep.readingKind === 'on'
                ? 'Угадайте онное чтение иероглифа'
                : currentStep.readingKind === 'kun'
                  ? 'Угадайте кунное чтение иероглифа'
                  : 'Угадайте чтение иероглифа'}
            </div>
            <div className="jp study-card-kanji">
              {kanji.k}
            </div>
            <div className="study-card-word-ru" style={{ marginTop: 8, textTransform: 'capitalize' }}>
              {kanji.ru.slice(0, 2).join(', ')}
            </div>
            {selectedChoice !== null && <KanjiReadingsBlock kanji={kanji} />}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="choice-grid">
              {(currentStep.readingOptions || []).map((reading) => {
                const isSelected = selectedChoice === reading;
                const isTarget = reading === currentStep.correctReading;
                let cls = 'choice-btn';
                if (selectedChoice !== null) {
                  if (isTarget) cls += ' correct';
                  else if (isSelected) cls += ' wrong';
                }
                return (
                  <button
                    key={reading}
                    type="button"
                    className={cls}
                    disabled={selectedChoice !== null}
                    onClick={() => handleReadingSelect(reading)}
                  >
                    <span className="jp" style={{ fontSize: 22, fontWeight: 600 }}>
                      {reading}
                    </span>
                  </button>
                );
              })}
            </div>

            <div style={{ minHeight: 48 }}>
              {selectedChoice !== null && (
                <button
                  type="button"
                  className={`btn btn-full ${choiceCorrect ? 'btn-success' : 'btn-primary'}`}
                  onClick={advance}
                >
                  <Check size={17} />
                  <span>Далее</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {currentStep.type === 'choice_stroke_order' && (
        <div className="session-split">
          <div className="card" style={{ textAlign: 'center', padding: '18px 16px' }}>
            {currentStep.isRetry && (
              <div style={{ marginBottom: 6 }}>
                <span className="pill learning">Закрепление</span>
              </div>
            )}
            <div className="muted study-card-label" style={{ marginBottom: 6 }}>
              Какая черта рисуется следующей?
            </div>
            <div className="study-card-meaning">
              {kanji.ru.slice(0, 2).join(', ')}
            </div>
            <div className="muted study-card-label" style={{ marginTop: 4 }}>
              Нажмите на нужную черту или выберите её номер
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {loadingStrokes ? (
              <div className="card muted" style={{ textAlign: 'center', padding: 32 }}>
                Загрузка черт...
              </div>
            ) : expectedPaths.length < 3 ? (
              <div className="card" style={{ textAlign: 'center', padding: 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="small muted">Недостаточно черт для теста порядка</div>
                <button type="button" className="btn btn-primary btn-full" onClick={advance}>
                  Пропустить шаг
                </button>
              </div>
            ) : (
              <StrokeOrderQuizCard
                key={currentStep.id}
                expectedPaths={expectedPaths}
                hapticsEnabled={settings.hapticsEnabled}
                onAnswer={handleStrokeOrderAnswer}
              />
            )}
            <div style={{ minHeight: 48 }}>
              {selectedChoice !== null && (
                <button
                  type="button"
                  className={`btn btn-full ${choiceCorrect ? 'btn-success' : 'btn-primary'}`}
                  onClick={advance}
                >
                  <Check size={17} />
                  <span>Далее</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {currentStep.type === 'draw_step_by_step' && (
        <div className="session-split">
          <div className="card" style={{ textAlign: 'center', padding: '14px 16px' }}>
            <div className="muted study-card-label">Черта за чертой — повторите порядок</div>
            <div className="study-card-meaning" style={{ marginTop: 4 }}>
              {kanji.ru.slice(0, 3).join(', ')}
            </div>
            {settings.showReadingsInDraw && <KanjiReadingsBlock kanji={kanji} />}
          </div>

          {loadingStrokes ? (
            <div className="card muted" style={{ textAlign: 'center', padding: 40 }}>
              Загрузка черт...
            </div>
          ) : (
            <StepByStepCanvas
              key={currentStep.id}
              expectedPaths={expectedPaths}
              showStrokeCountHint={settings.showStrokeCountHint}
              hapticsEnabled={settings.hapticsEnabled}
              onVerified={(res) => handleDrawVerified(res, true)}
              onContinue={advance}
            />
          )}
        </div>
      )}

      {isStandardDraw && (
        <div className="session-split">
          <div className="card" style={{ textAlign: 'center', padding: '14px 16px' }}>
            {(currentStep.isWarmupReview || currentStep.isRetry) && (
              <div style={{ marginBottom: 6 }}>
                <span className={`pill ${currentStep.isWarmupReview ? 'learning' : ''}`}>
                  {currentStep.isWarmupReview ? 'Повторение из прошлых уроков' : 'Закрепление'}
                </span>
              </div>
            )}
            <div className="muted study-card-label">
              {currentStep.type === 'draw_guided'
                ? 'Нарисуйте иероглиф (подсказка доступна)'
                : currentStep.type === 'draw_complete'
                  ? 'Дорисуйте недостающие черты иероглифа'
                  : currentStep.type === 'draw_flash'
                    ? 'Вспышка памяти: запомните и нарисуйте'
                    : currentStep.type === 'draw_in_word' && wordGapInfo
                      ? 'Впишите пропущенный иероглиф в слово'
                      : 'Нарисуйте иероглиф по памяти'}
            </div>
            {currentStep.type === 'draw_in_word' && wordGapInfo ? (
              <div style={{ marginTop: 6 }}>
                <div className="jp study-card-word" style={{ fontSize: 'calc(34px * var(--study-scale, 1))' }}>
                  {wordGapInfo.maskedWord}
                </div>
                <div className="jp muted study-card-reading" style={{ marginTop: 2 }}>
                  {wordGapInfo.example.r}
                </div>
                <div className="study-card-word-ru" style={{ marginTop: 2 }}>
                  {wordGapInfo.example.ru}
                </div>
              </div>
            ) : (
              <>
                <div className="study-card-meaning" style={{ marginTop: 4 }}>
                  {kanji.ru.slice(0, 3).join(', ')}
                </div>
                {settings.showReadingsInDraw && <KanjiReadingsBlock kanji={kanji} />}
              </>
            )}
          </div>

          {loadingStrokes ? (
            <div className="card muted" style={{ textAlign: 'center', padding: 40 }}>
              Загрузка черт...
            </div>
          ) : (
            <KanjiCanvas
              key={currentStep.id}
              expectedPaths={expectedPaths}
              initialGhost={
                currentStep.type === 'draw_guided' ? settings.showGhostInPractice : false
              }
              prefilledCount={prefilledCount}
              flashMode={currentStep.type === 'draw_flash'}
              showStrokeCountHint={settings.showStrokeCountHint}
              hapticsEnabled={settings.hapticsEnabled}
              onVerified={handleDrawVerified}
              onContinue={advance}
            />
          )}
        </div>
      )}

      {currentStep.type === 'match_pairs' && (
        <div className="card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ textAlign: 'center' }}>
            <span className="pill">Финал урока</span>
            <h3 style={{ margin: '8px 0 2px', fontSize: 17 }}>Соедините пары</h3>
            <div className="small muted">Выберите иероглиф слева и его значение справа</div>
          </div>
          <MatchPairsCard
            key={currentStep.id}
            items={currentStep.matchKanjiList || session.kanjiList}
            hapticsEnabled={settings.hapticsEnabled}
            onComplete={handleMatchPairsComplete}
            onContinue={advance}
            continueLabel="Завершить урок"
          />
        </div>
      )}
    </div>
  );
}

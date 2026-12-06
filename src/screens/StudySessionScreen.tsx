import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, CheckCircle2, Cloud, HardDrive, Sparkles, X } from 'lucide-react';
import type { KanjiEntry, KanjiExample, UserSettings } from '../types/kanji';
import type { SessionStep, StudySession } from '../lib/sessionBuilder';
import { loadExamplesForKanjiList, loadStrokesForKanjiList } from '../lib/dataLoader';
import type { StrokeVerifyResult } from '../lib/strokeMatcher';
import type { SyncStatusState } from '../lib/syncManager';
import { formatStrokes } from '../lib/formatRu';
import { ExampleWordsList } from '../components/ExampleWordsList';
import { StrokePlayer } from '../components/StrokePlayer';
import { KanjiCanvas } from '../components/KanjiCanvas';

const EMPTY_PATHS: string[] = [];
const EMPTY_EXAMPLES: KanjiExample[] = [];

interface StudySessionScreenProps {
  session: StudySession;
  settings: Pick<
    UserSettings,
    | 'showStrokeCountHint'
    | 'showGhostInPractice'
    | 'showReadingsInDraw'
    | 'autoAdvanceChoice'
    | 'strokeAnimSpeed'
    | 'hapticsEnabled'
  >;
  sync: SyncStatusState;
  onRecordResult: (
    kanjiChar: string,
    kind: 'draw' | 'quiz',
    passed: boolean,
    drawScore?: number
  ) => void;
  onMarkKnown: (kanjiChar: string) => void;
  onCompleteSession: (countAsLesson: boolean) => Promise<void>;
  onClose: () => void;
  onNextLesson?: () => void;
}

export function StudySessionScreen({
  session,
  settings,
  sync,
  onRecordResult,
  onMarkKnown,
  onCompleteSession,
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

  // Prevent "Ещё раз" re-checks on the same step from inflating stats or status
  const scoredStepIdsRef = useRef<Set<string>>(new Set());
  const autoAdvanceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setSteps(session.steps);
    setIndex(0);
    setSelectedChoice(null);
    setChoiceCorrect(null);
    setTasksDone(0);
    setTasksCorrect(0);
    setDrawScores([]);
    setFinished(false);
    scoredStepIdsRef.current.clear();
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }

    let active = true;
    setLoadingStrokes(true);
    loadStrokesForKanjiList(session.kanjiList)
      .then((map) => {
        if (active) {
          setStrokesMap(map);
          setLoadingStrokes(false);
        }
      })
      .catch(() => {
        if (active) setLoadingStrokes(false);
      });
    loadExamplesForKanjiList(session.kanjiList)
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
      await onCompleteSession(session.mode === 'lesson' && tasksDone > 0);
    } else {
      setIndex((i) => i + 1);
    }
  }, [index, steps.length, onCompleteSession, session.mode, tasksDone]);

  const enqueueRetryIfNeeded = (step: SessionStep) => {
    if (step.isRetry) return;
    setSteps((prev) => {
      const insertAt = Math.min(prev.length, index + 3);
      const retryStep: SessionStep = {
        ...step,
        id: `${step.id}-retry-${Date.now()}`,
        isRetry: true,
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
    const remaining = steps.slice(index + 1).filter((s) => s.kanji.k !== targetChar);
    const updated = [...steps.slice(0, index + 1), ...remaining];
    setSteps(updated);
    setSelectedChoice(null);
    setChoiceCorrect(null);

    if (index + 1 >= updated.length) {
      setFinished(true);
      await onCompleteSession(session.mode === 'lesson' && tasksDone > 0);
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

  const handleDrawVerified = (res: StrokeVerifyResult) => {
    if (!currentStep) return;
    if (scoredStepIdsRef.current.has(currentStep.id)) {
      // Subsequent "Ещё раз" practice on the same step does not inflate stats
      return;
    }
    scoredStepIdsRef.current.add(currentStep.id);
    setTasksDone((d) => d + 1);
    setDrawScores((arr) => [...arr, res.score]);
    if (res.passed) setTasksCorrect((c) => c + 1);
    else enqueueRetryIfNeeded(currentStep);

    onRecordResult(currentStep.kanji.k, 'draw', res.passed, res.score);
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
                <span className={sync.driveConnected ? 'pill success' : 'pill'}>
                  {sync.driveConnected
                    ? sync.drivePending
                      ? 'В очереди'
                      : 'Синхронизирован'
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
            <button type="button" className="btn btn-secondary btn-full" onClick={onClose}>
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
          <button type="button" className="btn btn-primary btn-full" onClick={onClose}>
            На главную
          </button>
        </div>
      </div>
    );
  }

  const kanji = currentStep.kanji;
  const expectedPaths = strokesMap[kanji.k] ?? EMPTY_PATHS;
  const kanjiExamples = examplesMap[kanji.k] ?? EMPTY_EXAMPLES;

  return (
    <div className="session-shell">
      {/* Top Bar */}
      <div className="session-topbar">
        <button type="button" className="btn btn-ghost" onClick={onClose} aria-label="Выйти">
          <X size={20} />
        </button>
        <div className="progress-track" style={{ flex: 1 }}>
          <div className="progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
        <span className="small muted" style={{ fontWeight: 600, minWidth: 38, textAlign: 'right' }}>
          {index + 1}/{steps.length}
        </span>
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
              <div style={{ fontSize: 21, fontWeight: 700, textTransform: 'capitalize' }}>
                {kanji.ru.join(', ')}
              </div>
              {kanji.on.length > 0 && (
                <div className="jp small muted" style={{ marginTop: 6 }}>
                  Он: {kanji.on.join('・')}
                </div>
              )}
              {kanji.kun.length > 0 && (
                <div className="jp small muted" style={{ marginTop: 2 }}>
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

      {(currentStep.type === 'choice_meaning_to_kanji' ||
        currentStep.type === 'choice_kanji_to_meaning') && (
        <div className="session-split">
          <div className="card" style={{ textAlign: 'center', padding: '22px 16px' }}>
            <div className="small muted" style={{ marginBottom: 8 }}>
              {currentStep.type === 'choice_meaning_to_kanji'
                ? 'Выберите иероглиф по значению'
                : 'Выберите правильное значение'}
            </div>

            {currentStep.type === 'choice_meaning_to_kanji' ? (
              <div style={{ fontSize: 22, fontWeight: 700, textTransform: 'capitalize' }}>
                {kanji.ru.slice(0, 3).join(', ')}
              </div>
            ) : (
              <div className="jp" style={{ fontSize: 64, fontWeight: 500, lineHeight: 1.15 }}>
                {kanji.k}
              </div>
            )}

            {selectedChoice !== null && (
              <div className="jp small muted" style={{ marginTop: 10 }}>
                {[...kanji.on, ...kanji.kun].slice(0, 4).join('・')}
              </div>
            )}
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
                    {currentStep.type === 'choice_meaning_to_kanji' ? (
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

      {(currentStep.type === 'draw_guided' || currentStep.type === 'draw_recall') && (
        <div className="session-split">
          <div className="card" style={{ textAlign: 'center', padding: '14px 16px' }}>
            <div className="small muted">
              {currentStep.type === 'draw_guided'
                ? 'Нарисуйте иероглиф (подсказка доступна)'
                : 'Нарисуйте иероглиф по памяти'}
            </div>
            <div style={{ fontSize: 20, fontWeight: 700, textTransform: 'capitalize', marginTop: 4 }}>
              {kanji.ru.slice(0, 3).join(', ')}
            </div>
            {settings.showReadingsInDraw && (kanji.on.length > 0 || kanji.kun.length > 0) && (
              <div className="jp small muted" style={{ marginTop: 4 }}>
                {[...kanji.on.slice(0, 2), ...kanji.kun.slice(0, 2)].join('・')}
              </div>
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
              showStrokeCountHint={settings.showStrokeCountHint}
              hapticsEnabled={settings.hapticsEnabled}
              onVerified={handleDrawVerified}
              onContinue={advance}
            />
          )}
        </div>
      )}
    </div>
  );
}

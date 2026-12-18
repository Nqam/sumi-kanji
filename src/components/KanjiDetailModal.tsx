import { useEffect, useState } from 'react';
import { CheckCircle2, PenTool, RotateCcw, X } from 'lucide-react';
import type { KanjiEntry, KanjiExample, KanjiProgress, KanjiStatus } from '../types/kanji';
import { loadExamplesForGrade, loadStrokesForGrade } from '../lib/dataLoader';
import { ExampleWordsList } from './ExampleWordsList';
import { StrokePlayer } from './StrokePlayer';

interface KanjiDetailModalProps {
  kanji: KanjiEntry;
  progress?: KanjiProgress;
  strokeAnimSpeed?: 'slow' | 'normal' | 'fast';
  onClose: () => void;
  onSetStatus: (kanjiChar: string, status: KanjiStatus) => void;
  onPracticeDraw: (kanji: KanjiEntry) => void;
}

const STATUS_LABELS: Record<KanjiStatus, { label: string; cls: string }> = {
  new: { label: 'Новый', cls: '' },
  learning: { label: 'Изучаю', cls: 'learning' },
  mastered: { label: 'Изучен', cls: 'success' },
  known: { label: 'Уже знаю', cls: 'known' },
};

export function KanjiDetailModal({
  kanji,
  progress,
  strokeAnimSpeed = 'normal',
  onClose,
  onSetStatus,
  onPracticeDraw,
}: KanjiDetailModalProps) {
  const [paths, setPaths] = useState<string[] | null>(null);
  const [examples, setExamples] = useState<KanjiExample[]>([]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  useEffect(() => {
    let active = true;
    setPaths(null);
    setExamples([]);
    loadStrokesForGrade(kanji.g)
      .then((map) => {
        if (active) setPaths(map[kanji.k] || []);
      })
      .catch(() => {
        if (active) setPaths([]);
      });
    loadExamplesForGrade(kanji.g)
      .then((map) => {
        if (active) setExamples(map[kanji.k] || []);
      })
      .catch(() => {
        if (active) setExamples([]);
      });
    return () => {
      active = false;
    };
  }, [kanji]);

  const status: KanjiStatus = progress?.status ?? 'new';
  const statusInfo = STATUS_LABELS[status];
  const isKnown = status === 'known';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="row-between">
          <div className="row">
            <span className={`pill ${statusInfo.cls}`}>{statusInfo.label}</span>
            <span className="pill">
              {kanji.g === 8 ? 'Средняя школа' : `${kanji.g} класс`}
            </span>
            {kanji.j && <span className="pill">JLPT N{kanji.j}</span>}
          </div>
          <button type="button" className="btn btn-ghost" onClick={onClose} aria-label="Закрыть">
            <X size={20} />
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          {paths ? (
            <StrokePlayer key={kanji.k} paths={paths} size={136} autoPlay speed={strokeAnimSpeed} />
          ) : (
            <div
              className="jp"
              style={{
                width: 136,
                height: 136,
                borderRadius: 16,
                background: 'var(--surface-muted)',
                display: 'grid',
                placeItems: 'center',
                fontSize: 64,
              }}
            >
              {kanji.k}
            </div>
          )}

          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div>
              <div className="small muted">Значения</div>
              <div style={{ fontSize: 17, fontWeight: 700, textTransform: 'capitalize' }}>
                {kanji.ru.join(', ')}
              </div>
              {kanji.en.length > 0 && (
                <div className="small muted" style={{ marginTop: 2 }}>
                  {kanji.en.slice(0, 3).join(', ')}
                </div>
              )}
            </div>

            {kanji.on.length > 0 && (
              <div>
                <div className="small muted">Онъёми (он)</div>
                <div className="jp" style={{ fontSize: 14, fontWeight: 600 }}>
                  {kanji.on.join('・')}
                </div>
              </div>
            )}

            {kanji.kun.length > 0 && (
              <div>
                <div className="small muted">Кунъёми (кун)</div>
                <div className="jp" style={{ fontSize: 14, fontWeight: 600 }}>
                  {kanji.kun.join('・')}
                </div>
              </div>
            )}
          </div>
        </div>

        {examples.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div className="small muted" style={{ fontWeight: 600 }}>
              Примеры слов
            </div>
            <ExampleWordsList targetKanji={kanji.k} examples={examples} maxItems={4} />
          </div>
        )}

        {progress && (progress.drawAttempts > 0 || progress.quizAttempts > 0 || (progress.masteryDraws ?? 0) > 0) && (
          <div className="card" style={{ background: 'var(--surface-muted)', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div className="row-between small">
              <span>
                Рисование: <strong>{progress.drawSuccess}/{progress.drawAttempts}</strong>
                {progress.drawBestScore > 0 ? ` (рекорд ${progress.drawBestScore}%)` : ''}
              </span>
              <span>
                Тесты: <strong>{progress.quizSuccess}/{progress.quizAttempts}</strong>
              </span>
            </div>
            {!isKnown && (
              <div className="small muted">
                Без подсказок 85%+: <strong>{Math.min(3, progress.masteryDraws ?? 0)}/3</strong>
              </div>
            )}
          </div>
        )}

        <div className="row" style={{ gap: 8 }}>
          <button
            type="button"
            className={`btn ${isKnown ? 'btn-secondary' : 'btn-success'}`}
            style={{ flex: 1 }}
            onClick={() => onSetStatus(kanji.k, isKnown ? 'new' : 'known')}
          >
            <CheckCircle2 size={17} />
            <span>{isKnown ? 'Убрать из «Уже знаю»' : 'Уже знаю'}</span>
          </button>

          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onPracticeDraw(kanji)}
          >
            <PenTool size={16} />
            <span>Рисовать</span>
          </button>
        </div>

        {status !== 'new' && !isKnown && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => onSetStatus(kanji.k, 'new')}
          >
            <RotateCcw size={14} />
            <span>Сбросить прогресс этого иероглифа</span>
          </button>
        )}
      </div>
    </div>
  );
}

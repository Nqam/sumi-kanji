import { useMemo } from 'react';
import { Shuffle } from 'lucide-react';
import type { KanjiEntry, KanjiProgress, UserSettings } from '../types/kanji';
import { getGroupsForMode } from '../lib/groups';

interface ReviewSetupScreenProps {
  allKanji: KanjiEntry[];
  progress: Record<string, KanjiProgress>;
  settings: UserSettings;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onStartReview: (poolKanji: KanjiEntry[], title: string) => void;
}

export function ReviewSetupScreen({
  allKanji,
  progress,
  settings,
  onUpdateSettings,
  onStartReview,
}: ReviewSetupScreenProps) {
  const groups = getGroupsForMode(settings.sortMode);
  const scopeId =
    settings.reviewScopeId === 'all' || groups.some((g) => g.id === settings.reviewScopeId)
      ? settings.reviewScopeId
      : 'all';

  const scopedKanji = useMemo(() => {
    if (scopeId === 'all') return allKanji;
    const g = groups.find((item) => item.id === scopeId);
    return g ? allKanji.filter(g.filter) : allKanji;
  }, [allKanji, groups, scopeId]);

  const eligiblePool = useMemo(() => {
    return scopedKanji.filter((k) => {
      const st = progress[k.k]?.status ?? 'new';
      if (st === 'known') return settings.reviewIncludeKnown;
      if (st === 'learning' || st === 'mastered') return settings.reviewIncludeLearned;
      return settings.reviewIncludeNew;
    });
  }, [
    scopedKanji,
    progress,
    settings.reviewIncludeKnown,
    settings.reviewIncludeLearned,
    settings.reviewIncludeNew,
  ]);

  const scopeTitle =
    scopeId === 'all'
      ? 'Случайное повторение'
      : `Повтор: ${groups.find((g) => g.id === scopeId)?.title || ''}`;

  return (
    <>
      <div className="card">
        <h2 style={{ margin: '0 0 4px', fontSize: 18 }}>Случайное повторение</h2>
        <div className="small muted">
          Закрепляйте изученные иероглифы и отмеченные как «Уже знаю» вперемешку.
        </div>
      </div>

      <div className="tablet-two-col">
        {/* Filters */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="row-between">
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>Включать «Уже знаю»</div>
            <div className="small muted">Чтобы не забывать знакомые иероглифы</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.reviewIncludeKnown}
            className={`toggle-switch ${settings.reviewIncludeKnown ? 'on' : ''}`}
            onClick={() =>
              onUpdateSettings({ reviewIncludeKnown: !settings.reviewIncludeKnown })
            }
          >
            <span className="toggle-knob" />
          </button>
        </div>

        <div className="row-between">
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>Изученные и в процессе</div>
            <div className="small muted">Кандзи из пройденных уроков</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.reviewIncludeLearned}
            className={`toggle-switch ${settings.reviewIncludeLearned ? 'on' : ''}`}
            onClick={() =>
              onUpdateSettings({ reviewIncludeLearned: !settings.reviewIncludeLearned })
            }
          >
            <span className="toggle-knob" />
          </button>
        </div>

        <div className="row-between">
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>Новые иероглифы</div>
            <div className="small muted">Случайные ещё не изученные</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.reviewIncludeNew}
            className={`toggle-switch ${settings.reviewIncludeNew ? 'on' : ''}`}
            onClick={() => onUpdateSettings({ reviewIncludeNew: !settings.reviewIncludeNew })}
          >
            <span className="toggle-knob" />
          </button>
        </div>
      </div>

      {/* Scope & Format */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div>
          <label className="small muted" style={{ display: 'block', marginBottom: 6 }}>
            Раздел
          </label>
          <select
            className="input"
            value={scopeId}
            onChange={(e) => onUpdateSettings({ reviewScopeId: e.target.value })}
          >
            <option value="all">Все иероглифы ({allKanji.length})</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.title} ({allKanji.filter(g.filter).length})
              </option>
            ))}
          </select>
        </div>

        <div>
          <div className="small muted" style={{ marginBottom: 6 }}>
            Формат заданий
          </div>
          <div className="segmented">
            {(
              [
                ['alternate', 'Чередовать'],
                ['draw', 'Рисование'],
                ['choice', 'Выбор'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                className={`segmented-btn ${settings.reviewExerciseMode === mode ? 'active' : ''}`}
                onClick={() => onUpdateSettings({ reviewExerciseMode: mode })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="small muted" style={{ marginBottom: 6 }}>
            Количество иероглифов
          </div>
          <div className="segmented">
            {[5, 10, 15, 20].map((cnt) => (
              <button
                key={cnt}
                type="button"
                className={`segmented-btn ${settings.reviewCount === cnt ? 'active' : ''}`}
                onClick={() => onUpdateSettings({ reviewCount: cnt })}
              >
                {cnt}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="card tablet-span-full" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="row-between">
          <span className="small muted">Доступно в пуле:</span>
          <span className="pill">{eligiblePool.length} кандзи</span>
        </div>

        <button
          type="button"
          className="btn btn-primary btn-full"
          disabled={eligiblePool.length === 0}
          onClick={() => onStartReview(scopedKanji, scopeTitle)}
        >
          <Shuffle size={17} />
          <span>Начать повторение</span>
        </button>

        {eligiblePool.length === 0 && (
          <div className="small muted" style={{ textAlign: 'center' }}>
            Отметьте иероглифы или включите «Новые иероглифы», чтобы собрать пул для повторения.
          </div>
        )}
      </div>
      </div>
    </>
  );
}

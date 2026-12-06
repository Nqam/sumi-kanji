import { useMemo } from 'react';
import { Eye, Grid2X2, Link2, Shuffle, Timer } from 'lucide-react';
import type { KanjiEntry, KanjiProgress, MiniGameType, UserSettings } from '../types/kanji';
import { getGroupsForMode } from '../lib/groups';

interface ReviewSetupScreenProps {
  allKanji: KanjiEntry[];
  progress: Record<string, KanjiProgress>;
  settings: UserSettings;
  blitzBestScore: number;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onStartReview: (poolKanji: KanjiEntry[], title: string) => void;
  onStartMiniGame: (gameType: MiniGameType, poolKanji: KanjiEntry[], title: string) => void;
}

export function ReviewSetupScreen({
  allKanji,
  progress,
  settings,
  blitzBestScore,
  onUpdateSettings,
  onStartReview,
  onStartMiniGame,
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

  const learningPool = useMemo(
    () => scopedKanji.filter((k) => (progress[k.k]?.status ?? 'new') === 'learning'),
    [scopedKanji, progress],
  );

  const poolMode = settings.reviewPoolMode ?? 'random_percent';
  const activeReviewCount =
    poolMode === 'learning_only' ? learningPool.length : eligiblePool.length;
  const randomMinCount =
    eligiblePool.length > 0 ? Math.max(1, Math.round(eligiblePool.length * 0.1)) : 0;
  const randomMaxCount =
    eligiblePool.length > 0 ? Math.max(1, Math.round(eligiblePool.length * 0.3)) : 0;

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
            Режим повторения
          </div>
          <div className="segmented">
            {(
              [
                ['random_percent', '10–30% пула'],
                ['learning_only', 'В процессе'],
                ['full_pool', 'Весь пул'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                className={`segmented-btn ${poolMode === mode ? 'active' : ''}`}
                onClick={() => onUpdateSettings({ reviewPoolMode: mode })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="card tablet-span-full" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="row-between">
          <span className="small muted">
            {poolMode === 'learning_only'
              ? 'В процессе изучения:'
              : poolMode === 'random_percent'
                ? 'Случайно (10–30% от пула):'
                : 'Весь выбранный пул:'}
          </span>
          <span className="pill">
            {poolMode === 'random_percent' && eligiblePool.length > 0
              ? `${randomMinCount}–${randomMaxCount} из ${eligiblePool.length} кандзи`
              : `${activeReviewCount} кандзи`}
          </span>
        </div>

        <button
          type="button"
          className="btn btn-primary btn-full"
          disabled={activeReviewCount === 0}
          onClick={() => onStartReview(scopedKanji, scopeTitle)}
        >
          <Shuffle size={17} />
          <span>Начать повторение</span>
        </button>

        {activeReviewCount === 0 && (
          <div className="small muted" style={{ textAlign: 'center' }}>
            {poolMode === 'learning_only'
              ? 'В этом разделе пока нет иероглифов в процессе изучения.'
              : 'Отметьте иероглифы или включите «Новые иероглифы», чтобы собрать пул для повторения.'}
          </div>
        )}
      </div>

      {/* Mini-games section */}
      <div className="card tablet-span-full" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="row-between">
          <div>
            <h3 style={{ margin: 0, fontSize: 16 }}>Мини-игры</h3>
            <div className="small muted">Быстрые тренажёры на выбранном пуле кандзи</div>
          </div>
          {blitzBestScore > 0 && (
            <span className="pill success">Рекорд блица: {blitzBestScore}</span>
          )}
        </div>

        <div className="minigames-grid">
          <button
            type="button"
            className="card card-interactive minigame-card"
            disabled={eligiblePool.length < 3}
            onClick={() => onStartMiniGame('pairs', eligiblePool, scopeTitle)}
          >
            <div className="row" style={{ gap: 10 }}>
              <div className="minigame-icon">
                <Link2 size={18} />
              </div>
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>Соедини пары</div>
                <div className="small muted">
                  {eligiblePool.length < 3 ? 'Нужно ≥3 кандзи' : 'Кандзи ↔ значение'}
                </div>
              </div>
            </div>
          </button>

          <button
            type="button"
            className="card card-interactive minigame-card"
            disabled={eligiblePool.length < 4}
            onClick={() => onStartMiniGame('memory', eligiblePool, scopeTitle)}
          >
            <div className="row" style={{ gap: 10 }}>
              <div className="minigame-icon">
                <Grid2X2 size={18} />
              </div>
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>Мемори</div>
                <div className="small muted">
                  {eligiblePool.length < 4 ? 'Нужно ≥4 кандзи' : 'Перевёрнутые карточки'}
                </div>
              </div>
            </div>
          </button>

          <button
            type="button"
            className="card card-interactive minigame-card"
            disabled={eligiblePool.length < 1}
            onClick={() => onStartMiniGame('sharp_eye', eligiblePool, scopeTitle)}
          >
            <div className="row" style={{ gap: 10 }}>
              <div className="minigame-icon">
                <Eye size={18} />
              </div>
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>Зоркий глаз</div>
                <div className="small muted">
                  {eligiblePool.length < 1 ? 'Нужен ≥1 кандзи' : 'Найди среди похожих'}
                </div>
              </div>
            </div>
          </button>

          <div className="card minigame-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="row" style={{ gap: 10 }}>
              <div className="minigame-icon">
                <Timer size={18} />
              </div>
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>Кандзи-блиц 60с</div>
                <div className="small muted">На время и комбо-серию</div>
              </div>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ flex: 1 }}
                disabled={eligiblePool.length < 4}
                onClick={() => onStartMiniGame('blitz_choice', eligiblePool, scopeTitle)}
              >
                Выбор
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ flex: 1 }}
                disabled={eligiblePool.length < 1}
                onClick={() => onStartMiniGame('blitz_draw', eligiblePool, scopeTitle)}
              >
                Рисование
              </button>
            </div>
          </div>
        </div>
      </div>
      </div>
    </>
  );
}

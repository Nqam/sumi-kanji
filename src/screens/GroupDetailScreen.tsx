import { useDeferredValue, useMemo, useState, type CSSProperties } from 'react';
import { ArrowLeft, CheckCircle2, Play, Search } from 'lucide-react';
import type { KanjiEntry, KanjiProgress, KanjiStatus } from '../types/kanji';
import { computeGroupProgress, type KanjiGroup } from '../lib/groups';
import { accuracyToHue, accuracyToSoften, computeKanjiAccuracy } from '../lib/kanjiAccuracy';

interface GroupDetailScreenProps {
  group: KanjiGroup;
  allKanji: KanjiEntry[];
  progress: Record<string, KanjiProgress>;
  onBack: () => void;
  onStartLesson: (groupKanji: KanjiEntry[]) => void;
  onSelectKanji: (kanji: KanjiEntry) => void;
  onQuickToggleKnown: (kanjiChar: string, nextStatus: KanjiStatus) => void;
}

type StatusFilter = 'all' | KanjiStatus;

export function GroupDetailScreen({
  group,
  allKanji,
  progress,
  onBack,
  onStartLesson,
  onSelectKanji,
  onQuickToggleKnown,
}: GroupDetailScreenProps) {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [quickKnownMode, setQuickKnownMode] = useState(false);

  const groupItems = useMemo(() => allKanji.filter(group.filter), [allKanji, group]);
  const stat = useMemo(() => computeGroupProgress(groupItems, progress), [groupItems, progress]);

  const filteredItems = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const qPlain = q.replace(/[.-]/g, '');
    return groupItems.filter((item) => {
      const st: KanjiStatus = progress[item.k]?.status ?? 'new';
      if (filter !== 'all' && st !== filter) return false;
      if (!q) return true;
      return (
        item.k.includes(q) ||
        item.ru.some((r) => r.toLowerCase().includes(q)) ||
        item.en.some((e) => e.toLowerCase().includes(q)) ||
        item.on.some((o) => o.includes(q) || o.replace(/[.-]/g, '').includes(qPlain)) ||
        item.kun.some((k) => k.includes(q) || k.replace(/[.-]/g, '').includes(qPlain))
      );
    });
  }, [groupItems, progress, filter, deferredQuery]);

  const handleTileClick = (item: KanjiEntry) => {
    if (quickKnownMode) {
      const cur = progress[item.k]?.status ?? 'new';
      onQuickToggleKnown(item.k, cur === 'known' ? 'new' : 'known');
    } else {
      onSelectKanji(item);
    }
  };

  return (
    <>
      <div className="row-between">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
          <ArrowLeft size={18} />
          <span>Назад</span>
        </button>
        <span className="pill">
          {stat.completed} / {stat.total} ({stat.percent}%)
        </span>
      </div>

      <div className="tablet-two-col tablet-equal-height">
        <div className="card">
          <div className="row-between" style={{ marginBottom: 10 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 19 }}>{group.title}</h2>
              <div className="small muted">{group.subtitle}</div>
            </div>
            <span className="jp pill" style={{ fontSize: 14 }}>
              {group.badge}
            </span>
          </div>

          <div className="progress-track" style={{ marginBottom: 12 }}>
            <div
              className={`progress-fill ${stat.percent === 100 ? 'success' : ''}`}
              style={{ width: `${stat.percent}%` }}
            />
          </div>

          <button
            type="button"
            className="btn btn-primary btn-full"
            onClick={() => onStartLesson(groupItems)}
          >
            <Play size={16} fill="currentColor" />
            <span>Начать урок</span>
          </button>
        </div>

        {/* Quick mark "Already know" toggle */}
        <div
          className="card row-between"
          style={{
            padding: '12px 14px',
            borderColor: quickKnownMode ? 'var(--known)' : 'var(--border)',
            background: quickKnownMode ? 'var(--known-soft)' : 'var(--surface)',
          }}
        >
          <div className="row" style={{ gap: 10 }}>
            <CheckCircle2 size={18} color={quickKnownMode ? 'var(--known)' : 'var(--ink-secondary)'} />
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>Быстрая отметка «Уже знаю»</div>
              <div className="small muted">Нажимайте на иероглифы ниже, чтобы отметить</div>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={quickKnownMode}
            className={`toggle-switch ${quickKnownMode ? 'on' : ''}`}
            onClick={() => setQuickKnownMode((v) => !v)}
          >
            <span className="toggle-knob" />
          </button>
        </div>
      </div>

      {/* Search & Status Filters */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ position: 'relative' }}>
          <Search
            size={16}
            color="var(--ink-tertiary)"
            style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }}
          />
          <input
            type="search"
            className="input"
            style={{ paddingLeft: 36 }}
            placeholder="Поиск по кандзи, значению или чтению..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="filter-row">
          {(
            [
              ['all', `Все (${stat.total})`],
              ['new', `Новые (${stat.newCount})`],
              ['learning', `Учу (${stat.learning})`],
              ['mastered', `Изучены (${stat.mastered})`],
              ['known', `Знаю (${stat.known})`],
            ] as Array<[StatusFilter, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`filter-chip ${filter === key ? 'active' : ''}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Kanji Grid */}
      {filteredItems.length === 0 ? (
        <div className="card muted" style={{ textAlign: 'center', padding: 28 }}>
          Нет иероглифов по выбранному фильтру
        </div>
      ) : (
        <>
          <div className="kanji-grid-legend">
            <div className="row" style={{ gap: 6 }}>
              <span className="kanji-grid-legend-swatch" aria-hidden="true" />
              <span>Не изучен</span>
            </div>
            <div className="kanji-grid-legend-gradient">
              <span>0%</span>
              <span className="kanji-grid-legend-bar" aria-hidden="true" />
              <span>100%</span>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <span className="kanji-grid-legend-swatch mastered" aria-hidden="true" />
              <span>Выучен / Знаю</span>
            </div>
          </div>

          <div className="kanji-grid">
            {filteredItems.map((item) => {
              const prog = progress[item.k];
              const st = prog?.status ?? 'new';
              const acc = computeKanjiAccuracy(prog);
              // Gradient applies only to in-progress ('learning') kanji; mastered/known get pale-white highlight
              const showGradient = st === 'learning' && acc.studied && acc.percent !== null;
              const hue = showGradient && acc.percent !== null ? accuracyToHue(acc.percent) : undefined;
              const soften =
                showGradient && acc.percent !== null ? accuracyToSoften(acc.percent) : undefined;
              const titleText =
                acc.attempts > 0
                  ? `${item.ru.join(', ')} · Точность: ${acc.percent}% (${acc.correct}/${acc.attempts})`
                  : acc.studied
                    ? `${item.ru.join(', ')} · Выучен`
                    : item.ru.join(', ');

              return (
                <button
                  key={item.k}
                  type="button"
                  className={`kanji-tile status-${st} ${hue !== undefined ? 'has-accuracy' : ''}`}
                  style={
                    hue !== undefined
                      ? ({ '--heat-hue': hue, '--heat-soften': soften } as CSSProperties)
                      : undefined
                  }
                  onClick={() => handleTileClick(item)}
                  title={titleText}
                >
                  {st !== 'new' && <span className="kanji-tile-dot" />}
                  <span>{item.k}</span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}

import { useMemo, useState, type CSSProperties } from 'react';
import { Award, CheckCircle2, ChevronDown, Flame, Grid3X3, PenTool, Target } from 'lucide-react';
import type { GlobalStats, KanjiEntry, KanjiProgress, SortMode } from '../types/kanji';
import { computeGroupProgress, getGroupsForMode } from '../lib/groups';
import { accuracyToHue, computeKanjiAccuracy } from '../lib/kanjiAccuracy';
import { getDisplayStreak, getLocalDateKey } from '../lib/progressUpdater';

interface StatsScreenProps {
  allKanji: KanjiEntry[];
  progress: Record<string, KanjiProgress>;
  stats: GlobalStats;
  sortMode: SortMode;
  onSelectKanji?: (kanji: KanjiEntry) => void;
}

export function StatsScreen({
  allKanji,
  progress,
  stats,
  sortMode,
  onSelectKanji,
}: StatsScreenProps) {
  const [heatmapOpen, setHeatmapOpen] = useState(false);
  const [selectedChar, setSelectedChar] = useState<string | null>(null);

  const overall = computeGroupProgress(allKanji, progress);
  const groups = getGroupsForMode(sortMode);

  const { levelSections, studiedCount } = useMemo(() => {
    const sections = groups.map((g) => {
      const items = allKanji.filter(g.filter);
      let levelStudied = 0;
      let accSum = 0;
      for (const k of items) {
        const info = computeKanjiAccuracy(progress[k.k]);
        if (info.studied && info.percent !== null) {
          levelStudied += 1;
          accSum += info.percent;
        }
      }
      return {
        id: g.id,
        title: g.title,
        items,
        studiedCount: levelStudied,
        avgPercent: levelStudied > 0 ? Math.round(accSum / levelStudied) : null,
      };
    });

    if (sortMode === 'jlpt') {
      const outside = allKanji.filter((k) => k.j === null);
      if (outside.length > 0) {
        let levelStudied = 0;
        let accSum = 0;
        for (const k of outside) {
          const info = computeKanjiAccuracy(progress[k.k]);
          if (info.studied && info.percent !== null) {
            levelStudied += 1;
            accSum += info.percent;
          }
        }
        sections.push({
          id: 'jlpt-other',
          title: 'Вне JLPT',
          items: outside,
          studiedCount: levelStudied,
          avgPercent: levelStudied > 0 ? Math.round(accSum / levelStudied) : null,
        });
      }
    }

    const totalStudied = sections.reduce((sum, s) => sum + s.studiedCount, 0);
    return { levelSections: sections, studiedCount: totalStudied };
  }, [allKanji, groups, progress, sortMode]);

  const selectedKanji = useMemo(
    () => (selectedChar ? allKanji.find((k) => k.k === selectedChar) ?? null : null),
    [allKanji, selectedChar],
  );
  const selectedAccuracy = selectedKanji ? computeKanjiAccuracy(progress[selectedKanji.k]) : null;

  const displayStreak = getDisplayStreak(stats);
  const totalAcc =
    stats.totalTasks > 0 ? Math.round((stats.totalCorrect / stats.totalTasks) * 100) : 0;
  const drawAcc =
    stats.drawAttempts > 0 ? Math.round((stats.drawSuccess / stats.drawAttempts) * 100) : 0;
  const quizAcc =
    stats.quizAttempts > 0 ? Math.round((stats.quizSuccess / stats.quizAttempts) * 100) : 0;

  // Last 14 days activity
  const days: Array<{ key: string; label: string; tasks: number }> = [];
  for (let offset = 13; offset >= 0; offset--) {
    const d = new Date();
    d.setDate(d.getDate() - offset);
    const key = getLocalDateKey(d.getTime());
    const entry = stats.daily[key];
    days.push({
      key,
      label: String(d.getDate()),
      tasks: entry?.tasks || 0,
    });
  }
  const maxDayTasks = Math.max(1, ...days.map((d) => d.tasks));

  return (
    <div className="tablet-two-col">
      {/* Overall Breakdown */}
      <div className="card">
        <div className="row-between" style={{ marginBottom: 10 }}>
          <div>
            <div className="small muted">Освоено иероглифов</div>
            <div style={{ fontSize: 24, fontWeight: 700 }}>
              {overall.completed} <span className="muted" style={{ fontSize: 14 }}>/ {overall.total}</span>
            </div>
          </div>
          <span className="pill success" style={{ fontSize: 14 }}>
            {overall.percent}%
          </span>
        </div>

        <div className="progress-track" style={{ height: 9, marginBottom: 12 }}>
          <div className="progress-fill success" style={{ width: `${overall.percent}%` }} />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, textAlign: 'center' }}>
          <div className="card" style={{ padding: 8, background: 'var(--success-soft)', border: 'none' }}>
            <div style={{ fontWeight: 700, color: 'var(--success)' }}>{overall.mastered}</div>
            <div style={{ fontSize: 11 }} className="muted">Изучено</div>
          </div>
          <div className="card" style={{ padding: 8, background: 'var(--known-soft)', border: 'none' }}>
            <div style={{ fontWeight: 700, color: 'var(--known)' }}>{overall.known}</div>
            <div style={{ fontSize: 11 }} className="muted">Знаю</div>
          </div>
          <div className="card" style={{ padding: 8, background: 'var(--learning-soft)', border: 'none' }}>
            <div style={{ fontWeight: 700, color: 'var(--learning)' }}>{overall.learning}</div>
            <div style={{ fontSize: 11 }} className="muted">Учу</div>
          </div>
          <div className="card" style={{ padding: 8, background: 'var(--surface-muted)', border: 'none' }}>
            <div style={{ fontWeight: 700 }}>{overall.newCount}</div>
            <div style={{ fontSize: 11 }} className="muted">Новых</div>
          </div>
        </div>
      </div>

      {/* Accuracy & Streaks */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div className="card">
          <div className="row small muted" style={{ marginBottom: 6 }}>
            <Target size={15} color="var(--accent)" />
            <span>Общая точность</span>
          </div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{totalAcc}%</div>
          <div className="small muted">
            {stats.totalCorrect} из {stats.totalTasks} заданий
          </div>
        </div>

        <div className="card">
          <div className="row small muted" style={{ marginBottom: 6 }}>
            <Flame size={15} color="var(--warn)" />
            <span>Серия дней</span>
          </div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{displayStreak}</div>
          <div className="small muted">Рекорд: {stats.bestStreak} дн.</div>
        </div>

        <div className="card">
          <div className="row small muted" style={{ marginBottom: 6 }}>
            <PenTool size={15} color="var(--learning)" />
            <span>Рисование</span>
          </div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{drawAcc}%</div>
          <div className="small muted">
            {stats.drawSuccess} / {stats.drawAttempts} успешно
          </div>
        </div>

        <div className="card">
          <div className="row small muted" style={{ marginBottom: 6 }}>
            <CheckCircle2 size={15} color="var(--success)" />
            <span>Выбор значения</span>
          </div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{quizAcc}%</div>
          <div className="small muted">
            {stats.quizSuccess} / {stats.quizAttempts} верно
          </div>
        </div>
      </div>

      {/* 14-day Activity Chart */}
      <div className="card">
        <div className="row-between" style={{ marginBottom: 10 }}>
          <div className="row small muted">
            <Award size={15} color="var(--accent)" />
            <span>Активность за 14 дней</span>
          </div>
          <span className="small muted">Уроков: {stats.totalLessons}</span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(14, 1fr)',
            gap: 4,
            alignItems: 'end',
            height: 76,
          }}
        >
          {days.map((d) => {
            const h = d.tasks > 0 ? Math.max(10, Math.round((d.tasks / maxDayTasks) * 54)) : 4;
            return (
              <div
                key={d.key}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 4,
                }}
                title={`${d.key}: ${d.tasks} заданий`}
              >
                <div
                  style={{
                    width: '100%',
                    height: h,
                    borderRadius: 4,
                    background: d.tasks > 0 ? 'var(--accent)' : 'var(--surface-muted)',
                    transition: 'height 0.2s ease',
                  }}
                />
                <span style={{ fontSize: 10 }} className="muted">
                  {d.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Per-Group Progress */}
      <div className="card tablet-span-full" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontWeight: 700, fontSize: 15 }}>
          Прогресс по {sortMode === 'grade' ? 'классам' : 'уровням JLPT'}
        </div>
        <div className="groups-grid">
          {groups.map((g) => {
            const s = computeGroupProgress(allKanji.filter(g.filter), progress);
            return (
              <div key={g.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div className="row-between small">
                  <span style={{ fontWeight: 600 }}>{g.title}</span>
                  <span className="muted">
                    {s.completed}/{s.total} ({s.percent}%)
                  </span>
                </div>
                <div className="progress-track">
                  <div
                    className={`progress-fill ${s.percent === 100 ? 'success' : ''}`}
                    style={{ width: `${s.percent}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Collapsible Per-Kanji Accuracy Heatmap */}
      <div className={`card settings-accordion tablet-span-full ${heatmapOpen ? 'open' : ''}`}>
        <button
          type="button"
          className="settings-accordion-trigger"
          aria-expanded={heatmapOpen}
          onClick={() => setHeatmapOpen((v) => !v)}
        >
          <div className="row" style={{ gap: 10, minWidth: 0 }}>
            <div
              className="settings-accordion-icon"
              style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Grid3X3 size={18} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 15 }}>Точность по каждому иероглифу</div>
              <div className="small muted settings-accordion-summary">
                Сетка всех иероглифов по {sortMode === 'grade' ? 'классам' : 'уровням JLPT'}
              </div>
            </div>
          </div>
          <div className="row" style={{ gap: 8, flexShrink: 0 }}>
            <span className="pill">
              {studiedCount}/{allKanji.length}
            </span>
            <ChevronDown size={18} className="settings-accordion-chevron" />
          </div>
        </button>

        {heatmapOpen && (
          <div className="settings-accordion-body">
            <div className="kanji-heatmap-legend">
              <div className="row" style={{ gap: 6 }}>
                <span className="kanji-heatmap-swatch" aria-hidden="true" />
                <span>Не изучался</span>
              </div>
              <div className="kanji-heatmap-gradient-wrap">
                <span>0%</span>
                <span className="kanji-heatmap-gradient-bar" aria-hidden="true" />
                <span>100%</span>
              </div>
            </div>

            {selectedKanji && selectedAccuracy && (
              <div className="kanji-heatmap-inspector">
                <div className="row" style={{ gap: 10, minWidth: 0 }}>
                  <span
                    className="jp"
                    style={{ fontSize: 28, fontWeight: 600, lineHeight: 1, flexShrink: 0 }}
                  >
                    {selectedKanji.k}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>
                      {selectedKanji.ru[0] || selectedKanji.en[0] || '—'}
                      {selectedAccuracy.studied && selectedAccuracy.percent !== null
                        ? ` · ${selectedAccuracy.percent}%`
                        : ' · не изучался'}
                    </div>
                    <div className="small muted">
                      {selectedAccuracy.attempts > 0
                        ? `Верно ${selectedAccuracy.correct}/${selectedAccuracy.attempts} · Рисование ${selectedAccuracy.drawSuccess}/${selectedAccuracy.drawAttempts} · Тесты ${selectedAccuracy.quizSuccess}/${selectedAccuracy.quizAttempts}`
                        : selectedAccuracy.studied
                          ? 'Отмечен как изученный / знакомый'
                          : 'Пока нет попыток'}
                    </div>
                  </div>
                </div>
                {onSelectKanji && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ flexShrink: 0 }}
                    onClick={() => onSelectKanji(selectedKanji)}
                  >
                    Карточка
                  </button>
                )}
              </div>
            )}

            {levelSections.map((section) => (
              <div key={section.id} className="kanji-heatmap-level">
                <div className="row-between small">
                  <span style={{ fontWeight: 700 }}>{section.title}</span>
                  <span className="muted">
                    {section.studiedCount}/{section.items.length}
                    {section.avgPercent !== null ? ` · ср. ${section.avgPercent}%` : ''}
                  </span>
                </div>
                <div className="kanji-heatmap-grid">
                  {section.items.map((k) => {
                    const info = computeKanjiAccuracy(progress[k.k]);
                    const isSelected = selectedChar === k.k;
                    const hue = info.percent !== null ? accuracyToHue(info.percent) : undefined;
                    const titleText =
                      info.studied && info.percent !== null
                        ? `${k.k} — ${info.percent}% (${info.correct}/${info.attempts})`
                        : `${k.k} — не изучался`;

                    return (
                      <button
                        key={k.k}
                        type="button"
                        className={`kanji-heatmap-tile ${info.studied ? 'studied' : 'unstudied'} ${isSelected ? 'selected' : ''}`}
                        style={hue !== undefined ? ({ '--heat-hue': hue } as CSSProperties) : undefined}
                        title={titleText}
                        aria-label={titleText}
                        onClick={() =>
                          setSelectedChar((prev) => (prev === k.k ? null : k.k))
                        }
                      >
                        {k.k}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

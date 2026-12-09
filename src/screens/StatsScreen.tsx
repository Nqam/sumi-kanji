import { useState } from 'react';
import { Award, CheckCircle2, Flame, PenTool, Target } from 'lucide-react';
import type { GlobalStats, KanjiEntry, KanjiProgress, SortMode } from '../types/kanji';
import { computeGroupProgress, getGroupsForMode } from '../lib/groups';
import { getDisplayStreak, getLocalDateKey } from '../lib/progressUpdater';

interface StatsScreenProps {
  allKanji: KanjiEntry[];
  progress: Record<string, KanjiProgress>;
  stats: GlobalStats;
  sortMode: SortMode;
}

export function StatsScreen({ allKanji, progress, stats, sortMode }: StatsScreenProps) {
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const overall = computeGroupProgress(allKanji, progress);
  const groups = getGroupsForMode(sortMode);

  const displayStreak = getDisplayStreak(stats);
  const totalAcc =
    stats.totalTasks > 0 ? Math.round((stats.totalCorrect / stats.totalTasks) * 100) : 0;
  const drawAcc =
    stats.drawAttempts > 0 ? Math.round((stats.drawSuccess / stats.drawAttempts) * 100) : 0;
  const quizAcc =
    stats.quizAttempts > 0 ? Math.round((stats.quizSuccess / stats.quizAttempts) * 100) : 0;

  // Fallback per-day counts from KanjiProgress.lastReviewed for backups created before v1.1.0
  const reviewedByDay = new Map<string, number>();
  for (const prog of Object.values(progress)) {
    if (prog.lastReviewed > 0) {
      const k = getLocalDateKey(prog.lastReviewed);
      reviewedByDay.set(k, (reviewedByDay.get(k) ?? 0) + 1);
    }
  }

  // Last 14 days activity
  const days: Array<{
    key: string;
    label: string;
    tasks: number;
    studied: number;
    mastered: number;
  }> = [];
  for (let offset = 13; offset >= 0; offset--) {
    const d = new Date();
    d.setDate(d.getDate() - offset);
    const key = getLocalDateKey(d.getTime());
    const entry = stats.daily[key];
    const tasks = entry?.tasks || 0;
    const studied =
      entry?.studiedKanji?.length ??
      reviewedByDay.get(key) ??
      (tasks > 0 ? Math.max(1, Math.min(tasks, entry?.lessons ? entry.lessons * 5 : 1)) : 0);
    const mastered = entry?.masteredKanji?.length ?? 0;
    days.push({
      key,
      label: String(d.getDate()),
      tasks,
      studied,
      mastered,
    });
  }
  const maxDayStudied = Math.max(1, ...days.map((d) => Math.max(d.studied, d.mastered)));
  const activeDay =
    (selectedDayKey ? days.find((d) => d.key === selectedDayKey) : null) ??
    days[days.length - 1];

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
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="row-between">
          <div className="row small muted">
            <Award size={15} color="var(--accent)" />
            <span>Активность за 14 дней</span>
          </div>
          <span className="small muted">Уроков: {stats.totalLessons}</span>
        </div>

        <div className="row small muted" style={{ gap: 12, fontSize: 11.5 }}>
          <span className="row" style={{ gap: 5 }}>
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: 3,
                background: 'var(--accent)',
                display: 'inline-block',
              }}
            />
            <span>Учил кандзи</span>
          </span>
          <span className="row" style={{ gap: 5 }}>
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: 3,
                background: 'var(--success)',
                display: 'inline-block',
              }}
            />
            <span>Довёл до «Изучено»</span>
          </span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(14, 1fr)',
            gap: 4,
            alignItems: 'end',
            height: 98,
          }}
        >
          {days.map((d) => {
            const studiedVal = Math.max(d.studied, d.mastered);
            const hStudied =
              studiedVal > 0 ? Math.max(10, Math.round((studiedVal / maxDayStudied) * 56)) : 4;
            const hMastered =
              d.mastered > 0
                ? Math.max(6, Math.min(hStudied, Math.round((d.mastered / maxDayStudied) * 56)))
                : 0;
            const isSelected = activeDay?.key === d.key;

            return (
              <button
                key={d.key}
                type="button"
                onClick={() => setSelectedDayKey(d.key)}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 3,
                  padding: 0,
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                }}
                title={`${d.key}: учил ${d.studied} кандзи, изучено ${d.mastered}, заданий ${d.tasks}`}
              >
                <span
                  style={{
                    fontSize: 9.5,
                    fontWeight: 700,
                    lineHeight: 1.05,
                    color: d.mastered > 0 ? 'var(--success)' : studiedVal > 0 ? 'var(--ink)' : 'transparent',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {d.mastered > 0 ? `${d.studied}/${d.mastered}` : studiedVal > 0 ? String(d.studied) : '0'}
                </span>
                <div
                  style={{
                    width: '100%',
                    height: hStudied,
                    borderRadius: 4,
                    background: studiedVal > 0 ? 'var(--accent)' : 'var(--surface-muted)',
                    position: 'relative',
                    overflow: 'hidden',
                    outline: isSelected ? '2px solid var(--ink)' : 'none',
                    outlineOffset: 1,
                    transition: 'height 0.2s ease',
                  }}
                >
                  {hMastered > 0 && (
                    <div
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        bottom: 0,
                        height: hMastered,
                        background: 'var(--success)',
                      }}
                    />
                  )}
                </div>
                <span
                  style={{ fontSize: 10, fontWeight: isSelected ? 700 : 400 }}
                  className={isSelected ? undefined : 'muted'}
                >
                  {d.label}
                </span>
              </button>
            );
          })}
        </div>

        {activeDay && (
          <div
            className="small"
            style={{
              background: 'var(--surface-muted)',
              borderRadius: 10,
              padding: '7px 10px',
              display: 'flex',
              justifyContent: 'space-between',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <span style={{ fontWeight: 600 }}>{activeDay.key}</span>
            <span className="muted">
              Учил: <strong style={{ color: 'var(--ink)' }}>{activeDay.studied}</strong> · Изучено:{' '}
              <strong style={{ color: 'var(--success)' }}>{activeDay.mastered}</strong> · Заданий:{' '}
              {activeDay.tasks}
            </span>
          </div>
        )}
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
    </div>
  );
}

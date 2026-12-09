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

  // Last 14 days activity
  const days: Array<{
    key: string;
    label: string;
    shortDate: string;
    tasks: number;
    correct: number;
    wrong: number;
    studiedCount: number;
    masteredCount: number;
  }> = [];
  for (let offset = 13; offset >= 0; offset--) {
    const d = new Date();
    d.setDate(d.getDate() - offset);
    const key = getLocalDateKey(d.getTime());
    const entry = stats.daily[key];
    const tasks = Math.max(0, entry?.tasks || 0);
    const correct = Math.min(tasks, Math.max(0, entry?.correct || 0));
    const wrong = Math.max(0, tasks - correct);
    days.push({
      key,
      label: String(d.getDate()),
      shortDate: d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }),
      tasks,
      correct,
      wrong,
      studiedCount: entry?.studiedKanji?.length ?? 0,
      masteredCount: entry?.masteredKanji?.length ?? 0,
    });
  }
  const maxDayTasks = Math.max(1, ...days.map((d) => d.tasks));
  const selectedDay = selectedDayKey
    ? days.find((d) => d.key === selectedDayKey && d.tasks > 0) ?? null
    : null;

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
        <div className="row-between" style={{ marginBottom: 6 }}>
          <div className="row small muted">
            <Award size={15} color="var(--accent)" />
            <span>Активность за 14 дней</span>
          </div>
          <span className="small muted">Уроков: {stats.totalLessons}</span>
        </div>

        <div
          className="row muted"
          style={{
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            fontSize: 11,
            marginBottom: 8,
          }}
        >
          <span className="row" style={{ gap: 10 }}>
            <span className="row" style={{ gap: 4 }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 2,
                  background: 'var(--success)',
                  display: 'inline-block',
                }}
              />
              <span>Верно</span>
            </span>
            <span className="row" style={{ gap: 4 }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 2,
                  background: 'var(--accent)',
                  display: 'inline-block',
                }}
              />
              <span>Ошибки</span>
            </span>
          </span>
          <span>Сверху — заданий</span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(14, 1fr)',
            gap: 4,
            alignItems: 'end',
            height: 92,
          }}
        >
          {days.map((d) => {
            const h = d.tasks > 0 ? Math.max(10, Math.round((d.tasks / maxDayTasks) * 54)) : 4;
            const correctPct = d.tasks > 0 ? Math.round((d.correct / d.tasks) * 100) : 0;
            const isSelected = selectedDay?.key === d.key;
            return (
              <div
                key={d.key}
                role={d.tasks > 0 ? 'button' : undefined}
                tabIndex={d.tasks > 0 ? 0 : undefined}
                onClick={() =>
                  d.tasks > 0 && setSelectedDayKey((cur) => (cur === d.key ? null : d.key))
                }
                onKeyDown={(e) => {
                  if (d.tasks > 0 && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    setSelectedDayKey((cur) => (cur === d.key ? null : d.key));
                  }
                }}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 4,
                  cursor: d.tasks > 0 ? 'pointer' : 'default',
                }}
                title={`${d.key}: ${d.tasks} заданий (${d.correct} верно, ${d.wrong} ошибок)`}
              >
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 600,
                    lineHeight: 1.05,
                    color: d.tasks > 0 ? 'var(--ink)' : 'transparent',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {d.tasks}
                </span>
                <div
                  style={{
                    width: '100%',
                    height: h,
                    borderRadius: 4,
                    overflow: 'hidden',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'flex-end',
                    background: d.tasks > 0 ? 'var(--accent)' : 'var(--surface-muted)',
                    outline: isSelected ? '2px solid var(--ink)' : 'none',
                    outlineOffset: 1,
                    transition: 'height 0.2s ease',
                  }}
                >
                  {d.tasks > 0 && d.correct > 0 && (
                    <div
                      style={{
                        width: '100%',
                        height: `${correctPct}%`,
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
              </div>
            );
          })}
        </div>

        {selectedDay && (
          <div
            style={{
              marginTop: 8,
              padding: '6px 10px',
              borderRadius: 8,
              background: 'var(--surface-muted)',
              fontSize: 12,
            }}
            className="muted"
          >
            <strong style={{ color: 'var(--ink)' }}>{selectedDay.shortDate}:</strong>{' '}
            {selectedDay.tasks} заданий ·{' '}
            <span style={{ color: 'var(--success)', fontWeight: 600 }}>
              {selectedDay.correct} верно
            </span>{' '}
            ·{' '}
            <span style={{ color: 'var(--accent)', fontWeight: 600 }}>
              {selectedDay.wrong} ошибок
            </span>
            {selectedDay.studiedCount > 0 ? ` · ${selectedDay.studiedCount} кандзи` : ''}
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

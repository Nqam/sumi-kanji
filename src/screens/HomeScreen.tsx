import { ChevronRight, HardDrive, Play, Sparkles } from 'lucide-react';
import type { KanjiEntry, KanjiProgress, SortMode } from '../types/kanji';
import { computeGroupProgress, getGroupsForMode, type KanjiGroup } from '../lib/groups';
import type { SyncStatusState } from '../lib/syncManager';

interface HomeScreenProps {
  allKanji: KanjiEntry[];
  progress: Record<string, KanjiProgress>;
  sortMode: SortMode;
  sync: SyncStatusState;
  onChangeSortMode: (mode: SortMode) => void;
  onOpenGroup: (group: KanjiGroup) => void;
  onStartQuickLesson: (group: KanjiGroup) => void;
  onGrantLocalFile: () => void;
}

export function HomeScreen({
  allKanji,
  progress,
  sortMode,
  sync,
  onChangeSortMode,
  onOpenGroup,
  onStartQuickLesson,
  onGrantLocalFile,
}: HomeScreenProps) {
  const groups = getGroupsForMode(sortMode);
  const overall = computeGroupProgress(allKanji, progress);

  // Recommend first incomplete group
  const recommendedGroup =
    groups.find((g) => {
      const items = allKanji.filter(g.filter);
      return computeGroupProgress(items, progress).completed < items.length;
    }) || groups[0];

  return (
    <>
      {sync.localFileStatus === 'prompt' && (
        <button
          type="button"
          className="card row-between"
          style={{
            borderColor: 'var(--warn)',
            background: 'var(--warn-soft)',
            textAlign: 'left',
          }}
          onClick={onGrantLocalFile}
        >
          <div className="row" style={{ gap: 10 }}>
            <HardDrive size={18} color="var(--warn)" />
            <div>
              <div style={{ fontWeight: 600, fontSize: 13 }}>
                Подключить локальный файл бэкапа
              </div>
              <div className="small muted">
                Нажмите, чтобы синхронизировать {sync.localFileName || 'файл'}
              </div>
            </div>
          </div>
          <ChevronRight size={18} color="var(--warn)" />
        </button>
      )}

      {/* Overall progress summary + Quick continue CTA */}
      <div className="tablet-two-col tablet-equal-height">
        <div className="card">
          <div className="row-between" style={{ marginBottom: 8 }}>
            <div>
              <div className="small muted">Общий прогресс (Дзёё)</div>
              <div style={{ fontSize: 22, fontWeight: 700 }}>
                {overall.completed}{' '}
                <span className="muted" style={{ fontSize: 14, fontWeight: 500 }}>
                  / {overall.total}
                </span>
              </div>
            </div>
            <span className="pill success">{overall.percent}%</span>
          </div>

          <div className="progress-track" style={{ marginBottom: 10 }}>
            <div className="progress-fill success" style={{ width: `${overall.percent}%` }} />
          </div>

          <div className="row-between small muted">
            <span>Изучено: {overall.mastered}</span>
            <span>Знаю: {overall.known}</span>
            <span>В процессе: {overall.learning}</span>
          </div>
        </div>

        {recommendedGroup && (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 10 }}>
            <div>
              <div className="small muted">Рекомендуемый урок</div>
              <div style={{ fontSize: 17, fontWeight: 700 }}>{recommendedGroup.title}</div>
              <div className="small muted">{recommendedGroup.subtitle}</div>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-full"
              style={{ padding: '13px 16px', justifyContent: 'space-between' }}
              onClick={() => onStartQuickLesson(recommendedGroup)}
            >
              <span className="row" style={{ gap: 10 }}>
                <Sparkles size={18} />
                <span>Начать урок</span>
              </span>
              <Play size={17} fill="currentColor" />
            </button>
          </div>
        )}
      </div>

      {/* Mode switcher: School Grades vs JLPT */}
      <div className="segmented" role="tablist" aria-label="Способ сортировки иероглифов">
        <button
          type="button"
          role="tab"
          aria-selected={sortMode === 'grade'}
          className={`segmented-btn ${sortMode === 'grade' ? 'active' : ''}`}
          onClick={() => onChangeSortMode('grade')}
        >
          Классы школы
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={sortMode === 'jlpt'}
          className={`segmented-btn ${sortMode === 'jlpt' ? 'active' : ''}`}
          onClick={() => onChangeSortMode('jlpt')}
        >
          Уровни JLPT
        </button>
      </div>

      <div className="small muted" style={{ padding: '0 4px', marginTop: -6 }}>
        {sortMode === 'grade'
          ? 'Официальный стандарт MEXT (с 2020 г.): 1 026 Кёику + 1 110 Дзёё'
          : 'Актуальная база OpenJLPT (2026) / Jisho.org — все 2 136 Дзёё кандзи распределены по N5–N1'}
      </div>

      {/* Groups list */}
      <div className="groups-grid">
        {groups.map((group) => {
          const items = allKanji.filter(group.filter);
          const stat = computeGroupProgress(items, progress);
          return (
            <button
              key={group.id}
              type="button"
              className="card card-interactive"
              style={{ textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 10 }}
              onClick={() => onOpenGroup(group)}
            >
              <div className="row-between">
                <div className="row" style={{ gap: 12 }}>
                  <div
                    className="jp"
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 12,
                      background: 'var(--surface-muted)',
                      display: 'grid',
                      placeItems: 'center',
                      fontWeight: 700,
                      fontSize: 15,
                      color: stat.percent === 100 ? 'var(--success)' : 'var(--accent)',
                    }}
                  >
                    {group.badge}
                  </div>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 15.5 }}>{group.title}</div>
                    <div className="small muted">{group.subtitle}</div>
                  </div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <span className="small muted" style={{ fontWeight: 600 }}>
                    {stat.completed}/{stat.total}
                  </span>
                  <ChevronRight size={18} color="var(--ink-tertiary)" />
                </div>
              </div>

              <div className="progress-track">
                <div
                  className={`progress-fill ${stat.percent === 100 ? 'success' : ''}`}
                  style={{ width: `${stat.percent}%` }}
                />
              </div>
            </button>
          );
        })}
      </div>
    </>
  );
}

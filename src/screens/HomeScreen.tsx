import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { CheckCircle2, ChevronRight, FolderUp, HardDrive, Play, Sparkles, X } from 'lucide-react';
import type { KanjiEntry, KanjiProgress, SortMode } from '../types/kanji';
import { computeGroupProgress, getGroupsForMode, type KanjiGroup } from '../lib/groups';
import { supportsFileSystemAccess } from '../lib/localFileSync';
import type { SyncStatusState } from '../lib/syncManager';

interface HomeScreenProps {
  allKanji: KanjiEntry[];
  progress: Record<string, KanjiProgress>;
  sortMode: SortMode;
  sync: SyncStatusState;
  backupPromptDismissed: boolean;
  onDismissBackupPrompt: () => void;
  onChangeSortMode: (mode: SortMode) => void;
  onOpenGroup: (group: KanjiGroup) => void;
  onStartQuickLesson: (group: KanjiGroup) => void;
  onGrantLocalFile: () => Promise<string | null>;
  onOpenLocalFile: () => Promise<string | null>;
  onImportBackupFile: (file: File) => Promise<string>;
}

export function HomeScreen({
  allKanji,
  progress,
  sortMode,
  sync,
  backupPromptDismissed,
  onDismissBackupPrompt,
  onChangeSortMode,
  onOpenGroup,
  onStartQuickLesson,
  onGrantLocalFile,
  onOpenLocalFile,
  onImportBackupFile,
}: HomeScreenProps) {
  const [busy, setBusy] = useState(false);
  const [loadedMsg, setLoadedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dismissTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (dismissTimerRef.current !== null) {
        window.clearTimeout(dismissTimerRef.current);
      }
    };
  }, []);

  const scheduleAutoDismiss = () => {
    if (dismissTimerRef.current !== null) {
      window.clearTimeout(dismissTimerRef.current);
    }
    dismissTimerRef.current = window.setTimeout(() => {
      setLoadedMsg(null);
      onDismissBackupPrompt();
    }, 3500);
  };

  const isPromptReconnect = sync.localFileStatus === 'prompt';
  const alreadyAutoSynced = sync.localFileStatus === 'granted' && sync.localLastSynced !== null;
  const showWidget = Boolean(loadedMsg) || (!backupPromptDismissed && !alreadyAutoSynced);

  const handlePrimaryLoad = async () => {
    setErrorMsg(null);
    if (isPromptReconnect) {
      setBusy(true);
      try {
        const name = await onGrantLocalFile();
        if (name) {
          setLoadedMsg(`Подключён файл: ${name}`);
          scheduleAutoDismiss();
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Не удалось подключить файл');
      } finally {
        setBusy(false);
      }
      return;
    }

    if (supportsFileSystemAccess()) {
      setBusy(true);
      try {
        const name = await onOpenLocalFile();
        if (name) {
          setLoadedMsg(`Прогресс загружен: ${name}`);
          scheduleAutoDismiss();
        }
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          setErrorMsg(err instanceof Error ? err.message : 'Не удалось открыть файл');
        }
      } finally {
        setBusy(false);
      }
      return;
    }

    fileInputRef.current?.click();
  };

  const handlePickOtherFile = async () => {
    setErrorMsg(null);
    if (supportsFileSystemAccess()) {
      setBusy(true);
      try {
        const name = await onOpenLocalFile();
        if (name) {
          setLoadedMsg(`Прогресс загружен: ${name}`);
          scheduleAutoDismiss();
        }
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          setErrorMsg(err instanceof Error ? err.message : 'Не удалось открыть файл');
        }
      } finally {
        setBusy(false);
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const name = await onImportBackupFile(file);
      setLoadedMsg(`Прогресс загружен: ${name}`);
      scheduleAutoDismiss();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Неверный формат файла бэкапа');
    } finally {
      setBusy(false);
    }
  };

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
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={handleFileSelected}
      />

      {showWidget &&
        (loadedMsg ? (
          <div className="card backup-prompt-card backup-prompt-success">
            <div className="backup-prompt-head">
              <div className="row" style={{ gap: 10 }}>
                <div className="backup-prompt-icon">
                  <CheckCircle2 size={18} />
                </div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{loadedMsg}</div>
              </div>
              <button
                type="button"
                className="backup-prompt-close"
                aria-label="Скрыть"
                onClick={() => {
                  setLoadedMsg(null);
                  onDismissBackupPrompt();
                }}
              >
                <X size={16} />
              </button>
            </div>
          </div>
        ) : (
          <div className={`card backup-prompt-card ${isPromptReconnect ? 'is-reconnect' : ''}`}>
            <div className="backup-prompt-head">
              <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
                <div className="backup-prompt-icon">
                  {isPromptReconnect ? <HardDrive size={18} /> : <FolderUp size={18} />}
                </div>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13.5, lineHeight: 1.3 }}>
                    {isPromptReconnect ? 'Подключить файл бэкапа' : 'Загрузить файл прогресса'}
                  </div>
                  <div className="small muted" style={{ marginTop: 2 }}>
                    {isPromptReconnect
                      ? `Синхронизировать ${sync.localFileName || 'файл'} для восстановления прогресса`
                      : 'Выберите резервную копию (.json), чтобы сразу восстановить прогресс и настройки'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="backup-prompt-close"
                aria-label="Скрыть"
                onClick={onDismissBackupPrompt}
              >
                <X size={16} />
              </button>
            </div>

            <div className="backup-prompt-actions">
              <button
                type="button"
                className="btn btn-sm backup-prompt-btn"
                disabled={busy}
                onClick={handlePrimaryLoad}
              >
                <FolderUp size={15} />
                <span>
                  {busy
                    ? 'Загрузка…'
                    : isPromptReconnect
                      ? 'Подключить'
                      : 'Выбрать файл'}
                </span>
              </button>
              {isPromptReconnect && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busy}
                  onClick={handlePickOtherFile}
                >
                  Другой файл
                </button>
              )}
            </div>

            {errorMsg && (
              <div className="small" style={{ color: 'var(--danger)' }}>
                {errorMsg}
              </div>
            )}
          </div>
        ))}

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

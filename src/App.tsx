import { useCallback, useEffect, useRef, useState } from 'react';
import { BarChart3, BookOpen, CheckCircle2, RefreshCw, Settings, Shuffle, X } from 'lucide-react';
import {
  createEmptyBackup,
  type BackupPayload,
  type KanjiEntry,
  type KanjiStatus,
  type MiniGameType,
  type SortMode,
  type UserSettings,
} from './types/kanji';
import { loadAllKanji } from './lib/dataLoader';
import type { KanjiGroup } from './lib/groups';
import {
  buildLessonSession,
  buildReviewSession,
  type StudySession,
} from './lib/sessionBuilder';
import {
  recordBlitzBest,
  recordLessonCompleted,
  recordTaskOutcome,
  setKanjiStatus,
} from './lib/progressUpdater';
import { getCachedDriveToken, isDrivePreviouslyConnected } from './lib/googleDriveSync';
import { androidSetSystemBarTheme, isAndroidApp } from './lib/androidBridge';
import {
  checkForAppUpdate,
  dismissUpdateVersion,
  getDismissedUpdateVersion,
  type AppUpdateInfo,
} from './lib/appUpdater';
import { UpdateModal } from './components/UpdateModal';
import { MiniGameSetupModal } from './components/MiniGameSetupModal';
import {
  applySyncPatch,
  flushPendingDriveSync,
  getDriveHeaderStatus,
  initializeSync,
  loadSavedLocalLastSynced,
  mergeBackups,
  persistProgressChange,
  restoreImportedBackup,
  saveLocalLastSynced,
  type SyncStatusState,
} from './lib/syncManager';
import {
  chooseNewLocalFile,
  exportBackupDownload,
  importBackupFromFile,
  openExistingLocalFile,
  readLocalFile,
  requestHandlePermission,
  supportsFileSystemAccess,
} from './lib/localFileSync';
import { loadSyncSnapshot } from './lib/storage';
import { HomeScreen } from './screens/HomeScreen';
import { GroupDetailScreen } from './screens/GroupDetailScreen';
import { StudySessionScreen } from './screens/StudySessionScreen';
import { MiniGameScreen } from './screens/MiniGameScreen';
import { ReviewSetupScreen } from './screens/ReviewSetupScreen';
import { StatsScreen } from './screens/StatsScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { KanjiDetailModal } from './components/KanjiDetailModal';
import { PhoneLandscapeLock } from './components/PhoneLandscapeLock';

type TabId = 'learn' | 'review' | 'stats' | 'settings';

export function App() {
  const [allKanji, setAllKanji] = useState<KanjiEntry[]>([]);
  const [dataError, setDataError] = useState<string | null>(null);
  const [payload, setPayload] = useState<BackupPayload>(() => loadSyncSnapshot());
  const payloadRef = useRef<BackupPayload>(payload);
  payloadRef.current = payload;

  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );

  const [sync, setSync] = useState<SyncStatusState>(() => {
    const initial = loadSyncSnapshot();
    const hasFile = Boolean(initial.settings.localFileName);
    const online = typeof navigator === 'undefined' ? true : navigator.onLine;
    const driveConfigured = Boolean(
      initial.settings.googleClientId && isDrivePreviouslyConnected()
    );
    const hasCachedToken = Boolean(getCachedDriveToken());
    return {
      localFileStatus: 'none',
      localFileName: initial.settings.localFileName,
      localLastSynced: hasFile ? loadSavedLocalLastSynced() : null,
      driveConnected: hasCachedToken && online,
      driveOffline: driveConfigured && !online,
      driveFileName: initial.settings.driveFileName,
      driveLastSynced: null,
      drivePending: false,
      lastError: null,
    };
  });

  const [tab, setTab] = useState<TabId>('learn');
  const [activeGroup, setActiveGroup] = useState<KanjiGroup | null>(null);
  const [selectedKanji, setSelectedKanji] = useState<KanjiEntry | null>(null);
  const [settingsResetKey, setSettingsResetKey] = useState(0);
  const [activeSession, setActiveSession] = useState<StudySession | null>(null);
  const [pendingMiniGame, setPendingMiniGame] = useState<{
    type: MiniGameType;
    pool: KanjiEntry[];
    title: string;
  } | null>(null);
  const [activeMiniGame, setActiveMiniGame] = useState<{
    type: MiniGameType;
    pool: KanjiEntry[];
    title: string;
    questionCount?: number;
  } | null>(null);
  const [backupPromptDismissed, setBackupPromptDismissed] = useState(() => {
    try {
      return sessionStorage.getItem('sumi-backup-prompt-dismissed') === '1';
    } catch {
      return false;
    }
  });
  const dismissBackupPrompt = useCallback(() => {
    setBackupPromptDismissed(true);
    try {
      sessionStorage.setItem('sumi-backup-prompt-dismissed', '1');
    } catch {
      // ignore
    }
  }, []);
  const [backupToast, setBackupToast] = useState<string | null>(null);
  const backupToastTimerRef = useRef<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [updateInstalling, setUpdateInstalling] = useState(false);

  useEffect(() => {
    return () => {
      if (backupToastTimerRef.current !== null) {
        window.clearTimeout(backupToastTimerRef.current);
      }
    };
  }, []);

  const handleAppBackRef = useRef<() => void>(() => {});
  handleAppBackRef.current = () => {
    if (updateInfo) {
      if (!updateInstalling) setUpdateInfo(null);
      return;
    }
    if (selectedKanji) {
      setSelectedKanji(null);
      return;
    }
    if (pendingMiniGame) {
      setPendingMiniGame(null);
      return;
    }
    if (activeMiniGame) {
      setActiveMiniGame(null);
      void persistProgressChange(payloadRef.current, true, updateSyncPatch);
      return;
    }
    if (activeSession) {
      setActiveSession(null);
      void persistProgressChange(payloadRef.current, true, updateSyncPatch);
      return;
    }
    if (tab === 'learn' && activeGroup) {
      setActiveGroup(null);
      return;
    }
    if (tab !== 'learn') {
      setTab('learn');
    }
  };

  const handleNavClick = useCallback((targetTab: TabId) => {
    setSelectedKanji(null);
    setPendingMiniGame(null);
    if (targetTab === 'learn') {
      setTab('learn');
      setActiveGroup(null);
    } else if (targetTab === 'settings') {
      setTab('settings');
      setSettingsResetKey((k) => k + 1);
    } else {
      setTab(targetTab);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Intercept Android/browser edge-swipe back gestures for in-app navigation without exiting
  useEffect(() => {
    const win = window as Window & { __sumiHandleBack?: () => void };
    win.__sumiHandleBack = () => handleAppBackRef.current();
    try {
      window.history.pushState({ sumiBackGuard: true }, '', window.location.href);
    } catch {
      // ignore
    }
    const onPopState = () => {
      try {
        window.history.pushState({ sumiBackGuard: true }, '', window.location.href);
      } catch {
        // ignore
      }
      handleAppBackRef.current();
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      delete win.__sumiHandleBack;
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  const showBackupToast = useCallback((msg: string) => {
    setBackupToast(msg);
    if (backupToastTimerRef.current !== null) {
      window.clearTimeout(backupToastTimerRef.current);
    }
    backupToastTimerRef.current = window.setTimeout(() => {
      setBackupToast(null);
      backupToastTimerRef.current = null;
    }, 3500);
  }, []);

  // Theme, Kanji Font, and Font Scale application
  useEffect(() => {
    const applyAppearance = () => {
      const mode = payload.settings.theme;
      const dark =
        mode === 'dark' ||
        (mode === 'auto' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
      document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
      document.documentElement.setAttribute('data-kanji-font', payload.settings.kanjiFont);
      document.documentElement.setAttribute('data-font-scale', payload.settings.fontScale);
      const themeMeta = document.getElementById('theme-color-meta');
      if (themeMeta) {
        themeMeta.setAttribute('content', dark ? '#131316' : '#FAF8F5');
      }
      const schemeMeta = document.getElementById('color-scheme-meta');
      if (schemeMeta) {
        schemeMeta.setAttribute('content', dark ? 'dark' : 'light');
      }
      androidSetSystemBarTheme(dark);
    };
    applyAppearance();
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    mq?.addEventListener?.('change', applyAppearance);
    return () => mq?.removeEventListener?.('change', applyAppearance);
  }, [payload.settings.theme, payload.settings.kanjiFont, payload.settings.fontScale]);

  // Initial data & sync load
  useEffect(() => {
    loadAllKanji()
      .then(setAllKanji)
      .catch((err) =>
        setDataError(err instanceof Error ? err.message : 'Ошибка загрузки данных')
      );

    initializeSync().then(({ payload: loaded, sync: syncState }) => {
      const merged = mergeBackups(loaded, payloadRef.current);
      payloadRef.current = merged;
      setPayload(merged);
      setSync((prev) => {
        if (prev.driveConnected && !prev.driveOffline && !syncState.driveConnected) {
          return {
            ...syncState,
            driveConnected: prev.driveConnected,
            driveOffline: false,
            driveLastSynced: prev.driveLastSynced,
            driveFileName: prev.driveFileName || syncState.driveFileName,
            drivePending: prev.drivePending,
          };
        }
        return syncState;
      });
    });

    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      checkForAppUpdate()
        .then((info) => {
          if (info.hasUpdate && getDismissedUpdateVersion() !== info.latestVersion) {
            setUpdateInfo(info);
          }
        })
        .catch(() => {
          // ignore silent startup check failures (offline / rate limit)
        });
    }
  }, []);

  const updateSyncPatch = useCallback((patch: Partial<SyncStatusState>) => {
    if (patch.driveConnected === true && patch.driveOffline !== true) {
      setIsOnline(true);
    }
    setSync((prev) => applySyncPatch(prev, patch));
  }, []);

  // Auto-flush Drive when back online or when app moves to background, and track offline state
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      updateSyncPatch({ driveOffline: false });
      void flushPendingDriveSync(payloadRef.current, updateSyncPatch);
    };
    const onOffline = () => {
      setIsOnline(false);
      updateSyncPatch({ driveOffline: true });
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void flushPendingDriveSync(payloadRef.current, updateSyncPatch);
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [updateSyncPatch]);

  const commitPayload = useCallback(
    (next: BackupPayload, immediate = false, options?: { skipDrive?: boolean }) => {
      payloadRef.current = next;
      setPayload(next);
      return persistProgressChange(next, immediate, updateSyncPatch, options);
    },
    [updateSyncPatch]
  );

  const handleUpdateSettings = useCallback(
    (patch: Partial<UserSettings>) => {
      const prev = payloadRef.current;
      const next: BackupPayload = {
        ...prev,
        updatedAt: Date.now(),
        settings: { ...prev.settings, ...patch },
      };
      payloadRef.current = next;
      setPayload(next);
      void persistProgressChange(next, false, updateSyncPatch);
    },
    [updateSyncPatch]
  );

  const handleSetKanjiStatus = useCallback(
    (kanjiChar: string, status: KanjiStatus) => {
      const next = setKanjiStatus(payloadRef.current, kanjiChar, status);
      payloadRef.current = next;
      setPayload(next);
      void persistProgressChange(next, false, updateSyncPatch);
    },
    [updateSyncPatch]
  );

  const handleRecordTask = useCallback(
    (
      kanjiChar: string,
      kind: 'draw' | 'quiz',
      passed: boolean,
      drawScore = 0,
      usedHint = false,
      countsForMastery = true
    ) => {
      const next = recordTaskOutcome(
        payloadRef.current,
        kanjiChar,
        kind,
        passed,
        drawScore,
        usedHint,
        countsForMastery
      );
      payloadRef.current = next;
      setPayload(next);
      void persistProgressChange(next, false, updateSyncPatch);
    },
    [updateSyncPatch]
  );

  const handleCompleteSession = useCallback(
    async (countAsLesson: boolean) => {
      const next = countAsLesson
        ? recordLessonCompleted(payloadRef.current)
        : { ...payloadRef.current, updatedAt: Date.now() };
      payloadRef.current = next;
      setPayload(next);
      await persistProgressChange(next, true, updateSyncPatch);
    },
    [updateSyncPatch]
  );

  const handleRecordBlitzBest = useCallback(
    (score: number) => {
      const next = recordBlitzBest(payloadRef.current, score);
      if (next === payloadRef.current) return;
      payloadRef.current = next;
      setPayload(next);
      void persistProgressChange(next, true, updateSyncPatch);
    },
    [updateSyncPatch]
  );

  const handleGrantLocalFile = async (): Promise<string | null> => {
    const granted = await requestHandlePermission();
    if (!granted) return null;
    const res = await readLocalFile();
    const fileName = res?.fileName || sync.localFileName || 'файл';
    if (res?.payload) {
      const merged = restoreImportedBackup(res.payload, payloadRef.current, fileName);
      await commitPayload(merged, true);
    }
    const now = Date.now();
    saveLocalLastSynced(now);
    updateSyncPatch({
      localFileStatus: 'granted',
      localFileName: fileName,
      localLastSynced: now,
      lastError: null,
    });
    dismissBackupPrompt();
    showBackupToast(`Подключён файл: ${fileName}`);
    return fileName;
  };

  const handleOpenLocalFile = async (): Promise<string | null> => {
    const res = await openExistingLocalFile();
    if (res.payload) {
      const merged = restoreImportedBackup(res.payload, payloadRef.current, res.fileName);
      await commitPayload(merged, true);
    } else {
      handleUpdateSettings({ localFileName: res.fileName });
    }
    const now = Date.now();
    saveLocalLastSynced(now);
    updateSyncPatch({
      localFileStatus: 'granted',
      localFileName: res.fileName,
      localLastSynced: now,
      lastError: null,
    });
    dismissBackupPrompt();
    showBackupToast(`Прогресс загружен: ${res.fileName}`);
    return res.fileName;
  };

  const handleImportBackupFile = async (file: File): Promise<string> => {
    const imported = await importBackupFromFile(file);
    const merged = restoreImportedBackup(imported, payloadRef.current, file.name);
    await commitPayload(merged, true);
    const now = Date.now();
    saveLocalLastSynced(now);
    updateSyncPatch({
      localFileName: file.name,
      localLastSynced: now,
      lastError: null,
    });
    dismissBackupPrompt();
    showBackupToast(`Прогресс загружен: ${file.name}`);
    return file.name;
  };

  const handleCreateNewLocalFile = async (): Promise<string> => {
    if (supportsFileSystemAccess()) {
      const fileName = await chooseNewLocalFile(payloadRef.current);
      const now = Date.now();
      saveLocalLastSynced(now);
      handleUpdateSettings({ localFileName: fileName });
      updateSyncPatch({
        localFileStatus: 'granted',
        localFileName: fileName,
        localLastSynced: now,
        lastError: null,
      });
      dismissBackupPrompt();
      showBackupToast(`Файл бэкапа создан: ${fileName}`);
      return fileName;
    }

    const fileName = 'sumi-kanji-backup.json';
    exportBackupDownload(payloadRef.current, fileName);
    const now = Date.now();
    saveLocalLastSynced(now);
    updateSyncPatch({
      localFileName: fileName,
      localLastSynced: now,
      lastError: null,
    });
    dismissBackupPrompt();
    showBackupToast(`Скачан новый файл: ${fileName}`);
    return fileName;
  };

  const startLessonForGroup = (group: KanjiGroup) => {
    const groupItems = allKanji.filter(group.filter);
    if (groupItems.length === 0) return;
    const session = buildLessonSession(
      group.title,
      groupItems,
      allKanji,
      payloadRef.current.progress,
      payloadRef.current.settings.lessonSize,
      payloadRef.current.settings
    );
    setActiveGroup(group);
    setActiveSession(session);
  };

  const startPracticeSingleKanji = (kanji: KanjiEntry) => {
    setSelectedKanji(null);
    setActiveSession({
      mode: 'review',
      title: `Тренировка: ${kanji.k}`,
      kanjiList: [kanji],
      steps: [{ id: `single-${Date.now()}`, type: 'draw_recall', kanji }],
    });
  };

  const handleRefreshApp = async () => {
    if (refreshing) return;
    setRefreshing(true);
    await Promise.race([
      flushPendingDriveSync(payloadRef.current, updateSyncPatch).catch(() => {}),
      new Promise((resolve) => window.setTimeout(resolve, 1200)),
    ]);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 2500);
    try {
      const resp = await fetch(`${import.meta.env.BASE_URL}index.html?t=${Date.now()}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (resp.ok) {
        if ('caches' in window) {
          const cacheKeys = await caches.keys();
          await Promise.all(
            cacheKeys.map(async (key) => {
              const cache = await caches.open(key);
              const reqs = await cache.keys();
              await Promise.all(
                reqs
                  .filter((req) => !new URL(req.url).pathname.includes('/data/'))
                  .map((req) => cache.delete(req))
              );
            })
          );
        }
        if ('serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.race([
            Promise.all(regs.map((r) => r.update().catch(() => {}))),
            new Promise((resolve) => window.setTimeout(resolve, 1000)),
          ]);
        }
      }
    } catch {
      // Offline or timeout: keep existing cache and fall through to reload
    } finally {
      window.clearTimeout(timeoutId);
    }
    window.location.reload();
  };

  if (activeSession) {
    return (
      <>
        <PhoneLandscapeLock />
        <StudySessionScreen
          session={activeSession}
          allKanji={allKanji}
          settings={payload.settings}
          sync={sync}
          onRecordResult={handleRecordTask}
          onMarkKnown={(k) => handleSetKanjiStatus(k, 'known')}
          onCompleteSession={handleCompleteSession}
          onChangeStudyFontScale={(scale) => handleUpdateSettings({ studyFontScale: scale })}
          onClose={(hadProgress) => {
            setActiveSession(null);
            if (hadProgress) {
              void persistProgressChange(payloadRef.current, true, updateSyncPatch);
              showBackupToast('Прогресс по пройденным иероглифам сохранён');
            }
          }}
          onNextLesson={activeGroup ? () => startLessonForGroup(activeGroup) : undefined}
        />
      </>
    );
  }

  if (activeMiniGame) {
    return (
      <>
        <PhoneLandscapeLock />
        <MiniGameScreen
          gameType={activeMiniGame.type}
          pool={activeMiniGame.pool}
          allKanji={allKanji}
          title={activeMiniGame.title}
          questionCount={activeMiniGame.questionCount}
          blitzBestScore={payload.stats.blitzBestScore ?? 0}
          settings={payload.settings}
          onRecordResult={handleRecordTask}
          onRecordBlitzBest={handleRecordBlitzBest}
          onSessionFlush={() => {
            void persistProgressChange(payloadRef.current, true, updateSyncPatch);
          }}
          onClose={() => {
            setActiveMiniGame(null);
            void persistProgressChange(payloadRef.current, true, updateSyncPatch);
          }}
        />
      </>
    );
  }

  return (
    <div className="app-shell">
      <PhoneLandscapeLock />
      <header className="app-header">
        <div className="brand">
          <div className="brand-seal">墨</div>
          <div>
            <div className="brand-title">Sumi</div>
          </div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          {(sync.localFileStatus === 'granted' || sync.localLastSynced !== null) && (
            <button
              type="button"
              className="pill success"
              style={{ fontSize: 11, cursor: 'pointer', border: 'none' }}
              onClick={() => setTab('settings')}
              title={sync.localFileName ? `Файл: ${sync.localFileName}` : 'Открыть настройки файла'}
            >
              Файл ✓
            </button>
          )}
          {(() => {
            const driveStatus = getDriveHeaderStatus(
              sync,
              isOnline,
              Boolean(payload.settings.googleClientId),
              isDrivePreviouslyConnected()
            );
            if (driveStatus === 'connected') {
              return (
                <button
                  type="button"
                  className="pill learning"
                  style={{ fontSize: 11, cursor: 'pointer', border: 'none' }}
                  onClick={() => setTab('settings')}
                  title="Google Диск синхронизирован"
                >
                  Диск ✓
                </button>
              );
            }
            if (driveStatus === 'unavailable') {
              return (
                <button
                  type="button"
                  className="pill"
                  style={{ fontSize: 11, cursor: 'pointer', border: 'none' }}
                  onClick={() => setTab('settings')}
                  title="Google Диск недоступен — прогресс сохраняется локально"
                >
                  Диск недоступен
                </button>
              );
            }
            return null;
          })()}
          {!isAndroidApp() && (
            <button
              type="button"
              className="header-icon-btn"
              onClick={() => void handleRefreshApp()}
              disabled={refreshing}
              aria-label="Обновить приложение"
              title="Обновить приложение"
            >
              <RefreshCw size={16} className={refreshing ? 'spin' : undefined} />
            </button>
          )}
        </div>
      </header>

      <main className="app-main">
        {backupToast && (
          <div className="card backup-prompt-card backup-prompt-success">
            <div className="backup-prompt-head">
              <div className="row" style={{ gap: 10 }}>
                <div className="backup-prompt-icon">
                  <CheckCircle2 size={18} />
                </div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{backupToast}</div>
              </div>
              <button
                type="button"
                className="backup-prompt-close"
                aria-label="Скрыть уведомление"
                onClick={() => setBackupToast(null)}
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}
        {dataError ? (
          <div className="card" style={{ borderColor: 'var(--danger)' }}>
            <strong>Ошибка загрузки базы:</strong> {dataError}
          </div>
        ) : allKanji.length === 0 ? (
          <div className="card muted" style={{ textAlign: 'center', padding: 36 }}>
            Загрузка иероглифов...
          </div>
        ) : (
          <>
            {tab === 'learn' && !activeGroup && (
              <HomeScreen
                allKanji={allKanji}
                progress={payload.progress}
                sortMode={payload.settings.sortMode}
                sync={sync}
                backupPromptDismissed={backupPromptDismissed}
                onDismissBackupPrompt={dismissBackupPrompt}
                onChangeSortMode={(mode: SortMode) => handleUpdateSettings({ sortMode: mode })}
                onOpenGroup={setActiveGroup}
                onStartQuickLesson={startLessonForGroup}
                onGrantLocalFile={handleGrantLocalFile}
                onOpenLocalFile={handleOpenLocalFile}
                onCreateNewLocalFile={handleCreateNewLocalFile}
                onImportBackupFile={handleImportBackupFile}
              />
            )}

            {tab === 'learn' && activeGroup && (
              <GroupDetailScreen
                group={activeGroup}
                allKanji={allKanji}
                progress={payload.progress}
                onBack={() => setActiveGroup(null)}
                onStartLesson={() => startLessonForGroup(activeGroup)}
                onSelectKanji={setSelectedKanji}
                onQuickToggleKnown={handleSetKanjiStatus}
              />
            )}

            {tab === 'review' && (
              <ReviewSetupScreen
                allKanji={allKanji}
                progress={payload.progress}
                settings={payload.settings}
                blitzBestScore={payload.stats.blitzBestScore ?? 0}
                onUpdateSettings={handleUpdateSettings}
                onStartReview={(pool, title) => {
                  const session = buildReviewSession(
                    pool,
                    allKanji,
                    payloadRef.current.progress,
                    payloadRef.current.settings,
                    title
                  );
                  setActiveSession(session);
                }}
                onStartMiniGame={(type, pool, title) => {
                  setPendingMiniGame({ type, pool, title });
                }}
              />
            )}

            {tab === 'stats' && (
              <StatsScreen
                allKanji={allKanji}
                progress={payload.progress}
                stats={payload.stats}
                sortMode={payload.settings.sortMode}
              />
            )}

            {tab === 'settings' && (
              <SettingsScreen
                payload={payload}
                sync={sync}
                resetKey={settingsResetKey}
                onReplacePayload={async (next, opts) => {
                  dismissBackupPrompt();
                  await commitPayload(next, true, opts);
                }}
                onUpdateSettings={handleUpdateSettings}
                onUpdateSync={updateSyncPatch}
                onResetAll={async () => {
                  const now = Date.now();
                  const empty = createEmptyBackup(now);
                  empty.resetAt = now;
                  empty.settings = { ...payloadRef.current.settings, localFileName: '' };
                  saveLocalLastSynced(null);
                  setBackupPromptDismissed(false);
                  try {
                    sessionStorage.removeItem('sumi-backup-prompt-dismissed');
                  } catch {
                    // ignore
                  }
                  updateSyncPatch({ localFileName: '', localLastSynced: null });
                  await commitPayload(empty, true);
                }}
              />
            )}
          </>
        )}
      </main>

      <nav className="bottom-nav" aria-label="Навигация">
        <div className="sidebar-brand">
          <div className="brand-seal">墨</div>
          <div className="brand-title">Sumi</div>
        </div>
        <button
          type="button"
          className={`nav-btn ${tab === 'learn' ? 'active' : ''}`}
          onClick={() => handleNavClick('learn')}
        >
          <span className="nav-icon-wrap">
            <BookOpen size={20} />
          </span>
          <span>Учить</span>
        </button>
        <button
          type="button"
          className={`nav-btn ${tab === 'review' ? 'active' : ''}`}
          onClick={() => handleNavClick('review')}
        >
          <span className="nav-icon-wrap">
            <Shuffle size={20} />
          </span>
          <span>Повтор</span>
        </button>
        <button
          type="button"
          className={`nav-btn ${tab === 'stats' ? 'active' : ''}`}
          onClick={() => handleNavClick('stats')}
        >
          <span className="nav-icon-wrap">
            <BarChart3 size={20} />
          </span>
          <span>Статистика</span>
        </button>
        <button
          type="button"
          className={`nav-btn ${tab === 'settings' ? 'active' : ''}`}
          onClick={() => handleNavClick('settings')}
        >
          <span className="nav-icon-wrap">
            <Settings size={20} />
          </span>
          <span>Настройки</span>
        </button>
      </nav>

      {pendingMiniGame && (
        <MiniGameSetupModal
          gameType={pendingMiniGame.type}
          poolSize={pendingMiniGame.pool.length}
          scopeTitle={pendingMiniGame.title}
          onClose={() => setPendingMiniGame(null)}
          onStart={(questionCount) => {
            const picked = pendingMiniGame;
            setPendingMiniGame(null);
            setActiveMiniGame({ ...picked, questionCount });
          }}
        />
      )}

      {selectedKanji && (
        <KanjiDetailModal
          kanji={selectedKanji}
          progress={payload.progress[selectedKanji.k]}
          strokeAnimSpeed={payload.settings.strokeAnimSpeed}
          onClose={() => setSelectedKanji(null)}
          onSetStatus={handleSetKanjiStatus}
          onPracticeDraw={startPracticeSingleKanji}
        />
      )}

      {updateInfo && (
        <UpdateModal
          info={updateInfo}
          onClose={() => setUpdateInfo(null)}
          onDismissVersion={dismissUpdateVersion}
          onInstallingChange={setUpdateInstalling}
        />
      )}
    </div>
  );
}

export default App;

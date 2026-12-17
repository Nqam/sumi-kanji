import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ChevronDown,
  Cloud,
  Download,
  ExternalLink,
  FolderPlus,
  HardDrive,
  HelpCircle,
  Layers,
  Palette,
  RefreshCw,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { BackupPayload, UserSettings } from '../types/kanji';
import {
  androidDownloadAndInstallApk,
  androidOpenExternalUrl,
  getCurrentAppVersion,
  isAndroidApp,
  onAndroidUpdateProgress,
  type AndroidUpdateProgress,
} from '../lib/androidBridge';
import {
  checkForAppUpdate,
  formatApkSize,
  type AppUpdateInfo,
} from '../lib/appUpdater';
import {
  chooseNewLocalFile,
  clearSavedLocalFile,
  exportBackupDownload,
  importBackupFromFile,
  openExistingLocalFile,
  supportsFileSystemAccess,
} from '../lib/localFileSync';
import {
  createDriveFolder,
  disconnectDrive,
  findDriveFileByName,
  listDriveBackupFiles,
  listDriveFolders,
  readDriveBackup,
  requestDriveToken,
  writeDriveBackup,
  type DriveFileRef,
  type DriveFolder,
} from '../lib/googleDriveSync';
import {
  clearPendingDriveFlag,
  mergeBackups,
  restoreImportedBackup,
  saveLocalLastSynced,
  type SyncStatusState,
} from '../lib/syncManager';

interface SettingsScreenProps {
  payload: BackupPayload;
  sync: SyncStatusState;
  resetKey?: number;
  onReplacePayload: (next: BackupPayload, opts?: { skipDrive?: boolean }) => Promise<void>;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onUpdateSync: (patch: Partial<SyncStatusState>) => void;
  onResetAll: () => Promise<void>;
}

function formatTime(ts: number | null): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

interface ToggleRowProps {
  title: string;
  subtitle: string;
  checked: boolean;
  onToggle: () => void;
}

function ToggleRow({ title, subtitle, checked, onToggle }: ToggleRowProps) {
  return (
    <div className="row-between">
      <div style={{ paddingRight: 10 }}>
        <div style={{ fontWeight: 600, fontSize: 14 }}>{title}</div>
        <div className="small muted">{subtitle}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        className={`toggle-switch ${checked ? 'on' : ''}`}
        onClick={onToggle}
      >
        <span className="toggle-knob" />
      </button>
    </div>
  );
}

interface SettingsAccordionSectionProps {
  icon: ReactNode;
  iconBg?: string;
  iconColor?: string;
  title: string;
  summary: string;
  badge?: ReactNode;
  open: boolean;
  onToggle: () => void;
  spanFull?: boolean;
  children: ReactNode;
}

function SettingsAccordionSection({
  icon,
  iconBg = 'var(--surface-muted)',
  iconColor = 'var(--accent)',
  title,
  summary,
  badge,
  open,
  onToggle,
  spanFull = false,
  children,
}: SettingsAccordionSectionProps) {
  return (
    <div
      className={`card settings-accordion ${open ? 'open' : ''} ${spanFull ? 'tablet-span-full' : ''}`}
    >
      <button
        type="button"
        className="settings-accordion-trigger"
        aria-expanded={open}
        onClick={onToggle}
      >
        <div className="row" style={{ gap: 10, minWidth: 0, flex: 1 }}>
          <div
            className="settings-accordion-icon"
            style={{ background: iconBg, color: iconColor }}
          >
            {icon}
          </div>
          <div style={{ minWidth: 0, textAlign: 'left' }}>
            <div style={{ fontWeight: 700, fontSize: 15, lineHeight: 1.25 }}>{title}</div>
            <div className="small muted settings-accordion-summary">{summary}</div>
          </div>
        </div>
        <div className="row" style={{ gap: 8, flexShrink: 0 }}>
          {badge}
          <ChevronDown size={18} className="settings-accordion-chevron" />
        </div>
      </button>
      {open && <div className="settings-accordion-body">{children}</div>}
    </div>
  );
}

export function SettingsScreen({
  payload,
  sync,
  resetKey = 0,
  onReplacePayload,
  onUpdateSettings,
  onUpdateSync,
  onResetAll,
}: SettingsScreenProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Draft text inputs so typing doesn't trigger disk/Drive writes on every keystroke
  const [clientIdDraft, setClientIdDraft] = useState(payload.settings.googleClientId);
  const [driveFileNameDraft, setDriveFileNameDraft] = useState(payload.settings.driveFileName);

  useEffect(() => {
    setClientIdDraft(payload.settings.googleClientId);
  }, [payload.settings.googleClientId]);

  useEffect(() => {
    setDriveFileNameDraft(payload.settings.driveFileName);
  }, [payload.settings.driveFileName]);

  // Google Drive picker state
  const [folders, setFolders] = useState<DriveFolder[]>([]);
  const [driveFiles, setDriveFiles] = useState<DriveFileRef[]>([]);
  const [newFolderName, setNewFolderName] = useState('');
  const [showDriveHelp, setShowDriveHelp] = useState(false);
  const [driveStatusMsg, setDriveStatusMsg] = useState<string | null>(null);
  const [driveErrorMsg, setDriveErrorMsg] = useState<string | null>(null);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (resetKey > 0) {
      setOpenSections({});
    }
  }, [resetKey]);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateResult, setUpdateResult] = useState<AppUpdateInfo | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [updateInstalling, setUpdateInstalling] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<AndroidUpdateProgress | null>(null);

  const androidApp = isAndroidApp();
  const currentVersion = getCurrentAppVersion();

  useEffect(() => {
    return onAndroidUpdateProgress((info) => {
      setUpdateProgress(info);
    });
  }, []);

  const handleCheckUpdates = async () => {
    setUpdateChecking(true);
    setUpdateError(null);
    try {
      const info = await checkForAppUpdate(currentVersion);
      setUpdateResult(info);
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : 'Не удалось проверить обновления');
    } finally {
      setUpdateChecking(false);
    }
  };

  const handleInstallApk = async (info: AppUpdateInfo) => {
    if (!info.apkUrl) {
      androidOpenExternalUrl(info.releaseUrl);
      return;
    }
    if (!androidApp) {
      window.open(info.apkUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    setUpdateError(null);
    setUpdateInstalling(true);
    setUpdateProgress({ progress: 0, status: 'downloading' });
    try {
      await androidDownloadAndInstallApk(
        info.apkUrl,
        info.apkName || `sumi-kanji-v${info.latestVersion}.apk`,
      );
      setUpdateInstalling(false);
    } catch (err) {
      setUpdateInstalling(false);
      setUpdateError(err instanceof Error ? err.message : 'Ошибка загрузки APK');
    }
  };

  const toggleSection = (id: string) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const fsSupported = supportsFileSystemAccess();
  const s = payload.settings;

  const themeLabel = s.theme === 'auto' ? 'Авто' : s.theme === 'light' ? 'Светлая' : 'Тёмная';
  const fontLabel =
    s.kanjiFont === 'sans' ? 'Готический' : s.kanjiFont === 'serif' ? 'Книжный' : 'Рукописный';
  const scaleLabel =
    s.fontScale === 'compact' ? 'Компактный' : s.fontScale === 'normal' ? 'Стандарт' : 'Крупный';
  const speedLabel =
    s.strokeAnimSpeed === 'slow' ? 'Медленно' : s.strokeAnimSpeed === 'normal' ? 'Норма' : 'Быстро';
  const enabledExercisesCount = [
    s.lessonIncludeStepByStep,
    s.lessonIncludeComplete,
    s.lessonIncludeFlash,
    s.lessonIncludeDrawInWord,
    s.lessonIncludeWordGap,
    s.lessonIncludeReading,
    s.lessonIncludeStrokeOrder,
    s.lessonIncludeMatchPairs,
  ].filter(Boolean).length;

  const commitClientId = () => {
    const trimmed = clientIdDraft.trim();
    if (trimmed !== s.googleClientId) {
      onUpdateSettings({ googleClientId: trimmed });
    }
  };

  const commitDriveFileName = () => {
    const trimmed = driveFileNameDraft.trim() || 'sumi-kanji-backup.json';
    setDriveFileNameDraft(trimmed);
    if (trimmed !== s.driveFileName) {
      onUpdateSettings({ driveFileName: trimmed });
    }
  };

  const handleChooseNewLocal = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const name = await chooseNewLocalFile({
        ...payload,
        updatedAt: Date.now(),
        settings: { ...payload.settings },
      });
      const now = Date.now();
      saveLocalLastSynced(now);
      onUpdateSettings({ localFileName: name });
      onUpdateSync({
        localFileStatus: 'granted',
        localFileName: name,
        localLastSynced: now,
      });
      setStatusMsg(`Локальный файл создан и привязан: ${name}`);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setErrorMsg(err instanceof Error ? err.message : 'Ошибка выбора файла');
      }
    }
  };

  const handleOpenExistingLocal = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await openExistingLocalFile();
      if (res.payload) {
        const merged = restoreImportedBackup(res.payload, payload, res.fileName);
        await onReplacePayload(merged);
      } else {
        onUpdateSettings({ localFileName: res.fileName });
      }
      const now = Date.now();
      saveLocalLastSynced(now);
      onUpdateSync({
        localFileStatus: 'granted',
        localFileName: res.fileName,
        localLastSynced: now,
      });
      setStatusMsg(`Загружен локальный файл: ${res.fileName}`);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setErrorMsg(err instanceof Error ? err.message : 'Ошибка открытия файла');
      }
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const imported = await importBackupFromFile(file);
      const merged = restoreImportedBackup(imported, payload, file.name);
      await onReplacePayload(merged);
      const now = Date.now();
      saveLocalLastSynced(now);
      onUpdateSync({
        localFileName: file.name,
        localLastSynced: now,
        lastError: null,
      });
      setStatusMsg(`Прогресс восстановлен из ${file.name}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка импорта');
    } finally {
      e.target.value = '';
    }
  };

  const syncWithDrive = async (connectMode: boolean) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setDriveErrorMsg(null);
    setDriveStatusMsg(null);
    setBusy(true);
    try {
      const effectiveClientId = clientIdDraft.trim();
      const effectiveFileName = driveFileNameDraft.trim() || 'sumi-kanji-backup.json';
      let current: BackupPayload = {
        ...payload,
        settings: {
          ...payload.settings,
          googleClientId: effectiveClientId,
          driveFileName: effectiveFileName,
        },
      };

      const token = await requestDriveToken(effectiveClientId, false);

      if (connectMode) {
        const [folderList, fileList] = await Promise.all([
          listDriveFolders(token),
          listDriveBackupFiles(token, current.settings.driveFolderId),
        ]);
        setFolders(folderList);
        setDriveFiles(fileList);
      }

      let targetFileId = current.settings.driveFileId;
      if (!targetFileId) {
        const existing = await findDriveFileByName(
          token,
          current.settings.driveFolderId,
          current.settings.driveFileName
        );
        if (existing) {
          targetFileId = existing.id;
          current.settings.driveFileId = existing.id;
          current.settings.driveFileName = existing.name;
        }
      }

      if (targetFileId) {
        const remote = await readDriveBackup(token, targetFileId);
        if (remote) {
          current = mergeBackups(current, remote);
        }
      }

      const ref = await writeDriveBackup(
        token,
        {
          fileId: targetFileId || current.settings.driveFileId,
          folderId: current.settings.driveFolderId,
          fileName: current.settings.driveFileName,
        },
        current
      );

      current = {
        ...current,
        settings: {
          ...current.settings,
          googleClientId: effectiveClientId,
          driveFileId: ref.id,
          driveFileName: ref.name,
        },
      };
      await onReplacePayload(current, { skipDrive: true });
      clearPendingDriveFlag();
      onUpdateSync({
        driveConnected: true,
        driveOffline: false,
        driveFileName: ref.name,
        driveLastSynced: Date.now(),
        drivePending: false,
        lastError: null,
      });
      setDriveStatusMsg(
        connectMode
          ? `Подключено и сохранено (${ref.name}). Одинаковый бэкап записан локально и на Диск.`
          : `Синхронизировано (${ref.name}) — локальная копия и Google Диск идентичны.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка Google Диска';
      setDriveErrorMsg(msg);
      setErrorMsg(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleLoadDriveFolders = async () => {
    setBusy(true);
    setDriveErrorMsg(null);
    setDriveStatusMsg(null);
    try {
      const token = await requestDriveToken(clientIdDraft.trim(), false);
      const [folderList, fileList] = await Promise.all([
        listDriveFolders(token),
        listDriveBackupFiles(token, s.driveFolderId),
      ]);
      setFolders(folderList);
      setDriveFiles(fileList);
      onUpdateSync({
        driveConnected: true,
        driveOffline: false,
        lastError: null,
      });
    } catch (err) {
      setDriveErrorMsg(err instanceof Error ? err.message : 'Не удалось загрузить папки');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateDriveFolder = async () => {
    const folderTitle = newFolderName.trim();
    if (!folderTitle) return;
    setBusy(true);
    setDriveErrorMsg(null);
    setDriveStatusMsg(null);
    try {
      const token = await requestDriveToken(clientIdDraft.trim(), false);
      const created = await createDriveFolder(token, folderTitle);
      setFolders((prev) => [
        ...prev.filter((f) => f.id !== created.id),
        created,
      ]);

      const nextPayload: BackupPayload = {
        ...payload,
        updatedAt: Date.now(),
        settings: {
          ...payload.settings,
          googleClientId: clientIdDraft.trim(),
          driveFolderId: created.id,
          driveFolderName: created.name,
          driveFileId: '',
          driveFileName: driveFileNameDraft.trim() || payload.settings.driveFileName,
        },
      };

      const ref = await writeDriveBackup(
        token,
        {
          folderId: created.id,
          fileName: nextPayload.settings.driveFileName,
        },
        nextPayload
      );

      const finalPayload: BackupPayload = {
        ...nextPayload,
        settings: {
          ...nextPayload.settings,
          driveFileId: ref.id,
          driveFileName: ref.name,
        },
      };
      await onReplacePayload(finalPayload, { skipDrive: true });
      clearPendingDriveFlag();
      onUpdateSync({
        driveConnected: true,
        driveOffline: false,
        driveFileName: ref.name,
        driveLastSynced: Date.now(),
        drivePending: false,
        lastError: null,
      });
      setNewFolderName('');
      setDriveStatusMsg(`Создана папка «${created.name}» и сохранён бэкап ${ref.name}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка создания папки';
      setDriveErrorMsg(msg);
      setErrorMsg(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tablet-two-col">
      {statusMsg && (
        <div className="card tablet-span-full" style={{ borderColor: 'var(--success)', background: 'var(--success-soft)' }}>
          <div className="small" style={{ color: 'var(--success)', fontWeight: 600 }}>
            {statusMsg}
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="card tablet-span-full" style={{ borderColor: 'var(--danger)', background: 'var(--danger-soft)' }}>
          <div className="small" style={{ color: 'var(--danger)', fontWeight: 600 }}>
            {errorMsg}
          </div>
        </div>
      )}

      {/* 1. Appearance & Fonts */}
      <SettingsAccordionSection
        icon={<Palette size={18} />}
        iconBg="var(--accent-soft)"
        iconColor="var(--accent)"
        title="Оформление и шрифты"
        summary={`${themeLabel} · ${fontLabel} · ${scaleLabel}`}
        open={Boolean(openSections.appearance)}
        onToggle={() => toggleSection('appearance')}
      >

        <div>
          <div className="small muted" style={{ marginBottom: 6 }}>
            Тема оформления
          </div>
          <div className="segmented">
            {(
              [
                ['auto', 'Авто'],
                ['light', 'Светлая'],
                ['dark', 'Тёмная'],
              ] as const
            ).map(([t, label]) => (
              <button
                key={t}
                type="button"
                className={`segmented-btn ${s.theme === t ? 'active' : ''}`}
                onClick={() => onUpdateSettings({ theme: t })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="row-between" style={{ marginBottom: 6 }}>
            <span className="small muted">Шрифт иероглифов</span>
            <span className="jp" style={{ fontSize: 16, fontWeight: 600 }}>
              墨 · 永 · 桜 · 学
            </span>
          </div>
          <div className="segmented">
            {(
              [
                ['sans', 'Готический'],
                ['serif', 'Книжный'],
                ['brush', 'Рукописный'],
              ] as const
            ).map(([font, label]) => (
              <button
                key={font}
                type="button"
                className={`segmented-btn ${s.kanjiFont === font ? 'active' : ''}`}
                onClick={() => onUpdateSettings({ kanjiFont: font })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="small muted" style={{ marginBottom: 6 }}>
            Размер текста и плиток
          </div>
          <div className="segmented">
            {(
              [
                ['compact', 'Компактный'],
                ['normal', 'Стандарт'],
                ['large', 'Крупный'],
              ] as const
            ).map(([scale, label]) => (
              <button
                key={scale}
                type="button"
                className={`segmented-btn ${s.fontScale === scale ? 'active' : ''}`}
                onClick={() => onUpdateSettings({ fontScale: scale })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="small muted" style={{ marginBottom: 6 }}>
            Шрифт карточек в уроке
          </div>
          <div className="segmented">
            {(
              [
                ['normal', 'Обычный'],
                ['large', 'Крупный'],
                ['xlarge', 'Очень крупный'],
              ] as const
            ).map(([scale, label]) => (
              <button
                key={scale}
                type="button"
                className={`segmented-btn ${s.studyFontScale === scale ? 'active' : ''}`}
                onClick={() => onUpdateSettings({ studyFontScale: scale })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </SettingsAccordionSection>

      {/* 2. Learning & Interaction */}
      <SettingsAccordionSection
        icon={<Sliders size={18} />}
        iconBg="var(--learning-soft)"
        iconColor="var(--learning)"
        title="Обучение и взаимодействие"
        summary={`${s.lessonSize} кандзи в уроке · анимация: ${speedLabel}`}
        open={Boolean(openSections.learning)}
        onToggle={() => toggleSection('learning')}
      >

        <div>
          <div className="small muted" style={{ marginBottom: 6 }}>
            Иероглифов в одном уроке
          </div>
          <div className="segmented">
            {[3, 5, 8, 10].map((sz) => (
              <button
                key={sz}
                type="button"
                className={`segmented-btn ${s.lessonSize === sz ? 'active' : ''}`}
                onClick={() => onUpdateSettings({ lessonSize: sz })}
              >
                {sz}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="small muted" style={{ marginBottom: 6 }}>
            Скорость анимации черт
          </div>
          <div className="segmented">
            {(
              [
                ['slow', 'Медленно'],
                ['normal', 'Норма'],
                ['fast', 'Быстро'],
              ] as const
            ).map(([spd, label]) => (
              <button
                key={spd}
                type="button"
                className={`segmented-btn ${s.strokeAnimSpeed === spd ? 'active' : ''}`}
                onClick={() => onUpdateSettings({ strokeAnimSpeed: spd })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <ToggleRow
          title="Показывать число черт"
          subtitle="Счётчик черт на холсте при рисовании"
          checked={s.showStrokeCountHint}
          onToggle={() => onUpdateSettings({ showStrokeCountHint: !s.showStrokeCountHint })}
        />

        <ToggleRow
          title="Контур в первом круге рисования"
          subtitle="Включать полупрозрачный образец при первой практике"
          checked={s.showGhostInPractice}
          onToggle={() => onUpdateSettings({ showGhostInPractice: !s.showGhostInPractice })}
        />

        <ToggleRow
          title="Чтения (Он/Кун) при рисовании"
          subtitle="Показывать подсказку чтения под значением иероглифа"
          checked={s.showReadingsInDraw}
          onToggle={() => onUpdateSettings({ showReadingsInDraw: !s.showReadingsInDraw })}
        />

        <ToggleRow
          title="Автопереход при верном выборе"
          subtitle="Автоматически переходить к следующему шагу в тестах"
          checked={s.autoAdvanceChoice}
          onToggle={() => onUpdateSettings({ autoAdvanceChoice: !s.autoAdvanceChoice })}
        />

        <ToggleRow
          title="Виброотклик при проверке"
          subtitle="Лёгкая вибрация на поддерживаемых смартфонах"
          checked={s.hapticsEnabled}
          onToggle={() => onUpdateSettings({ hapticsEnabled: !s.hapticsEnabled })}
        />
      </SettingsAccordionSection>

      {/* 2b. Lesson Exercise Types */}
      <SettingsAccordionSection
        icon={<Layers size={18} />}
        iconBg="var(--success-soft)"
        iconColor="var(--success)"
        title="Типы заданий в уроках"
        summary={`Активно упражнений: ${enabledExercisesCount} из 8`}
        badge={<span className="pill">{enabledExercisesCount}/8</span>}
        open={Boolean(openSections.exercises)}
        onToggle={() => toggleSection('exercises')}
      >

        <ToggleRow
          title="Черта за чертой"
          subtitle="Пошаговое рисование каждой черты с подсказкой старта"
          checked={s.lessonIncludeStepByStep}
          onToggle={() =>
            onUpdateSettings({ lessonIncludeStepByStep: !s.lessonIncludeStepByStep })
          }
        />
        <ToggleRow
          title="Дорисуй иероглиф"
          subtitle="Половина черт уже есть — нужно вспомнить остальные"
          checked={s.lessonIncludeComplete}
          onToggle={() =>
            onUpdateSettings({ lessonIncludeComplete: !s.lessonIncludeComplete })
          }
        />
        <ToggleRow
          title="Вспышка памяти"
          subtitle="Знак показывается на 2 секунды, затем рисуется по памяти"
          checked={s.lessonIncludeFlash}
          onToggle={() => onUpdateSettings({ lessonIncludeFlash: !s.lessonIncludeFlash })}
        />
        <ToggleRow
          title="Нарисуй в слове"
          subtitle="Контекстный диктант: вписать пропущенный кандзи в слово"
          checked={s.lessonIncludeDrawInWord}
          onToggle={() =>
            onUpdateSettings({ lessonIncludeDrawInWord: !s.lessonIncludeDrawInWord })
          }
        />
        <ToggleRow
          title="Вставь кандзи в слово"
          subtitle="Выбор недостающего иероглифа в реальном слове"
          checked={s.lessonIncludeWordGap}
          onToggle={() =>
            onUpdateSettings({ lessonIncludeWordGap: !s.lessonIncludeWordGap })
          }
        />
        <ToggleRow
          title="Угадай чтение"
          subtitle="Выбор правильного чтения на хирагане или катакане"
          checked={s.lessonIncludeReading}
          onToggle={() =>
            onUpdateSettings({ lessonIncludeReading: !s.lessonIncludeReading })
          }
        />
        <ToggleRow
          title="Какая черта следующая?"
          subtitle="Интерактивный тест на порядок черт прямо на знаке"
          checked={s.lessonIncludeStrokeOrder}
          onToggle={() =>
            onUpdateSettings({ lessonIncludeStrokeOrder: !s.lessonIncludeStrokeOrder })
          }
        />
        <ToggleRow
          title="Соедини пары в финале"
          subtitle="Мини-игра на закрепление всей пятёрки в конце урока"
          checked={s.lessonIncludeMatchPairs}
          onToggle={() =>
            onUpdateSettings({ lessonIncludeMatchPairs: !s.lessonIncludeMatchPairs })
          }
        />
      </SettingsAccordionSection>

      {/* 3. Backup & Sync */}
      <SettingsAccordionSection
        icon={<HardDrive size={18} />}
        iconBg="var(--accent-soft)"
        iconColor="var(--accent)"
        title="Локальный файл и бэкап"
        summary={sync.localFileName || 'Экспорт и импорт .json (Приоритет #1)'}
        badge={
          <span
            className={`pill ${sync.localFileStatus === 'granted' || sync.localLastSynced !== null ? 'success' : ''}`}
          >
            {sync.localFileStatus === 'granted'
              ? `Подключён (${formatTime(sync.localLastSynced)})`
              : sync.localLastSynced !== null
              ? `Загружен (${formatTime(sync.localLastSynced)})`
              : sync.localFileStatus === 'prompt'
              ? 'Нужен доступ'
              : fsSupported
              ? 'Не выбран'
              : 'Через экспорт'}
          </span>
        }
        open={Boolean(openSections.local)}
        onToggle={() => toggleSection('local')}
      >

        <div className="small muted">
          Сохраняются весь прогресс, статистика и все настройки (тема, шрифты, обучение, повтор и синхронизация). Приоритет: <strong>Локальный файл</strong> → Память устройства → Google Диск.
        </div>

        {androidApp && (
          <div className="small muted">
            На Android достаточно один раз выбрать или создать файл — приложение запомнит постоянный доступ и будет автоматически читать и обновлять его при каждом запуске и уроке.
          </div>
        )}

        {sync.localFileName && (
          <div className="small muted">
            Файл: <strong>{sync.localFileName}</strong>
          </div>
        )}

        {fsSupported ? (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={handleChooseNewLocal}>
              Выбрать место файла
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleOpenExistingLocal}>
              Открыть файл
            </button>
          </div>
        ) : (
          <div className="small muted">
            В этом мобильном браузере прямой доступ к файлам ограничен — используйте экспорт/импорт ниже или Google Диск.
          </div>
        )}

        <div className="row" style={{ gap: 8 }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ flex: 1 }}
            onClick={() => exportBackupDownload(payload)}
          >
            <Download size={14} />
            <span>Скачать .json</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ flex: 1 }}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={14} />
            <span>Импорт .json</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={handleImportFile}
          />
        </div>

        {(sync.localFileStatus === 'granted' || sync.localLastSynced !== null) && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={async () => {
              await clearSavedLocalFile();
              saveLocalLastSynced(null);
              onUpdateSettings({ localFileName: '' });
              onUpdateSync({ localFileStatus: 'none', localFileName: '', localLastSynced: null });
            }}
          >
            Отвязать локальный файл
          </button>
        )}
      </SettingsAccordionSection>

      {/* Google Drive Section */}
      <SettingsAccordionSection
        icon={<Cloud size={18} />}
        iconBg="var(--learning-soft)"
        iconColor="var(--learning)"
        title="Google Диск"
        summary={
          sync.driveConnected && !sync.driveOffline
            ? `Папка: ${s.driveFolderName}`
            : sync.driveOffline
              ? 'Нет связи с Google Диском'
              : 'Облачная синхронизация бэкапа'
        }
        badge={
          <span className={`pill ${sync.driveConnected && !sync.driveOffline ? 'success' : ''}`}>
            {sync.driveConnected && !sync.driveOffline
              ? `Подключён (${formatTime(sync.driveLastSynced)})`
              : sync.driveOffline
                ? 'Недоступен'
                : 'Отключён'}
          </span>
        }
        open={Boolean(openSections.drive)}
        onToggle={() => toggleSection('drive')}
      >
        <div className="small muted">
          На устройство (и локальный файл) и в Google Диск записывается одинаковый JSON-бэкап со всем прогрессом и настройками — без интернета вы спокойно продолжаете заниматься с последней копии.
        </div>

        {driveStatusMsg && (
          <div
            className="card"
            style={{
              padding: '8px 10px',
              borderColor: 'var(--success)',
              background: 'var(--success-soft)',
            }}
          >
            <div className="small" style={{ color: 'var(--success)', fontWeight: 600 }}>
              {driveStatusMsg}
            </div>
          </div>
        )}

        {driveErrorMsg && (
          <div
            className="card"
            style={{
              padding: '8px 10px',
              borderColor: 'var(--danger)',
              background: 'var(--danger-soft)',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div className="small" style={{ color: 'var(--danger)', fontWeight: 600 }}>
              {driveErrorMsg}
            </div>
            {driveErrorMsg.includes('Google Drive API') && (
              <a
                href="https://console.cloud.google.com/apis/library/drive.googleapis.com"
                target="_blank"
                rel="noopener noreferrer"
                className="small"
                style={{
                  color: 'var(--accent)',
                  fontWeight: 600,
                  textDecoration: 'underline',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <span>Открыть страницу Google Drive API</span>
                <ExternalLink size={12} />
              </a>
            )}
          </div>
        )}

        <div>
          <div className="row-between" style={{ marginBottom: 4 }}>
            <label className="small muted">Google OAuth Client ID</label>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '2px 6px', fontSize: 12 }}
              onClick={() => setShowDriveHelp((v) => !v)}
            >
              <HelpCircle size={13} />
              <span>Инструкция</span>
            </button>
          </div>
          <input
            type="text"
            className="input"
            placeholder="123456789-xxxx.apps.googleusercontent.com"
            value={clientIdDraft}
            onChange={(e) => setClientIdDraft(e.target.value)}
            onBlur={commitClientId}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitClientId();
            }}
          />
        </div>

        {showDriveHelp && (
          <div
            className="card"
            style={{
              background: 'var(--surface-muted)',
              padding: 12,
              fontSize: 12,
              lineHeight: 1.45,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div>
              <strong>1. Включите Google Drive API:</strong> откройте{' '}
              <a
                href="https://console.cloud.google.com/apis/library/drive.googleapis.com"
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: 'var(--accent)', textDecoration: 'underline' }}
              >
                страницу Google Drive API
              </a>
              , сверху выберите ваш проект (где создавали Client ID) и нажмите синюю кнопку{' '}
              <strong>Enable (Включить)</strong>. Подождите 1–2 минуты.
            </div>
            <div>
              <strong>2. Добавьте себя в Test users:</strong> в Google Cloud Console откройте{' '}
              <em>Google Auth Platform → Audience (Аудитория) → Test users → + Add users</em>,
              введите свой Gmail и нажмите <strong>Save</strong>.
            </div>
            <div>
              <strong>3. Проверьте Client ID:</strong> тип <strong>Web application</strong>, в{' '}
              <em>Authorized JavaScript origins</em> должно быть ровно{' '}
              <code>https://nqam.github.io</code> (без <code>/sumi-kanji/</code> и слеша в конце).
              Это работает и для сайта, и для Android APK (вход открывается через системный браузер).
            </div>
            <div>
              <strong>4. Подключение:</strong> вставьте Client ID выше → нажмите{' '}
              <strong>«Подключить Google Диск»</strong> → на экране предупреждения нажмите{' '}
              <em>«Дополнительные настройки» → «Перейти на nqam.github.io»</em> и отметьте галочку
              доступа к Диску.
            </div>
          </div>
        )}

        <div>
          <label className="small muted" style={{ display: 'block', marginBottom: 4 }}>
            Имя файла бэкапа на Диске
          </label>
          <input
            type="text"
            className="input"
            value={driveFileNameDraft}
            onChange={(e) => setDriveFileNameDraft(e.target.value)}
            onBlur={commitDriveFileName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitDriveFileName();
            }}
          />
        </div>

        {!sync.driveConnected ? (
          <button
            type="button"
            className="btn btn-primary btn-full"
            disabled={busy || !clientIdDraft.trim()}
            onClick={() => void syncWithDrive(true)}
          >
            <Cloud size={16} />
            <span>Подключить Google Диск</span>
          </button>
        ) : (
          <>
            <div
              className="card"
              style={{ background: 'var(--surface-muted)', padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}
            >
              <div className="row-between">
                <span className="small" style={{ fontWeight: 600 }}>
                  Папка: {s.driveFolderName}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={handleLoadDriveFolders}
                  disabled={busy}
                >
                  <RefreshCw size={13} />
                  <span>Папки</span>
                </button>
              </div>

              {folders.length > 0 && (
                <select
                  className="input"
                  value={s.driveFolderId}
                  onChange={(e) => {
                    const f = folders.find((item) => item.id === e.target.value);
                    onUpdateSettings({
                      driveFolderId: e.target.value,
                      driveFolderName: f?.name || 'Мой диск',
                      driveFileId: '',
                    });
                  }}
                >
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              )}

              <div className="row" style={{ gap: 6 }}>
                <input
                  type="text"
                  className="input"
                  placeholder="Новая папка (например, Sumi Kanji)"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleCreateDriveFolder}
                  disabled={busy || !newFolderName.trim()}
                >
                  <FolderPlus size={15} />
                </button>
              </div>

              {driveFiles.length > 0 && (
                <div>
                  <label className="small muted" style={{ display: 'block', marginBottom: 4 }}>
                    Привязанный файл на Диске
                  </label>
                  <select
                    className="input"
                    value={s.driveFileId}
                    onChange={(e) => {
                      const f = driveFiles.find((item) => item.id === e.target.value);
                      onUpdateSettings({
                        driveFileId: e.target.value,
                        driveFileName: f?.name || s.driveFileName,
                      });
                    }}
                  >
                    <option value="">Создать новый файл в папке</option>
                    {driveFiles.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="row" style={{ gap: 8 }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ flex: 1 }}
                onClick={() => void syncWithDrive(false)}
                disabled={busy}
              >
                <RefreshCw size={14} />
                <span>Синхронизировать</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  disconnectDrive();
                  clearPendingDriveFlag();
                  onUpdateSync({
                    driveConnected: false,
                    driveOffline: false,
                    drivePending: false,
                    driveLastSynced: null,
                    lastError: null,
                  });
                }}
              >
                Отключить
              </button>
            </div>
          </>
        )}
      </SettingsAccordionSection>

      {/* 4. App Updates */}
      <SettingsAccordionSection
        icon={<Sparkles size={18} />}
        iconBg="var(--accent-soft)"
        iconColor="var(--accent)"
        title="Обновления приложения"
        summary={`Версия v${currentVersion} · GitHub Releases`}
        badge={
          updateResult?.hasUpdate ? (
            <span className="pill learning">v{updateResult.latestVersion}</span>
          ) : (
            <span className="pill">v{currentVersion}</span>
          )
        }
        open={Boolean(openSections.updates)}
        onToggle={() => toggleSection('updates')}
      >
        <div className="small muted">
          Текущая версия: <strong>v{currentVersion}</strong>
          {androidApp ? ' (Android APK)' : ' (Web / PWA)'}. Проверка выполняется по последнему релизу на GitHub.
        </div>

        <button
          type="button"
          className="btn btn-primary btn-full"
          disabled={updateChecking || updateInstalling}
          onClick={() => void handleCheckUpdates()}
        >
          <RefreshCw size={15} className={updateChecking ? 'spin' : undefined} />
          <span>{updateChecking ? 'Проверка...' : 'Проверить обновления'}</span>
        </button>

        {updateError && (
          <div
            className="card"
            style={{
              padding: '8px 10px',
              borderColor: 'var(--danger)',
              background: 'var(--danger-soft)',
              color: 'var(--danger)',
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            {updateError}
          </div>
        )}

        {updateResult && !updateResult.hasUpdate && (
          <div
            className="card"
            style={{
              padding: '8px 10px',
              borderColor: 'var(--success)',
              background: 'var(--success-soft)',
              color: 'var(--success)',
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            У вас установлена актуальная версия (v{updateResult.currentVersion}).
          </div>
        )}

        {updateResult?.hasUpdate && (
          <div
            className="card"
            style={{
              background: 'var(--surface-muted)',
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div className="row-between">
              <strong style={{ fontSize: 14 }}>Доступна v{updateResult.latestVersion}</strong>
              {updateResult.apkSizeBytes ? (
                <span className="small muted">{formatApkSize(updateResult.apkSizeBytes)}</span>
              ) : null}
            </div>
            {updateResult.releaseNotes && (
              <div className="small muted" style={{ whiteSpace: 'pre-wrap', maxHeight: 140, overflowY: 'auto' }}>
                {updateResult.releaseNotes}
              </div>
            )}
            {updateInstalling && updateProgress && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div className="row-between small" style={{ fontWeight: 600 }}>
                  <span>
                    {updateProgress.status === 'installing'
                      ? 'Запуск установщика...'
                      : 'Загрузка APK...'}
                  </span>
                  {updateProgress.progress >= 0 && <span>{updateProgress.progress}%</span>}
                </div>
                <div style={{ height: 6, borderRadius: 999, background: 'var(--border)', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${Math.max(5, Math.min(100, updateProgress.progress >= 0 ? updateProgress.progress : 45))}%`,
                      height: '100%',
                      background: 'var(--accent)',
                    }}
                  />
                </div>
              </div>
            )}
            <div className="row" style={{ gap: 8 }}>
              {updateResult.apkUrl && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  style={{ flex: 1 }}
                  disabled={updateInstalling}
                  onClick={() => void handleInstallApk(updateResult)}
                >
                  <Download size={14} />
                  <span>{androidApp ? 'Установить APK' : 'Скачать APK'}</span>
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => androidOpenExternalUrl(updateResult.releaseUrl)}
              >
                <ExternalLink size={14} />
                <span>Релиз</span>
              </button>
            </div>
          </div>
        )}
      </SettingsAccordionSection>

      {/* 5. Reset */}
      <SettingsAccordionSection
        icon={<Trash2 size={18} />}
        iconBg="var(--danger-soft)"
        iconColor="var(--danger)"
        title="Данные и сброс"
        summary="Сброс всего прогресса и статистики"
        open={Boolean(openSections.reset)}
        onToggle={() => toggleSection('reset')}
        spanFull
      >
        <button
          type="button"
          className="btn btn-ghost btn-full"
          style={{ color: 'var(--danger)' }}
          onClick={() => {
            if (window.confirm('Сбросить весь прогресс изучения и статистику?')) {
              void onResetAll();
            }
          }}
        >
          <Trash2 size={15} />
          <span>Сбросить весь прогресс</span>
        </button>
      </SettingsAccordionSection>

      {/* Developer Attribution Footer */}
      <footer
        className="small muted tablet-span-full"
        style={{
          textAlign: 'center',
          padding: '8px 4px 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
          alignItems: 'center',
        }}
      >
        <div className="row" style={{ gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
          <span>Sumi Kanji · Разработчик:</span>
          <a
            href="https://github.com/Nqam"
            target="_blank"
            rel="noopener noreferrer"
            style={{
              color: 'var(--accent)',
              fontWeight: 600,
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
            }}
          >
            <span>Nqam</span>
            <ExternalLink size={11} />
          </a>
          <span>·</span>
          <a
            href="https://github.com/Nqam/sumi-kanji"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: 'var(--ink-secondary)', textDecoration: 'underline' }}
          >
            GitHub
          </a>
        </div>
        <div>MEXT (2020) · OpenJLPT (2026, CC BY-SA 4.0) · KANJIDIC2 · KanjiVG (CC BY-SA 3.0)</div>
      </footer>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import {
  Cloud,
  Download,
  ExternalLink,
  FolderPlus,
  HardDrive,
  HelpCircle,
  Palette,
  RefreshCw,
  Sliders,
  Trash2,
  Upload,
} from 'lucide-react';
import type { BackupPayload, UserSettings } from '../types/kanji';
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
  listDriveBackupFiles,
  listDriveFolders,
  readDriveBackup,
  requestDriveToken,
  writeDriveBackup,
  type DriveFileRef,
  type DriveFolder,
} from '../lib/googleDriveSync';
import { mergeBackups, type SyncStatusState } from '../lib/syncManager';

interface SettingsScreenProps {
  payload: BackupPayload;
  sync: SyncStatusState;
  onReplacePayload: (next: BackupPayload) => Promise<void>;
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

export function SettingsScreen({
  payload,
  sync,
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

  const fsSupported = supportsFileSystemAccess();
  const s = payload.settings;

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
      onUpdateSettings({ localFileName: name });
      onUpdateSync({
        localFileStatus: 'granted',
        localFileName: name,
        localLastSynced: Date.now(),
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
        const merged = mergeBackups(res.payload, payload);
        merged.settings.localFileName = res.fileName;
        await onReplacePayload(merged);
      } else {
        onUpdateSettings({ localFileName: res.fileName });
      }
      onUpdateSync({
        localFileStatus: 'granted',
        localFileName: res.fileName,
        localLastSynced: Date.now(),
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
      const merged = mergeBackups(imported, payload);
      await onReplacePayload(merged);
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
      onUpdateSync({ driveConnected: true });

      if (connectMode) {
        const [folderList, fileList] = await Promise.all([
          listDriveFolders(token),
          listDriveBackupFiles(token, current.settings.driveFolderId),
        ]);
        setFolders(folderList);
        setDriveFiles(fileList);
      }

      if (current.settings.driveFileId) {
        const remote = await readDriveBackup(token, current.settings.driveFileId);
        if (remote) {
          current = mergeBackups(current, remote);
        }
      }

      const ref = await writeDriveBackup(
        token,
        {
          fileId: current.settings.driveFileId,
          folderId: current.settings.driveFolderId,
          fileName: current.settings.driveFileName,
        },
        current
      );

      current = {
        ...current,
        settings: {
          ...current.settings,
          driveFileId: ref.id,
          driveFileName: ref.name,
        },
      };
      await onReplacePayload(current);
      onUpdateSync({
        driveConnected: true,
        driveLastSynced: Date.now(),
        drivePending: false,
      });
      setStatusMsg(
        connectMode ? 'Google Диск подключён и синхронизирован' : 'Бэкап на Google Диск обновлён'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка Google Диска');
    } finally {
      setBusy(false);
    }
  };

  const handleLoadDriveFolders = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const token = await requestDriveToken(clientIdDraft.trim(), false);
      const [folderList, fileList] = await Promise.all([
        listDriveFolders(token),
        listDriveBackupFiles(token, s.driveFolderId),
      ]);
      setFolders(folderList);
      setDriveFiles(fileList);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось загрузить папки');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateDriveFolder = async () => {
    if (!newFolderName.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const token = await requestDriveToken(clientIdDraft.trim(), false);
      const created = await createDriveFolder(token, newFolderName.trim());
      setFolders((prev) => [...prev, created]);
      onUpdateSettings({
        driveFolderId: created.id,
        driveFolderName: created.name,
        driveFileId: '',
      });
      setNewFolderName('');
      setStatusMsg(`Создана и выбрана папка «${created.name}»`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка создания папки');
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
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="row" style={{ gap: 8 }}>
          <Palette size={18} color="var(--accent)" />
          <span style={{ fontWeight: 700, fontSize: 15 }}>Оформление и шрифты</span>
        </div>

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
      </div>

      {/* 2. Learning & Interaction */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
        <div className="row" style={{ gap: 8 }}>
          <Sliders size={18} color="var(--learning)" />
          <span style={{ fontWeight: 700, fontSize: 15 }}>Обучение и взаимодействие</span>
        </div>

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
      </div>

      {/* 2b. Lesson Exercise Types */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 15 }}>Типы заданий в уроках</h3>
          <div className="small muted">Настройте, какие упражнения включать в уроки</div>
        </div>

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
      </div>

      {/* 3. Backup & Sync */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="row-between">
          <div className="row" style={{ gap: 8 }}>
            <HardDrive size={18} color="var(--accent)" />
            <span style={{ fontWeight: 700, fontSize: 15 }}>Локальный файл (Приоритет #1)</span>
          </div>
          <span className={`pill ${sync.localFileStatus === 'granted' ? 'success' : ''}`}>
            {sync.localFileStatus === 'granted'
              ? `Подключён (${formatTime(sync.localLastSynced)})`
              : sync.localFileStatus === 'prompt'
              ? 'Нужен доступ'
              : fsSupported
              ? 'Не выбран'
              : 'Через экспорт'}
          </span>
        </div>

        <div className="small muted">
          Сохраняются весь прогресс, статистика и все настройки (тема, шрифты, обучение, повтор и синхронизация). Приоритет: <strong>Локальный файл</strong> → Память устройства → Google Диск.
        </div>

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

        {sync.localFileStatus === 'granted' && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={async () => {
              await clearSavedLocalFile();
              onUpdateSettings({ localFileName: '' });
              onUpdateSync({ localFileStatus: 'none', localFileName: '', localLastSynced: null });
            }}
          >
            Отвязать локальный файл
          </button>
        )}
      </div>

      {/* Google Drive Section */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="row-between">
          <div className="row" style={{ gap: 8 }}>
            <Cloud size={18} color="var(--learning)" />
            <span style={{ fontWeight: 700, fontSize: 15 }}>Google Диск</span>
          </div>
          <span className={`pill ${sync.driveConnected ? 'success' : ''}`}>
            {sync.driveConnected ? `Подключён (${formatTime(sync.driveLastSynced)})` : 'Отключён'}
          </span>
        </div>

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
              <span>Как получить?</span>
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
          <div className="card" style={{ background: 'var(--surface-muted)', padding: 10, fontSize: 12 }}>
            <div>1. Откройте Google Cloud Console → APIs & Services → Credentials.</div>
            <div>2. Включите <strong>Google Drive API</strong>.</div>
            <div>
              3. Создайте OAuth Client ID (тип <strong>Web application</strong>) и добавьте в Authorized JavaScript origins:{' '}
              <code>https://nqam.github.io</code>
            </div>
            <div>4. Вставьте Client ID выше и нажмите «Подключить Google Диск».</div>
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
                  onUpdateSync({ driveConnected: false });
                }}
              >
                Отключить
              </button>
            </div>
          </>
        )}
      </div>

      {/* 4. Reset */}
      <div className="card tablet-span-full">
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
      </div>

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

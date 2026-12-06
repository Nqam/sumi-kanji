import { useRef, useState } from 'react';
import {
  Cloud,
  Download,
  FolderPlus,
  HardDrive,
  HelpCircle,
  RefreshCw,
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

interface SettingsSyncScreenProps {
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

export function SettingsSyncScreen({
  payload,
  sync,
  onReplacePayload,
  onUpdateSettings,
  onUpdateSync,
  onResetAll,
}: SettingsSyncScreenProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Google Drive picker state
  const [folders, setFolders] = useState<DriveFolder[]>([]);
  const [driveFiles, setDriveFiles] = useState<DriveFileRef[]>([]);
  const [newFolderName, setNewFolderName] = useState('');
  const [showDriveHelp, setShowDriveHelp] = useState(false);

  const fsSupported = supportsFileSystemAccess();

  const handleChooseNewLocal = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const name = await chooseNewLocalFile(payload);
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
        // Local file has priority #1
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

  const handleConnectDrive = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const token = await requestDriveToken(payload.settings.googleClientId, false);
      onUpdateSync({ driveConnected: true });
      const [folderList, fileList] = await Promise.all([
        listDriveFolders(token),
        listDriveBackupFiles(token, payload.settings.driveFolderId),
      ]);
      setFolders(folderList);
      setDriveFiles(fileList);

      // Auto-sync if fileId already set or found by name
      if (payload.settings.driveFileId) {
        const remote = await readDriveBackup(token, payload.settings.driveFileId);
        if (remote) {
          const merged = mergeBackups(payload, remote);
          await onReplacePayload(merged);
        }
      }
      const ref = await writeDriveBackup(
        token,
        {
          fileId: payload.settings.driveFileId,
          folderId: payload.settings.driveFolderId,
          fileName: payload.settings.driveFileName,
        },
        payload
      );
      onUpdateSettings({ driveFileId: ref.id, driveFileName: ref.name });
      onUpdateSync({
        driveConnected: true,
        driveLastSynced: Date.now(),
        drivePending: false,
      });
      setStatusMsg('Google Диск подключён и синхронизирован');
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
      const token = await requestDriveToken(payload.settings.googleClientId, false);
      const [folderList, fileList] = await Promise.all([
        listDriveFolders(token),
        listDriveBackupFiles(token, payload.settings.driveFolderId),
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
      const token = await requestDriveToken(payload.settings.googleClientId, false);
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

  const handleSyncDriveNow = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const token = await requestDriveToken(payload.settings.googleClientId, false);
      if (payload.settings.driveFileId) {
        const remote = await readDriveBackup(token, payload.settings.driveFileId);
        if (remote) {
          const merged = mergeBackups(payload, remote);
          await onReplacePayload(merged);
        }
      }
      const ref = await writeDriveBackup(
        token,
        {
          fileId: payload.settings.driveFileId,
          folderId: payload.settings.driveFolderId,
          fileName: payload.settings.driveFileName,
        },
        payload
      );
      onUpdateSettings({ driveFileId: ref.id, driveFileName: ref.name });
      onUpdateSync({
        driveConnected: true,
        driveLastSynced: Date.now(),
        drivePending: false,
      });
      setStatusMsg('Бэкап на Google Диск обновлён');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка синхронизации');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {statusMsg && (
        <div className="card" style={{ borderColor: 'var(--success)', background: 'var(--success-soft)' }}>
          <div className="small" style={{ color: 'var(--success)', fontWeight: 600 }}>
            {statusMsg}
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="card" style={{ borderColor: 'var(--danger)', background: 'var(--danger-soft)' }}>
          <div className="small" style={{ color: 'var(--danger)', fontWeight: 600 }}>
            {errorMsg}
          </div>
        </div>
      )}

      {/* Priority Banner */}
      <div className="card">
        <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>
          Приоритет резервного копирования
        </div>
        <div className="small muted">
          1. <strong>Локальный файл</strong> (главный приоритет) → 2. Память устройства → 3. Google Диск.
          Прогресс подгружается при входе и сохраняется автоматически после каждого иероглифа и урока.
        </div>
      </div>

      {/* Local File Section */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="row-between">
          <div className="row" style={{ gap: 8 }}>
            <HardDrive size={18} color="var(--accent)" />
            <span style={{ fontWeight: 700, fontSize: 15 }}>Локальный файл</span>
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
            В этом мобильном браузере прямой доступ к файлам ограничен — используйте ручной экспорт/импорт ниже или Google Диск.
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
            value={payload.settings.googleClientId}
            onChange={(e) => onUpdateSettings({ googleClientId: e.target.value })}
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
            value={payload.settings.driveFileName}
            onChange={(e) => onUpdateSettings({ driveFileName: e.target.value })}
          />
        </div>

        {!sync.driveConnected ? (
          <button
            type="button"
            className="btn btn-primary btn-full"
            disabled={busy || !payload.settings.googleClientId.trim()}
            onClick={handleConnectDrive}
          >
            <Cloud size={16} />
            <span>Подключить Google Диск</span>
          </button>
        ) : (
          <>
            {/* Folder & File location picker */}
            <div className="card" style={{ background: 'var(--surface-muted)', padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="row-between">
                <span className="small" style={{ fontWeight: 600 }}>
                  Папка: {payload.settings.driveFolderName}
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
                  value={payload.settings.driveFolderId}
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
                    value={payload.settings.driveFileId}
                    onChange={(e) => {
                      const f = driveFiles.find((item) => item.id === e.target.value);
                      onUpdateSettings({
                        driveFileId: e.target.value,
                        driveFileName: f?.name || payload.settings.driveFileName,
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
                onClick={handleSyncDriveNow}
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

      {/* App Settings */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontWeight: 700, fontSize: 15 }}>Настройки обучения</div>

        <div>
          <div className="small muted" style={{ marginBottom: 6 }}>
            Иероглифов в одном уроке
          </div>
          <div className="segmented">
            {[3, 5, 8, 10].map((sz) => (
              <button
                key={sz}
                type="button"
                className={`segmented-btn ${payload.settings.lessonSize === sz ? 'active' : ''}`}
                onClick={() => onUpdateSettings({ lessonSize: sz })}
              >
                {sz}
              </button>
            ))}
          </div>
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
                className={`segmented-btn ${payload.settings.theme === t ? 'active' : ''}`}
                onClick={() => onUpdateSettings({ theme: t })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="row-between">
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>Показывать число черт</div>
            <div className="small muted">Подсказка счётчика при рисовании</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={payload.settings.showStrokeCountHint}
            className={`toggle-switch ${payload.settings.showStrokeCountHint ? 'on' : ''}`}
            onClick={() =>
              onUpdateSettings({ showStrokeCountHint: !payload.settings.showStrokeCountHint })
            }
          >
            <span className="toggle-knob" />
          </button>
        </div>

        <button
          type="button"
          className="btn btn-ghost btn-sm"
          style={{ color: 'var(--danger)' }}
          onClick={() => {
            if (window.confirm('Сбросить весь прогресс изучения и статистику?')) {
              void onResetAll();
            }
          }}
        >
          <Trash2 size={14} />
          <span>Сбросить весь прогресс</span>
        </button>
      </div>

      <div className="small muted" style={{ textAlign: 'center', padding: '6px 0 12px' }}>
        Sumi Kanji • MEXT (2020) • EDRDG KANJIDIC2 • KanjiVG (CC BY-SA 3.0)
      </div>
    </>
  );
}

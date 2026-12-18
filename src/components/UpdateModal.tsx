import { useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, RefreshCw, Sparkles, X } from 'lucide-react';
import {
  androidDownloadAndInstallApk,
  androidOpenExternalUrl,
  isAndroidApp,
  onAndroidUpdateProgress,
  type AndroidUpdateProgress,
} from '../lib/androidBridge';
import { formatApkSize, type AppUpdateInfo } from '../lib/appUpdater';

interface UpdateModalProps {
  info: AppUpdateInfo;
  onClose: () => void;
  onDismissVersion: (version: string) => void;
  onInstallingChange?: (installing: boolean) => void;
}

export function UpdateModal({
  info,
  onClose,
  onDismissVersion,
  onInstallingChange,
}: UpdateModalProps) {
  const android = isAndroidApp();
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<AndroidUpdateProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const onCloseRef = useRef(onClose);
  const installingRef = useRef(installing);
  const isMountedRef = useRef(true);
  onCloseRef.current = onClose;
  installingRef.current = installing;

  useEffect(() => {
    isMountedRef.current = true;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !installingRef.current) onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    const unsub = onAndroidUpdateProgress((next) => {
      if (isMountedRef.current) setProgress(next);
    });
    return () => {
      isMountedRef.current = false;
      onInstallingChange?.(false);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      unsub();
    };
  }, [onInstallingChange]);

  const handleInstallApk = async () => {
    if (!info.apkUrl) {
      androidOpenExternalUrl(info.releaseUrl);
      return;
    }

    if (!android) {
      window.open(info.apkUrl, '_blank', 'noopener,noreferrer');
      return;
    }

    setError(null);
    setInstalling(true);
    onInstallingChange?.(true);
    setProgress({ progress: 0, status: 'downloading' });
    try {
      await androidDownloadAndInstallApk(
        info.apkUrl,
        info.apkName || `sumi-kanji-v${info.latestVersion}.apk`,
      );
      if (isMountedRef.current) {
        setInstalling(false);
        onInstallingChange?.(false);
      }
    } catch (err) {
      if (isMountedRef.current) {
        setInstalling(false);
        onInstallingChange?.(false);
        setError(err instanceof Error ? err.message : 'Не удалось загрузить обновление');
      }
    }
  };

  const sizeLabel = formatApkSize(info.apkSizeBytes);

  return (
    <div className="modal-backdrop" onClick={() => !installing && onClose()}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="row-between">
          <div className="row" style={{ gap: 8 }}>
            <span className="pill learning">
              <Sparkles size={12} />
              <span>Доступно обновление</span>
            </span>
            <span className="pill">v{info.latestVersion}</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onClose}
            disabled={installing}
            aria-label="Закрыть"
          >
            <X size={20} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <h3 style={{ margin: 0, fontSize: 18 }}>
            Sumi Kanji v{info.latestVersion}
          </h3>
          <div className="small muted">
            Установлена версия v{info.currentVersion}
            {sizeLabel ? ` · Размер APK: ${sizeLabel}` : ''}
          </div>
        </div>

        {info.releaseNotes && (
          <div
            className="card"
            style={{
              background: 'var(--surface-muted)',
              padding: 12,
              fontSize: 13,
              lineHeight: 1.45,
              maxHeight: 180,
              overflowY: 'auto',
              whiteSpace: 'pre-wrap',
            }}
          >
            {info.releaseNotes}
          </div>
        )}

        {installing && progress && (
          <div
            className="card"
            style={{
              background: 'var(--surface-muted)',
              padding: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div className="row-between small" style={{ fontWeight: 600 }}>
              <span>
                {progress.status === 'installing'
                  ? 'Запуск установщика Android...'
                  : 'Загрузка APK...'}
              </span>
              {progress.progress >= 0 && <span>{progress.progress}%</span>}
            </div>
            <div
              style={{
                height: 6,
                borderRadius: 999,
                background: 'var(--border)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${Math.max(5, Math.min(100, progress.progress >= 0 ? progress.progress : 45))}%`,
                  height: '100%',
                  background: 'var(--accent)',
                  transition: 'width 180ms ease',
                }}
              />
            </div>
          </div>
        )}

        {error && (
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
            {error}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {info.apkUrl ? (
            <button
              type="button"
              className="btn btn-primary btn-full"
              disabled={installing}
              onClick={() => void handleInstallApk()}
            >
              {installing ? (
                <RefreshCw size={16} className="spin" />
              ) : (
                <Download size={16} />
              )}
              <span>
                {installing
                  ? 'Загрузка обновления...'
                  : android
                    ? 'Скачать и установить APK'
                    : 'Скачать APK'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-full"
              onClick={() => androidOpenExternalUrl(info.releaseUrl)}
            >
              <ExternalLink size={16} />
              <span>Открыть страницу релиза</span>
            </button>
          )}

          <div className="row" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ flex: 1 }}
              disabled={installing}
              onClick={() => androidOpenExternalUrl(info.releaseUrl)}
            >
              <ExternalLink size={14} />
              <span>GitHub Release</span>
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ flex: 1 }}
              disabled={installing}
              onClick={() => {
                onDismissVersion(info.latestVersion);
                onClose();
              }}
            >
              Напомнить позже
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

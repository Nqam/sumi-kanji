export type AndroidFileCheckStatus = 'granted' | 'needs-permission' | 'none';

export interface AndroidFileCheckResult {
  status: AndroidFileCheckStatus;
  fileName: string;
}

export interface AndroidReadFileResult {
  content: string | null;
  fileName: string;
}

export interface AndroidWriteFileResult {
  fileName: string;
}

export interface AndroidUpdateProgress {
  progress: number; // 0..100 or -1 for indeterminate
  status: 'downloading' | 'installing' | 'error';
  message?: string;
}

interface SumiAndroidNativeInterface {
  getAppVersion?: () => string;
  setSystemBarTheme?: (isDark: boolean) => void;
  checkBackupFile?: () => string;
  readBackupFile?: () => string;
  writeBackupFile?: (jsonContent: string) => string;
  clearBackupFile?: () => void;
  pickOpenBackupFile?: (callbackId: string) => void;
  pickCreateBackupFile?: (callbackId: string, jsonContent: string, suggestedName: string) => void;
  downloadAndInstallApk?: (callbackId: string, apkUrl: string, fileName: string) => void;
  openExternalUrl?: (url: string) => void;
  startGoogleOAuth?: (callbackId: string, clientId: string) => void;
}

interface PendingCallback<T> {
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

declare global {
  interface Window {
    SumiAndroid?: SumiAndroidNativeInterface;
    __sumiAndroidCallback?: (callbackId: string, ok: boolean, payloadJson: string) => void;
    __sumiUpdateProgress?: (progress: number, status: string, message?: string) => void;
  }
}

const pendingCallbacks = new Map<string, PendingCallback<unknown>>();
const progressListeners = new Set<(info: AndroidUpdateProgress) => void>();
let callbackCounter = 0;

function ensureGlobalHooks(): void {
  if (typeof window === 'undefined') return;

  if (!window.__sumiAndroidCallback) {
    window.__sumiAndroidCallback = (callbackId: string, ok: boolean, payloadJson: string) => {
      const pending = pendingCallbacks.get(callbackId);
      if (!pending) return;
      pendingCallbacks.delete(callbackId);

      if (!ok) {
        let errMessage = 'Android operation failed';
        try {
          const parsed = JSON.parse(payloadJson) as { error?: string };
          if (parsed?.error) errMessage = parsed.error;
        } catch {
          if (payloadJson) errMessage = payloadJson;
        }
        pending.reject(new Error(errMessage));
        return;
      }

      try {
        const parsed = payloadJson ? JSON.parse(payloadJson) : null;
        pending.resolve(parsed);
      } catch {
        pending.resolve(payloadJson);
      }
    };
  }

  if (!window.__sumiUpdateProgress) {
    window.__sumiUpdateProgress = (progress: number, status: string, message?: string) => {
      const normalizedStatus: AndroidUpdateProgress['status'] =
        status === 'installing' || status === 'error' ? status : 'downloading';
      const info: AndroidUpdateProgress = {
        progress,
        status: normalizedStatus,
        message,
      };
      for (const listener of progressListeners) {
        listener(info);
      }
    };
  }
}

function createCallbackId(): string {
  callbackCounter += 1;
  return `sumi_cb_${Date.now()}_${callbackCounter}`;
}

export function isAndroidApp(): boolean {
  return typeof window !== 'undefined' && typeof window.SumiAndroid !== 'undefined';
}

export function getCurrentAppVersion(): string {
  if (isAndroidApp() && window.SumiAndroid?.getAppVersion) {
    try {
      const v = window.SumiAndroid.getAppVersion();
      if (v) return v;
    } catch {
      // fall back to build-time version
    }
  }
  return typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';
}

export function androidSetSystemBarTheme(isDark: boolean): void {
  if (!isAndroidApp()) return;
  try {
    window.SumiAndroid?.setSystemBarTheme?.(isDark);
  } catch {
    // ignore
  }
}

export function androidCheckBackupFile(): AndroidFileCheckResult {
  if (!isAndroidApp() || !window.SumiAndroid?.checkBackupFile) {
    return { status: 'none', fileName: '' };
  }
  try {
    const raw = window.SumiAndroid.checkBackupFile();
    const parsed = JSON.parse(raw) as Partial<AndroidFileCheckResult>;
    return {
      status:
        parsed.status === 'granted' || parsed.status === 'needs-permission'
          ? parsed.status
          : 'none',
      fileName: parsed.fileName ?? '',
    };
  } catch {
    return { status: 'none', fileName: '' };
  }
}

export function androidReadBackupFile(): AndroidReadFileResult | null {
  if (!isAndroidApp() || !window.SumiAndroid?.readBackupFile) {
    return null;
  }
  try {
    const raw = window.SumiAndroid.readBackupFile();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AndroidReadFileResult>;
    return {
      content: parsed.content ?? null,
      fileName: parsed.fileName ?? '',
    };
  } catch {
    return null;
  }
}

export function androidWriteBackupFile(jsonContent: string): string | null {
  if (!isAndroidApp() || !window.SumiAndroid?.writeBackupFile) {
    return null;
  }
  const raw = window.SumiAndroid.writeBackupFile(jsonContent);
  if (!raw) return null;
  const parsed = JSON.parse(raw) as Partial<AndroidWriteFileResult> & { error?: string };
  if (parsed.error) {
    throw new Error(parsed.error);
  }
  return parsed.fileName ?? null;
}

export function androidClearBackupFile(): void {
  if (!isAndroidApp()) return;
  try {
    window.SumiAndroid?.clearBackupFile?.();
  } catch {
    // ignore
  }
}

export function androidPickOpenBackupFile(): Promise<AndroidReadFileResult> {
  if (!isAndroidApp() || !window.SumiAndroid?.pickOpenBackupFile) {
    return Promise.reject(new Error('Android SAF picker unavailable'));
  }
  ensureGlobalHooks();
  const callbackId = createCallbackId();
  return new Promise<AndroidReadFileResult>((resolve, reject) => {
    pendingCallbacks.set(callbackId, {
      resolve: (val) => resolve(val as AndroidReadFileResult),
      reject,
    });
    window.SumiAndroid!.pickOpenBackupFile!(callbackId);
  });
}

export function androidPickCreateBackupFile(
  jsonContent: string,
  suggestedName = 'sumi-kanji-backup.json',
): Promise<string> {
  if (!isAndroidApp() || !window.SumiAndroid?.pickCreateBackupFile) {
    return Promise.reject(new Error('Android SAF creator unavailable'));
  }
  ensureGlobalHooks();
  const callbackId = createCallbackId();
  return new Promise<string>((resolve, reject) => {
    pendingCallbacks.set(callbackId, {
      resolve: (val) => {
        const res = val as Partial<AndroidWriteFileResult>;
        resolve(res?.fileName ?? suggestedName);
      },
      reject,
    });
    window.SumiAndroid!.pickCreateBackupFile!(callbackId, jsonContent, suggestedName);
  });
}

export function onAndroidUpdateProgress(
  listener: (info: AndroidUpdateProgress) => void,
): () => void {
  ensureGlobalHooks();
  progressListeners.add(listener);
  return () => {
    progressListeners.delete(listener);
  };
}

export function androidDownloadAndInstallApk(apkUrl: string, fileName: string): Promise<void> {
  if (!isAndroidApp() || !window.SumiAndroid?.downloadAndInstallApk) {
    return Promise.reject(new Error('Android APK installer unavailable'));
  }
  ensureGlobalHooks();
  const callbackId = createCallbackId();
  return new Promise<void>((resolve, reject) => {
    pendingCallbacks.set(callbackId, {
      resolve: () => resolve(),
      reject,
    });
    window.SumiAndroid!.downloadAndInstallApk!(callbackId, apkUrl, fileName);
  });
}

export function androidOpenExternalUrl(url: string): void {
  if (isAndroidApp() && window.SumiAndroid?.openExternalUrl) {
    window.SumiAndroid.openExternalUrl(url);
    return;
  }
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export interface AndroidOAuthResult {
  accessToken: string;
  expiresIn: number;
}

export function androidStartGoogleOAuth(clientId: string): Promise<AndroidOAuthResult> {
  if (!isAndroidApp() || !window.SumiAndroid?.startGoogleOAuth) {
    return Promise.reject(new Error('Android Google OAuth launcher unavailable'));
  }
  ensureGlobalHooks();
  const callbackId = createCallbackId();
  return new Promise<AndroidOAuthResult>((resolve, reject) => {
    pendingCallbacks.set(callbackId, {
      resolve: (val) => resolve(val as AndroidOAuthResult),
      reject,
    });
    window.SumiAndroid!.startGoogleOAuth!(callbackId, clientId);
  });
}

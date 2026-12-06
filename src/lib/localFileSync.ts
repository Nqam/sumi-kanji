import type { BackupPayload } from '../types/kanji';
import {
  androidCheckBackupFile,
  androidClearBackupFile,
  androidPickCreateBackupFile,
  androidPickOpenBackupFile,
  androidReadBackupFile,
  androidWriteBackupFile,
  isAndroidApp,
} from './androidBridge';
import { loadFileHandle, normalizeBackupPayload, saveFileHandle } from './storage';

export type LocalHandlePermission = 'granted' | 'prompt' | 'denied' | 'none' | 'unsupported';

interface FilePickerWindow extends Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<FileSystemFileHandle>;
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    types?: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<FileSystemFileHandle[]>;
}

interface HandleWithPermissions extends FileSystemFileHandle {
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

export function supportsFileSystemAccess(): boolean {
  if (isAndroidApp()) return true;
  const w = window as FilePickerWindow;
  return typeof w.showSaveFilePicker === 'function' && typeof w.showOpenFilePicker === 'function';
}

export async function checkSavedHandle(): Promise<{
  status: LocalHandlePermission;
  fileName: string;
}> {
  if (isAndroidApp()) {
    const res = androidCheckBackupFile();
    return {
      status:
        res.status === 'granted'
          ? 'granted'
          : res.status === 'needs-permission'
            ? 'prompt'
            : 'none',
      fileName: res.fileName,
    };
  }
  if (!supportsFileSystemAccess()) {
    return { status: 'unsupported', fileName: '' };
  }
  const handle = await loadFileHandle();
  if (!handle) {
    return { status: 'none', fileName: '' };
  }
  try {
    const permHandle = handle as HandleWithPermissions;
    const perm = permHandle.queryPermission
      ? await permHandle.queryPermission({ mode: 'readwrite' })
      : 'granted';
    return {
      status: perm === 'granted' ? 'granted' : perm === 'prompt' ? 'prompt' : 'denied',
      fileName: handle.name,
    };
  } catch {
    return { status: 'denied', fileName: handle.name };
  }
}

export async function requestHandlePermission(): Promise<boolean> {
  if (isAndroidApp()) {
    return androidCheckBackupFile().status === 'granted';
  }
  const handle = (await loadFileHandle()) as HandleWithPermissions | null;
  if (!handle) return false;
  if (!handle.requestPermission) return true;
  const res = await handle.requestPermission({ mode: 'readwrite' });
  return res === 'granted';
}

export async function readLocalFile(): Promise<{
  payload: BackupPayload | null;
  fileName: string;
} | null> {
  if (isAndroidApp()) {
    const res = androidReadBackupFile();
    if (!res) return null;
    if (!res.content || !res.content.trim()) {
      return { payload: null, fileName: res.fileName };
    }
    const parsed = normalizeBackupPayload(JSON.parse(res.content));
    return { payload: parsed, fileName: res.fileName };
  }
  const handle = (await loadFileHandle()) as HandleWithPermissions | null;
  if (!handle) return null;
  const perm = handle.queryPermission
    ? await handle.queryPermission({ mode: 'readwrite' })
    : 'granted';
  if (perm !== 'granted') return null;

  const file = await handle.getFile();
  const text = await file.text();
  if (!text.trim()) {
    return { payload: null, fileName: handle.name };
  }
  const parsed = normalizeBackupPayload(JSON.parse(text));
  return { payload: parsed, fileName: handle.name };
}

let isWritingLocal = false;
let pendingLocalPayload: BackupPayload | null = null;
let pendingLocalResolvers: Array<{
  resolve: (name: string | null) => void;
  reject: (err: unknown) => void;
}> = [];

async function performWriteLocalFile(payload: BackupPayload): Promise<string | null> {
  if (isAndroidApp()) {
    return androidWriteBackupFile(JSON.stringify(payload, null, 2));
  }
  const handle = (await loadFileHandle()) as HandleWithPermissions | null;
  if (!handle) return null;
  const perm = handle.queryPermission
    ? await handle.queryPermission({ mode: 'readwrite' })
    : 'granted';
  if (perm !== 'granted') return null;

  const writable = await handle.createWritable();
  await writable.write(JSON.stringify(payload, null, 2));
  await writable.close();
  return handle.name;
}

export function writeLocalFile(payload: BackupPayload): Promise<string | null> {
  return new Promise((resolve, reject) => {
    pendingLocalPayload = payload;
    pendingLocalResolvers.push({ resolve, reject });

    if (isWritingLocal) return;

    const drain = async () => {
      isWritingLocal = true;
      try {
        while (pendingLocalPayload) {
          const nextPayload = pendingLocalPayload;
          const batchResolvers = pendingLocalResolvers;
          pendingLocalPayload = null;
          pendingLocalResolvers = [];
          try {
            const name = await performWriteLocalFile(nextPayload);
            batchResolvers.forEach((r) => r.resolve(name));
          } catch (err) {
            batchResolvers.forEach((r) => r.reject(err));
          }
        }
      } finally {
        isWritingLocal = false;
      }
    };

    void drain();
  });
}

export async function chooseNewLocalFile(payload: BackupPayload): Promise<string> {
  if (isAndroidApp()) {
    return androidPickCreateBackupFile(JSON.stringify(payload, null, 2), 'sumi-kanji-backup.json');
  }
  const w = window as FilePickerWindow;
  if (!w.showSaveFilePicker) {
    throw new Error('Браузер не поддерживает прямой выбор файла. Используйте экспорт JSON.');
  }
  const handle = await w.showSaveFilePicker({
    suggestedName: 'sumi-kanji-backup.json',
    types: [
      {
        description: 'Sumi Kanji Backup (JSON)',
        accept: { 'application/json': ['.json'] },
      },
    ],
  });
  await saveFileHandle(handle);
  const writable = await handle.createWritable();
  await writable.write(JSON.stringify(payload, null, 2));
  await writable.close();
  return handle.name;
}

export async function openExistingLocalFile(): Promise<{
  payload: BackupPayload | null;
  fileName: string;
}> {
  if (isAndroidApp()) {
    const res = await androidPickOpenBackupFile();
    const parsed =
      res.content && res.content.trim()
        ? normalizeBackupPayload(JSON.parse(res.content))
        : null;
    return { payload: parsed, fileName: res.fileName };
  }
  const w = window as FilePickerWindow;
  if (!w.showOpenFilePicker) {
    throw new Error('Браузер не поддерживает прямой выбор файла. Используйте импорт JSON.');
  }
  const [handle] = await w.showOpenFilePicker({
    multiple: false,
    types: [
      {
        description: 'Sumi Kanji Backup (JSON)',
        accept: { 'application/json': ['.json'] },
      },
    ],
  });
  await saveFileHandle(handle);
  const file = await handle.getFile();
  const text = await file.text();
  const parsed = text.trim() ? normalizeBackupPayload(JSON.parse(text)) : null;
  return { payload: parsed, fileName: handle.name };
}

export async function clearSavedLocalFile(): Promise<void> {
  if (isAndroidApp()) {
    androidClearBackupFile();
    return;
  }
  await saveFileHandle(null);
}

export function exportBackupDownload(payload: BackupPayload, fileName = 'sumi-kanji-backup.json'): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function importBackupFromFile(file: File): Promise<BackupPayload> {
  const text = await file.text();
  const parsed = normalizeBackupPayload(JSON.parse(text));
  if (!parsed) {
    throw new Error('Неверный формат файла резервной копии Sumi.');
  }
  return parsed;
}

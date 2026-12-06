import { createEmptyBackup, DEFAULT_SETTINGS, DEFAULT_STATS, type BackupPayload } from '../types/kanji';

const DB_NAME = 'sumi-db';
const DB_VERSION = 1;
const STORE_STATE = 'state';
const STORE_HANDLES = 'handles';
const STATE_KEY = 'backup-payload';
const HANDLE_KEY = 'backup-file';
const LS_FALLBACK_KEY = 'sumi-kanji-backup-v1';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_STATE)) {
        db.createObjectStore(STORE_STATE);
      }
      if (!db.objectStoreNames.contains(STORE_HANDLES)) {
        db.createObjectStore(STORE_HANDLES);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function normalizeBackupPayload(raw: unknown): BackupPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<BackupPayload>;
  if (obj.app !== 'sumi-kanji' && typeof obj.progress !== 'object') return null;

  return {
    version: 1,
    app: 'sumi-kanji',
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
    ...(typeof obj.resetAt === 'number' ? { resetAt: obj.resetAt } : {}),
    settings: {
      ...DEFAULT_SETTINGS,
      ...(obj.settings || {}),
    },
    stats: {
      ...DEFAULT_STATS,
      ...(obj.stats || {}),
      daily: { ...(obj.stats?.daily || {}) },
    },
    progress: { ...(obj.progress || {}) },
  };
}

export function loadSyncSnapshot(): BackupPayload {
  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (raw) {
      const parsed = normalizeBackupPayload(JSON.parse(raw));
      if (parsed) return parsed;
    }
  } catch {
    // ignore corrupted localStorage
  }
  return createEmptyBackup();
}

export async function loadLocalState(): Promise<BackupPayload> {
  const lsPayload = loadSyncSnapshot();
  if (typeof indexedDB === 'undefined') return lsPayload;

  try {
    const db = await openDb();
    const idbData = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE_STATE, 'readonly');
      const req = tx.objectStore(STORE_STATE).get(STATE_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const parsed = normalizeBackupPayload(idbData);
    if (parsed && parsed.updatedAt >= lsPayload.updatedAt) {
      return parsed;
    }
  } catch {
    // fallback to localStorage
  }
  return lsPayload;
}

export async function saveLocalState(payload: BackupPayload): Promise<void> {
  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(payload));
  } catch {
    // ignore quota errors
  }

  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_STATE, 'readwrite');
      const req = tx.objectStore(STORE_STATE).put(payload, STATE_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore IDB errors
  }
}

export async function saveFileHandle(handle: FileSystemFileHandle | null): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_HANDLES, 'readwrite');
    const store = tx.objectStore(STORE_HANDLES);
    const req = handle ? store.put(handle, HANDLE_KEY) : store.delete(HANDLE_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function loadFileHandle(): Promise<FileSystemFileHandle | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openDb();
    const res = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE_HANDLES, 'readonly');
      const req = tx.objectStore(STORE_HANDLES).get(HANDLE_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return (res as FileSystemFileHandle) || null;
  } catch {
    return null;
  }
}

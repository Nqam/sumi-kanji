import {
  createEmptyBackup,
  DEFAULT_SETTINGS,
  DEFAULT_STATS,
  type BackupPayload,
  type DailyStat,
  type KanjiProgress,
  type KanjiStatus,
} from '../types/kanji';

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

function normalizeStatus(st: unknown): KanjiStatus {
  return st === 'learning' || st === 'mastered' || st === 'known' ? st : 'new';
}

function sanitizeKanjiProgress(raw: unknown): KanjiProgress | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Partial<KanjiProgress>;
  return {
    ...(raw as Record<string, unknown>),
    status: normalizeStatus(p.status),
    drawAttempts: typeof p.drawAttempts === 'number' && Number.isFinite(p.drawAttempts) ? p.drawAttempts : 0,
    drawSuccess: typeof p.drawSuccess === 'number' && Number.isFinite(p.drawSuccess) ? p.drawSuccess : 0,
    drawBestScore: typeof p.drawBestScore === 'number' && Number.isFinite(p.drawBestScore) ? p.drawBestScore : 0,
    quizAttempts: typeof p.quizAttempts === 'number' && Number.isFinite(p.quizAttempts) ? p.quizAttempts : 0,
    quizSuccess: typeof p.quizSuccess === 'number' && Number.isFinite(p.quizSuccess) ? p.quizSuccess : 0,
    streak: typeof p.streak === 'number' && Number.isFinite(p.streak) ? p.streak : 0,
    masteryDraws: typeof p.masteryDraws === 'number' && Number.isFinite(p.masteryDraws) ? p.masteryDraws : 0,
    lastReviewed: typeof p.lastReviewed === 'number' && Number.isFinite(p.lastReviewed) ? p.lastReviewed : 0,
    updatedAt: typeof p.updatedAt === 'number' && Number.isFinite(p.updatedAt) ? p.updatedAt : 0,
  };
}

function sanitizeDailyStat(raw: unknown): DailyStat {
  if (!raw || typeof raw !== 'object') {
    return { tasks: 0, correct: 0, lessons: 0 };
  }
  const d = raw as Partial<DailyStat>;
  return {
    tasks: typeof d.tasks === 'number' && Number.isFinite(d.tasks) ? d.tasks : 0,
    correct: typeof d.correct === 'number' && Number.isFinite(d.correct) ? d.correct : 0,
    lessons: typeof d.lessons === 'number' && Number.isFinite(d.lessons) ? d.lessons : 0,
    ...(Array.isArray(d.studiedKanji)
      ? { studiedKanji: d.studiedKanji.filter((x): x is string => typeof x === 'string') }
      : {}),
    ...(Array.isArray(d.masteredKanji)
      ? { masteredKanji: d.masteredKanji.filter((x): x is string => typeof x === 'string') }
      : {}),
  };
}

export function normalizeBackupPayload(raw: unknown): BackupPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<BackupPayload>;
  if (obj.app !== 'sumi-kanji' && typeof obj.progress !== 'object') return null;

  const cleanProgress: Record<string, KanjiProgress> = {};
  if (obj.progress && typeof obj.progress === 'object') {
    for (const [k, v] of Object.entries(obj.progress)) {
      const sanitized = sanitizeKanjiProgress(v);
      if (sanitized) cleanProgress[k] = sanitized;
    }
  }

  const cleanDaily: Record<string, DailyStat> = {};
  if (obj.stats?.daily && typeof obj.stats.daily === 'object') {
    for (const [date, dVal] of Object.entries(obj.stats.daily)) {
      cleanDaily[date] = sanitizeDailyStat(dVal);
    }
  }

  return {
    version: 1,
    app: 'sumi-kanji',
    updatedAt: typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : Date.now(),
    ...(typeof obj.resetAt === 'number' && Number.isFinite(obj.resetAt) ? { resetAt: obj.resetAt } : {}),
    settings: {
      ...DEFAULT_SETTINGS,
      ...(obj.settings && typeof obj.settings === 'object' ? obj.settings : {}),
    },
    stats: {
      ...DEFAULT_STATS,
      ...(obj.stats && typeof obj.stats === 'object' ? obj.stats : {}),
      daily: cleanDaily,
    },
    progress: cleanProgress,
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

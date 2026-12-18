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

let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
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
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => {
        cachedDbPromise = null;
      };
      db.onversionchange = () => {
        db.close();
        cachedDbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      cachedDbPromise = null;
      reject(req.error);
    };
  });
  return cachedDbPromise;
}

function normalizeStatus(st: unknown): KanjiStatus {
  return st === 'learning' || st === 'mastered' || st === 'known' ? st : 'new';
}

function nonNegInt(val: unknown, fallback = 0): number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? val : fallback;
}

function sanitizeKanjiProgress(raw: unknown): KanjiProgress | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const p = raw as Partial<KanjiProgress>;
  return {
    ...(raw as Record<string, unknown>),
    status: normalizeStatus(p.status),
    drawAttempts: nonNegInt(p.drawAttempts),
    drawSuccess: nonNegInt(p.drawSuccess),
    drawBestScore: Math.min(100, nonNegInt(p.drawBestScore)),
    quizAttempts: nonNegInt(p.quizAttempts),
    quizSuccess: nonNegInt(p.quizSuccess),
    streak: nonNegInt(p.streak),
    masteryDraws: nonNegInt(p.masteryDraws),
    lastReviewed: nonNegInt(p.lastReviewed),
    updatedAt: nonNegInt(p.updatedAt),
  };
}

function sanitizeDailyStat(raw: unknown): DailyStat {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { tasks: 0, correct: 0, lessons: 0 };
  }
  const d = raw as Partial<DailyStat>;
  const tasks = nonNegInt(d.tasks);
  return {
    tasks,
    correct: Math.min(tasks, nonNegInt(d.correct)),
    lessons: nonNegInt(d.lessons),
    ...(Array.isArray(d.studiedKanji)
      ? { studiedKanji: d.studiedKanji.filter((x): x is string => typeof x === 'string') }
      : {}),
    ...(Array.isArray(d.masteredKanji)
      ? { masteredKanji: d.masteredKanji.filter((x): x is string => typeof x === 'string') }
      : {}),
  };
}

export function normalizeBackupPayload(raw: unknown): BackupPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Partial<BackupPayload>;
  const hasValidProgressObj =
    Boolean(obj.progress) && typeof obj.progress === 'object' && !Array.isArray(obj.progress);
  if (obj.app !== 'sumi-kanji' && !hasValidProgressObj) return null;

  const cleanProgress: Record<string, KanjiProgress> = {};
  if (hasValidProgressObj) {
    for (const [k, v] of Object.entries(obj.progress!)) {
      const sanitized = sanitizeKanjiProgress(v);
      if (sanitized) cleanProgress[k] = sanitized;
    }
  }

  const cleanDaily: Record<string, DailyStat> = {};
  if (obj.stats?.daily && typeof obj.stats.daily === 'object' && !Array.isArray(obj.stats.daily)) {
    for (const [date, dVal] of Object.entries(obj.stats.daily)) {
      cleanDaily[date] = sanitizeDailyStat(dVal);
    }
  }

  const rawStats =
    obj.stats && typeof obj.stats === 'object' && !Array.isArray(obj.stats)
      ? (obj.stats as Partial<BackupPayload['stats']>)
      : {};
  const totalTasks = nonNegInt(rawStats.totalTasks);
  const drawAttempts = nonNegInt(rawStats.drawAttempts);
  const quizAttempts = nonNegInt(rawStats.quizAttempts);

  return {
    version: 1,
    app: 'sumi-kanji',
    updatedAt: nonNegInt(obj.updatedAt, 0),
    ...(typeof obj.resetAt === 'number' && Number.isFinite(obj.resetAt) && obj.resetAt > 0
      ? { resetAt: obj.resetAt }
      : {}),
    settings: {
      ...DEFAULT_SETTINGS,
      ...(obj.settings && typeof obj.settings === 'object' && !Array.isArray(obj.settings)
        ? obj.settings
        : {}),
    },
    stats: {
      ...DEFAULT_STATS,
      ...rawStats,
      totalTasks,
      totalCorrect: Math.min(totalTasks, nonNegInt(rawStats.totalCorrect)),
      totalLessons: nonNegInt(rawStats.totalLessons),
      drawAttempts,
      drawSuccess: Math.min(drawAttempts, nonNegInt(rawStats.drawSuccess)),
      quizAttempts,
      quizSuccess: Math.min(quizAttempts, nonNegInt(rawStats.quizSuccess)),
      currentStreak: nonNegInt(rawStats.currentStreak),
      bestStreak: nonNegInt(rawStats.bestStreak),
      blitzBestScore: nonNegInt(rawStats.blitzBestScore),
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
      tx.objectStore(STORE_STATE).put(payload, STATE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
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
    if (handle) store.put(handle, HANDLE_KEY);
    else store.delete(HANDLE_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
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

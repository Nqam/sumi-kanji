import type { BackupPayload, DailyStat, KanjiProgress } from '../types/kanji';
import {
  findDriveFileByName,
  getCachedDriveToken,
  isDrivePreviouslyConnected,
  readDriveBackup,
  requestDriveToken,
  writeDriveBackup,
} from './googleDriveSync';
import {
  checkSavedHandle,
  readLocalFile,
  writeLocalFile,
  type LocalHandlePermission,
} from './localFileSync';
import { loadLocalState, saveLocalState } from './storage';

export interface SyncStatusState {
  localFileStatus: LocalHandlePermission;
  localFileName: string;
  localLastSynced: number | null;
  driveConnected: boolean;
  driveOffline: boolean;
  driveFileName: string;
  driveLastSynced: number | null;
  drivePending: boolean;
  lastError: string | null;
}

const PENDING_DRIVE_KEY = 'sumi-gdrive-pending';
const LOCAL_LAST_SYNCED_KEY = 'sumi-local-last-synced';

function setPendingDriveFlag(pending: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (pending) localStorage.setItem(PENDING_DRIVE_KEY, '1');
    else localStorage.removeItem(PENDING_DRIVE_KEY);
  } catch {
    // ignore storage errors
  }
}

function getPendingDriveFlag(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(PENDING_DRIVE_KEY) === '1';
  } catch {
    return false;
  }
}

export function clearPendingDriveFlag(): void {
  setPendingDriveFlag(false);
}

export function applySyncPatch(
  prev: SyncStatusState,
  patch: Partial<SyncStatusState>
): SyncStatusState {
  const next: SyncStatusState = { ...prev, ...patch };
  if (patch.driveConnected === true && patch.driveOffline === undefined) {
    next.driveOffline = false;
  }
  return next;
}

export function getDriveHeaderStatus(
  sync: Pick<SyncStatusState, 'driveConnected' | 'driveOffline'>,
  isOnline: boolean,
  hasClientId: boolean,
  wasPreviouslyConnected: boolean
): 'connected' | 'unavailable' | 'hidden' {
  if (sync.driveConnected && isOnline && !sync.driveOffline) {
    return 'connected';
  }
  if (hasClientId && (sync.driveConnected || sync.driveOffline || wasPreviouslyConnected)) {
    return 'unavailable';
  }
  return 'hidden';
}

function isNavigatorOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

export function loadSavedLocalLastSynced(): number | null {
  try {
    const raw = localStorage.getItem(LOCAL_LAST_SYNCED_KEY);
    if (!raw) return null;
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : null;
  } catch {
    return null;
  }
}

export function saveLocalLastSynced(ts: number | null): void {
  try {
    if (ts !== null && Number.isFinite(ts) && ts > 0) {
      localStorage.setItem(LOCAL_LAST_SYNCED_KEY, String(ts));
    } else {
      localStorage.removeItem(LOCAL_LAST_SYNCED_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Pure merge of two BackupPayloads where `primary` (e.g. Local File) has priority over `secondary` (e.g. Google Drive).
 * - If `primary` has no progress yet and `secondary` does, `secondary` restores progress.
 * - If both have progress, each kanji keeps the newer `updatedAt` (with `primary` winning ties).
 * - Daily stats are merged by max per day and totals are recomputed cleanly.
 */
export function mergeBackups(primary: BackupPayload, secondary: BackupPayload): BackupPayload {
  const effectiveReset = Math.max(primary.resetAt ?? 0, secondary.resetAt ?? 0);

  // If primary was explicitly reset more recently than secondary's last update, respect the reset
  if ((primary.resetAt ?? 0) > secondary.updatedAt) {
    return {
      ...primary,
      resetAt: effectiveReset || undefined,
    };
  }
  // If secondary was explicitly reset more recently than primary's last update, respect the reset
  if ((secondary.resetAt ?? 0) > primary.updatedAt) {
    return {
      ...secondary,
      settings: {
        ...secondary.settings,
        googleClientId: secondary.settings.googleClientId || primary.settings.googleClientId,
        localFileName: primary.settings.localFileName || secondary.settings.localFileName,
      },
      resetAt: effectiveReset || undefined,
    };
  }

  const primaryCount = Object.keys(primary.progress).length;
  const secondaryCount = Object.keys(secondary.progress).length;

  // Untouched fresh device (updatedAt === 0) or empty primary receiving a backup: restore all secondary settings & progress
  if (
    (primary.updatedAt === 0 && secondary.updatedAt > 0) ||
    (primaryCount === 0 && secondaryCount > 0 && secondary.stats.totalTasks >= primary.stats.totalTasks)
  ) {
    return {
      ...secondary,
      ...(effectiveReset ? { resetAt: effectiveReset } : {}),
      settings: {
        ...secondary.settings,
        googleClientId: secondary.settings.googleClientId || primary.settings.googleClientId,
        localFileName: primary.settings.localFileName || secondary.settings.localFileName,
      },
      updatedAt: Math.max(primary.updatedAt, secondary.updatedAt),
    };
  }

  const mergedProgress: Record<string, KanjiProgress> = {};
  for (const [k, sProg] of Object.entries(secondary.progress)) {
    if (sProg.updatedAt > effectiveReset) {
      mergedProgress[k] = sProg;
    }
  }
  for (const [k, pProg] of Object.entries(primary.progress)) {
    if (pProg.updatedAt <= effectiveReset) continue;
    const sProg = mergedProgress[k];
    if (!sProg || pProg.updatedAt >= sProg.updatedAt) {
      mergedProgress[k] = pProg;
    }
  }

  const mergedDaily: Record<string, DailyStat> = {};
  for (const [date, sStat] of Object.entries(secondary.stats.daily)) {
    const tasks = Math.max(0, sStat.tasks);
    mergedDaily[date] = {
      ...sStat,
      tasks,
      correct: Math.min(tasks, Math.max(0, sStat.correct)),
      lessons: Math.max(0, sStat.lessons),
      ...(sStat.studiedKanji ? { studiedKanji: [...sStat.studiedKanji] } : {}),
      ...(sStat.masteredKanji ? { masteredKanji: [...sStat.masteredKanji] } : {}),
    };
  }
  for (const [date, dStat] of Object.entries(primary.stats.daily)) {
    const sStat = mergedDaily[date];
    if (!sStat) {
      const tasks = Math.max(0, dStat.tasks);
      mergedDaily[date] = {
        ...dStat,
        tasks,
        correct: Math.min(tasks, Math.max(0, dStat.correct)),
        lessons: Math.max(0, dStat.lessons),
        ...(dStat.studiedKanji ? { studiedKanji: [...dStat.studiedKanji] } : {}),
        ...(dStat.masteredKanji ? { masteredKanji: [...dStat.masteredKanji] } : {}),
      };
    } else {
      const studiedUnion = Array.from(
        new Set([...(sStat.studiedKanji ?? []), ...(dStat.studiedKanji ?? [])])
      );
      const masteredUnion = Array.from(
        new Set([...(sStat.masteredKanji ?? []), ...(dStat.masteredKanji ?? [])])
      );
      const tasks = Math.max(dStat.tasks, sStat.tasks);
      mergedDaily[date] = {
        tasks,
        correct: Math.min(tasks, Math.max(dStat.correct, sStat.correct)),
        lessons: Math.max(dStat.lessons, sStat.lessons),
        ...(studiedUnion.length > 0 ? { studiedKanji: studiedUnion } : {}),
        ...(masteredUnion.length > 0 ? { masteredKanji: masteredUnion } : {}),
      };
    }
  }

  let totalTasks = 0;
  let totalCorrect = 0;
  let totalLessons = 0;
  for (const d of Object.values(mergedDaily)) {
    totalTasks += d.tasks;
    totalCorrect += d.correct;
    totalLessons += d.lessons;
  }

  const newerIsPrimary = primary.updatedAt >= secondary.updatedAt;
  const baseStats = newerIsPrimary ? primary.stats : secondary.stats;
  const mergedTotalTasks = Math.max(
    primary.stats.totalTasks,
    secondary.stats.totalTasks,
    totalTasks
  );
  const mergedTotalCorrect = Math.min(
    mergedTotalTasks,
    Math.max(primary.stats.totalCorrect, secondary.stats.totalCorrect, totalCorrect)
  );
  const mergedTotalLessons = Math.max(
    primary.stats.totalLessons,
    secondary.stats.totalLessons,
    totalLessons
  );
  const mergedDrawAttempts = Math.max(primary.stats.drawAttempts, secondary.stats.drawAttempts);
  const mergedDrawSuccess = Math.min(
    mergedDrawAttempts,
    Math.max(primary.stats.drawSuccess, secondary.stats.drawSuccess)
  );
  const mergedQuizAttempts = Math.max(primary.stats.quizAttempts, secondary.stats.quizAttempts);
  const mergedQuizSuccess = Math.min(
    mergedQuizAttempts,
    Math.max(primary.stats.quizSuccess, secondary.stats.quizSuccess)
  );

  return {
    version: 1,
    app: 'sumi-kanji',
    updatedAt: Math.max(primary.updatedAt, secondary.updatedAt),
    ...(effectiveReset ? { resetAt: effectiveReset } : {}),
    settings: {
      ...(newerIsPrimary ? secondary.settings : primary.settings),
      ...(newerIsPrimary ? primary.settings : secondary.settings),
      googleClientId:
        (newerIsPrimary ? primary.settings.googleClientId : secondary.settings.googleClientId) ||
        primary.settings.googleClientId ||
        secondary.settings.googleClientId,
      localFileName: primary.settings.localFileName || secondary.settings.localFileName,
    },
    stats: {
      ...baseStats,
      totalTasks: mergedTotalTasks,
      totalCorrect: mergedTotalCorrect,
      totalLessons: mergedTotalLessons,
      drawAttempts: mergedDrawAttempts,
      drawSuccess: mergedDrawSuccess,
      quizAttempts: mergedQuizAttempts,
      quizSuccess: mergedQuizSuccess,
      daily: mergedDaily,
      bestStreak: Math.max(primary.stats.bestStreak, secondary.stats.bestStreak),
      blitzBestScore: Math.max(
        primary.stats.blitzBestScore ?? 0,
        secondary.stats.blitzBestScore ?? 0
      ),
    },
    progress: mergedProgress,
  };
}

/**
 * Restore an explicitly imported backup file on top of the current state,
 * clearing any older local resetAt tombstone so explicit imports always succeed.
 */
export function restoreImportedBackup(
  imported: BackupPayload,
  current: BackupPayload,
  fileName?: string
): BackupPayload {
  const baseCurrent: BackupPayload = { ...current, resetAt: undefined };
  const merged = mergeBackups(imported, baseCurrent);
  const { resetAt: _ignoredReset, ...rest } = merged;
  return {
    ...rest,
    updatedAt: Math.max(merged.updatedAt, Date.now()),
    settings: {
      ...merged.settings,
      localFileName: fileName || merged.settings.localFileName,
    },
  };
}

let driveDebounceTimer: number | null = null;

export async function initializeSync(): Promise<{
  payload: BackupPayload;
  sync: SyncStatusState;
}> {
  let payload = await loadLocalState();
  const handleCheck = await checkSavedHandle();

  const online = isNavigatorOnline();
  const drivePreviouslyConnected = Boolean(getCachedDriveToken()) || isDrivePreviouslyConnected();
  const driveConfigured = Boolean(payload.settings.googleClientId && drivePreviouslyConnected);

  const sync: SyncStatusState = {
    localFileStatus: handleCheck.status,
    localFileName: handleCheck.fileName || payload.settings.localFileName,
    localLastSynced: payload.settings.localFileName ? loadSavedLocalLastSynced() : null,
    driveConnected: Boolean(getCachedDriveToken()) && online,
    driveOffline: driveConfigured && !online,
    driveFileName: payload.settings.driveFileName,
    driveLastSynced: null,
    drivePending: getPendingDriveFlag(),
    lastError: null,
  };

  // 1. Priority #1: Local File (always read if granted, online or offline)
  if (handleCheck.status === 'granted') {
    try {
      const fileRes = await readLocalFile();
      if (fileRes?.payload) {
        payload = mergeBackups(fileRes.payload, payload);
        await saveLocalState(payload);
        sync.localLastSynced = Date.now();
        saveLocalLastSynced(sync.localLastSynced);
      } else if (fileRes && !fileRes.payload) {
        // File exists but is empty -> write current local state
        await writeLocalFile(payload);
        sync.localLastSynced = Date.now();
        saveLocalLastSynced(sync.localLastSynced);
      }
    } catch (err) {
      sync.lastError = err instanceof Error ? err.message : 'Ошибка чтения локального файла';
    }
  }

  // 2. Priority #2: Google Drive (only when online & configured)
  if (online && driveConfigured) {
    try {
      const token = await requestDriveToken(payload.settings.googleClientId, true);
      sync.driveConnected = true;
      sync.driveOffline = false;
      let targetFileId = payload.settings.driveFileId;
      if (!targetFileId) {
        const existing = await findDriveFileByName(
          token,
          payload.settings.driveFolderId,
          payload.settings.driveFileName
        );
        if (existing) {
          targetFileId = existing.id;
          payload.settings.driveFileId = existing.id;
          payload.settings.driveFileName = existing.name;
        }
      }
      let drivePayload: BackupPayload | null = null;
      if (targetFileId) {
        drivePayload = await readDriveBackup(token, targetFileId);
        if (drivePayload) {
          payload = mergeBackups(payload, drivePayload);
          payload.settings.driveFileId = targetFileId;
          await saveLocalState(payload);
          if (handleCheck.status === 'granted') {
            await writeLocalFile(payload);
          }
        }
      }
      const localNewerThanDrive = !drivePayload || payload.updatedAt > drivePayload.updatedAt;
      if (sync.drivePending || !payload.settings.driveFileId || localNewerThanDrive) {
        const ref = await writeDriveBackup(
          token,
          {
            fileId: payload.settings.driveFileId,
            folderId: payload.settings.driveFolderId,
            fileName: payload.settings.driveFileName,
          },
          payload
        );
        payload.settings.driveFileId = ref.id;
        payload.settings.driveFileName = ref.name;
        await saveLocalState(payload);
        if (handleCheck.status === 'granted') {
          await writeLocalFile(payload);
        }
        setPendingDriveFlag(false);
        sync.drivePending = false;
      }
      sync.driveLastSynced = Date.now();
    } catch {
      // Silent auth or network failure: mark Drive unavailable without error spam
      sync.driveConnected = false;
      sync.driveOffline = true;
    }
  }

  return { payload, sync };
}

export async function persistProgressChange(
  payload: BackupPayload,
  immediate: boolean,
  onSyncUpdate?: (patch: Partial<SyncStatusState>) => void,
  options?: { skipDrive?: boolean }
): Promise<BackupPayload> {
  const stamped: BackupPayload = {
    ...payload,
    updatedAt: Date.now(),
  };

  // Always save to IndexedDB + localStorage first (for offline continuation)
  await saveLocalState(stamped);

  // Priority #1: Local file (identical JSON)
  try {
    const writtenName = await writeLocalFile(stamped);
    if (writtenName) {
      const now = Date.now();
      saveLocalLastSynced(now);
      onSyncUpdate?.({ localLastSynced: now, localFileStatus: 'granted', lastError: null });
    }
  } catch (err) {
    onSyncUpdate?.({
      lastError: err instanceof Error ? err.message : 'Ошибка записи в локальный файл',
    });
  }

  if (options?.skipDrive) {
    return stamped;
  }

  // Priority #2: Google Drive (identical JSON)
  const token = getCachedDriveToken();
  const online = isNavigatorOnline();
  const driveConfigured = Boolean(
    stamped.settings.googleClientId && (token || isDrivePreviouslyConnected())
  );

  if (!online) {
    if (driveConfigured) {
      setPendingDriveFlag(true);
      onSyncUpdate?.({ drivePending: true, driveOffline: true });
    }
    return stamped;
  }

  if (token) {
    const pushDrive = async () => {
      if (!isNavigatorOnline()) {
        setPendingDriveFlag(true);
        onSyncUpdate?.({ drivePending: true, driveOffline: true });
        return;
      }
      try {
        const ref = await writeDriveBackup(
          token,
          {
            fileId: stamped.settings.driveFileId,
            folderId: stamped.settings.driveFolderId,
            fileName: stamped.settings.driveFileName,
          },
          stamped
        );
        if (!stamped.settings.driveFileId) {
          stamped.settings.driveFileId = ref.id;
          stamped.settings.driveFileName = ref.name;
          await saveLocalState(stamped);
          try {
            await writeLocalFile(stamped);
          } catch {
            // ignore local mirror error
          }
        }
        setPendingDriveFlag(false);
        onSyncUpdate?.({
          driveLastSynced: Date.now(),
          drivePending: false,
          driveOffline: false,
          driveConnected: true,
        });
      } catch (err) {
        setPendingDriveFlag(true);
        const isNetwork = !isNavigatorOnline() || err instanceof TypeError;
        onSyncUpdate?.({
          drivePending: true,
          driveOffline: isNetwork,
          ...(isNetwork
            ? {}
            : {
                lastError:
                  err instanceof Error ? err.message : 'Ошибка синхронизации с Google Диском',
              }),
        });
      }
    };

    if (driveDebounceTimer !== null) {
      window.clearTimeout(driveDebounceTimer);
      driveDebounceTimer = null;
    }

    // Mark pending immediately so closing the tab during debounce never drops the sync flag
    setPendingDriveFlag(true);
    onSyncUpdate?.({ drivePending: true });

    if (immediate) {
      await pushDrive();
    } else {
      driveDebounceTimer = window.setTimeout(() => {
        void pushDrive();
      }, 1500);
    }
  } else if (driveConfigured) {
    setPendingDriveFlag(true);
    onSyncUpdate?.({ drivePending: true, driveOffline: true });
  }

  return stamped;
}

export async function flushPendingDriveSync(
  payload: BackupPayload,
  onSyncUpdate?: (patch: Partial<SyncStatusState>) => void
): Promise<void> {
  if (!getPendingDriveFlag()) return;
  if (!isNavigatorOnline()) {
    onSyncUpdate?.({ driveOffline: true });
    return;
  }
  const token = getCachedDriveToken();
  if (!token) {
    onSyncUpdate?.({ driveOffline: true });
    return;
  }

  if (driveDebounceTimer !== null) {
    window.clearTimeout(driveDebounceTimer);
    driveDebounceTimer = null;
  }

  try {
    const ref = await writeDriveBackup(
      token,
      {
        fileId: payload.settings.driveFileId,
        folderId: payload.settings.driveFolderId,
        fileName: payload.settings.driveFileName,
      },
      payload
    );
    if (!payload.settings.driveFileId) {
      payload.settings.driveFileId = ref.id;
      payload.settings.driveFileName = ref.name;
      await saveLocalState(payload);
      try {
        await writeLocalFile(payload);
      } catch {
        // ignore local mirror error
      }
    }
    setPendingDriveFlag(false);
    onSyncUpdate?.({
      driveLastSynced: Date.now(),
      drivePending: false,
      driveOffline: false,
      driveConnected: true,
    });
  } catch {
    // keep pending flag silently for next online/startup
    onSyncUpdate?.({ driveOffline: true });
  }
}

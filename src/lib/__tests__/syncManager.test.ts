import { describe, expect, it } from 'vitest';
import { createEmptyBackup, DEFAULT_SETTINGS, type KanjiProgress } from '../../types/kanji';
import { getDisplayStreak, getLocalDateKey } from '../progressUpdater';
import { normalizeBackupPayload } from '../storage';
import {
  applySyncPatch,
  getDriveHeaderStatus,
  mergeBackups,
  persistProgressChange,
  restoreImportedBackup,
  type SyncStatusState,
} from '../syncManager';

function makeProg(status: KanjiProgress['status'], updatedAt: number): KanjiProgress {
  return {
    status,
    drawAttempts: 1,
    drawSuccess: 1,
    drawBestScore: 88,
    quizAttempts: 1,
    quizSuccess: 1,
    streak: 1,
    lastReviewed: updatedAt,
    updatedAt,
  };
}

describe('syncManager mergeBackups', () => {
  it('restores progress from secondary (Google Drive) when primary is empty', () => {
    const local = createEmptyBackup(1000);
    const drive = createEmptyBackup(2000);
    drive.progress['日'] = makeProg('mastered', 2000);
    drive.stats.totalTasks = 4;
    drive.stats.totalCorrect = 4;

    const merged = mergeBackups(local, drive);
    expect(merged.progress['日']?.status).toBe('mastered');
    expect(merged.stats.totalTasks).toBe(4);
  });

  it('gives primary (local file) priority on equal timestamps and merges distinct kanji', () => {
    const local = createEmptyBackup(5000);
    local.progress['日'] = makeProg('known', 5000);
    local.progress['月'] = makeProg('learning', 4000);

    const drive = createEmptyBackup(5000);
    drive.progress['日'] = makeProg('learning', 5000);
    drive.progress['火'] = makeProg('mastered', 6000);

    const merged = mergeBackups(local, drive);
    expect(merged.progress['日']?.status).toBe('known');
    expect(merged.progress['月']?.status).toBe('learning');
    expect(merged.progress['火']?.status).toBe('mastered');
  });

  it('respects resetAt tombstone so older cloud backups do not resurrect wiped progress', () => {
    const localReset = createEmptyBackup(8000);
    localReset.resetAt = 8000;

    const olderDrive = createEmptyBackup(5000);
    olderDrive.progress['日'] = makeProg('mastered', 5000);
    olderDrive.stats.totalTasks = 10;

    const merged = mergeBackups(localReset, olderDrive);
    expect(Object.keys(merged.progress)).toHaveLength(0);
    expect(merged.stats.totalTasks).toBe(0);
    expect(merged.resetAt).toBe(8000);
  });

  it('computes active display streak accurately when days are skipped', () => {
    const now = new Date('2026-12-06T12:00:00').getTime();
    const today = getLocalDateKey(now);
    const twoDaysAgo = getLocalDateKey(now - 2 * 86_400_000);

    const active = createEmptyBackup(now);
    active.stats.currentStreak = 5;
    active.stats.lastStudyDate = today;
    expect(getDisplayStreak(active.stats, now)).toBe(5);

    const stale = createEmptyBackup(now);
    stale.stats.currentStreak = 5;
    stale.stats.lastStudyDate = twoDaysAgo;
    expect(getDisplayStreak(stale.stats, now)).toBe(0);
  });

  it('saves and restores every single UserSettings field onto a fresh device', () => {
    const freshDevice = createEmptyBackup(); // untouched updatedAt: 0
    const fullBackup = createEmptyBackup(5000);
    fullBackup.settings = {
      ...DEFAULT_SETTINGS,
      sortMode: 'jlpt',
      lessonSize: 8,
      theme: 'dark',
      kanjiFont: 'brush',
      fontScale: 'large',
      strokeAnimSpeed: 'fast',
      autoAdvanceChoice: true,
      showReadingsInDraw: false,
      hapticsEnabled: false,
      showGhostInPractice: true,
      showStrokeCountHint: false,
      reviewIncludeKnown: false,
      reviewIncludeLearned: true,
      reviewIncludeNew: true,
      reviewExerciseMode: 'draw',
      reviewCount: 20,
      reviewScopeId: 'jlpt-5',
      googleClientId: '123-abc.apps.googleusercontent.com',
      driveFolderId: 'folder-1',
      driveFolderName: 'Sumi',
      driveFileId: 'file-1',
      driveFileName: 'my-backup.json',
      localFileName: 'local-sumi.json',
    };

    // Even with 0 learned kanji (settings-only backup), restoring onto fresh device keeps all settings
    const merged = mergeBackups(freshDevice, fullBackup);
    expect(merged.settings).toEqual(fullBackup.settings);

    // JSON round-trip via normalizeBackupPayload preserves every key of DEFAULT_SETTINGS
    const reparsed = normalizeBackupPayload(JSON.parse(JSON.stringify(merged)));
    expect(reparsed).not.toBeNull();
    expect(reparsed!.settings).toEqual(fullBackup.settings);
    expect(Object.keys(reparsed!.settings).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
  });

  it('merges blitzBestScore by taking the maximum', () => {
    const a = createEmptyBackup(1000);
    a.stats.blitzBestScore = 120;
    const b = createEmptyBackup(2000);
    b.stats.blitzBestScore = 240;

    expect(mergeBackups(a, b).stats.blitzBestScore).toBe(240);
    expect(mergeBackups(b, a).stats.blitzBestScore).toBe(240);
  });

  it('restoreImportedBackup restores progress even after a newer local reset', () => {
    const imported = createEmptyBackup(1000);
    imported.progress['一'] = {
      status: 'mastered',
      drawAttempts: 2,
      drawSuccess: 2,
      drawBestScore: 95,
      quizAttempts: 2,
      quizSuccess: 2,
      streak: 3,
      lastReviewed: 1000,
      updatedAt: 1000,
    };

    const currentAfterReset = createEmptyBackup(5000);
    currentAfterReset.resetAt = 5000;

    const restored = restoreImportedBackup(imported, currentAfterReset, 'my-backup.json');
    expect(restored.progress['一']?.status).toBe('mastered');
    expect(restored.settings.localFileName).toBe('my-backup.json');
    expect(restored.resetAt).toBeUndefined();
  });

  it('marks driveOffline and drivePending silently without lastError when offline', async () => {
    const originalNav = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: false },
      configurable: true,
    });
    const prevStorage = globalThis.localStorage;
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      },
      configurable: true,
    });
    store.set('sumi-gdrive-connected', '1');

    try {
      const payload = createEmptyBackup(1000);
      payload.settings.googleClientId = 'client-123';
      const patches: Array<Partial<SyncStatusState>> = [];
      await persistProgressChange(payload, true, (p) => patches.push(p));

      expect(patches.some((p) => p.driveOffline === true && p.drivePending === true)).toBe(true);
      expect(patches.some((p) => Boolean(p.lastError))).toBe(false);
    } finally {
      Object.defineProperty(globalThis, 'navigator', { value: originalNav, configurable: true });
      Object.defineProperty(globalThis, 'localStorage', { value: prevStorage, configurable: true });
    }
  });

  it('normalizes legacy v1.0.0 and future backups while preserving progress and merging daily kanji arrays', () => {
    // Legacy v1.0.0 payload missing newer settings, masteryDraws, and daily studiedKanji/masteredKanji
    const legacyRaw = {
      version: 1,
      app: 'sumi-kanji',
      updatedAt: 2000,
      settings: { sortMode: 'jlpt' },
      stats: {
        totalTasks: 4,
        totalCorrect: 3,
        daily: { '2026-12-01': { tasks: 4, correct: 3, lessons: 1 } },
      },
      progress: {
        '一': { status: 'mastered', drawAttempts: 2, drawSuccess: 2, lastReviewed: 2000, updatedAt: 2000 },
      },
    };
    const normalizedLegacy = normalizeBackupPayload(legacyRaw);
    expect(normalizedLegacy).not.toBeNull();
    expect(normalizedLegacy!.settings.reviewPoolMode).toBe(DEFAULT_SETTINGS.reviewPoolMode);
    expect(normalizedLegacy!.progress['一'].masteryDraws).toBe(0);
    expect(normalizedLegacy!.progress['一'].status).toBe('mastered');

    // Future version payload with extra unknown keys
    const futureRaw = {
      version: 3,
      app: 'sumi-kanji',
      updatedAt: 3000,
      settings: { sortMode: 'grade', futureSetting: true },
      stats: {
        daily: {
          '2026-12-09': {
            tasks: 5,
            correct: 5,
            lessons: 1,
            studiedKanji: ['日', '月'],
            masteredKanji: ['日'],
          },
        },
      },
      progress: {
        '日': { status: 'learning', drawAttempts: 1, drawSuccess: 1, masteryDraws: 1, futureTag: 'ok', updatedAt: 3000 },
      },
    };
    const normalizedFuture = normalizeBackupPayload(futureRaw);
    expect(normalizedFuture).not.toBeNull();
    expect((normalizedFuture!.progress['日'] as unknown as { futureTag?: string }).futureTag).toBe('ok');

    const secondary = createEmptyBackup(2500);
    secondary.stats.daily['2026-12-09'] = {
      tasks: 3,
      correct: 2,
      lessons: 0,
      studiedKanji: ['月', '火'],
      masteredKanji: ['火'],
    };
    const merged = mergeBackups(normalizedFuture!, secondary);
    expect(merged.stats.daily['2026-12-09'].studiedKanji?.sort()).toEqual(['日', '月', '火'].sort());
    expect(merged.stats.daily['2026-12-09'].masteredKanji?.sort()).toEqual(['日', '火'].sort());
  });

  it('keeps max draw/quiz counters and clamps correct <= tasks when merging backups', () => {
    const a = createEmptyBackup(2000);
    a.stats.drawAttempts = 10;
    a.stats.drawSuccess = 12;
    a.stats.quizAttempts = 5;
    a.stats.quizSuccess = 4;
    a.stats.totalTasks = 15;
    a.stats.totalCorrect = 20;
    a.stats.daily['2026-12-09'] = { tasks: 8, correct: 10, lessons: 1 };

    const b = createEmptyBackup(3000);
    b.stats.drawAttempts = 6;
    b.stats.drawSuccess = 5;
    b.stats.quizAttempts = 9;
    b.stats.quizSuccess = 8;
    b.stats.totalTasks = 12;
    b.stats.totalCorrect = 10;
    b.stats.daily['2026-12-09'] = { tasks: 5, correct: 5, lessons: 0 };

    const merged = mergeBackups(a, b);
    expect(merged.stats.drawAttempts).toBe(10);
    expect(merged.stats.drawSuccess).toBe(10);
    expect(merged.stats.quizAttempts).toBe(9);
    expect(merged.stats.quizSuccess).toBe(8);
    expect(merged.stats.totalTasks).toBe(15);
    expect(merged.stats.totalCorrect).toBe(15);
    expect(merged.stats.daily['2026-12-09'].tasks).toBe(8);
    expect(merged.stats.daily['2026-12-09'].correct).toBe(8);
  });

  it('clears driveOffline on connect and transitions Drive header status cleanly', () => {
    const coldStart: SyncStatusState = {
      localFileStatus: 'none',
      localFileName: '',
      localLastSynced: null,
      driveConnected: false,
      driveOffline: true,
      driveFileName: 'sumi-kanji-backup.json',
      driveLastSynced: null,
      drivePending: true,
      lastError: null,
    };
    expect(getDriveHeaderStatus(coldStart, true, true, true)).toBe('unavailable');

    const connected = applySyncPatch(coldStart, {
      driveConnected: true,
      driveLastSynced: 12345,
      drivePending: false,
    });
    expect(connected.driveOffline).toBe(false);
    expect(getDriveHeaderStatus(connected, true, true, true)).toBe('connected');
    expect(getDriveHeaderStatus(connected, false, true, true)).toBe('unavailable');

    const disconnected = applySyncPatch(connected, {
      driveConnected: false,
      driveOffline: false,
      drivePending: false,
      driveLastSynced: null,
    });
    expect(getDriveHeaderStatus(disconnected, true, true, false)).toBe('hidden');
  });

  it('rejects malformed backup payloads with null or array progress', () => {
    expect(normalizeBackupPayload({ progress: null })).toBeNull();
    expect(normalizeBackupPayload({ progress: [] })).toBeNull();
    expect(normalizeBackupPayload([])).toBeNull();
  });
});

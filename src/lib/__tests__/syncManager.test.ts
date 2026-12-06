import { describe, expect, it } from 'vitest';
import { createEmptyBackup, type KanjiProgress } from '../../types/kanji';
import { getDisplayStreak, getLocalDateKey } from '../progressUpdater';
import { mergeBackups } from '../syncManager';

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
});

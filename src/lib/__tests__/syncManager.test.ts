import { describe, expect, it } from 'vitest';
import { createEmptyBackup, type KanjiProgress } from '../../types/kanji';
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
});

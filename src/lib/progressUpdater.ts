import type { BackupPayload, GlobalStats, KanjiProgress, KanjiStatus } from '../types/kanji';

export function getLocalDateKey(ts = Date.now()): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getPreviousDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() - 1);
  return getLocalDateKey(dt.getTime());
}

/**
 * Return the active study streak for UI display: 0 if the user missed yesterday and hasn't studied today yet.
 */
export function getDisplayStreak(stats: GlobalStats, now = Date.now()): number {
  if (!stats.lastStudyDate || stats.currentStreak <= 0) return 0;
  const today = getLocalDateKey(now);
  if (stats.lastStudyDate === today || stats.lastStudyDate === getPreviousDateKey(today)) {
    return stats.currentStreak;
  }
  return 0;
}

export function getOrCreateKanjiProgress(
  progress: Record<string, KanjiProgress>,
  kanji: string
): KanjiProgress {
  return (
    progress[kanji] || {
      status: 'new',
      drawAttempts: 0,
      drawSuccess: 0,
      drawBestScore: 0,
      quizAttempts: 0,
      quizSuccess: 0,
      streak: 0,
      masteryDraws: 0,
      lastReviewed: 0,
      updatedAt: 0,
    }
  );
}

export function setKanjiStatus(
  payload: BackupPayload,
  kanji: string,
  status: KanjiStatus
): BackupPayload {
  const now = Date.now();
  const prev = getOrCreateKanjiProgress(payload.progress, kanji);
  const next: KanjiProgress = {
    ...prev,
    status,
    masteryDraws: status === 'new' ? 0 : prev.masteryDraws ?? 0,
    lastReviewed: status === 'new' ? 0 : now,
    updatedAt: now,
  };
  return {
    ...payload,
    updatedAt: now,
    progress: {
      ...payload.progress,
      [kanji]: next,
    },
  };
}

export function recordTaskOutcome(
  payload: BackupPayload,
  kanji: string,
  kind: 'draw' | 'quiz',
  passed: boolean,
  drawScore = 0,
  usedHint = false,
  countsForMastery = true
): BackupPayload {
  const now = Date.now();
  const today = getLocalDateKey(now);
  const prev = getOrCreateKanjiProgress(payload.progress, kanji);

  const nextStreak = passed ? prev.streak + 1 : 0;
  const prevMasteryDraws = prev.masteryDraws ?? 0;
  const qualifiesForMastery =
    countsForMastery && kind === 'draw' && passed && drawScore >= 85 && !usedHint;
  const nextMasteryDraws = qualifiesForMastery ? prevMasteryDraws + 1 : prevMasteryDraws;

  let nextStatus: KanjiStatus = prev.status;
  if (prev.status !== 'known' && prev.status !== 'mastered') {
    if (nextMasteryDraws >= 3) {
      nextStatus = 'mastered';
    } else if (prev.status === 'new') {
      nextStatus = 'learning';
    }
  }

  const nextKanjiProg: KanjiProgress = {
    status: nextStatus,
    drawAttempts: prev.drawAttempts + (kind === 'draw' ? 1 : 0),
    drawSuccess: prev.drawSuccess + (kind === 'draw' && passed ? 1 : 0),
    drawBestScore:
      kind === 'draw' ? Math.max(prev.drawBestScore, drawScore) : prev.drawBestScore,
    quizAttempts: prev.quizAttempts + (kind === 'quiz' ? 1 : 0),
    quizSuccess: prev.quizSuccess + (kind === 'quiz' && passed ? 1 : 0),
    streak: nextStreak,
    masteryDraws: nextMasteryDraws,
    lastReviewed: now,
    updatedAt: now,
  };

  const prevDay = payload.stats.daily[today] || { tasks: 0, correct: 0, lessons: 0 };
  const prevStudied = prevDay.studiedKanji ?? [];
  const nextStudied = prevStudied.includes(kanji) ? prevStudied : [...prevStudied, kanji];
  const prevMastered = prevDay.masteredKanji ?? [];
  const newlyMastered = prev.status !== 'mastered' && nextStatus === 'mastered';
  const nextMastered =
    newlyMastered && !prevMastered.includes(kanji)
      ? [...prevMastered, kanji]
      : prevMastered;

  const nextDaily = {
    ...payload.stats.daily,
    [today]: {
      tasks: prevDay.tasks + 1,
      correct: prevDay.correct + (passed ? 1 : 0),
      lessons: prevDay.lessons,
      studiedKanji: nextStudied,
      masteredKanji: nextMastered,
    },
  };

  let currentStreak = payload.stats.currentStreak;
  if (payload.stats.lastStudyDate === today) {
    currentStreak = Math.max(1, currentStreak);
  } else if (payload.stats.lastStudyDate === getPreviousDateKey(today)) {
    currentStreak = currentStreak + 1;
  } else {
    currentStreak = 1;
  }

  return {
    ...payload,
    updatedAt: now,
    stats: {
      ...payload.stats,
      totalTasks: payload.stats.totalTasks + 1,
      totalCorrect: payload.stats.totalCorrect + (passed ? 1 : 0),
      drawAttempts: payload.stats.drawAttempts + (kind === 'draw' ? 1 : 0),
      drawSuccess: payload.stats.drawSuccess + (kind === 'draw' && passed ? 1 : 0),
      quizAttempts: payload.stats.quizAttempts + (kind === 'quiz' ? 1 : 0),
      quizSuccess: payload.stats.quizSuccess + (kind === 'quiz' && passed ? 1 : 0),
      daily: nextDaily,
      currentStreak,
      bestStreak: Math.max(payload.stats.bestStreak, currentStreak),
      lastStudyDate: today,
    },
    progress: {
      ...payload.progress,
      [kanji]: nextKanjiProg,
    },
  };
}

export function recordLessonCompleted(payload: BackupPayload): BackupPayload {
  const now = Date.now();
  const today = getLocalDateKey(now);
  const prevDay = payload.stats.daily[today] || { tasks: 0, correct: 0, lessons: 0 };
  return {
    ...payload,
    updatedAt: now,
    stats: {
      ...payload.stats,
      totalLessons: payload.stats.totalLessons + 1,
      daily: {
        ...payload.stats.daily,
        [today]: {
          ...prevDay,
          lessons: prevDay.lessons + 1,
        },
      },
    },
  };
}

export function recordBlitzBest(payload: BackupPayload, score: number): BackupPayload {
  const prevBest = payload.stats.blitzBestScore ?? 0;
  if (score <= prevBest) return payload;
  const now = Date.now();
  return {
    ...payload,
    updatedAt: now,
    stats: {
      ...payload.stats,
      blitzBestScore: score,
    },
  };
}

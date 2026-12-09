export interface KanjiEntry {
  /** Kanji character */
  k: string;
  /** School grade (1-6, or 8 for secondary school / remaining Joyo) */
  g: number;
  /** JLPT level (5, 4, 3, 2, 1, or null if outside JLPT) */
  j: number | null;
  /** Stroke count (synced with KanjiVG) */
  s: number;
  /** Frequency rank (lower = more common, or null) */
  f: number | null;
  /** Russian meanings */
  ru: string[];
  /** English meanings */
  en: string[];
  /** On'yomi readings */
  on: string[];
  /** Kun'yomi readings */
  kun: string[];
}

export type SortMode = 'grade' | 'jlpt';

export type KanjiStatus = 'new' | 'learning' | 'mastered' | 'known';

export interface KanjiProgress {
  status: KanjiStatus;
  drawAttempts: number;
  drawSuccess: number;
  drawBestScore: number;
  quizAttempts: number;
  quizSuccess: number;
  streak: number;
  masteryDraws?: number;
  lastReviewed: number;
  updatedAt: number;
}

export interface DailyStat {
  tasks: number;
  correct: number;
  lessons: number;
  studiedKanji?: string[];
  masteredKanji?: string[];
}

export interface GlobalStats {
  totalLessons: number;
  totalTasks: number;
  totalCorrect: number;
  drawAttempts: number;
  drawSuccess: number;
  quizAttempts: number;
  quizSuccess: number;
  daily: Record<string, DailyStat>;
  currentStreak: number;
  bestStreak: number;
  lastStudyDate: string | null;
  blitzBestScore?: number;
}

export type ReviewPoolMode = 'random_percent' | 'learning_only' | 'full_pool';

export interface UserSettings {
  sortMode: SortMode;
  lessonSize: number;
  theme: 'light' | 'dark' | 'auto';
  kanjiFont: 'sans' | 'serif' | 'brush';
  fontScale: 'compact' | 'normal' | 'large';
  studyFontScale: 'normal' | 'large' | 'xlarge';
  strokeAnimSpeed: 'slow' | 'normal' | 'fast';
  autoAdvanceChoice: boolean;
  showReadingsInDraw: boolean;
  hapticsEnabled: boolean;
  showGhostInPractice: boolean;
  showStrokeCountHint: boolean;
  reviewIncludeKnown: boolean;
  reviewIncludeLearned: boolean;
  reviewIncludeNew: boolean;
  reviewExerciseMode: 'alternate' | 'draw' | 'choice';
  reviewPoolMode: ReviewPoolMode;
  reviewCount: number;
  reviewScopeId: string;
  lessonIncludeStepByStep: boolean;
  lessonIncludeComplete: boolean;
  lessonIncludeFlash: boolean;
  lessonIncludeDrawInWord: boolean;
  lessonIncludeWordGap: boolean;
  lessonIncludeReading: boolean;
  lessonIncludeStrokeOrder: boolean;
  lessonIncludeMatchPairs: boolean;
  googleClientId: string;
  driveFolderId: string;
  driveFolderName: string;
  driveFileId: string;
  driveFileName: string;
  localFileName: string;
}

export interface BackupPayload {
  version: 1;
  app: 'sumi-kanji';
  updatedAt: number;
  resetAt?: number;
  settings: UserSettings;
  stats: GlobalStats;
  progress: Record<string, KanjiProgress>;
}

export interface KanjiExample {
  /** Japanese word */
  w: string;
  /** Kana reading */
  r: string;
  /** Russian translation */
  ru: string;
}

export interface Point {
  x: number;
  y: number;
}

export type MiniGameType = 'pairs' | 'memory' | 'sharp_eye' | 'blitz_choice' | 'blitz_draw';

export const DEFAULT_SETTINGS: UserSettings = {
  sortMode: 'grade',
  lessonSize: 5,
  theme: 'auto',
  kanjiFont: 'sans',
  fontScale: 'normal',
  studyFontScale: 'normal',
  strokeAnimSpeed: 'normal',
  autoAdvanceChoice: false,
  showReadingsInDraw: true,
  hapticsEnabled: true,
  showGhostInPractice: false,
  showStrokeCountHint: true,
  reviewIncludeKnown: true,
  reviewIncludeLearned: true,
  reviewIncludeNew: false,
  reviewExerciseMode: 'alternate',
  reviewPoolMode: 'random_percent',
  reviewCount: 10,
  reviewScopeId: 'all',
  lessonIncludeStepByStep: true,
  lessonIncludeComplete: true,
  lessonIncludeFlash: true,
  lessonIncludeDrawInWord: true,
  lessonIncludeWordGap: true,
  lessonIncludeReading: true,
  lessonIncludeStrokeOrder: true,
  lessonIncludeMatchPairs: true,
  googleClientId: '',
  driveFolderId: 'root',
  driveFolderName: 'Мой диск',
  driveFileId: '',
  driveFileName: 'sumi-kanji-backup.json',
  localFileName: '',
};

export const DEFAULT_STATS: GlobalStats = {
  totalLessons: 0,
  totalTasks: 0,
  totalCorrect: 0,
  drawAttempts: 0,
  drawSuccess: 0,
  quizAttempts: 0,
  quizSuccess: 0,
  daily: {},
  currentStreak: 0,
  bestStreak: 0,
  lastStudyDate: null,
  blitzBestScore: 0,
};

export function createEmptyBackup(now = 0): BackupPayload {
  return {
    version: 1,
    app: 'sumi-kanji',
    updatedAt: now,
    settings: { ...DEFAULT_SETTINGS },
    stats: { ...DEFAULT_STATS, daily: {} },
    progress: {},
  };
}

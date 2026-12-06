import type { KanjiEntry, KanjiProgress, UserSettings } from '../types/kanji';

export type SessionStepType =
  | 'intro'
  | 'choice_meaning_to_kanji'
  | 'choice_kanji_to_meaning'
  | 'draw_guided'
  | 'draw_recall';

export interface SessionStep {
  id: string;
  type: SessionStepType;
  kanji: KanjiEntry;
  /** Option kanji entries for choice questions */
  options?: KanjiEntry[];
  /** Whether this step is a retry of a previously missed step */
  isRetry?: boolean;
}

export interface StudySession {
  mode: 'lesson' | 'review';
  title: string;
  kanjiList: KanjiEntry[];
  steps: SessionStep[];
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function formatPrimaryMeaning(k: KanjiEntry): string {
  return k.ru.slice(0, 2).join(', ');
}

function extractMeaningTokens(k: KanjiEntry): string[] {
  return k.ru
    .slice(0, 3)
    .join(' ')
    .toLowerCase()
    .split(/[\s,;()/]+/)
    .filter((w) => w.length >= 2);
}

function pickDistractors(target: KanjiEntry, allKanji: KanjiEntry[], count = 3): KanjiEntry[] {
  const targetMeaning = formatPrimaryMeaning(target).toLowerCase();
  const targetTokens = new Set(extractMeaningTokens(target));

  // Prefer kanji from same grade/JLPT and similar stroke count, without duplicate primary Russian meaning
  const candidates = allKanji.filter(
    (other) =>
      other.k !== target.k && formatPrimaryMeaning(other).toLowerCase() !== targetMeaning
  );

  const sameBucket = candidates.filter(
    (c) => (c.g === target.g || (target.j !== null && c.j === target.j)) && Math.abs(c.s - target.s) <= 4
  );
  const pool = shuffle(sameBucket.length >= count * 3 ? sameBucket : candidates);
  const picked: KanjiEntry[] = [];
  const usedMeanings = new Set<string>([targetMeaning]);
  const usedTokens = new Set<string>(targetTokens);

  // Pass 1: strictly avoid any shared Russian meaning word
  for (const item of pool) {
    const m = formatPrimaryMeaning(item).toLowerCase();
    if (usedMeanings.has(m)) continue;
    const itemTokens = extractMeaningTokens(item);
    if (itemTokens.some((t) => usedTokens.has(t))) continue;
    usedMeanings.add(m);
    itemTokens.forEach((t) => usedTokens.add(t));
    picked.push(item);
    if (picked.length === count) return picked;
  }

  // Pass 2 fallback if pool is small: avoid exact primary meaning duplicates
  for (const item of shuffle(candidates)) {
    if (picked.some((p) => p.k === item.k)) continue;
    const m = formatPrimaryMeaning(item).toLowerCase();
    if (usedMeanings.has(m)) continue;
    usedMeanings.add(m);
    picked.push(item);
    if (picked.length === count) break;
  }

  return picked;
}

function makeChoiceOptions(target: KanjiEntry, allKanji: KanjiEntry[]): KanjiEntry[] {
  const distractors = pickDistractors(target, allKanji, 3);
  return shuffle([target, ...distractors]);
}

/**
 * Build a Kanji Study-style alternating lesson session for a group.
 * Skips `'known'` and `'mastered'` kanji unless all kanji in the group are already completed.
 */
export function buildLessonSession(
  groupTitle: string,
  groupKanji: KanjiEntry[],
  allKanji: KanjiEntry[],
  progress: Record<string, KanjiProgress>,
  lessonSize = 5
): StudySession {
  const uncompleted = groupKanji.filter((k) => {
    const st = progress[k.k]?.status ?? 'new';
    return st === 'new' || st === 'learning';
  });

  // Prioritize 'learning' first, then 'new'; if all completed/known, fall back safely so session is never empty
  const nonKnown = shuffle(groupKanji.filter((k) => progress[k.k]?.status !== 'known'));
  const sortedCandidates =
    uncompleted.length > 0
      ? [
          ...uncompleted.filter((k) => progress[k.k]?.status === 'learning'),
          ...uncompleted.filter((k) => (progress[k.k]?.status ?? 'new') === 'new'),
        ]
      : nonKnown.length > 0
      ? nonKnown
      : shuffle(groupKanji);

  const selected = sortedCandidates.slice(0, Math.max(1, lessonSize));
  const steps: SessionStep[] = [];
  let seq = 0;

  // 1. Intro cards for each kanji in the lesson
  for (const kanji of selected) {
    steps.push({
      id: `step-${seq++}`,
      type: 'intro',
      kanji,
    });
  }

  // 2. Round 1: Strictly alternate Choice (meaning -> kanji) and Guided Drawing
  const round1Order = shuffle(selected);
  for (const kanji of round1Order) {
    steps.push({
      id: `step-${seq++}`,
      type: 'choice_meaning_to_kanji',
      kanji,
      options: makeChoiceOptions(kanji, allKanji),
    });
    steps.push({
      id: `step-${seq++}`,
      type: 'draw_guided',
      kanji,
    });
  }

  // 3. Round 2: Strictly alternate Choice (kanji -> meaning) and Recall Drawing
  const round2Order = shuffle(selected);
  for (const kanji of round2Order) {
    steps.push({
      id: `step-${seq++}`,
      type: 'choice_kanji_to_meaning',
      kanji,
      options: makeChoiceOptions(kanji, allKanji),
    });
    steps.push({
      id: `step-${seq++}`,
      type: 'draw_recall',
      kanji,
    });
  }

  return {
    mode: 'lesson',
    title: groupTitle,
    kanjiList: selected,
    steps,
  };
}

/**
 * Build a Random Review session (`Случайное повторение`), including `'known'` kanji when enabled.
 */
export function buildReviewSession(
  poolKanji: KanjiEntry[],
  allKanji: KanjiEntry[],
  progress: Record<string, KanjiProgress>,
  settings: Pick<
    UserSettings,
    'reviewIncludeKnown' | 'reviewIncludeLearned' | 'reviewIncludeNew' | 'reviewExerciseMode' | 'reviewCount'
  >,
  title = 'Случайное повторение'
): StudySession {
  const filtered = poolKanji.filter((k) => {
    const st = progress[k.k]?.status ?? 'new';
    if (st === 'known') return settings.reviewIncludeKnown;
    if (st === 'learning' || st === 'mastered') return settings.reviewIncludeLearned;
    return settings.reviewIncludeNew;
  });

  // Weight toward kanji not reviewed recently, with randomness
  const weighted = filtered
    .map((k) => {
      const last = progress[k.k]?.lastReviewed ?? 0;
      return { k, key: last + Math.random() * 86_400_000 * 7 };
    })
    .sort((a, b) => a.key - b.key)
    .map((x) => x.k);

  const selected = weighted.slice(0, Math.max(1, settings.reviewCount));
  const steps: SessionStep[] = [];
  let seq = 0;

  selected.forEach((kanji, idx) => {
    if (settings.reviewExerciseMode === 'draw') {
      steps.push({
        id: `rev-${seq++}`,
        type: 'draw_recall',
        kanji,
      });
    } else if (settings.reviewExerciseMode === 'choice') {
      steps.push({
        id: `rev-${seq++}`,
        type: idx % 2 === 0 ? 'choice_meaning_to_kanji' : 'choice_kanji_to_meaning',
        kanji,
        options: makeChoiceOptions(kanji, allKanji),
      });
    } else {
      // Alternate between choice and drawing across the review session
      if (idx % 2 === 0) {
        steps.push({
          id: `rev-${seq++}`,
          type: idx % 4 === 0 ? 'choice_meaning_to_kanji' : 'choice_kanji_to_meaning',
          kanji,
          options: makeChoiceOptions(kanji, allKanji),
        });
      } else {
        steps.push({
          id: `rev-${seq++}`,
          type: 'draw_recall',
          kanji,
        });
      }
    }
  });

  return {
    mode: 'review',
    title,
    kanjiList: selected,
    steps,
  };
}

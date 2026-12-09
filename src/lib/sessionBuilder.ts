import type { KanjiEntry, KanjiProgress, UserSettings } from '../types/kanji';

export type SessionStepType =
  | 'intro'
  | 'choice_meaning_to_kanji'
  | 'choice_kanji_to_meaning'
  | 'choice_word_gap'
  | 'choice_reading'
  | 'choice_stroke_order'
  | 'draw_step_by_step'
  | 'draw_guided'
  | 'draw_complete'
  | 'draw_flash'
  | 'draw_in_word'
  | 'draw_recall'
  | 'match_pairs';

export type ReadingKind = 'on' | 'kun';

export interface SessionStep {
  id: string;
  type: SessionStepType;
  kanji: KanjiEntry;
  /** Option kanji entries for choice questions */
  options?: KanjiEntry[];
  /** Reading strings for choice_reading */
  readingOptions?: string[];
  correctReading?: string;
  /** Whether choice_reading tests on'yomi or kun'yomi */
  readingKind?: ReadingKind;
  /** Kanji list for match_pairs */
  matchKanjiList?: KanjiEntry[];
  /** Whether this step is a retry of a previously missed step */
  isRetry?: boolean;
  /** Whether this step is a warmup review of kanji from previous lessons */
  isWarmupReview?: boolean;
  /** Retry attempt counter for adaptive mistake drilling */
  retryAttempt?: number;
  /** Whether this step is eligible to award +1 mastery credit */
  countsForMastery?: boolean;
}

export interface StudySession {
  mode: 'lesson' | 'review';
  title: string;
  kanjiList: KanjiEntry[];
  warmupKanjiList?: KanjiEntry[];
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

function cleanReading(raw: string): string {
  return raw.replace(/^-|-$/g, '').trim();
}

function pickReadingByKind(k: KanjiEntry, kind: ReadingKind): string {
  for (const r of k[kind]) {
    const cleaned = cleanReading(r);
    if (cleaned) return cleaned;
  }
  return '';
}

export function formatKanjiReading(k: KanjiEntry): string {
  return pickReadingByKind(k, 'kun') || pickReadingByKind(k, 'on');
}

export function buildReadingQuestion(
  target: KanjiEntry,
  allKanji: KanjiEntry[],
  preferredKind?: ReadingKind
): { correctReading: string; readingOptions: string[]; readingKind: ReadingKind } | null {
  const kunReading = pickReadingByKind(target, 'kun');
  const onReading = pickReadingByKind(target, 'on');
  if (!kunReading && !onReading) return null;

  let readingKind: ReadingKind;
  if (preferredKind === 'on' && onReading) {
    readingKind = 'on';
  } else if (preferredKind === 'kun' && kunReading) {
    readingKind = 'kun';
  } else if (kunReading && onReading) {
    readingKind = Math.random() < 0.5 ? 'kun' : 'on';
  } else {
    readingKind = kunReading ? 'kun' : 'on';
  }

  const correctReading = readingKind === 'kun' ? kunReading : onReading;

  const targetAll = new Set(
    [...target.on, ...target.kun].map(cleanReading).filter(Boolean)
  );
  const used = new Set<string>([correctReading]);
  const distractors: string[] = [];

  const sameBucket = shuffle(
    allKanji.filter(
      (c) => c.k !== target.k && (c.g === target.g || (target.j !== null && c.j === target.j))
    )
  );
  const rest = shuffle(allKanji.filter((c) => c.k !== target.k));
  const pool = [...sameBucket, ...rest];

  // Pass 1: same reading kind (kun vs on) so script doesn't give away the answer
  for (const cand of pool) {
    const r = pickReadingByKind(cand, readingKind);
    if (!r || used.has(r) || targetAll.has(r)) continue;
    used.add(r);
    distractors.push(r);
    if (distractors.length === 3) break;
  }

  // Pass 2 fallback for tiny synthetic pools
  if (distractors.length < 3) {
    for (const cand of pool) {
      const r = formatKanjiReading(cand);
      if (!r || used.has(r) || targetAll.has(r)) continue;
      used.add(r);
      distractors.push(r);
      if (distractors.length === 3) break;
    }
  }

  if (distractors.length === 0) return null;
  return {
    correctReading,
    readingOptions: shuffle([correctReading, ...distractors]),
    readingKind,
  };
}

/**
 * Pick visually/structurally similar kanji distractors for the "Зоркий глаз" mini-game.
 */
export function pickSimilarKanji(
  target: KanjiEntry,
  allKanji: KanjiEntry[],
  count = 8
): KanjiEntry[] {
  const targetMeaning = formatPrimaryMeaning(target).toLowerCase();
  const candidates = allKanji.filter(
    (c) => c.k !== target.k && formatPrimaryMeaning(c).toLowerCase() !== targetMeaning
  );

  const exactStrokes = shuffle(candidates.filter((c) => c.s === target.s));
  const nearStrokes = shuffle(
    candidates.filter((c) => c.s !== target.s && Math.abs(c.s - target.s) <= 2)
  );
  const rest = shuffle(candidates.filter((c) => Math.abs(c.s - target.s) > 2));

  const picked: KanjiEntry[] = [];
  const used = new Set<string>([target.k]);
  for (const item of [...exactStrokes, ...nearStrokes, ...rest]) {
    if (used.has(item.k)) continue;
    used.add(item.k);
    picked.push(item);
    if (picked.length === count) break;
  }
  return picked;
}

function makeChoiceStep(
  id: string,
  type:
    | 'choice_meaning_to_kanji'
    | 'choice_kanji_to_meaning'
    | 'choice_word_gap'
    | 'choice_reading'
    | 'choice_stroke_order',
  kanji: KanjiEntry,
  allKanji: KanjiEntry[]
): SessionStep {
  if (type === 'choice_reading') {
    const q = buildReadingQuestion(kanji, allKanji);
    if (q) {
      return {
        id,
        type: 'choice_reading',
        kanji,
        readingOptions: q.readingOptions,
        correctReading: q.correctReading,
        readingKind: q.readingKind,
      };
    }
    return {
      id,
      type: 'choice_meaning_to_kanji',
      kanji,
      options: makeChoiceOptions(kanji, allKanji),
    };
  }
  if (type === 'choice_stroke_order') {
    if (kanji.s >= 3) {
      return { id, type: 'choice_stroke_order', kanji };
    }
    return {
      id,
      type: 'choice_meaning_to_kanji',
      kanji,
      options: makeChoiceOptions(kanji, allKanji),
    };
  }
  return {
    id,
    type,
    kanji,
    options: makeChoiceOptions(kanji, allKanji),
  };
}

/**
 * Build a Kanji Study-style alternating lesson session for a group.
 * Always advances to unseen `'new'` kanji (never re-teaching previous lessons),
 * prepends 2-3 random previously studied kanji for handwritten warmup review,
 * and falls back safely if all kanji in the group are already studied.
 */
export function buildLessonSession(
  groupTitle: string,
  groupKanji: KanjiEntry[],
  allKanji: KanjiEntry[],
  progress: Record<string, KanjiProgress>,
  lessonSize = 5,
  lessonPrefs?: Partial<
    Pick<
      UserSettings,
      | 'lessonIncludeStepByStep'
      | 'lessonIncludeComplete'
      | 'lessonIncludeFlash'
      | 'lessonIncludeDrawInWord'
      | 'lessonIncludeWordGap'
      | 'lessonIncludeReading'
      | 'lessonIncludeStrokeOrder'
      | 'lessonIncludeMatchPairs'
    >
  >
): StudySession {
  const prefs = {
    lessonIncludeStepByStep: lessonPrefs?.lessonIncludeStepByStep ?? true,
    lessonIncludeComplete: lessonPrefs?.lessonIncludeComplete ?? true,
    lessonIncludeFlash: lessonPrefs?.lessonIncludeFlash ?? true,
    lessonIncludeDrawInWord: lessonPrefs?.lessonIncludeDrawInWord ?? true,
    lessonIncludeWordGap: lessonPrefs?.lessonIncludeWordGap ?? true,
    lessonIncludeReading: lessonPrefs?.lessonIncludeReading ?? true,
    lessonIncludeStrokeOrder: lessonPrefs?.lessonIncludeStrokeOrder ?? true,
    lessonIncludeMatchPairs: lessonPrefs?.lessonIncludeMatchPairs ?? true,
  };

  const newKanji = groupKanji.filter((k) => (progress[k.k]?.status ?? 'new') === 'new');
  const learningKanji = groupKanji.filter((k) => progress[k.k]?.status === 'learning');
  const nonKnown = shuffle(groupKanji.filter((k) => progress[k.k]?.status !== 'known'));
  const isFallbackLearning = newKanji.length === 0 && learningKanji.length > 0;

  // Advance strictly to unseen 'new' kanji so previous lessons' kanji are never re-taught.
  // Only fall back to 'learning' / nonKnown / all when no unseen kanji remain in this group.
  const sortedCandidates =
    newKanji.length > 0
      ? newKanji
      : learningKanji.length > 0
        ? learningKanji
        : nonKnown.length > 0
          ? nonKnown
          : shuffle(groupKanji);

  const selected = sortedCandidates.slice(0, Math.max(1, lessonSize));
  const selectedSet = new Set(selected.map((k) => k.k));

  // Warmup pool: previously studied kanji ('learning' or 'mastered'), never overlapping selected.
  // Prefer kanji in this group (prioritizing 'learning' first), or from allKanji if starting a new group.
  const groupPrev = groupKanji.filter((k) => {
    const st = progress[k.k]?.status;
    return !selectedSet.has(k.k) && (st === 'learning' || st === 'mastered');
  });
  const fallbackPrev =
    groupPrev.length > 0
      ? groupPrev
      : allKanji.filter((k) => {
          const st = progress[k.k]?.status;
          return !selectedSet.has(k.k) && (st === 'learning' || st === 'mastered');
        });

  const prevLearning = shuffle(fallbackPrev.filter((k) => progress[k.k]?.status === 'learning'));
  const prevMastered = shuffle(fallbackPrev.filter((k) => progress[k.k]?.status === 'mastered'));
  const prevPool = [...prevLearning, ...prevMastered];
  const warmupCount =
    prevPool.length >= 3
      ? Math.random() < 0.5
        ? 2
        : 3
      : prevPool.length;
  const warmupKanjiList = prevPool.slice(0, warmupCount);

  const steps: SessionStep[] = [];
  let seq = 0;

  // 0. Warmup handwritten recall from previous lessons
  for (const wKanji of warmupKanjiList) {
    steps.push({
      id: `warmup-${seq++}`,
      type: 'draw_recall',
      kanji: wKanji,
      isWarmupReview: true,
      countsForMastery: true,
    });
  }

  // 1. Intro cards for each kanji in the lesson
  for (const kanji of selected) {
    steps.push({
      id: `step-${seq++}`,
      type: 'intro',
      kanji,
    });
  }

  // 2. Round 1: Strictly alternate Choice and Guided / Step-by-step Drawing
  const round1Order = shuffle(selected);
  const r1ChoicePool: Array<
    'choice_meaning_to_kanji' | 'choice_reading' | 'choice_stroke_order'
  > = ['choice_meaning_to_kanji'];
  if (prefs.lessonIncludeReading) r1ChoicePool.push('choice_reading');
  if (prefs.lessonIncludeStrokeOrder) r1ChoicePool.push('choice_stroke_order');

  round1Order.forEach((kanji, idx) => {
    const choiceType =
      idx === 0 ? 'choice_meaning_to_kanji' : r1ChoicePool[idx % r1ChoicePool.length];
    steps.push(makeChoiceStep(`step-${seq++}`, choiceType, kanji, allKanji));

    const drawType: SessionStepType =
      prefs.lessonIncludeStepByStep && kanji.s >= 2 ? 'draw_step_by_step' : 'draw_guided';
    steps.push({
      id: `step-${seq++}`,
      type: drawType,
      kanji,
    });
  });

  // 3. Round 2: Strictly alternate Context/Recall Choice and Memory Drawing
  const round2Order = shuffle(selected);
  const r2ChoicePool: Array<
    'choice_kanji_to_meaning' | 'choice_word_gap' | 'choice_reading' | 'choice_stroke_order'
  > = ['choice_kanji_to_meaning'];
  if (prefs.lessonIncludeWordGap) r2ChoicePool.unshift('choice_word_gap');
  if (prefs.lessonIncludeReading) r2ChoicePool.push('choice_reading');
  if (prefs.lessonIncludeStrokeOrder) r2ChoicePool.push('choice_stroke_order');

  const r2DrawPool: Array<
    'draw_complete' | 'draw_flash' | 'draw_in_word' | 'draw_recall'
  > = [];
  if (isFallbackLearning) {
    if (prefs.lessonIncludeDrawInWord) r2DrawPool.push('draw_in_word');
    r2DrawPool.push('draw_recall');
  } else {
    if (prefs.lessonIncludeComplete) r2DrawPool.push('draw_complete');
    if (prefs.lessonIncludeFlash) r2DrawPool.push('draw_flash');
    if (prefs.lessonIncludeDrawInWord) r2DrawPool.push('draw_in_word');
    r2DrawPool.push('draw_recall');
  }

  round2Order.forEach((kanji, idx) => {
    const choiceType = r2ChoicePool[idx % r2ChoicePool.length];
    steps.push(makeChoiceStep(`step-${seq++}`, choiceType, kanji, allKanji));

    let drawType = r2DrawPool[idx % r2DrawPool.length];
    if (drawType === 'draw_complete' && kanji.s < 3) {
      drawType = prefs.lessonIncludeFlash ? 'draw_flash' : 'draw_recall';
    }
    steps.push({
      id: `step-${seq++}`,
      type: drawType,
      kanji,
      ...(isFallbackLearning && (drawType === 'draw_recall' || drawType === 'draw_in_word')
        ? { countsForMastery: true }
        : {}),
    });
  });

  // 4. Finale: Match Pairs across the lesson's kanji
  if (selected.length >= 3 && prefs.lessonIncludeMatchPairs) {
    steps.push({
      id: `step-${seq++}`,
      type: 'match_pairs',
      kanji: selected[0],
      matchKanjiList: selected,
    });
  }

  return {
    mode: 'lesson',
    title: groupTitle,
    kanjiList: selected,
    warmupKanjiList,
    steps,
  };
}

/**
 * Generate 2-3 varied reinforcement steps on a first mistake during a lesson,
 * or a fresh retry step when an existing retry is missed, until the user passes.
 */
export function buildRemedialStepsForKanji(
  failedStep: SessionStep,
  allKanji: KanjiEntry[]
): SessionStep[] {
  const kanji = failedStep.kanji;
  const nonce = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;

  if (failedStep.isRetry) {
    const nextAttempt = (failedStep.retryAttempt ?? 1) + 1;
    if (failedStep.type.startsWith('choice_')) {
      const rebuilt = makeChoiceStep(
        `${failedStep.id}-r${nextAttempt}-${nonce}`,
        failedStep.type as
          | 'choice_meaning_to_kanji'
          | 'choice_kanji_to_meaning'
          | 'choice_word_gap'
          | 'choice_reading'
          | 'choice_stroke_order',
        kanji,
        allKanji
      );
      return [{ ...rebuilt, isRetry: true, retryAttempt: nextAttempt }];
    }
    return [
      {
        ...failedStep,
        id: `${failedStep.id}-r${nextAttempt}-${nonce}`,
        isRetry: true,
        retryAttempt: nextAttempt,
      },
    ];
  }

  const isDrawFailure = failedStep.type.startsWith('draw_');
  if (isDrawFailure) {
    const step1 = makeChoiceStep(
      `rem-${nonce}-1`,
      'choice_meaning_to_kanji',
      kanji,
      allKanji
    );
    const step2: SessionStep = {
      id: `rem-${nonce}-2`,
      type: kanji.s >= 2 ? 'draw_step_by_step' : 'draw_guided',
      kanji,
      isRetry: true,
      retryAttempt: 1,
    };
    const step3: SessionStep = {
      id: `rem-${nonce}-3`,
      type: 'draw_recall',
      kanji,
      isRetry: true,
      retryAttempt: 1,
    };
    return [
      { ...step1, isRetry: true, retryAttempt: 1 },
      step2,
      step3,
    ];
  }

  const altChoiceType =
    failedStep.type === 'choice_meaning_to_kanji'
      ? 'choice_kanji_to_meaning'
      : 'choice_meaning_to_kanji';
  const step1 = makeChoiceStep(`rem-${nonce}-1`, altChoiceType, kanji, allKanji);
  const readingQ = buildReadingQuestion(kanji, allKanji);
  const step2 = makeChoiceStep(
    `rem-${nonce}-2`,
    readingQ ? 'choice_reading' : 'choice_word_gap',
    kanji,
    allKanji
  );
  const step3: SessionStep = {
    id: `rem-${nonce}-3`,
    type: 'draw_recall',
    kanji,
    isRetry: true,
    retryAttempt: 1,
  };
  return [
    { ...step1, isRetry: true, retryAttempt: 1 },
    { ...step2, isRetry: true, retryAttempt: 1 },
    step3,
  ];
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
  > & { reviewPoolMode?: UserSettings['reviewPoolMode'] },
  title = 'Случайное повторение'
): StudySession {
  const poolMode = settings.reviewPoolMode;
  const filtered = poolKanji.filter((k) => {
    const st = progress[k.k]?.status ?? 'new';
    if (poolMode === 'learning_only') {
      return st === 'learning';
    }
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

  let selected: KanjiEntry[];
  if (poolMode === 'learning_only' || poolMode === 'full_pool') {
    selected = weighted;
  } else if (poolMode === 'random_percent') {
    if (weighted.length === 0) {
      selected = [];
    } else {
      const pct = 10 + Math.floor(Math.random() * 21); // 10%..30%
      const count = Math.min(weighted.length, Math.max(1, Math.round((weighted.length * pct) / 100)));
      selected = weighted.slice(0, count);
    }
  } else {
    selected = weighted.slice(0, Math.max(1, settings.reviewCount));
  }
  const steps: SessionStep[] = [];
  let seq = 0;

  const reviewChoices: Array<
    | 'choice_meaning_to_kanji'
    | 'choice_kanji_to_meaning'
    | 'choice_word_gap'
    | 'choice_reading'
    | 'choice_stroke_order'
  > = [
    'choice_meaning_to_kanji',
    'choice_kanji_to_meaning',
    'choice_word_gap',
    'choice_reading',
    'choice_stroke_order',
  ];
  const reviewDraws: Array<'draw_recall' | 'draw_in_word'> = [
    'draw_recall',
    'draw_in_word',
  ];

  selected.forEach((kanji, idx) => {
    const pickDrawType = (dIdx: number): SessionStepType => {
      return reviewDraws[dIdx % reviewDraws.length];
    };

    if (settings.reviewExerciseMode === 'draw') {
      steps.push({
        id: `rev-${seq++}`,
        type: pickDrawType(idx),
        kanji,
      });
    } else if (settings.reviewExerciseMode === 'choice') {
      steps.push(
        makeChoiceStep(`rev-${seq++}`, reviewChoices[idx % reviewChoices.length], kanji, allKanji)
      );
    } else {
      // Alternate between choice and drawing across the review session
      if (idx % 2 === 0) {
        const cIdx = Math.floor(idx / 2);
        steps.push(
          makeChoiceStep(`rev-${seq++}`, reviewChoices[cIdx % reviewChoices.length], kanji, allKanji)
        );
      } else {
        const dIdx = Math.floor(idx / 2);
        steps.push({
          id: `rev-${seq++}`,
          type: pickDrawType(dIdx),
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

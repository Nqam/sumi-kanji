import { describe, expect, it } from 'vitest';
import type { KanjiEntry, KanjiProgress } from '../../types/kanji';
import {
  buildLessonSession,
  buildReadingQuestion,
  buildRemedialStepsForKanji,
  buildReviewSession,
  pickSimilarKanji,
} from '../sessionBuilder';

const SAMPLE_KANJI: KanjiEntry[] = [
  { k: '一', g: 1, j: 5, s: 1, f: 2, ru: ['один'], en: ['one'], on: ['イチ'], kun: ['ひと'] },
  { k: '二', g: 1, j: 5, s: 2, f: 9, ru: ['два'], en: ['two'], on: ['ニ'], kun: ['ふた'] },
  { k: '三', g: 1, j: 5, s: 3, f: 14, ru: ['три'], en: ['three'], on: ['サン'], kun: ['み'] },
  { k: '日', g: 1, j: 5, s: 4, f: 1, ru: ['день', 'солнце'], en: ['day'], on: ['ニチ'], kun: ['ひ'] },
  { k: '月', g: 1, j: 5, s: 4, f: 23, ru: ['луна', 'месяц'], en: ['moon'], on: ['ゲツ'], kun: ['つき'] },
];

function makeProg(status: KanjiProgress['status']): KanjiProgress {
  return {
    status,
    drawAttempts: 1,
    drawSuccess: 1,
    drawBestScore: 90,
    quizAttempts: 1,
    quizSuccess: 1,
    streak: 1,
    lastReviewed: 1000,
    updatedAt: 1000,
  };
}

describe('sessionBuilder', () => {
  it('skips known, mastered, and learning kanji when new kanji exist, and prepends warmup review', () => {
    const progress: Record<string, KanjiProgress> = {
      '一': makeProg('known'),
      '二': makeProg('mastered'),
      '三': makeProg('learning'),
    };
    const session = buildLessonSession('1 класс', SAMPLE_KANJI, SAMPLE_KANJI, progress, 2);
    const chars = session.kanjiList.map((k) => k.k);
    expect(chars).toEqual(['日', '月']);
    expect(session.warmupKanjiList?.map((k) => k.k).sort()).toEqual(['二', '三'].sort());
    expect(session.steps[0].isWarmupReview).toBe(true);
    expect(session.steps[0].type).toBe('draw_recall');

    // Verify practice steps after warmup + intros (before optional match_pairs finale) alternate between choice and draw
    const practice = session.steps.filter(
      (s) => !s.isWarmupReview && s.type !== 'intro' && s.type !== 'match_pairs'
    );
    for (let i = 0; i < practice.length; i++) {
      if (i % 2 === 0) {
        expect(practice[i].type.startsWith('choice_')).toBe(true);
      } else {
        expect(practice[i].type.startsWith('draw_')).toBe(true);
      }
    }
  });

  it('includes known kanji in random review when reviewIncludeKnown is true', () => {
    const progress: Record<string, KanjiProgress> = {
      '一': makeProg('known'),
      '二': makeProg('mastered'),
    };
    const withKnown = buildReviewSession(SAMPLE_KANJI, SAMPLE_KANJI, progress, {
      reviewIncludeKnown: true,
      reviewIncludeLearned: true,
      reviewIncludeNew: false,
      reviewExerciseMode: 'alternate',
      reviewCount: 10,
    });
    expect(withKnown.kanjiList.map((k) => k.k).sort()).toEqual(['一', '二'].sort());

    const withoutKnown = buildReviewSession(SAMPLE_KANJI, SAMPLE_KANJI, progress, {
      reviewIncludeKnown: false,
      reviewIncludeLearned: true,
      reviewIncludeNew: false,
      reviewExerciseMode: 'alternate',
      reviewCount: 10,
    });
    expect(withoutKnown.kanjiList.map((k) => k.k)).toEqual(['二']);
  });

  it('never returns empty steps when all kanji in a group are already known', () => {
    const progress: Record<string, KanjiProgress> = {
      '一': makeProg('known'),
      '二': makeProg('known'),
      '三': makeProg('known'),
      '日': makeProg('known'),
      '月': makeProg('known'),
    };
    const session = buildLessonSession('1 класс', SAMPLE_KANJI, SAMPLE_KANJI, progress, 3);
    expect(session.kanjiList.length).toBeGreaterThan(0);
    expect(session.steps.length).toBeGreaterThan(0);
  });

  it('avoids Russian word overlap between target and distractors', () => {
    const pool: KanjiEntry[] = [
      { k: '学', g: 1, j: 5, s: 8, f: 1, ru: ['учиться', 'наука'], en: ['study'], on: ['ガク'], kun: ['まな.ぶ'] },
      { k: '習', g: 3, j: 4, s: 11, f: 2, ru: ['учиться', 'обычай'], en: ['learn'], on: ['シュウ'], kun: ['なら.う'] },
      { k: '山', g: 1, j: 5, s: 3, f: 3, ru: ['гора'], en: ['mountain'], on: ['サン'], kun: ['やま'] },
      { k: '川', g: 1, j: 5, s: 3, f: 4, ru: ['река'], en: ['river'], on: ['セン'], kun: ['かわ'] },
      { k: '火', g: 1, j: 5, s: 4, f: 5, ru: ['огонь'], en: ['fire'], on: ['カ'], kun: ['ひ'] },
    ];
    const session = buildLessonSession('Тест', [pool[0]], pool, {}, 1);
    const choiceStep = session.steps.find((s) => s.type === 'choice_meaning_to_kanji');
    expect(choiceStep?.options?.map((o) => o.k)).not.toContain('習');
  });

  it('respects lesson exercise toggles and appends match_pairs finale', () => {
    const session = buildLessonSession('1 класс', SAMPLE_KANJI, SAMPLE_KANJI, {}, 4, {
      lessonIncludeStepByStep: false,
      lessonIncludeComplete: false,
      lessonIncludeFlash: false,
      lessonIncludeDrawInWord: false,
      lessonIncludeWordGap: false,
      lessonIncludeReading: false,
      lessonIncludeStrokeOrder: false,
      lessonIncludeMatchPairs: true,
    });
    const types = new Set(session.steps.map((s) => s.type));
    expect(types.has('draw_step_by_step')).toBe(false);
    expect(types.has('draw_complete')).toBe(false);
    expect(types.has('draw_flash')).toBe(false);
    expect(types.has('choice_reading')).toBe(false);
    expect(session.steps[session.steps.length - 1].type).toBe('match_pairs');
  });

  it('builds distinct reading options and similar kanji distractors', () => {
    const rq = buildReadingQuestion(SAMPLE_KANJI[3], SAMPLE_KANJI);
    expect(rq).not.toBeNull();
    expect(rq!.readingOptions).toContain(rq!.correctReading);
    expect(new Set(rq!.readingOptions).size).toBe(rq!.readingOptions.length);

    const similar = pickSimilarKanji(SAMPLE_KANJI[3], SAMPLE_KANJI, 3);
    expect(similar.length).toBe(3);
    expect(similar.map((k) => k.k)).not.toContain('日');
  });

  it('supports random_percent (10-30%), learning_only, and full_pool review modes', () => {
    const largePool: KanjiEntry[] = Array.from({ length: 100 }, (_, i) => ({
      k: String.fromCodePoint(0x4e00 + i),
      g: 1,
      j: 5,
      s: 4,
      f: i + 1,
      ru: [`слово ${i}`],
      en: [`word ${i}`],
      on: ['オン'],
      kun: ['くん'],
    }));
    const progress: Record<string, KanjiProgress> = {};
    largePool.slice(0, 12).forEach((k) => {
      progress[k.k] = makeProg('learning');
    });
    largePool.slice(12, 20).forEach((k) => {
      progress[k.k] = makeProg('mastered');
    });

    const randomSession = buildReviewSession(largePool, largePool, progress, {
      reviewIncludeKnown: true,
      reviewIncludeLearned: true,
      reviewIncludeNew: true,
      reviewExerciseMode: 'alternate',
      reviewPoolMode: 'random_percent',
      reviewCount: 10,
    });
    expect(randomSession.kanjiList.length).toBeGreaterThanOrEqual(10);
    expect(randomSession.kanjiList.length).toBeLessThanOrEqual(30);

    const learningSession = buildReviewSession(largePool, largePool, progress, {
      reviewIncludeKnown: true,
      reviewIncludeLearned: true,
      reviewIncludeNew: true,
      reviewExerciseMode: 'alternate',
      reviewPoolMode: 'learning_only',
      reviewCount: 10,
    });
    expect(learningSession.kanjiList.length).toBe(12);
    expect(learningSession.kanjiList.every((k) => progress[k.k]?.status === 'learning')).toBe(true);

    const fullSession = buildReviewSession(largePool, largePool, progress, {
      reviewIncludeKnown: true,
      reviewIncludeLearned: true,
      reviewIncludeNew: true,
      reviewExerciseMode: 'alternate',
      reviewPoolMode: 'full_pool',
      reviewCount: 10,
    });
    expect(fullSession.kanjiList.length).toBe(100);
  });

  it('generates 3 remedial tasks on initial mistake and retries on missed retries', () => {
    const firstMistake = buildRemedialStepsForKanji(
      { id: 'step-1', type: 'draw_recall', kanji: SAMPLE_KANJI[3] },
      SAMPLE_KANJI
    );
    expect(firstMistake.length).toBe(3);
    expect(firstMistake.every((s) => s.isRetry && s.retryAttempt === 1 && s.kanji.k === '日')).toBe(
      true
    );

    const missedRetry = buildRemedialStepsForKanji(firstMistake[0], SAMPLE_KANJI);
    expect(missedRetry.length).toBe(1);
    expect(missedRetry[0].isRetry).toBe(true);
    expect(missedRetry[0].retryAttempt).toBe(2);
  });

  it('grants countsForMastery on fallback learning lessons but not on initial new-kanji lessons', () => {
    const newSession = buildLessonSession('1 класс', SAMPLE_KANJI, SAMPLE_KANJI, {}, 2);
    expect(
      newSession.steps.filter((s) => !s.isWarmupReview && s.countsForMastery).length
    ).toBe(0);

    const allLearning: Record<string, KanjiProgress> = {
      '一': makeProg('learning'),
      '二': makeProg('learning'),
      '三': makeProg('learning'),
      '日': makeProg('learning'),
      '月': makeProg('learning'),
    };
    const fallbackSession = buildLessonSession('1 класс', SAMPLE_KANJI, SAMPLE_KANJI, allLearning, 2);
    const eligibleDraws = fallbackSession.steps.filter(
      (s) => !s.isWarmupReview && s.countsForMastery
    );
    expect(eligibleDraws.length).toBeGreaterThan(0);
    expect(
      eligibleDraws.every((s) => s.type === 'draw_recall' || s.type === 'draw_in_word')
    ).toBe(true);
  });

  it('randomizes choice_reading between kun (hiragana) and on (katakana) with matching distractors', () => {
    const kunQ = buildReadingQuestion(SAMPLE_KANJI[3], SAMPLE_KANJI, 'kun');
    expect(kunQ).not.toBeNull();
    expect(kunQ!.readingKind).toBe('kun');
    expect(kunQ!.correctReading).toBe('ひ');
    expect(kunQ!.readingOptions.every((opt) => /^[\u3040-\u309f.]+$/.test(opt))).toBe(true);

    const onQ = buildReadingQuestion(SAMPLE_KANJI[3], SAMPLE_KANJI, 'on');
    expect(onQ).not.toBeNull();
    expect(onQ!.readingKind).toBe('on');
    expect(onQ!.correctReading).toBe('ニチ');
    expect(onQ!.readingOptions.every((opt) => /^[\u30a0-\u30ff.]+$/.test(opt))).toBe(true);

    const kinds = new Set<string>();
    const targetReadings = new Set([...SAMPLE_KANJI[3].on, ...SAMPLE_KANJI[3].kun]);
    for (let i = 0; i < 40; i++) {
      const rq = buildReadingQuestion(SAMPLE_KANJI[3], SAMPLE_KANJI);
      expect(rq).not.toBeNull();
      kinds.add(rq!.readingKind);
      const distractors = rq!.readingOptions.filter((o) => o !== rq!.correctReading);
      expect(distractors.every((d) => !targetReadings.has(d))).toBe(true);
    }
    expect(kinds.has('kun')).toBe(true);
    expect(kinds.has('on')).toBe(true);

    const onlyOn: KanjiEntry = {
      k: '肉',
      g: 2,
      j: 4,
      s: 6,
      f: 50,
      ru: ['мясо'],
      en: ['meat'],
      on: ['ニク'],
      kun: [],
    };
    const fallbackOn = buildReadingQuestion(onlyOn, [...SAMPLE_KANJI, onlyOn]);
    expect(fallbackOn?.readingKind).toBe('on');
    expect(fallbackOn?.correctReading).toBe('ニク');
  });
});

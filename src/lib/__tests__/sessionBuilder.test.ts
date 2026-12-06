import { describe, expect, it } from 'vitest';
import type { KanjiEntry, KanjiProgress } from '../../types/kanji';
import { buildLessonSession, buildReviewSession } from '../sessionBuilder';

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
  it('skips known kanji in regular lesson mode and alternates choice/draw', () => {
    const progress: Record<string, KanjiProgress> = {
      '一': makeProg('known'),
      '二': makeProg('mastered'),
    };
    const session = buildLessonSession('1 класс', SAMPLE_KANJI, SAMPLE_KANJI, progress, 3);
    const chars = session.kanjiList.map((k) => k.k);
    expect(chars).not.toContain('一');
    expect(chars).not.toContain('二');
    expect(chars).toEqual(['三', '日', '月']);

    // Verify practice steps after intros alternate between choice and draw
    const practice = session.steps.filter((s) => s.type !== 'intro');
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
});

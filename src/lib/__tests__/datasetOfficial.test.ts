import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { KanjiEntry } from '../../types/kanji';

const DATA_DIR = path.resolve(__dirname, '../../../public/data');

describe('official MEXT 2020 & JEES dataset', () => {
  const entries = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, 'kanji.json'), 'utf8')
  ) as KanjiEntry[];

  it('contains all 2136 Joyo kanji with official MEXT 2020 grade counts', () => {
    expect(entries).toHaveLength(2136);
    const counts: Record<number, number> = {};
    for (const e of entries) {
      counts[e.g] = (counts[e.g] || 0) + 1;
    }
    expect(counts).toEqual({
      1: 80,
      2: 160,
      3: 200,
      4: 202,
      5: 193,
      6: 191,
      8: 1110,
    });
  });

  it('places all 20 prefecture kanji added in MEXT 2020 into Grade 4', () => {
    const prefKanji = ['茨', '媛', '岡', '潟', '岐', '熊', '香', '佐', '埼', '崎', '滋', '鹿', '縄', '井', '沖', '栃', '奈', '梨', '阪', '阜'];
    const byChar = new Map(entries.map((e) => [e.k, e]));
    for (const k of prefKanji) {
      expect(byChar.get(k)?.g).toBe(4);
    }
  });

  it('matches official JEES-anchored JLPT counts and includes all 103 JEES 4kyu kanji in N5', () => {
    const jlptCounts: Record<string, number> = {};
    for (const e of entries) {
      const key = e.j === null ? 'null' : String(e.j);
      jlptCounts[key] = (jlptCounts[key] || 0) + 1;
    }
    expect(jlptCounts).toEqual({
      '5': 103,
      '4': 181,
      '3': 370,
      '2': 369,
      '1': 956,
      null: 157,
    });

    const coreN5 = ['駅', '花', '魚', '空', '口', '耳', '手', '新', '足', '店', '道', '買', '目', '立'];
    const byChar = new Map(entries.map((e) => [e.k, e]));
    for (const k of coreN5) {
      expect(byChar.get(k)?.j).toBe(5);
    }
  });

  it('maps every kanji to its grade stroke chunk with matching stroke count', () => {
    const chunks = new Map<number, Record<string, string[]>>();
    for (const g of [1, 2, 3, 4, 5, 6, 8]) {
      chunks.set(
        g,
        JSON.parse(fs.readFileSync(path.join(DATA_DIR, `strokes-g${g}.json`), 'utf8'))
      );
    }

    for (const e of entries) {
      const chunk = chunks.get(e.g);
      expect(chunk).toBeDefined();
      const paths = chunk![e.k];
      expect(Array.isArray(paths)).toBe(true);
      expect(paths.length).toBe(e.s);
      expect(e.ru.length).toBeGreaterThan(0);
    }
  });
});

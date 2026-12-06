import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../public/data');

const OPENJLPT_VOCAB_BASE =
  'https://raw.githubusercontent.com/evanclan/OpenJLPT/main/data/json/vocab';
const ANCHORI_DICT_BASE =
  'https://raw.githubusercontent.com/AnchorI/jlpt-kanji-dictionary/main';

// Map dictionary variant kanji to canonical Joyo literals in kanji.json
const CHAR_VARIANT_MAP = {
  '填': '塡',
  '頬': '頰',
  '𠮟': '叱',
  '剝': '剥',
};

// Curated Russian fallbacks for rare Joyo kanji absent from AnchorI Russian glosses
const FALLBACK_EXAMPLES = {
  '曽': [
    { w: '曽祖父', r: 'そうそふ', ru: 'прадедушка' },
    { w: '曽祖母', r: 'そうそぼ', ru: 'прабабушка' },
    { w: '未曽有', r: 'みぞう', ru: 'небывалый, беспрецедентный' },
  ],
  '旺': [
    { w: '旺盛', r: 'おうせい', ru: 'цветущий, кипучий, энергичный' },
    { w: '活気旺盛', r: 'かっきおうせい', ru: 'полный жизни и энергии' },
  ],
};

function cleanRuGloss(arr) {
  if (!Array.isArray(arr) || arr.length === 0) return '';
  for (const raw of arr) {
    if (!raw || !/[а-яА-ЯёЁ]/.test(raw)) continue;
    let s = String(raw)
      .replace(/^\d+[.)]\s*/, '')
      .replace(/^[IVX]+\.\s*/, '')
      .replace(/^[:;\s]+/, '')
      .replace(/^\{[^}]*\}\s*/, '')
      .replace(/^\([^)]*\)\s*/, '')
      .replace(/\{[^}]*\}/g, '')
      .replace(/\[([^\]]+)\]/g, '$1')
      .replace(/\s*\([^)]{25,}\)/g, '')
      .trim();

    // Take first 1-2 concise glosses separated by semicolon
    const parts = s
      .split(';')
      .map((p) => p.trim())
      .filter(Boolean);
    s = parts.slice(0, 2).join('; ');
    s = s.replace(/^[:;,.\s]+/, '').replace(/[:;,.\s]+$/, '');

    if (s.length > 46) {
      s = s.slice(0, 44).trim().replace(/[:;,.\s]+$/, '') + '…';
    }
    if (s && /[а-яА-ЯёЁ]/.test(s)) return s;
  }
  return '';
}

function getWordSuffix(word) {
  if (word.length < 2) return word;
  return word.slice(-2);
}

async function main() {
  const kanjiList = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'kanji.json'), 'utf8'));
  const joyoSet = new Set(kanjiList.map((e) => e.k));
  const gradeByKanji = new Map(kanjiList.map((e) => [e.k, e.g]));

  // 1. Load OpenJLPT 2026 vocab for learner-friendly ranking (N5=5 .. N1=1)
  console.log('Fetching OpenJLPT 2026 vocabulary lists...');
  const vocabLevelMap = new Map();
  for (const lvl of [5, 4, 3, 2, 1]) {
    const resp = await fetch(`${OPENJLPT_VOCAB_BASE}/n${lvl}.json`);
    if (!resp.ok) throw new Error(`Failed to fetch OpenJLPT vocab n${lvl}: ${resp.status}`);
    const items = await resp.json();
    for (const item of items) {
      if (item.word && !vocabLevelMap.has(item.word)) {
        vocabLevelMap.set(item.word, lvl);
      }
    }
  }
  console.log(`Loaded ${vocabLevelMap.size} OpenJLPT vocab words.`);

  // 2. Load AnchorI Russian JMdict parts 1..4
  const byKanji = new Map();
  for (const k of joyoSet) byKanji.set(k, []);

  for (const part of [1, 2, 3, 4]) {
    console.log(`Fetching dictionary_part_${part}.json...`);
    const resp = await fetch(`${ANCHORI_DICT_BASE}/dictionary_part_${part}.json`);
    if (!resp.ok) throw new Error(`Failed to fetch dictionary_part_${part}: ${resp.status}`);
    const items = await resp.json();

    for (const item of items) {
      const word = item.kanji;
      const reading = item.reading;
      if (!word || !reading || word.length < 1 || word.length > 5) continue;
      if (!item.glossary_ru || item.glossary_ru.length === 0) continue;

      const ru = cleanRuGloss(item.glossary_ru);
      if (!ru) continue;

      const jlptBoost = vocabLevelMap.get(word) || 0;
      const seq = item.sequence ?? 9999999;

      const seenChars = new Set();
      for (const rawCh of word) {
        const ch = CHAR_VARIANT_MAP[rawCh] || rawCh;
        if (!joyoSet.has(ch) || seenChars.has(ch)) continue;
        seenChars.add(ch);
        byKanji.get(ch).push({
          w: word,
          r: reading,
          ru,
          jlpt: jlptBoost,
          seq,
          len: word.length,
        });
      }
    }
  }

  // 3. Rank, diversify, and group by grade
  const examplesByGrade = {
    1: {},
    2: {},
    3: {},
    4: {},
    5: {},
    6: {},
    8: {},
  };

  let ge3 = 0;
  let missing = [];

  for (const k of joyoSet) {
    const grade = gradeByKanji.get(k);
    const rawList = byKanji.get(k) || [];

    // Deduplicate by word `w`
    const uniq = new Map();
    for (const item of rawList) {
      if (!uniq.has(item.w)) uniq.set(item.w, item);
    }

    const sorted = [...uniq.values()].sort((a, b) => {
      if ((b.jlpt > 0) !== (a.jlpt > 0)) return b.jlpt > 0 ? 1 : -1;
      if (b.jlpt !== a.jlpt) return b.jlpt - a.jlpt;
      const aLenPref = a.len >= 1 && a.len <= 3 ? 0 : 1;
      const bLenPref = b.len >= 1 && b.len <= 3 ? 0 : 1;
      if (aLenPref !== bLenPref) return aLenPref - bLenPref;
      return a.seq - b.seq;
    });

    // Pick up to 4 diverse words (at most 1 word per shared 2-char suffix)
    const chosen = [];
    const usedSuffixes = new Set();
    for (const item of sorted) {
      const suf = getWordSuffix(item.w);
      if (item.w.length >= 3 && usedSuffixes.has(suf)) continue;
      usedSuffixes.add(suf);
      chosen.push({ w: item.w, r: item.r, ru: item.ru });
      if (chosen.length === 4) break;
    }

    // Fill up to 4 if suffix filter was too strict
    if (chosen.length < 4) {
      for (const item of sorted) {
        if (chosen.some((c) => c.w === item.w)) continue;
        chosen.push({ w: item.w, r: item.r, ru: item.ru });
        if (chosen.length === 4) break;
      }
    }

    const finalExamples = chosen.length > 0 ? chosen : FALLBACK_EXAMPLES[k] || [];
    if (finalExamples.length === 0) missing.push(k);
    if (finalExamples.length >= 3) ge3++;

    examplesByGrade[grade][k] = finalExamples;
  }

  console.log(`Examples coverage: >=3 words: ${ge3}/${kanjiList.length}, missing: ${missing.length}`);
  if (missing.length > 0) {
    throw new Error(`Missing examples for: ${missing.join(', ')}`);
  }

  for (const [grade, mapObj] of Object.entries(examplesByGrade)) {
    fs.writeFileSync(path.join(DATA_DIR, `examples-g${grade}.json`), JSON.stringify(mapObj));
  }

  console.log('Successfully generated public/data/examples-g*.json!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

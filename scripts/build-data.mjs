import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../public/data');

// Official EDRDG KANJIDIC2 JSON (encodes MEXT 2020 school grades & official JEES 1-4kyu JLPT levels)
const KANJIDIC2_TGZ_URL =
  'https://github.com/scriptin/jmdict-simplified/releases/download/3.6.2%2B20261201004531/kanjidic2-en-3.6.2%2B20261201004531.json.tgz';
// Reference hint only for splitting JEES 2級 (739 kanji) into N3 (370) and N2 (369)
const JLPT_SPLIT_HINT_URL =
  'https://raw.githubusercontent.com/davidluzgouveia/kanji-data/master/kanji-jouyou.json';
const RU_CSV_URL =
  'https://raw.githubusercontent.com/sachebotarev/kanji/main/data/catalog/kanji.csv';
const KANJIVG_URL =
  'https://github.com/KanjiVG/kanjivg/releases/download/r20260714/kanjivg-20260714.xml.gz';

// Normalize 2 SIP/variant Joyo literals in KANJIDIC2 to standard BMP display kanji
const LITERAL_NORMALIZE = {
  '𠮟': '叱', // U+20B9F -> U+53F1
  '剝': '剥', // U+525D -> U+5265
};

// Manual Russian fallbacks for Joyo kanji absent from sachebotarev/kanji CSV
const MANUAL_RU = {
  '叱': ['ругать', 'отчитывать'],
  '剥': ['сдирать', 'очищать', 'отслаиваться'],
};

// Variant codepoints in KanjiVG if the primary Joyo codepoint is stored under an alternate hex
const VARIANT_HEX = {
  '053f1': ['20b9f'], // 叱
  '05265': ['0525d'], // 剥
  '0982c': ['09830'], // 頬
  '0586b': ['05861'], // 填
  '05c5b': ['05c51'], // 屛
  '06451': ['063b4'], // 掴
  '07626': ['075e9'], // 痩
  '07e6b': ['07e4b'], // 繋
  '09ed2': ['09ed1'], // 黒
};

function parseCsvLine(line) {
  const cols = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur);
  return cols;
}

function splitMeanings(raw) {
  if (!raw) return [];
  return raw
    .split(/[;|]/)
    .map((s) => s.trim().replace(/[:;,.\s]+$/g, ''))
    .filter(Boolean);
}

function parseKanjiVgXml(xml) {
  const map = new Map();
  const kanjiRegex = /<kanji id="kvg:kanji_([0-9a-fA-F]+)">([\s\S]*?)<\/kanji>/g;
  const pathRegex = /<path[^>]*\sd="([^"]+)"/g;
  let match;
  while ((match = kanjiRegex.exec(xml)) !== null) {
    const hex = match[1].toLowerCase().padStart(5, '0');
    const body = match[2];
    const paths = [];
    let pMatch;
    pathRegex.lastIndex = 0;
    while ((pMatch = pathRegex.exec(body)) !== null) {
      paths.push(pMatch[1]);
    }
    if (paths.length > 0 && !map.has(hex)) {
      map.set(hex, paths);
    }
  }
  return map;
}

function extractTarFirstJson(tgzBuffer) {
  const tarBuf = zlib.gunzipSync(tgzBuffer);
  const sizeOctal = tarBuf.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim();
  const fileSize = parseInt(sizeOctal, 8);
  const jsonText = tarBuf.subarray(512, 512 + fileSize).toString('utf8');
  return JSON.parse(jsonText);
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  console.log('Fetching official EDRDG KANJIDIC2 dataset...');
  const kdicResp = await fetch(KANJIDIC2_TGZ_URL);
  if (!kdicResp.ok) throw new Error(`Failed to fetch KANJIDIC2: ${kdicResp.status}`);
  const kdic = extractTarFirstJson(Buffer.from(await kdicResp.arrayBuffer()));

  console.log('Fetching JLPT N3/N2 split reference hints...');
  const hintResp = await fetch(JLPT_SPLIT_HINT_URL);
  if (!hintResp.ok) throw new Error(`Failed to fetch split hints: ${hintResp.status}`);
  const splitHints = await hintResp.json();

  console.log('Fetching Russian kanji meanings CSV...');
  const csvResp = await fetch(RU_CSV_URL);
  if (!csvResp.ok) throw new Error(`Failed to fetch kanji.csv: ${csvResp.status}`);
  const csvText = await csvResp.text();

  const ruMap = new Map();
  for (const line of csvText.split(/\r?\n/).slice(1)) {
    if (!line.trim()) continue;
    const cols = parseCsvLine(line);
    const char = (cols[1] || '').trim();
    const ruRaw = (cols[2] || '').trim();
    if (char && ruRaw) {
      const meanings = splitMeanings(ruRaw);
      if (meanings.length > 0) {
        ruMap.set(char, meanings);
      }
    }
  }

  console.log('Fetching KanjiVG XML release...');
  const kvgResp = await fetch(KANJIVG_URL);
  if (!kvgResp.ok) throw new Error(`Failed to fetch KanjiVG: ${kvgResp.status}`);
  const gzBuf = Buffer.from(await kvgResp.arrayBuffer());
  const xmlText = zlib.gunzipSync(gzBuf).toString('utf8');
  const kvgMap = parseKanjiVgXml(xmlText);
  console.log(`Parsed ${kvgMap.size} KanjiVG entries.`);

  const joyoChars = kdic.characters.filter(
    (ch) => ch.misc?.grade >= 1 && ch.misc?.grade <= 8
  );

  // Split the 739 official JEES 2級 kanji into N3 (370) and N2 (369)
  const jees2Chars = joyoChars
    .filter((ch) => ch.misc?.jlptLevel === 2)
    .map((ch) => {
      const k = LITERAL_NORMALIZE[ch.literal] || ch.literal;
      const hint = splitHints[k]?.jlpt_new ?? null;
      return {
        k,
        isHintN3OrLower: hint !== null && hint >= 3 ? 0 : 1,
        g: ch.misc.grade,
        f: ch.misc.frequency ?? 99999,
        cp: k.codePointAt(0),
      };
    })
    .sort((a, b) => {
      if (a.isHintN3OrLower !== b.isHintN3OrLower) return a.isHintN3OrLower - b.isHintN3OrLower;
      if (a.g !== b.g) return a.g - b.g;
      if (a.f !== b.f) return a.f - b.f;
      return a.cp - b.cp;
    });

  const jees2ToModern = new Map();
  jees2Chars.forEach((item, idx) => {
    jees2ToModern.set(item.k, idx < 370 ? 3 : 2);
  });

  const entries = [];
  const strokesByGrade = {
    1: {},
    2: {},
    3: {},
    4: {},
    5: {},
    6: {},
    8: {},
  };

  const missingRu = [];
  const missingStrokes = [];

  for (const ch of joyoChars) {
    const rawLit = ch.literal;
    const k = LITERAL_NORMALIZE[rawLit] || rawLit;
    const cp = k.codePointAt(0);
    const hex = cp.toString(16).padStart(5, '0');

    let strokes = kvgMap.get(hex);
    if (!strokes && VARIANT_HEX[hex]) {
      for (const alt of VARIANT_HEX[hex]) {
        if (kvgMap.has(alt)) {
          strokes = kvgMap.get(alt);
          break;
        }
      }
    }

    if (!strokes || strokes.length === 0) {
      missingStrokes.push(`${k}(${hex})`);
      strokes = [];
    }

    const group0 = ch.readingMeaning?.groups?.[0];
    const en = (group0?.meanings || [])
      .filter((m) => m.lang === 'en')
      .map((m) => m.value);
    const on = (group0?.readings || [])
      .filter((r) => r.type === 'ja_on')
      .map((r) => r.value);
    const kun = (group0?.readings || [])
      .filter((r) => r.type === 'ja_kun')
      .map((r) => r.value);

    let ru = ruMap.get(k) || ruMap.get(rawLit) || MANUAL_RU[k];
    if (!ru || ru.length === 0) {
      missingRu.push(k);
      ru = en;
    }

    // Official JEES -> Modern JLPT mapping
    const jeesLevel = ch.misc?.jlptLevel ?? null;
    let modernJlpt = null;
    if (jeesLevel === 4) modernJlpt = 5;
    else if (jeesLevel === 3) modernJlpt = 4;
    else if (jeesLevel === 2) modernJlpt = jees2ToModern.get(k) ?? 2;
    else if (jeesLevel === 1) modernJlpt = 1;

    const grade = ch.misc.grade;
    const entry = {
      k,
      g: grade,
      j: modernJlpt,
      s: strokes.length > 0 ? strokes.length : ch.misc.strokeCounts?.[0] || 1,
      f: ch.misc.frequency ?? null,
      ru,
      en,
      on,
      kun,
    };
    entries.push(entry);

    if (strokesByGrade[grade]) {
      strokesByGrade[grade][k] = strokes;
    }
  }

  // Sort deterministically by (grade, frequency, codepoint)
  entries.sort((a, b) => {
    if (a.g !== b.g) return a.g - b.g;
    const fa = a.f ?? 99999;
    const fb = b.f ?? 99999;
    if (fa !== fb) return fa - fb;
    return a.k.codePointAt(0) - b.k.codePointAt(0);
  });

  // Strict verification of official MEXT 2020 & JEES counts
  const gradeCounts = {};
  const jlptCounts = {};
  for (const e of entries) {
    gradeCounts[e.g] = (gradeCounts[e.g] || 0) + 1;
    const jk = e.j === null ? 'null' : String(e.j);
    jlptCounts[jk] = (jlptCounts[jk] || 0) + 1;
  }

  console.log('Total Joyou:', entries.length);
  console.log('Official MEXT 2020 Grades:', gradeCounts);
  console.log('Official JEES-anchored JLPT:', jlptCounts);

  if (entries.length !== 2136) {
    throw new Error(`Expected 2136 Joyou kanji, got ${entries.length}`);
  }
  const expectedGrades = { 1: 80, 2: 160, 3: 200, 4: 202, 5: 193, 6: 191, 8: 1110 };
  for (const [g, cnt] of Object.entries(expectedGrades)) {
    if (gradeCounts[g] !== cnt) {
      throw new Error(`Grade ${g} mismatch: expected ${cnt}, got ${gradeCounts[g]}`);
    }
  }
  const expectedJlpt = { 5: 103, 4: 181, 3: 370, 2: 369, 1: 956, null: 157 };
  for (const [j, cnt] of Object.entries(expectedJlpt)) {
    if (jlptCounts[j] !== cnt) {
      throw new Error(`JLPT ${j} mismatch: expected ${cnt}, got ${jlptCounts[j]}`);
    }
  }
  if (missingRu.length > 0) {
    throw new Error(`Missing Russian meanings for: ${missingRu.join(', ')}`);
  }
  if (missingStrokes.length > 0) {
    throw new Error(`Missing KanjiVG strokes for: ${missingStrokes.join(', ')}`);
  }

  fs.writeFileSync(path.join(OUT_DIR, 'kanji.json'), JSON.stringify(entries));
  for (const [grade, mapObj] of Object.entries(strokesByGrade)) {
    fs.writeFileSync(path.join(OUT_DIR, `strokes-g${grade}.json`), JSON.stringify(mapObj));
  }

  console.log('Successfully generated official MEXT 2020 + JEES dataset!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

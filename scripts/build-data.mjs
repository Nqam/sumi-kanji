import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../public/data');

const JOUYOU_URL = 'https://raw.githubusercontent.com/davidluzgouveia/kanji-data/master/kanji-jouyou.json';
const RU_CSV_URL = 'https://raw.githubusercontent.com/sachebotarev/kanji/main/data/catalog/kanji.csv';
const KANJIVG_URL = 'https://github.com/KanjiVG/kanjivg/releases/download/r20260714/kanjivg-20260714.xml.gz';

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
    .map((s) => s.trim())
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

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  console.log('Fetching Joyou kanji metadata...');
  const jouyouResp = await fetch(JOUYOU_URL);
  if (!jouyouResp.ok) throw new Error(`Failed to fetch kanji-jouyou.json: ${jouyouResp.status}`);
  const jouyou = await jouyouResp.json();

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

  let missingRu = [];
  let missingStrokes = [];

  for (const [k, info] of Object.entries(jouyou)) {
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

    let ru = ruMap.get(k) || MANUAL_RU[k];
    if (!ru || ru.length === 0) {
      missingRu.push(k);
      ru = info.meanings || [];
    }

    const grade = info.grade;
    const entry = {
      k,
      g: grade,
      j: info.jlpt_new ?? null,
      s: strokes.length > 0 ? strokes.length : info.strokes,
      f: info.freq ?? null,
      ru,
      en: info.meanings || [],
      on: info.readings_on || [],
      kun: info.readings_kun || [],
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

  console.log(`Total entries: ${entries.length}`);
  console.log(`Missing RU: ${missingRu.length}`, missingRu);
  console.log(`Missing KanjiVG strokes: ${missingStrokes.length}`, missingStrokes);

  if (entries.length !== 2136) {
    throw new Error(`Expected 2136 Joyou kanji, got ${entries.length}`);
  }
  if (missingRu.length > 0) {
    throw new Error(`Missing Russian meanings for: ${missingRu.join(', ')}`);
  }
  if (missingStrokes.length > 0) {
    throw new Error(`Missing KanjiVG strokes for: ${missingStrokes.join(', ')}`);
  }

  fs.writeFileSync(path.join(OUT_DIR, 'kanji.json'), JSON.stringify(entries));
  for (const [grade, mapObj] of Object.entries(strokesByGrade)) {
    const filePath = path.join(OUT_DIR, `strokes-g${grade}.json`);
    fs.writeFileSync(filePath, JSON.stringify(mapObj));
  }

  console.log('Successfully generated public/data/kanji.json and strokes-g*.json!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

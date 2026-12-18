import type { KanjiEntry, KanjiExample } from '../types/kanji';

const BASE = import.meta.env.BASE_URL || '/sumi-kanji/';

let kanjiPromise: Promise<KanjiEntry[]> | null = null;
const strokeChunkCache = new Map<number, Promise<Record<string, string[]>>>();
const examplesChunkCache = new Map<number, Promise<Record<string, KanjiExample[]>>>();

export async function loadAllKanji(): Promise<KanjiEntry[]> {
  if (!kanjiPromise) {
    kanjiPromise = fetch(`${BASE}data/kanji.json`)
      .then((resp) => {
        if (!resp.ok) {
          throw new Error(`Не удалось загрузить базу иероглифов (${resp.status})`);
        }
        return resp.json() as Promise<KanjiEntry[]>;
      })
      .catch((err) => {
        kanjiPromise = null;
        throw err;
      });
  }
  return kanjiPromise;
}

export async function loadStrokesForGrade(grade: number): Promise<Record<string, string[]>> {
  let pending = strokeChunkCache.get(grade);
  if (!pending) {
    pending = fetch(`${BASE}data/strokes-g${grade}.json`)
      .then((resp) => {
        if (!resp.ok) {
          throw new Error(`Не удалось загрузить начертания для группы ${grade}`);
        }
        return resp.json() as Promise<Record<string, string[]>>;
      })
      .catch((err) => {
        strokeChunkCache.delete(grade);
        throw err;
      });
    strokeChunkCache.set(grade, pending);
  }
  return pending;
}

export async function loadStrokesForKanjiList(
  items: KanjiEntry[]
): Promise<Record<string, string[]>> {
  const grades = Array.from(new Set(items.map((k) => k.g)));
  const chunks = await Promise.all(grades.map((g) => loadStrokesForGrade(g)));
  const byGrade = new Map<number, Record<string, string[]>>();
  grades.forEach((g, idx) => byGrade.set(g, chunks[idx]));

  const merged: Record<string, string[]> = {};
  for (const item of items) {
    const strokes = byGrade.get(item.g)?.[item.k];
    if (strokes) merged[item.k] = strokes;
  }
  return merged;
}

export async function loadExamplesForGrade(
  grade: number
): Promise<Record<string, KanjiExample[]>> {
  let pending = examplesChunkCache.get(grade);
  if (!pending) {
    pending = fetch(`${BASE}data/examples-g${grade}.json`)
      .then((resp) => {
        if (!resp.ok) {
          throw new Error(`Не удалось загрузить примеры слов для группы ${grade}`);
        }
        return resp.json() as Promise<Record<string, KanjiExample[]>>;
      })
      .catch((err) => {
        examplesChunkCache.delete(grade);
        throw err;
      });
    examplesChunkCache.set(grade, pending);
  }
  return pending;
}

export async function loadExamplesForKanjiList(
  items: KanjiEntry[]
): Promise<Record<string, KanjiExample[]>> {
  const grades = Array.from(new Set(items.map((k) => k.g)));
  const chunks = await Promise.all(grades.map((g) => loadExamplesForGrade(g)));
  const byGrade = new Map<number, Record<string, KanjiExample[]>>();
  grades.forEach((g, idx) => byGrade.set(g, chunks[idx]));

  const merged: Record<string, KanjiExample[]> = {};
  for (const item of items) {
    const examples = byGrade.get(item.g)?.[item.k];
    if (examples) merged[item.k] = examples;
  }
  return merged;
}

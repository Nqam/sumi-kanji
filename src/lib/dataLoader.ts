import type { KanjiEntry, KanjiExample } from '../types/kanji';

const BASE = import.meta.env.BASE_URL || '/sumi-kanji/';

let kanjiCache: KanjiEntry[] | null = null;
const strokeChunkCache = new Map<number, Record<string, string[]>>();
const examplesChunkCache = new Map<number, Record<string, KanjiExample[]>>();

export async function loadAllKanji(): Promise<KanjiEntry[]> {
  if (kanjiCache) return kanjiCache;
  const resp = await fetch(`${BASE}data/kanji.json`);
  if (!resp.ok) {
    throw new Error(`Не удалось загрузить базу иероглифов (${resp.status})`);
  }
  const data = (await resp.json()) as KanjiEntry[];
  kanjiCache = data;
  return data;
}

export async function loadStrokesForGrade(grade: number): Promise<Record<string, string[]>> {
  const cached = strokeChunkCache.get(grade);
  if (cached) return cached;

  const resp = await fetch(`${BASE}data/strokes-g${grade}.json`);
  if (!resp.ok) {
    throw new Error(`Не удалось загрузить начертания для группы ${grade}`);
  }
  const map = (await resp.json()) as Record<string, string[]>;
  strokeChunkCache.set(grade, map);
  return map;
}

export async function loadStrokesForKanjiList(
  items: KanjiEntry[]
): Promise<Record<string, string[]>> {
  const grades = Array.from(new Set(items.map((k) => k.g)));
  const chunks = await Promise.all(grades.map((g) => loadStrokesForGrade(g)));
  const merged: Record<string, string[]> = {};
  for (const chunk of chunks) {
    Object.assign(merged, chunk);
  }
  return merged;
}

export async function loadExamplesForGrade(
  grade: number
): Promise<Record<string, KanjiExample[]>> {
  const cached = examplesChunkCache.get(grade);
  if (cached) return cached;

  const resp = await fetch(`${BASE}data/examples-g${grade}.json`);
  if (!resp.ok) {
    throw new Error(`Не удалось загрузить примеры слов для группы ${grade}`);
  }
  const map = (await resp.json()) as Record<string, KanjiExample[]>;
  examplesChunkCache.set(grade, map);
  return map;
}

export async function loadExamplesForKanjiList(
  items: KanjiEntry[]
): Promise<Record<string, KanjiExample[]>> {
  const grades = Array.from(new Set(items.map((k) => k.g)));
  const chunks = await Promise.all(grades.map((g) => loadExamplesForGrade(g)));
  const merged: Record<string, KanjiExample[]> = {};
  for (const chunk of chunks) {
    Object.assign(merged, chunk);
  }
  return merged;
}

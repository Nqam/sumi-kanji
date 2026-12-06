import type { KanjiEntry, KanjiProgress, SortMode } from '../types/kanji';

export interface KanjiGroup {
  id: string;
  mode: SortMode;
  title: string;
  subtitle: string;
  badge: string;
  filter: (k: KanjiEntry) => boolean;
}

export const GRADE_GROUPS: KanjiGroup[] = [
  {
    id: 'grade-1',
    mode: 'grade',
    title: '1 класс',
    subtitle: '1-й класс начальной школы (MEXT 2020)',
    badge: '1年',
    filter: (k) => k.g === 1,
  },
  {
    id: 'grade-2',
    mode: 'grade',
    title: '2 класс',
    subtitle: '2-й класс начальной школы (MEXT 2020)',
    badge: '2年',
    filter: (k) => k.g === 2,
  },
  {
    id: 'grade-3',
    mode: 'grade',
    title: '3 класс',
    subtitle: '3-й класс начальной школы (MEXT 2020)',
    badge: '3年',
    filter: (k) => k.g === 3,
  },
  {
    id: 'grade-4',
    mode: 'grade',
    title: '4 класс',
    subtitle: '4-й класс, включая префектуры (MEXT 2020)',
    badge: '4年',
    filter: (k) => k.g === 4,
  },
  {
    id: 'grade-5',
    mode: 'grade',
    title: '5 класс',
    subtitle: '5-й класс начальной школы (MEXT 2020)',
    badge: '5年',
    filter: (k) => k.g === 5,
  },
  {
    id: 'grade-6',
    mode: 'grade',
    title: '6 класс',
    subtitle: 'Выпускной класс начальной школы (MEXT 2020)',
    badge: '6年',
    filter: (k) => k.g === 6,
  },
  {
    id: 'grade-8',
    mode: 'grade',
    title: 'Средняя школа',
    subtitle: 'Средняя школа · оставшиеся Дзёё',
    badge: '中学',
    filter: (k) => k.g === 8,
  },
];

export const JLPT_GROUPS: KanjiGroup[] = [
  {
    id: 'jlpt-5',
    mode: 'jlpt',
    title: 'JLPT N5',
    subtitle: 'Официальный список JEES 4級 (103)',
    badge: 'N5',
    filter: (k) => k.j === 5,
  },
  {
    id: 'jlpt-4',
    mode: 'jlpt',
    title: 'JLPT N4',
    subtitle: 'Официальный список JEES 3級 (181)',
    badge: 'N4',
    filter: (k) => k.j === 4,
  },
  {
    id: 'jlpt-3',
    mode: 'jlpt',
    title: 'JLPT N3',
    subtitle: 'Первая половина JEES 2級 (370)',
    badge: 'N3',
    filter: (k) => k.j === 3,
  },
  {
    id: 'jlpt-2',
    mode: 'jlpt',
    title: 'JLPT N2',
    subtitle: 'Вторая половина JEES 2級 (369)',
    badge: 'N2',
    filter: (k) => k.j === 2,
  },
  {
    id: 'jlpt-1',
    mode: 'jlpt',
    title: 'JLPT N1',
    subtitle: 'Официальный список JEES 1級 (956)',
    badge: 'N1',
    filter: (k) => k.j === 1,
  },
  {
    id: 'jlpt-none',
    mode: 'jlpt',
    title: 'Доп. Дзёё (реформа 2010)',
    subtitle: 'Добавлены в список Дзёё после JEES 2002',
    badge: '常用',
    filter: (k) => k.j === null,
  },
];

export function getGroupsForMode(mode: SortMode): KanjiGroup[] {
  return mode === 'grade' ? GRADE_GROUPS : JLPT_GROUPS;
}

export function getGroupById(id: string): KanjiGroup | undefined {
  return [...GRADE_GROUPS, ...JLPT_GROUPS].find((g) => g.id === id);
}

export interface GroupProgressSummary {
  total: number;
  newCount: number;
  learning: number;
  mastered: number;
  known: number;
  completed: number;
  percent: number;
}

export function computeGroupProgress(
  items: KanjiEntry[],
  progress: Record<string, KanjiProgress>
): GroupProgressSummary {
  let newCount = 0;
  let learning = 0;
  let mastered = 0;
  let known = 0;

  for (const item of items) {
    const p = progress[item.k];
    const status = p?.status ?? 'new';
    if (status === 'known') known++;
    else if (status === 'mastered') mastered++;
    else if (status === 'learning') learning++;
    else newCount++;
  }

  const total = items.length;
  const completed = mastered + known;
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;

  return { total, newCount, learning, mastered, known, completed, percent };
}

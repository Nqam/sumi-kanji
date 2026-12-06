/**
 * Russian pluralization helper: 1 черта, 2 черты, 5 черт.
 */
export function pluralRu(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.trunc(n));
  const mod100 = abs % 100;
  if (mod100 >= 11 && mod100 <= 19) return many;
  const mod10 = abs % 10;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

export function formatStrokes(n: number): string {
  return `${n} ${pluralRu(n, 'черта', 'черты', 'черт')}`;
}

export function formatDays(n: number): string {
  return `${n} ${pluralRu(n, 'день', 'дня', 'дней')}`;
}

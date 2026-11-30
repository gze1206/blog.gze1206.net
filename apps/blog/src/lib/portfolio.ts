import type { CollectionEntry } from 'astro:content';

export function sortPortfolio<
  T extends {
    readonly id: string;
    readonly data?: {
      readonly priority?: number | undefined;
      readonly period?: string | undefined;
    };
  },
>(entries: readonly T[]): T[] {
  const startMonth = (period?: string): number => {
    const match = period?.match(/^\s*(\d{4})[.\-/](\d{1,2})(?:\D|$)/u);
    if (!match) return -1;
    const month = Number(match[2]);
    return month >= 1 && month <= 12 ? Number(match[1]) * 12 + month : -1;
  };
  return [...entries].sort(
    (a, b) =>
      startMonth(b.data?.period) - startMonth(a.data?.period) || a.id.localeCompare(b.id, 'en'),
  );
}
export async function getPortfolio(): Promise<CollectionEntry<'portfolio'>[]> {
  const { getCollection } = await import('astro:content');
  return sortPortfolio(await getCollection('portfolio'));
}

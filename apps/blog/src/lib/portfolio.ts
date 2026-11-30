import type { CollectionEntry } from 'astro:content';
import { portfolioSchema, selectProjects } from '@gze1206/content-contract';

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
    if (
      period === undefined ||
      !portfolioSchema.safeParse({ title: '', summary: '', stack: ['x'], period }).success
    )
      return -1;
    return Number(period.slice(0, 4)) * 12 + Number(period.slice(5, 7));
  };
  return [...entries].sort(
    (a, b) =>
      (a.data?.priority ?? Infinity) - (b.data?.priority ?? Infinity) ||
      startMonth(b.data?.period) - startMonth(a.data?.period) ||
      a.id.localeCompare(b.id, 'en'),
  );
}
export function portfolioForDisplay<
  T extends {
    readonly id: string;
    readonly data: {
      readonly showInPortfolio?: boolean | undefined;
      readonly showInResume?: boolean | undefined;
      readonly period?: string | undefined;
    };
  },
>(entries: readonly T[]): T[] {
  return sortPortfolio(selectProjects(entries, 'portfolio'));
}

export async function getAllPortfolio(): Promise<CollectionEntry<'portfolio'>[]> {
  const { getCollection } = await import('astro:content');
  return await getCollection('portfolio');
}

export async function getPortfolio(): Promise<CollectionEntry<'portfolio'>[]> {
  return portfolioForDisplay(await getAllPortfolio());
}

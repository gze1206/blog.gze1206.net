import type { CollectionEntry } from 'astro:content';
import { sortProjects } from '@gze1206/content-contract';

export function sortPortfolio<
  T extends {
    readonly id: string;
    readonly data?: {
      readonly priority?: number | undefined;
      readonly period?: string | undefined;
    };
  },
>(entries: readonly T[]): T[] {
  return sortProjects(
    entries.map((entry) => ({ id: entry.id, data: entry.data ?? {}, entry })),
  ).map(({ entry }) => entry);
}
export async function getPortfolio(): Promise<CollectionEntry<'portfolio'>[]> {
  const { getCollection } = await import('astro:content');
  return sortPortfolio(await getCollection('portfolio'));
}

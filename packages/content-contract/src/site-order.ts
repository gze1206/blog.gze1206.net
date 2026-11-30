interface Entry<T> {
  readonly id: string;
  readonly data: T;
}

function start(period: string | undefined): string {
  return period?.slice(0, 7) ?? '';
}

function end(period: string | undefined): string {
  if (!period) return '';
  const value = period.split(' – ')[1];
  return value === '현재' ? '9999.99' : (value ?? '');
}

export function sortExperiences<
  T extends Entry<{
    readonly period: string;
    readonly endDate: Date | null;
    readonly visible: boolean;
  }>,
>(entries: readonly T[]): T[] {
  return entries
    .filter(({ data }) => data.visible)
    .sort((a, b) => {
      const ae = a.data.endDate?.getTime() ?? Infinity;
      const be = b.data.endDate?.getTime() ?? Infinity;
      if (ae !== be) return ae > be ? -1 : 1;
      return start(b.data.period).localeCompare(start(a.data.period)) || a.id.localeCompare(b.id);
    });
}

export function sortProjects<
  T extends Entry<{ readonly priority?: number | undefined; readonly period?: string | undefined }>,
>(entries: readonly T[]): T[] {
  return [...entries].sort(
    (a, b) =>
      (a.data.priority ?? Infinity) - (b.data.priority ?? Infinity) ||
      end(b.data.period).localeCompare(end(a.data.period)) ||
      start(b.data.period).localeCompare(start(a.data.period)) ||
      a.id.localeCompare(b.id),
  );
}

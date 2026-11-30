/** 지원 형식과 달력을 검증하며 시간대 없는 ISO 시각은 UTC로 해석한다. */
export function sortTimestamp(value: unknown): number {
  if (typeof value !== 'string' || value === '') return -Infinity;
  const iso =
    /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?([Zz]|[+-]\d{2}:?\d{2})?)?$/u.exec(
      value,
    );
  const utc =
    /^(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat), (\d{2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{4}) \d{2}:\d{2}:\d{2} GMT$/u.exec(
      value,
    );
  const dateString =
    /^(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{2}) (\d{4}) \d{2}:\d{2}:\d{2} GMT[+-]\d{4}(?: \([^()\r\n]+\))?$/u.exec(
      value,
    );
  if (!iso && !utc && !dateString) return -Infinity;
  const months = [
    'jan',
    'feb',
    'mar',
    'apr',
    'may',
    'jun',
    'jul',
    'aug',
    'sep',
    'oct',
    'nov',
    'dec',
  ];
  const year = Number(iso?.[1] ?? utc?.[3] ?? dateString?.[3]);
  const month = iso
    ? Number(iso[2])
    : months.indexOf((utc?.[2] ?? dateString?.[1] ?? '').toLowerCase()) + 1;
  const day = Number(iso?.[3] ?? utc?.[1] ?? dateString?.[2]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > (days[month - 1] ?? 0)) return -Infinity;
  const normalized = iso?.[4] !== undefined && iso[8] === undefined ? `${value}Z` : value;
  const date = Date.parse(normalized);
  return Number.isFinite(date) ? date : -Infinity;
}

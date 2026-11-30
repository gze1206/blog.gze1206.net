/** Date.parse가 지원하는 표준 형식에서 존재하지 않는 달력 날짜의 자동 보정은 거부한다. */
export function sortTimestamp(value: unknown): number {
  if (typeof value !== 'string' || value === '') return -Infinity;
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?=$|[Tt\sZz])/u.exec(value);
  const utc = /^(?:[A-Za-z]{3},?\s+)?(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})\b/u.exec(value);
  const dateString = /^(?:[A-Za-z]{3}\s+)?([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4})\b/u.exec(value);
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
  if (!iso && !utc && !dateString) return -Infinity;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > (days[month - 1] ?? 0)) return -Infinity;
  const date = Date.parse(value);
  return Number.isFinite(date) ? date : -Infinity;
}

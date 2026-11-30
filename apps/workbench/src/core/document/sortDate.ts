/** 입력 계약이 허용하는 날짜를 정렬하되 Date.parse의 달력 날짜 자동 보정은 거부한다. */
export function sortTimestamp(value: unknown): number {
  if (typeof value !== 'string' || value === '') return -Infinity;
  const match = /^(\d{4})-(\d{2})-(\d{2})(?=$|[Tt\sZz])/u.exec(value);
  if (!match) return -Infinity;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > (days[month - 1] ?? 0)) return -Infinity;
  const date = Date.parse(value);
  return Number.isFinite(date) ? date : -Infinity;
}

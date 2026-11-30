import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';
import { sortTimestamp } from './sortDate.js';

it('NOR-221 AC-5: 지원 날짜는 전체 구문과 달력을 검증하고 오프셋을 UTC로 비교한다', () => {
  expect(sortTimestamp('2026-07-21')).toBe(Date.parse('2026-07-21T00:00:00Z'));
  expect(sortTimestamp('2021-10-28T14:20:23.833Z')).toBe(Date.parse('2021-10-28T14:20:23.833Z'));
  expect(sortTimestamp('2024-02-29T21:00:00+09:00')).toBe(Date.parse('2024-02-29T12:00:00Z'));
  expect(sortTimestamp('Thu, 29 Feb 2024 12:00:00 GMT')).toBe(Date.parse('2024-02-29T12:00:00Z'));
  expect(sortTimestamp('Thu Feb 29 2024 13:00:00 GMT+0000 (Coordinated Universal Time)')).toBe(
    Date.parse('2024-02-29T13:00:00Z'),
  );
  for (const bad of [
    '2030-02-30T12:00:00+09:00',
    '2024-01-01T12:00:00Zjunk',
    '2024-01-01Z',
    'Thu, 29 Feb 2024 12:00:00 GMT junk',
    'Thu Feb 29 2024 13:00:00 GMT+0000 (UTC) junk',
    '2024-01-01T25:00:00Z',
  ]) {
    expect(sortTimestamp(bad), bad).toBe(-Infinity);
  }
});

it('NOR-221 AC-5: 시간대 없는 시각은 서로 다른 호스트 시간대에서도 UTC로 정렬한다', () => {
  const moduleUrl = new URL('./sortDate.ts', import.meta.url).href;
  const script = `import { sortTimestamp } from ${JSON.stringify(moduleUrl)}; console.log(sortTimestamp('2024-02-29T12:00:00'));`;
  const run = (tz: string) =>
    execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, TZ: tz },
      encoding: 'utf8',
    }).trim();
  expect(run('Asia/Seoul')).toBe(String(Date.parse('2024-02-29T12:00:00Z')));
  expect(run('America/New_York')).toBe(run('Asia/Seoul'));
});

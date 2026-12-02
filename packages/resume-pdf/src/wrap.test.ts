import { describe, expect, it } from 'vitest';
import { wrapText } from './wrap.ts';

/** 글자마다 폭 10 인 고정폭 측정. */
const measure = (value: string) => value.length * 10;

describe('wrapText', () => {
  it('NOR-273 AC-5: 한글 단어를 중간에서 끊지 않고 띄어쓰기에서만 줄을 바꾼다', () => {
    const text = '플레이어블 광고를 만들며 타입스크립트와 엔티티 컴포넌트 시스템을 도입했습니다';
    const lines = wrapText(text, 120, measure);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(' ').split(/\s+/u)).toEqual(text.split(/\s+/u));
    for (const line of lines) expect(measure(line)).toBeLessThanOrEqual(120);
  });

  it('NOR-273 AC-5: 줄 끝에 문장부호만 홀로 남지 않는다', () => {
    const lines = wrapText('가나다라마바사아자차, 카타파하', 100, measure);
    for (const line of lines) expect(line.trim()).not.toMatch(/^[,.)]$/u);
    expect(lines.join('').replace(/\s/gu, '')).toBe('가나다라마바사아자차,카타파하');
    expect(lines.some((line) => line.includes('차,'))).toBe(true);
  });

  it('NOR-273 AC-5: 한 줄보다 긴 단어는 글자 단위로 끊어 넘치지 않게 한다', () => {
    const lines = wrapText('가'.repeat(30), 100, measure);
    expect(lines.join('')).toBe('가'.repeat(30));
    for (const line of lines) expect(measure(line)).toBeLessThanOrEqual(100);
  });

  it('NOR-273 AC-5: 줄바꿈 문자는 문단을 나누고 영문 단어도 온전히 넘긴다', () => {
    expect(wrapText('첫째\n둘째', 100, measure)).toEqual(['첫째', '둘째']);
    const lines = wrapText('use TypeScript and Phaser.js today', 150, measure);
    expect(lines.join(' ').split(/\s+/u)).toEqual([
      'use',
      'TypeScript',
      'and',
      'Phaser.js',
      'today',
    ]);
  });

  it('NOR-273 AC-5: 여는 따옴표가 줄 끝에서 넘쳐도 줄이 공백으로 시작하지 않는다', () => {
    const lines = wrapText('가나다라마바사 "엔진"을 만들었다', 80, measure);
    for (const line of lines) expect(line).toBe(line.trimStart());
    expect(lines.join(' ').split(/\s+/u)).toEqual(['가나다라마바사', '"엔진"을', '만들었다']);
  });

  it('NOR-273 AC-5: 줄 전체가 한 단어여도 줄머리에 닫는 문장부호가 연달아 오지 않는다', () => {
    const lines = wrapText('가나다라마바사아자차.)', 100, measure);
    for (const line of lines) expect(line).not.toMatch(/^[.)]/u);
    expect(lines.join('')).toBe('가나다라마바사아자차.)');
  });
  it('NOR-282 AC-2: 짧은 괄호 덧말은 괄호 앞에서 통째로 넘기고 긴 덧말은 넘치지 않게 끊는다', () => {
    const lines = wrapText('1인 기획·개발(AI 코딩 에이전트 활용)', 190, measure);
    expect(lines).toEqual(['1인 기획·개발', '(AI 코딩 에이전트 활용)']);
    const long = wrapText('가(' + '나다라 '.repeat(8) + ')', 100, measure);
    for (const line of long) expect(measure(line)).toBeLessThanOrEqual(100);
  });
});

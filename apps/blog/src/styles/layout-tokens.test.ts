import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./global.css', import.meta.url), 'utf8');
const about = readFileSync(new URL('../pages/about.astro', import.meta.url), 'utf8');

describe('NOR-264 레이아웃 토큰', () => {
  it('NOR-264 AC-6: 간격·열·타이포 토큰이 정의돼 있다', () => {
    for (const name of [
      '--space-1',
      '--space-2',
      '--space-3',
      '--space-4',
      '--space-5',
      '--space-6',
      '--space-section',
      '--column-meta',
      '--column-gap',
      '--text-display',
      '--text-title',
      '--text-section',
      '--text-subsection',
      '--text-lead',
      '--text-body',
      '--text-small',
      '--text-meta',
    ]) {
      expect(css, name).toMatch(new RegExp(`${name}:`, 'u'));
    }
  });

  it('NOR-264 AC-1: 소개의 경력 항목에는 토글이 없다', () => {
    expect(about).not.toContain('<details');
    expect(css).not.toContain('.career-entry__summary::after');
  });
});

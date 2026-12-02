import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const dir = new URL('./portfolio/', import.meta.url);

describe('GH-218 원고의 링크 주소', () => {
  it('GH-218 AC-9: 포트폴리오 원고에는 utm_ 파라미터가 없다', () => {
    const files = readdirSync(dir).filter((name) => name.endsWith('.json'));
    expect(files.length).toBeGreaterThan(0);
    for (const name of files) {
      expect(readFileSync(new URL(name, dir), 'utf8'), name).not.toMatch(/utm_/iu);
    }
  });
});

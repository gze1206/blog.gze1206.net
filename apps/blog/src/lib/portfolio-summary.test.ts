import { describe, expect, it } from 'vitest';
import { portfolioSummary } from './portfolio-summary';

describe('portfolio summary links', () => {
  it('preserves text and converts safe inline links', () => {
    expect(portfolioSummary('앞 [Bezi jam #15](https://itch.io/jam/bezi-jam-15) 뒤')).toEqual([
      { text: '앞 ' },
      { text: 'Bezi jam #15', href: 'https://itch.io/jam/bezi-jam-15' },
      { text: ' 뒤' },
    ]);
    expect(portfolioSummary('일반 **텍스트** <script>')).toEqual([{ text: '일반 **텍스트** <script>' }]);
  });

  it('keeps unsafe and malformed links as text', () => {
    for (const input of ['[x](javascript:alert(1))', '[x](data:text/html,abc)', '[x](//evil.test)', '[x](https://)', '[x](https://evil.test/a b)', '[x](https://ok.test']) {
      expect(portfolioSummary(input)).toEqual([{ text: input }]);
    }
  });
});

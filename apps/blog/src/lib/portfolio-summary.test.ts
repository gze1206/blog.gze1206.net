import { describe, expect, it } from 'vitest';
import { portfolioSummary } from './portfolio-summary';
import { localizePortfolio } from './site-i18n';

describe('portfolio summary links', () => {
  it('preserves text and converts safe inline links', () => {
    expect(portfolioSummary('앞 [Bezi jam #15](https://itch.io/jam/bezi-jam-15) 뒤')).toEqual([
      { text: '앞 ' },
      { text: 'Bezi jam #15', href: 'https://itch.io/jam/bezi-jam-15' },
      { text: ' 뒤' },
    ]);
    expect(portfolioSummary('[문서](https://example.com/a_(b))')).toEqual([
      { text: '문서', href: 'https://example.com/a_(b)' },
    ]);
    expect(portfolioSummary('일반 **텍스트** <script>')).toEqual([
      { text: '일반 **텍스트** <script>' },
    ]);
  });

  it('renders the Korean link when the English translation falls back', () => {
    const entry = {
      title: '작업',
      summary: '[링크](https://example.com)',
      stack: [],
      highlights: [],
      media: [],
    };
    expect(portfolioSummary(localizePortfolio(entry, 'en').summary)).toEqual([
      { text: '링크', href: 'https://example.com' },
    ]);
  });

  it('leaves code spans and fenced code untouched while rendering links outside them', () => {
    const source =
      '`[코드](https://example.com)` [밖](https://example.com)\n\n```md\n[펜스](https://example.com)\n```';
    expect(portfolioSummary(source)).toEqual([
      { text: '`[코드](https://example.com)` ' },
      { text: '밖', href: 'https://example.com' },
      { text: '\n\n```md\n[펜스](https://example.com)\n```' },
    ]);
  });

  it('keeps unsafe and malformed links as text', () => {
    for (const input of [
      '[x](javascript:alert(1))',
      '[x](data:text/html,abc)',
      '[x](//evil.test)',
      '[x](https://)',
      '[x](https://evil.test/a b)',
      '[x](https://ok.test',
    ]) {
      expect(portfolioSummary(input)).toEqual([{ text: input }]);
    }
  });
});

import { describe, expect, it, vi } from 'vitest';
import Markdoc from '@markdoc/markdoc';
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

  it('parses the full summary once and preserves many links and code contexts', () => {
    const source =
      'PORTFOLIOSUMMARYMARKER ' +
      '일반 텍스트 '.repeat(100) +
      ' [첫째](https://example.com/1) `[코드](https://example.com/c)` ' +
      '[둘째](https://example.com/2)\n\n```md\n[펜스](https://example.com/f)\n```\n' +
      '[셋째](https://example.com/3) [위험](javascript:alert(1))';
    const parse = vi.spyOn(Markdoc, 'parse');
    try {
      const parts = portfolioSummary(source);
      expect(parts.filter((part) => part.href)).toEqual([
        { text: '첫째', href: 'https://example.com/1' },
        { text: '둘째', href: 'https://example.com/2' },
        { text: '셋째', href: 'https://example.com/3' },
      ]);
      expect(parts.map((part) => part.text).join('')).toContain('`[코드](https://example.com/c)`');
      expect(parts.map((part) => part.text).join('')).toContain('[펜스](https://example.com/f)');
      expect(parts.map((part) => part.text).join('')).toContain('[위험](javascript:alert(1))');
      expect(
        parse.mock.calls.filter(
          ([value]) => typeof value === 'string' && value.length > source.length / 2,
        ),
      ).toHaveLength(1);
    } finally {
      parse.mockRestore();
    }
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

it('NOR-257 AC-6: 정본과 공식 별칭의 인코딩된 미수록 상세 링크만 평문으로 바꾼다', async () => {
  const { publicPortfolioSummary } = await import('@gze1206/content-contract/portfolio-summary');
  const hidden = [
    'https://gze1206.net/%70ortfolio/h%69dden',
    'http://www.gze1206.net/en/%70ortfolio/hidden/?a=1#x',
    'https://blog.gze1206.net/en/portfolio/%68idden',
    'https://gze1206.net/portfolio/a/../hidden',
    'https://gze1206.net/%65n%2Fportfolio%2Fhidden',
  ];
  const keep = [
    'https://gze1206.net/portfolio/shown',
    'https://gze1206.net/portfolio/hidden/child',
    'https://example.com/portfolio/hidden',
    'https://gze1206.net.evil.test/portfolio/hidden',
    'https://gze1206.net:444/portfolio/hidden',
    'https://gze1206.net/portfolio/%25%36%38idden',
    'https://gze1206.net/portfolio/%zz',
  ];
  for (const href of hidden)
    expect(publicPortfolioSummary(`[라벨](${href})`, ['shown'])).toEqual([{ text: '라벨' }]);
  for (const href of keep)
    expect(publicPortfolioSummary(`[라벨](${href})`, ['shown'])).toEqual(
      portfolioSummary(`[라벨](${href})`),
    );
  expect(publicPortfolioSummary('[위험](javascript:alert(1)) `<x>`', ['shown'])).toEqual([
    { text: '[위험](javascript:alert(1)) `<x>`' },
  ]);
});

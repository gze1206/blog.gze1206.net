import { describe, expect, it } from 'vitest';
import { portfolioLinkItems } from './portfolio-links.ts';

describe('NOR-279 링크 표시 함수', () => {
  it('NOR-279 AC-2: play·store 의 기본 표시명을 한·영으로 돌려준다', () => {
    const links = [{ play: 'https://a.test/' }, { store: 'https://b.test/' }];
    expect(portfolioLinkItems(links, 'ko').map((item) => item.label)).toEqual([
      '플레이하기',
      '스토어 페이지',
    ]);
    expect(portfolioLinkItems(links, 'en').map((item) => item.label)).toEqual([
      'Play',
      'Store page',
    ]);
  });

  it('NOR-279 AC-2: 입력 순서와 상관없이 play 가 앞에 오고 같은 종류는 입력 순서를 지킨다', () => {
    const links = [
      { video: 'https://v.test/' },
      { repo: 'https://r1.test/' },
      { demo: 'https://d.test/' },
      { store: 'https://s.test/' },
      { repo: 'https://r2.test/' },
      { play: 'https://p.test/' },
      { article: 'https://w.test/' },
    ];
    expect(portfolioLinkItems(links, 'ko').map((item) => item.url)).toEqual([
      'https://p.test/',
      'https://s.test/',
      'https://d.test/',
      'https://r1.test/',
      'https://r2.test/',
      'https://w.test/',
      'https://v.test/',
    ]);
  });

  it('NOR-279 AC-2: label 은 표시명만 덮어쓰고 kind 와 순서는 그대로다', () => {
    const links = [
      { demo: 'https://d.test/' },
      { play: 'https://p.test/', label: '지금 하기', labelEn: 'Play now' },
    ];
    const ko = portfolioLinkItems(links, 'ko');
    expect(ko[0]).toEqual({ kind: 'play', url: 'https://p.test/', label: '지금 하기' });
    expect(portfolioLinkItems(links, 'en')[0]?.label).toBe('Play now');
  });
});

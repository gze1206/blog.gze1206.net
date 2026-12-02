import { afterEach, describe, expect, it, vi } from 'vitest';
import { classifyLinkClick, contentGroupFor, searchEventParams } from './analytics-events.ts';
import { sendEvent } from './analytics.ts';

const ORIGIN = 'https://gze1206.net';
const click = (href: string, extra: { location?: string; kind?: string; contact?: boolean } = {}) =>
  classifyLinkClick({ href, origin: ORIGIN, location: extra.location ?? 'other', ...extra });

describe('GH-222 이벤트 판별', () => {
  it('GH-222 AC-1: 경로를 콘텐츠 그룹으로 나눈다', () => {
    const cases: Record<string, string> = {
      '/': 'home',
      '/blog': 'blog',
      '/blog/2': 'blog',
      '/blog/c-9-0-record-type': 'post',
      '/portfolio': 'portfolio',
      '/portfolio/glitch-trick': 'portfolio',
      '/about': 'about',
      '/topics': 'topics',
      '/category/dotnet': 'topics',
      '/tags/unity': 'topics',
      '/series': 'series',
      '/series/astro': 'series',
      '/books': 'books',
      '/books/some-book': 'books',
      '/experience/gameduo': 'experience',
      '/privacy': 'other',
      '/404': 'other',
    };
    for (const [path, group] of Object.entries(cases)) {
      expect(contentGroupFor(path), path).toBe(group);
    }
  });

  it('GH-222 AC-1: 영문판도 같은 그룹이다', () => {
    expect(contentGroupFor('/en')).toBe('home');
    expect(contentGroupFor('/en/')).toBe('home');
    expect(contentGroupFor('/en/blog/some-post')).toBe('post');
    expect(contentGroupFor('/en/blog/3')).toBe('blog');
    expect(contentGroupFor('/en/portfolio/glitch-trick')).toBe('portfolio');
    expect(contentGroupFor('/en/about')).toBe('about');
  });

  it('GH-222 AC-3: 경력기술서 PDF 링크는 resume_download 다', () => {
    expect(click(`${ORIGIN}/resume.pdf`, { location: 'about' })).toEqual({
      name: 'resume_download',
      params: { link_location: 'about' },
    });
    expect(click('/resume.pdf', { location: 'footer' })?.name).toBe('resume_download');
    // 다른 PDF 와 다른 호스트의 같은 이름은 아니다.
    expect(click(`${ORIGIN}/other.pdf`)).toBeNull();
    expect(click('https://example.com/resume.pdf')).toBeNull();
  });

  it('GH-222 AC-4: 포트폴리오 게임 링크는 project_id·link_kind·link_location 을 담는다', () => {
    const href =
      'https://noru0806.itch.io/glitch-trick?utm_source=gze1206.net&utm_medium=portfolio&utm_campaign=glitch-trick';
    expect(click(href, { location: 'portfolio_detail', kind: 'play' })).toEqual({
      name: 'game_link_click',
      params: { project_id: 'glitch-trick', link_kind: 'play', link_location: 'portfolio_detail' },
    });
  });

  it('GH-222 AC-4: 글 본문 게임 링크는 project_id 없이 호스트로 종류를 정한다', () => {
    const steam =
      'https://store.steampowered.com/app/1/?utm_source=gze1206.net&utm_medium=post&utm_campaign=some-post';
    expect(click(steam, { location: 'post' })).toEqual({
      name: 'game_link_click',
      params: { link_kind: 'store', link_location: 'post' },
    });
    expect(click('https://itch.io/g/1', { location: 'post' })?.params).toEqual({
      link_kind: 'play',
      link_location: 'post',
    });
  });

  it('GH-222 AC-4: project_id 는 프로젝트 id 모양일 때만 싣는다', () => {
    const base = 'https://itch.io/x?utm_source=gze1206.net&utm_medium=portfolio&utm_campaign=';
    for (const bad of ['Has%20Space', 'a'.repeat(65), 'x%40example.com', '']) {
      expect(click(base + bad, { location: 'other' })?.params, bad).not.toHaveProperty(
        'project_id',
      );
    }
  });

  it('GH-222 AC-4: 접미사만 닮은 호스트와 다른 외부 링크는 게임 링크가 아니다', () => {
    expect(click('https://evil-itch.io/x')).toBeNull();
    expect(click('https://itch.io.evil.test/x')).toBeNull();
    expect(click('https://www.youtube.com/watch?v=1')).toBeNull();
  });

  it('GH-222 AC-5: 연락처 링크는 contact_type 만 보내고 주소는 보내지 않는다', () => {
    const mail = click('mailto:someone@example.com', { location: 'about', contact: true });
    expect(mail).toEqual({
      name: 'contact_click',
      params: { contact_type: 'email', link_location: 'about' },
    });
    expect(JSON.stringify(mail)).not.toContain('example.com');
    // 연락처 영역 밖이어도 mailto 는 연락처다.
    expect(click('mailto:someone@example.com')?.name).toBe('contact_click');
    const types: Record<string, string> = {
      'https://github.com/gze1206': 'github',
      'https://solved.ac/gze1206': 'solved_ac',
      'https://steamcommunity.com/id/gze1206/': 'steam',
      'https://www.linkedin.com/in/x': 'linkedin',
      'https://example.org/me': 'other',
    };
    for (const [href, type] of Object.entries(types)) {
      const event = click(href, { location: 'about', contact: true });
      expect(event?.params['contact_type'], href).toBe(type);
      expect(JSON.stringify(event)).not.toContain(href);
    }
  });

  it('GH-222 AC-6: 내부 링크와 연락처 영역 밖의 외부 링크는 이벤트가 없다', () => {
    expect(click('/portfolio')).toBeNull();
    expect(click(`${ORIGIN}/blog/x`)).toBeNull();
    expect(click('https://github.com/withastro/astro')).toBeNull();
    expect(click('javascript:void(0)')).toBeNull();
    expect(click('not a url')).toBeNull();
  });

  it('GH-222 AC-8: search_term 은 100자로 자르고 이메일 주소는 가린다', () => {
    expect(searchEventParams('  astro  ', 3)).toEqual({ search_term: 'astro', search_results: 3 });
    expect(searchEventParams('가'.repeat(150), 0).search_term).toHaveLength(100);
    const redacted = searchEventParams('contact me@example.com please', 1);
    expect(redacted.search_term).toBe('contact [redacted] please');
  });
});

describe('GH-222 AC-2: sendEvent', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('GH-222 AC-2: dataLayer 에 event 명령을 arguments 로 쌓고 undefined 는 뺀다', () => {
    const dataLayer: unknown[] = [];
    vi.stubGlobal('window', { dataLayer });
    sendEvent('contact_click', { contact_type: 'github', link_location: undefined });
    expect(dataLayer).toHaveLength(1);
    const entry = dataLayer[0] as IArguments;
    expect(Object.prototype.toString.call(entry)).toBe('[object Arguments]');
    expect([...Array.from(entry)]).toEqual(['event', 'contact_click', { contact_type: 'github' }]);
  });

  it('GH-222 AC-2: window 나 dataLayer 가 없거나 막혀 있어도 던지지 않는다', () => {
    vi.stubGlobal('window', undefined);
    expect(() => sendEvent('x', {})).not.toThrow();
    vi.stubGlobal('window', { dataLayer: 'blocked' });
    expect(() => sendEvent('x', {})).not.toThrow();
    vi.stubGlobal('window', {
      dataLayer: {
        push() {
          throw new Error('blocked');
        },
      },
    });
    expect(() => sendEvent('x', {})).not.toThrow();
  });
});

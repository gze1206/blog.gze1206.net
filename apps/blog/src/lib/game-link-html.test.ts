import { describe, expect, it } from 'vitest';
import { decorateGameLinks } from './game-link-html.ts';

const ctx = { medium: 'post', campaign: 'my-post' } as const;
const utm = 'utm_source=gze1206.net&amp;utm_medium=post&amp;utm_campaign=my-post';

describe('GH-218 글 본문 게임 링크', () => {
  it('GH-218 AC-5: 대상 링크의 href 만 바꾸고 나머지 속성·링크는 그대로 둔다', () => {
    const html =
      '<p><a class="x" href="https://noru0806.itch.io/glitch-trick" target="_blank">플레이</a> ' +
      '<a href="https://github.com/gze1206">GitHub</a> <a href="/blog/x">내부</a></p>';
    expect(decorateGameLinks(html, ctx)).toBe(
      `<p><a class="x" href="https://noru0806.itch.io/glitch-trick?${utm}" target="_blank">플레이</a> ` +
        '<a href="https://github.com/gze1206">GitHub</a> <a href="/blog/x">내부</a></p>',
    );
  });

  it('GH-218 AC-5: 속성의 &amp; 를 풀어 쿼리를 보존하고 다시 &amp; 로 쓴다', () => {
    expect(decorateGameLinks("<a href='https://itch.io/x?a=1&amp;b=2#h'>j</a>", ctx)).toBe(
      `<a href='https://itch.io/x?a=1&amp;b=2&amp;${utm}#h'>j</a>`,
    );
  });

  it('GH-218 AC-5: 이미 utm 이 있거나 대상이 없으면 문자열을 그대로 돌려준다', () => {
    const tagged = '<a href="https://itch.io/x?utm_source=a">j</a>';
    expect(decorateGameLinks(tagged, ctx)).toBe(tagged);
    const none = '<p>itch.io 와 <code>&lt;a href="https://itch.io/x"&gt;</code></p>';
    expect(decorateGameLinks(none, ctx)).toBe(none);
  });

  it('GH-218 AC-5: 영문 글은 utm_content=en 이 붙는다', () => {
    expect(
      decorateGameLinks('<a href="https://itch.io/x">j</a>', { ...ctx, lang: 'en' }),
    ).toContain('&amp;utm_content=en"');
  });

  it('GH-218 AC-5: 따옴표 엔티티가 든 주소와 속성값 안의 > 가 있어도 UTM 을 붙인다', () => {
    expect(decorateGameLinks('<a href="https://x.itch.io/g?q=it&#39;s">j</a>', ctx)).toBe(
      `<a href="https://x.itch.io/g?q=it&#39;s&amp;${utm}">j</a>`,
    );
    expect(decorateGameLinks('<a title="a>b" href="https://itch.io/x">j</a>', ctx)).toBe(
      `<a title="a>b" href="https://itch.io/x?${utm}">j</a>`,
    );
  });
});

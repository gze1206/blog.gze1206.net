import { describe, expect, it } from 'vitest';
import { withGameLinkUtm } from './utm.ts';

const post = { medium: 'post', campaign: 'my-post' } as const;
const portfolio = { medium: 'portfolio', campaign: 'glitch-trick' } as const;

describe('GH-218 게임 링크 UTM', () => {
  it('GH-218 AC-1: itch.io·*.itch.io·store.steampowered.com 만 대상이다', () => {
    for (const url of [
      'https://itch.io/jam/bezi-jam-15',
      'https://noru0806.itch.io/glitch-trick',
      'http://a.b.itch.io/x',
      'https://ITCH.IO/x',
      'https://itch.io./x',
      'https://store.steampowered.com/app/5151850/Boss_Toss/',
    ]) {
      expect(withGameLinkUtm(url, portfolio), url).not.toBe(url);
      expect(withGameLinkUtm(url, portfolio), url).toContain('utm_source=gze1206.net');
    }
  });

  it('GH-218 AC-1: 다른 호스트·접미사만 닮은 호스트·잘못된 주소는 그대로 둔다', () => {
    for (const url of [
      'https://github.com/gze1206/blog',
      'https://evil-itch.io/x',
      'https://itch.io.evil.test/x',
      'https://notitch.io/x',
      'https://steampowered.com/app/1',
      'https://steamcommunity.com/app/1',
      'https://example.com/?next=https://itch.io/',
      'mailto:itch.io@example.com',
      'javascript:alert(1)//itch.io',
      '/portfolio/glitch-trick',
      'not a url',
      '',
    ]) {
      expect(withGameLinkUtm(url, post), url).toBe(url);
    }
  });

  it('GH-218 AC-2: source·medium·campaign 순서로 붙고 한국어에는 content 가 없다', () => {
    expect(withGameLinkUtm('https://noru0806.itch.io/glitch-trick', portfolio)).toBe(
      'https://noru0806.itch.io/glitch-trick?utm_source=gze1206.net&utm_medium=portfolio&utm_campaign=glitch-trick',
    );
    expect(
      withGameLinkUtm('https://noru0806.itch.io/glitch-trick', { ...portfolio, lang: 'ko' }),
    ).not.toContain('utm_content');
  });

  it('GH-218 AC-2: 영문이면 끝에 utm_content=en 을 붙이고 값은 인코딩한다', () => {
    expect(
      withGameLinkUtm('https://store.steampowered.com/app/1/', {
        medium: 'resume_pdf',
        campaign: 'a b&c',
        lang: 'en',
      }),
    ).toBe(
      'https://store.steampowered.com/app/1/?utm_source=gze1206.net&utm_medium=resume_pdf&utm_campaign=a%20b%26c&utm_content=en',
    );
  });

  it('GH-218 AC-3: 기존 쿼리는 원문 그대로 두고 해시는 맨 끝에 남긴다', () => {
    expect(withGameLinkUtm('https://itch.io/jam/x?a=1+2&b=%20c#top', post)).toBe(
      'https://itch.io/jam/x?a=1+2&b=%20c&utm_source=gze1206.net&utm_medium=post&utm_campaign=my-post#top',
    );
    expect(withGameLinkUtm('https://itch.io/jam/x#top', post)).toBe(
      'https://itch.io/jam/x?utm_source=gze1206.net&utm_medium=post&utm_campaign=my-post#top',
    );
    expect(withGameLinkUtm('https://itch.io/jam/x?', post)).toBe(
      'https://itch.io/jam/x?utm_source=gze1206.net&utm_medium=post&utm_campaign=my-post',
    );
    expect(withGameLinkUtm('https://itch.io/jam/x?a=1&', post)).toBe(
      'https://itch.io/jam/x?a=1&utm_source=gze1206.net&utm_medium=post&utm_campaign=my-post',
    );
  });

  it('GH-218 AC-4: 이미 utm_ 파라미터가 있으면 아무것도 바꾸지 않는다', () => {
    for (const url of [
      'https://itch.io/x?utm_source=newsletter',
      'https://itch.io/x?a=1&UTM_Campaign=spring#h',
      'https://store.steampowered.com/app/1/?utm_medium=x&utm_source=y',
    ]) {
      expect(withGameLinkUtm(url, post), url).toBe(url);
    }
  });

  it('GH-218 AC-4: 두 번 적용해도 결과가 같다', () => {
    const once = withGameLinkUtm('https://itch.io/x?a=1#h', { ...post, lang: 'en' });
    expect(withGameLinkUtm(once, post)).toBe(once);
  });

  it('GH-218 AC-4: 쿼리 값 안에 utm_ 가 들어 있어도 파라미터 이름이 아니면 붙인다', () => {
    expect(withGameLinkUtm('https://itch.io/x?ref=utm_source', post)).toContain(
      '&utm_source=gze1206.net',
    );
  });
});

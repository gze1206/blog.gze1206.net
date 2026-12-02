import { describe, expect, it } from 'vitest';
import {
  cardStack,
  cardTagline,
  formatPeriod,
  highlightFigures,
  neighbors,
  portfolioLinks,
  teamLabel,
} from './career-display';

describe('NOR-259 경력·포트폴리오 표시 도우미', () => {
  it('NOR-259 AC-3: 같은 달이면 기간을 한 번만 쓰고 영어는 현재를 Present 로 바꾼다', () => {
    expect(formatPeriod('2026.11 – 2026.11', 'ko')).toBe('2026.11');
    expect(formatPeriod('2022.01 – 2023.08', 'ko')).toBe('2022.01 – 2023.08');
    expect(formatPeriod('2025.05 – 현재', 'ko')).toBe('2025.05 – 현재');
    expect(formatPeriod('2025.05 – 현재', 'en')).toBe('2025.05 – Present');
    expect(formatPeriod('2026.11 – 2026.11', 'en')).toBe('2026.11');
  });

  it('NOR-259 AC-5: tagline 이 없으면 소개의 첫 문장을 쓰고 기술은 4개까지 담는다', () => {
    expect(cardTagline({ tagline: '직접 쓴 한 줄', summary: '다른 문장입니다.' })).toBe(
      '직접 쓴 한 줄',
    );
    expect(
      cardTagline({
        summary: '[Bezi jam](https://itch.io/jam/x)에 낸 게임입니다. 둘째 문장입니다.',
      }),
    ).toBe('[Bezi jam](https://itch.io/jam/x)에 낸 게임입니다.');
    expect(cardTagline({ summary: '마침표 없는 소개' })).toBe('마침표 없는 소개');
    expect(cardStack(['a', 'b', 'c', 'd', 'e'])).toEqual(['a', 'b', 'c', 'd']);
  });

  it('NOR-259 AC-6: 결과 문장의 숫자와 단위를 강조 조각으로 나눈다', () => {
    expect(highlightFigures('봇 3명과 최대 4인 온라인, 수천 판 시뮬레이션')).toEqual([
      { text: '봇 ' },
      { text: '3명', strong: true },
      { text: '과 최대 ' },
      { text: '4인', strong: true },
      { text: ' 온라인, ' },
      { text: '수천 판', strong: true },
      { text: ' 시뮬레이션' },
    ]);
    const strong = (text: string) =>
      highlightFigures(text)
        .filter((part) => part.strong)
        .map((part) => part.text);
    expect(strong('출시 2024. 이후, 3분기, x86 빌드, H264, 4 xbox')).toEqual([]);
    expect(strong('3만 명이 썼고 1 player 와 30% 개선')).toEqual(['3만 명', '1 player', '30%']);
    expect(highlightFigures('숫자 없는 문장')).toEqual([{ text: '숫자 없는 문장' }]);
    expect(highlightFigures('up to 4 people, 30% faster')).toEqual([
      { text: 'up to ' },
      { text: '4 people', strong: true },
      { text: ', ' },
      { text: '30%', strong: true },
      { text: ' faster' },
    ]);
  });

  it('NOR-259 AC-7: 이전·다음 항목을 돌려주고 끝에서는 비운다', () => {
    const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(neighbors(list, 'b')).toEqual({ prev: list[0], next: list[2] });
    expect(neighbors(list, 'a')).toEqual({ prev: undefined, next: list[1] });
    expect(neighbors(list, 'c')).toEqual({ prev: list[1], next: undefined });
    expect(neighbors(list, 'x')).toEqual({ prev: undefined, next: undefined });
  });
});

describe('NOR-277 팀 라벨과 링크 표시명', () => {
  it('NOR-277 AC-1: 상세 메타 패널의 팀 라벨은 한국어 "팀", 영어 "Team" 이다', () => {
    expect(teamLabel('ko')).toBe('팀');
    expect(teamLabel('en')).toBe('Team');
  });

  it('NOR-277 AC-2: 경력 상세 카드도 같은 팀 라벨 함수를 쓴다', async () => {
    const { readFile } = await import('node:fs/promises');
    const source = await readFile(
      new URL('../components/ExperienceDetail.astro', import.meta.url),
      'utf8',
    );
    expect(source).toContain('teamLabel(lang)');
    expect(source).not.toMatch(/팀 구성|팀 형태/u);
  });

  it('NOR-277 AC-5: 표시명은 지정이 있으면 그것을, 없으면 종류별 기본을 쓴다', () => {
    const links = [
      {
        demo: 'https://store.steampowered.com/app/1/',
        label: '스팀 상점 페이지',
        labelEn: 'Steam store page',
      },
      { video: 'https://youtu.be/x' },
      { repo: 'https://github.com/x' },
    ];
    expect(portfolioLinks(links, 'ko', 'p').map((link) => link.label)).toEqual([
      '스팀 상점 페이지',
      '저장소',
      '영상',
    ]);
    expect(portfolioLinks(links, 'en', 'p').map((link) => link.label)).toEqual([
      'Steam store page',
      'Repository',
      'Video',
    ]);
    expect(portfolioLinks(links, 'ko', 'p')[0]).toMatchObject({
      kind: 'demo',
      url: 'https://store.steampowered.com/app/1/?utm_source=gze1206.net&utm_medium=portfolio&utm_campaign=p',
    });
  });

  it('GH-218 AC-2: 영문 화면의 게임 링크에는 utm_content=en 이 붙고 다른 링크는 그대로다', () => {
    const links = [
      { play: 'https://noru0806.itch.io/glitch-trick' },
      { repo: 'https://github.com/a/b' },
    ];
    expect(portfolioLinks(links, 'en', 'glitch-trick').map((link) => link.url)).toEqual([
      'https://noru0806.itch.io/glitch-trick?utm_source=gze1206.net&utm_medium=portfolio&utm_campaign=glitch-trick&utm_content=en',
      'https://github.com/a/b',
    ]);
  });

  it('NOR-277 AC-5: 영어 화면은 labelEn 이 없으면 한국어 label 이 아니라 영어 기본으로 돌아간다', () => {
    const links = [{ demo: 'https://example.test/', label: '체험판' }];
    expect(portfolioLinks(links, 'en', 'p')[0]?.label).toBe('Demo');
    expect(portfolioLinks(links, 'ko', 'p')[0]?.label).toBe('체험판');
  });

  it('NOR-277 AC-5: 한 항목에 여러 URL 이 있으면 모두 종류별 기본 표시명으로 낸다', () => {
    const links = [{ repo: 'https://github.com/x', demo: 'https://example.test/' }];
    expect(portfolioLinks(links, 'ko', 'p').map((link) => link.label)).toEqual(['데모', '저장소']);
  });
});

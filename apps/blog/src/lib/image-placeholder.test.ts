import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { placeholderMark, placeholderStack } from './image-placeholder';

describe('placeholderMark', () => {
  it('NOR-268 AC-1: 라틴 문자 제목은 앞 두 단어의 머리글자를 대문자로 돌려준다', () => {
    expect(placeholderMark('Boss Toss')).toBe('BT');
    expect(placeholderMark('glitch trick extra')).toBe('GT');
    expect(placeholderMark('Playable')).toBe('P');
  });

  it('NOR-272 AC-2: 한글 등 그 밖의 제목은 첫 단어를 자르지 않고 통째로 돌려준다', () => {
    expect(placeholderMark('게임듀오 플레이어블 광고')).toBe('게임듀오');
    expect(placeholderMark('  마비노기 모바일')).toBe('마비노기');
    expect(placeholderMark('테')).toBe('테');
  });

  it('NOR-272 AC-2: 첫 단어가 6자를 넘으면 가운뎃점이다', () => {
    expect(placeholderMark('프로그래밍언어 연구')).toBe('·');
    expect(placeholderMark('여섯글자네요 연구')).toBe('여섯글자네요');
  });

  it('NOR-272 AC-2: 자모가 분해된(NFD) 한글 제목도 같은 결과다', () => {
    expect(placeholderMark('게임듀오 플레이어블 광고'.normalize('NFD'))).toBe('게임듀오');
  });

  it('NOR-272 AC-2: 라벨이 있으면 그대로 쓰고 비어 있으면 기본값이다', () => {
    expect(placeholderMark('게임듀오 플레이어블 광고', '플레이어블 광고')).toBe('플레이어블 광고');
    expect(placeholderMark('게임듀오 플레이어블 광고', '  Playable Ads ')).toBe('Playable Ads');
    expect(placeholderMark('Boss Toss', '   ')).toBe('BT');
    expect(placeholderMark('Boss Toss', undefined)).toBe('BT');
  });

  it('NOR-268 AC-1: 이모지·기호·악센트 문자를 쪼개거나 이니셜로 삼지 않는다', () => {
    expect(placeholderMark('A 🎮Game')).toBe('AG');
    expect(placeholderMark('🎮 Game')).toBe('G');
    expect(placeholderMark('(Beta) Foo')).toBe('BF');
    expect(placeholderMark('Édition Spéciale')).toBe('ÉS');
    expect(placeholderMark('3D Viewer')).toBe('3D');
    expect(placeholderMark('— — —')).toBe('·');
  });

  it('NOR-268 AC-1: 비어 있으면 가운뎃점이다', () => {
    expect(placeholderMark('')).toBe('·');
    expect(placeholderMark('   ')).toBe('·');
  });
});

describe('placeholderStack', () => {
  it('NOR-268 AC-2: 앞 세 개를 가운뎃점으로 잇는다', () => {
    expect(placeholderStack(['TypeScript', 'ECS', 'Vite', 'Node'])).toBe('TypeScript · ECS · Vite');
    expect(placeholderStack(['C#'])).toBe('C#');
  });

  it('NOR-268 AC-2: 비면 빈 문자열이다', () => {
    expect(placeholderStack([])).toBe('');
    expect(placeholderStack(undefined)).toBe('');
  });
});

describe('긴 표기의 줄바꿈', () => {
  it('NOR-272 AC-5: 긴 표기는 한글 단어 중간에서 끊지 않는다(word-break: keep-all)', () => {
    const css = readFileSync(new URL('../styles/global.css', import.meta.url), 'utf8');
    const rule = /\.image-placeholder__mark\[data-long\]\s*\{([^}]*)\}/u.exec(css)?.[1] ?? '';
    expect(rule).toMatch(/word-break\s*:\s*keep-all/u);
  });
});

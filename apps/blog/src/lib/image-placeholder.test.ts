import { describe, expect, it } from 'vitest';
import { placeholderMark, placeholderStack } from './image-placeholder';

describe('placeholderMark', () => {
  it('NOR-268 AC-1: 라틴 문자 제목은 앞 두 단어의 머리글자를 대문자로 돌려준다', () => {
    expect(placeholderMark('Boss Toss')).toBe('BT');
    expect(placeholderMark('glitch trick extra')).toBe('GT');
    expect(placeholderMark('Playable')).toBe('P');
  });

  it('NOR-268 AC-1: 한글 등 그 밖의 제목은 앞 두 글자를 돌려준다', () => {
    expect(placeholderMark('게임듀오 플레이어블 광고')).toBe('게임');
    expect(placeholderMark('  마비노기 모바일')).toBe('마비');
    expect(placeholderMark('테')).toBe('테');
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

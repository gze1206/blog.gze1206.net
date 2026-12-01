import { describe, expect, it } from 'vitest';
import { settleDelay, slideFrames, stepIndex, swipeIntent } from './carousel-motion';

describe('stepIndex', () => {
  it('NOR-263 AC-1: 다음과 이전은 순환하고 방향을 돌려준다', () => {
    expect(stepIndex(0, 1, 3)).toEqual({ index: 1, direction: 'next' });
    expect(stepIndex(2, 1, 3)).toEqual({ index: 0, direction: 'next' });
    expect(stepIndex(0, -1, 3)).toEqual({ index: 2, direction: 'prev' });
    expect(stepIndex(1, -1, 3)).toEqual({ index: 0, direction: 'prev' });
  });

  it('NOR-263 AC-1: 항목이 2개 미만이면 움직이지 않는다', () => {
    expect(stepIndex(0, 1, 1)).toEqual({ index: 0, direction: 'next' });
    expect(stepIndex(0, -1, 0)).toEqual({ index: 0, direction: 'prev' });
  });
});

describe('swipeIntent', () => {
  const base = { dy: 0, width: 400, elapsedMs: 600 };

  it('NOR-263 AC-2: 폭의 25% 이상 끌면 방향대로 넘긴다', () => {
    expect(swipeIntent({ ...base, dx: -100 })).toBe('next');
    expect(swipeIntent({ ...base, dx: 100 })).toBe('prev');
  });

  it('NOR-263 AC-2: 짧게 끌면 제자리에 둔다', () => {
    expect(swipeIntent({ ...base, dx: -99 })).toBe('stay');
    expect(swipeIntent({ ...base, dx: 40 })).toBe('stay');
  });

  it('NOR-263 AC-2: 짧아도 빠르게 쓸면 넘긴다', () => {
    expect(swipeIntent({ ...base, dx: -60, elapsedMs: 80 })).toBe('next');
    expect(swipeIntent({ ...base, dx: 60, elapsedMs: 80 })).toBe('prev');
    expect(swipeIntent({ ...base, dx: -4, elapsedMs: 1 })).toBe('stay');
  });

  it('NOR-263 AC-2: 세로 움직임이 더 크면 넘기지 않는다', () => {
    expect(swipeIntent({ ...base, dx: -150, dy: 200 })).toBe('stay');
  });
});

describe('slideFrames', () => {
  const x = (frame: Keyframe) => String(frame['transform']);

  it('NOR-263 AC-3: 다음은 나가는 쪽이 왼쪽, 들어오는 쪽이 오른쪽에서 온다', () => {
    const frames = slideFrames({ direction: 'next', offset: 0, width: 400, reduced: false });
    expect(frames.leaving.map(x)).toEqual(['translateX(0px)', 'translateX(-400px)']);
    expect(frames.entering.map(x)).toEqual(['translateX(400px)', 'translateX(0px)']);
  });

  it('NOR-263 AC-3: 이전은 반대 방향이다', () => {
    const frames = slideFrames({ direction: 'prev', offset: 0, width: 400, reduced: false });
    expect(frames.leaving.map(x)).toEqual(['translateX(0px)', 'translateX(400px)']);
    expect(frames.entering.map(x)).toEqual(['translateX(-400px)', 'translateX(0px)']);
  });

  it('NOR-263 AC-3: 끌던 위치에서 이어 받는다', () => {
    const frames = slideFrames({ direction: 'next', offset: -120, width: 400, reduced: false });
    expect(frames.leaving.map(x)).toEqual(['translateX(-120px)', 'translateX(-400px)']);
    expect(frames.entering.map(x)).toEqual(['translateX(280px)', 'translateX(0px)']);
  });

  it('NOR-263 AC-3: 텍스트는 방향 쪽에서 흐리게 시작해 늦게 따라온다', () => {
    const next = slideFrames({ direction: 'next', offset: 0, width: 400, reduced: false });
    expect(next.body[0]).toMatchObject({ opacity: 0, transform: 'translateX(16px)' });
    expect(next.body[1]).toMatchObject({ opacity: 1, transform: 'translateX(0px)' });
    expect(next.timing.body.delay).toBeGreaterThan(0);
    expect(next.timing.slide.duration).toBeGreaterThanOrEqual(300);
    expect(next.timing.slide.duration).toBeLessThanOrEqual(500);
    const prev = slideFrames({ direction: 'prev', offset: 0, width: 400, reduced: false });
    expect(prev.body[0]).toMatchObject({ transform: 'translateX(-16px)' });
  });

  it('NOR-263 AC-3: 동작 줄이기에서는 transform 없이 opacity 만 쓴다', () => {
    const frames = slideFrames({ direction: 'next', offset: -50, width: 400, reduced: true });
    for (const list of [frames.leaving, frames.entering, frames.body]) {
      for (const frame of list) {
        expect(frame).not.toHaveProperty('transform');
        expect(frame).toHaveProperty('opacity');
      }
    }
    expect(frames.timing.slide.duration).toBeLessThanOrEqual(200);
  });
});

describe('settleDelay', () => {
  it('NOR-265 AC-1: 가장 긴 (지연 + 시간)에 여유를 더한 시간이다', () => {
    for (const reduced of [false, true]) {
      const { timing } = slideFrames({ direction: 'next', offset: 0, width: 400, reduced });
      const longest = Math.max(timing.slide.duration, timing.body.delay + timing.body.duration);
      expect(settleDelay(reduced)).toBeGreaterThan(longest);
      expect(settleDelay(reduced)).toBeLessThanOrEqual(longest + 500);
    }
  });
});

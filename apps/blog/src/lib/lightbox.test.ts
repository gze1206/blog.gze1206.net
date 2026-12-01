import { describe, expect, it } from 'vitest';
import {
  MAX_SCALE,
  classifyRelease,
  clampPan,
  clampScale,
  fitContain,
  positionLabel,
  stepIndex,
  zoomAt,
} from './lightbox';

describe('NOR-281 라이트박스 순수 로직', () => {
  it('NOR-281 AC-1: 위치 라벨은 n / m 이고 이동은 양 끝에서 멈춘다', () => {
    expect(positionLabel(2, 8)).toBe('3 / 8');
    expect(stepIndex(0, -1, 5)).toBe(0);
    expect(stepIndex(4, 1, 5)).toBe(4);
    expect(stepIndex(2, 1, 5)).toBe(3);
    expect(stepIndex(2, -1, 5)).toBe(1);
  });

  it('NOR-281 AC-2: 확대하지 않았을 때 우세한 방향과 임계값으로 제스처를 가른다', () => {
    expect(classifyRelease({ dx: -90, dy: 10, scale: 1 })).toBe('next');
    expect(classifyRelease({ dx: 90, dy: -10, scale: 1 })).toBe('prev');
    expect(classifyRelease({ dx: 10, dy: 120, scale: 1 })).toBe('close');
    expect(classifyRelease({ dx: 10, dy: -120, scale: 1 })).toBe('none');
    expect(classifyRelease({ dx: 20, dy: 20, scale: 1 })).toBe('none');
    expect(classifyRelease({ dx: -90, dy: 10, scale: 2 })).toBe('none');
    expect(classifyRelease({ dx: 60, dy: 70, scale: 1 })).toBe('none');
  });

  it('NOR-281 AC-3: 배율과 이동량을 제한한다', () => {
    expect(clampScale(0.4)).toBe(1);
    expect(clampScale(99)).toBe(MAX_SCALE);
    expect(clampScale(2)).toBe(2);
    const box = { width: 400, height: 300 };
    const view = { width: 800, height: 600 };
    expect(clampPan({ x: 999, y: 999 }, 1, box, view)).toEqual({ x: 0, y: 0 });
    expect(clampPan({ x: 999, y: -999 }, 3, box, view)).toEqual({ x: 200, y: -150 });
    expect(clampPan({ x: 10, y: 20 }, 3, box, view)).toEqual({ x: 10, y: 20 });
  });

  it('NOR-281 AC-4: 커서 기준 확대는 커서 아래 점을 고정한다', () => {
    // 중심 원점 좌표. 커서가 (100, 50) 에 있고 1 → 2 배로 확대한다.
    const next = zoomAt({ scale: 1, x: 0, y: 0 }, 2, { x: 100, y: 50 });
    expect(next).toEqual({ scale: 2, x: -100, y: -50 });
    // 변환 후 커서 아래 점: (cursor - t) / scale 이 같다.
    const before = (100 - 0) / 1;
    const after = (100 - next.x) / next.scale;
    expect(after).toBe(before);
    expect(zoomAt({ scale: 2, x: 5, y: 5 }, 99, { x: 0, y: 0 }).scale).toBe(MAX_SCALE);
  });

  it('NOR-281 AC-3: contain 맞춤 크기는 비율을 지키며 상자에 들어간다', () => {
    expect(fitContain({ width: 400, height: 400 }, { width: 800, height: 400 })).toEqual({
      width: 400,
      height: 200,
    });
    expect(fitContain({ width: 400, height: 400 }, { width: 0, height: 0 })).toEqual({
      width: 400,
      height: 400,
    });
  });
});

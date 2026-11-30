import { describe, expect, it } from 'vitest';
import { selectVisibleExperiences, type ExperienceLike } from './experience';

function experience(
  options: Pick<ExperienceLike, 'id'> & {
    readonly endDate: string | null;
    readonly visible: boolean;
  },
): ExperienceLike {
  return {
    id: options.id,
    data: {
      organization: `${options.id} 조직`,
      role: '개발자',
      period: '공개 기간',
      endDate: options.endDate === null ? null : new Date(`${options.endDate}T00:00:00.000Z`),
      highlights: ['공개 성과'],
      visible: options.visible,
    },
  };
}

describe('selectVisibleExperiences', () => {
  it('종료일이 같으면 시작일이 늦은 경력을 먼저 둔다', () => {
    const a = experience({ id: 'a', endDate: '2024-01-01', visible: true });
    const z = experience({ id: 'z', endDate: '2024-01-01', visible: true });
    expect(
      selectVisibleExperiences([
        { ...a, data: { ...a.data, period: '2020.01 – 2024.01' } },
        { ...z, data: { ...z.data, period: '2022.01 – 2024.01' } },
      ]).map(({ id }) => id),
    ).toEqual(['z', 'a']);
  });
  it('비공개 경력을 제외하고 종료일 역순으로 공개 경력을 정렬한다', () => {
    expect(
      selectVisibleExperiences([
        experience({ id: 'old', endDate: '2024-01-01', visible: true }),
        experience({ id: 'private', endDate: '2026-01-01', visible: false }),
        experience({ id: 'current', endDate: null, visible: true }),
      ]).map((item) => item.id),
    ).toEqual(['current', 'old']);
  });
});

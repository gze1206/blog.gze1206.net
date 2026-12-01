import { describe, expect, it } from 'vitest';
import { latestCareerLine, selectCoreSkills } from './home-hero';

const groups = [
  {
    title: 'C#과 게임 개발',
    items: ['Unity로 게임 제작', 'WinForms로 도구 제작', '.NET과 .NET Core'],
  },
  { title: '웹과 서버', items: ['TypeScript로 API 구현', 'ASP.NET Core 서버 구성, Go를 사용'] },
  { title: '배포', items: ['Docker Compose 구성'] },
];

describe('NOR-260 주력 기술', () => {
  const skills = ['C#', 'Unity', 'TypeScript', 'Vue', 'WinForms', '.NET', 'Go', 'Docker'];

  it('NOR-260 AC-1: 언급 횟수가 높은 순으로 6개를 고르고 profile.skills 순서로 낸다', () => {
    const picked = selectCoreSkills({
      skills,
      groups,
      stacks: ['C#', 'C#', 'Unity', 'WinForms', 'ASP.NET Core'],
      limit: 6,
    });
    // C#(2+1) Unity(1+1) WinForms(1+1) .NET(2+1) 이 앞서고, 동점은 skills 순서(TypeScript → Go → Docker)로 채운다.
    expect(picked).toEqual(['C#', 'Unity', 'TypeScript', 'WinForms', '.NET', 'Go']);
  });

  it('NOR-260 AC-1: 동점이면 profile.skills 앞쪽이 먼저 뽑힌다', () => {
    const picked = selectCoreSkills({
      skills: ['A1', 'B2', 'C3'],
      groups: [{ title: 'g', items: ['A1 B2 C3'] }],
      stacks: [],
      limit: 2,
    });
    expect(picked).toEqual(['A1', 'B2']);
  });

  it('NOR-260 AC-2: 기술이 limit 이하이거나 언급이 없어도 skills 앞에서부터 채운다', () => {
    expect(selectCoreSkills({ skills: ['X', 'Y'], groups: [], stacks: [], limit: 6 })).toEqual([
      'X',
      'Y',
    ]);
    expect(
      selectCoreSkills({ skills: ['X', 'Y', 'Z'], groups: undefined, stacks: [], limit: 2 }),
    ).toEqual(['X', 'Y']);
  });

  it('NOR-260 AC-2: 식별자 경계를 지키고 .NET 은 ASP.NET 도 센다', () => {
    const picked = selectCoreSkills({
      skills: ['Go', '.NET', 'Java'],
      groups: [{ title: 'g', items: ['Google 서비스', 'ASP.NET 서버', 'JavaScript'] }],
      stacks: [],
      limit: 1,
    });
    expect(picked).toEqual(['.NET']);
  });
});

describe('NOR-260 최근 경력 한 줄', () => {
  it('NOR-260 AC-3: summary 가 있으면 그것을, 없으면 highlights 첫 항목을 쓴다', () => {
    const base = { period: '2025.05 – 2025.09', highlights: ['첫 업무', '둘째'] };
    expect(latestCareerLine({ ...base, summary: '요약 문장' }, 'ko')).toEqual({
      period: '2025.05 – 2025.09',
      work: '요약 문장',
    });
    expect(latestCareerLine({ ...base, summary: undefined }, 'ko').work).toBe('첫 업무');
  });

  it('NOR-260 AC-3: 기간은 같은 달을 한 번만 쓰고 영어는 현재를 Present 로 쓴다', () => {
    expect(latestCareerLine({ period: '2025.05 – 2025.05', highlights: ['a'] }, 'ko').period).toBe(
      '2025.05',
    );
    expect(latestCareerLine({ period: '2025.05 – 현재', highlights: ['a'] }, 'en').period).toBe(
      '2025.05 – Present',
    );
  });
});

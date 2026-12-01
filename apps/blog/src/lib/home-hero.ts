import { formatPeriod } from './career-display';
import type { Lang } from './i18n';

interface SkillGroupLike {
  readonly title: string;
  readonly items: readonly string[];
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

/**
 * 기술 이름이 글 안에서 하나의 낱말로 나오는지 본다. `Go` 가 `Google` 에, `Java` 가 `JavaScript` 에
 * 걸리지 않게 앞뒤 경계를 지킨다. `.NET` 처럼 점으로 시작하는 이름은 `ASP.NET` 의 일부로도 센다.
 */
function mentions(skill: string, text: string): boolean {
  const alphanumericStart = /^[A-Za-z0-9]/u.test(skill);
  // 점으로 시작하는 이름(.NET)은 `ASP.NET` 의 일부로만 센다. `gze1206.net` 같은 도메인은 세지 않는다.
  const lead = alphanumericStart ? '(?<![A-Za-z0-9])' : '(?:(?<![A-Za-z0-9])|(?<=ASP))';
  // 짧은 이름(Go)과 점으로 시작하는 이름은 대소문자를 구분해 영어 낱말(go)에 걸리지 않게 한다.
  const flags = !alphanumericStart || skill.length <= 3 ? 'u' : 'iu';
  return new RegExp(`${lead}${escapeRegExp(skill)}(?![A-Za-z0-9])`, flags).test(text);
}

/**
 * 홈 "주로 쓰는 것" 칸에 올릴 주력 기술을 공개 데이터에서 고른다(NOR-260 AC-1·AC-2).
 *
 * 점수는 공개된 기술 그룹(제목·항목), 공개 경력과 포트폴리오의 `stack` 에서 그 기술이 언급된
 * 횟수의 합이다. 점수가 높은 순으로 `limit` 개를 고르고, 동점은 `skills` 의 앞쪽(주인장이 정한
 * 순서)이 먼저다. 화면에는 고른 기술을 `skills` 순서로 낸다.
 */
export function selectCoreSkills(input: {
  readonly skills: readonly string[];
  readonly groups: readonly SkillGroupLike[] | undefined;
  readonly stacks: readonly string[];
  readonly limit: number;
}): string[] {
  const texts = [...(input.groups ?? []).flatMap((group) => [group.title, ...group.items])];
  const scored = input.skills.map((skill, order) => ({
    skill,
    order,
    score:
      texts.filter((text) => mentions(skill, text)).length +
      input.stacks.filter((entry) => mentions(skill, entry)).length,
  }));
  return scored
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, input.limit)
    .sort((a, b) => a.order - b.order)
    .map(({ skill }) => skill);
}

/** 홈 경력 칸의 기간과 한 줄 업무(NOR-260 AC-3). 한 줄이 따로 없으면 첫 업무 항목으로 대신한다. */
export function latestCareerLine(
  experience: {
    readonly period: string;
    readonly summary?: string | undefined;
    readonly highlights: readonly string[];
  },
  lang: Lang,
  /**
   * 영어판이 한국어 값을 대신 쓰지 않도록, 영어 `highlights` 를 따로 받는다. 지역화된 값은 영어가
   * 비면 한국어 `highlights` 로 되돌아가므로 영어판에서는 이 값만 믿는다.
   */
  options: { englishHighlights?: readonly string[] | undefined } = {},
): { period: string; work: string | undefined } {
  const highlight = lang === 'en' ? options.englishHighlights?.[0] : experience.highlights[0];
  return {
    period: formatPeriod(experience.period, lang),
    work: experience.summary ?? highlight,
  };
}

import { LINK_KINDS } from './site.ts';

type LinkKind = (typeof LINK_KINDS)[number];

export interface PortfolioLinkItem {
  readonly kind: LinkKind;
  readonly url: string;
  readonly label: string;
}

type LinkEntry = Readonly<Partial<Record<LinkKind, string | undefined>>> & {
  readonly label?: string | undefined;
  readonly labelEn?: string | undefined;
};

const DEFAULT_LABELS: Record<'ko' | 'en', Record<LinkKind, string>> = {
  ko: {
    play: '플레이하기',
    store: '스토어 페이지',
    demo: '데모',
    repo: '저장소',
    article: '관련 글',
    video: '영상',
  },
  en: {
    play: 'Play',
    store: 'Store page',
    demo: 'Demo',
    repo: 'Repository',
    article: 'Article',
    video: 'Video',
  },
};

/**
 * 포트폴리오 링크를 화면·PDF 에 낼 목록으로 편다(NOR-277·279). 종류(`kind`)가 순서를 정하고
 * (`LINK_KINDS` 순, 같은 종류는 입력 순서), 표시명은 지정(`label`·`labelEn`)이 있으면 그것,
 * 없으면 종류별 기본이다. 영어는 한국어 `label` 로 되돌아가지 않는다.
 */
export function portfolioLinkItems(
  links: readonly LinkEntry[],
  lang: 'ko' | 'en',
): PortfolioLinkItem[] {
  const defaults = DEFAULT_LABELS[lang];
  const items = links.flatMap((link) => {
    const custom = lang === 'en' ? link.labelEn : link.label;
    return LINK_KINDS.flatMap((kind) => {
      const url = link[kind];
      return url === undefined ? [] : [{ kind, url, label: custom ?? defaults[kind] }];
    });
  });
  return LINK_KINDS.flatMap((kind) => items.filter((item) => item.kind === kind));
}

import type { Lang } from './i18n';
import { getPortfolio } from './portfolio';
import { portfolioCover } from './portfolio-cover';
import { localizePortfolio } from './site-i18n';

/**
 * 포트폴리오 페이지와 홈 미니 캐러셀이 함께 쓰는 수록 목록과 대표 이미지(NOR-260 AC-4).
 * 같은 함수가 만들므로 두 화면의 항목과 순서가 어긋날 수 없다.
 */
export async function loadPortfolioShowcase(lang: Lang) {
  const entries = (await getPortfolio()).map((entry) => ({
    id: entry.id,
    data: localizePortfolio(entry.data, lang),
  }));
  const covers = new Map(
    await Promise.all(
      entries.map(async (entry) => {
        const cover = await portfolioCover(entry.data);
        return [
          entry.id,
          // 표지가 없으면 null 이다. 영어판은 대체 문구만 바꾼다.
          !cover || lang !== 'en' ? cover : { ...cover, alt: `${entry.data.title} cover image` },
        ] as const;
      }),
    ),
  );
  return { entries, covers };
}

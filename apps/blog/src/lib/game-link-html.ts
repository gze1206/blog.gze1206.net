import { withGameLinkUtm, type GameLinkUtm } from '@gze1206/content-contract/utm';

const ANCHOR = /<a\b(?:"[^"]*"|'[^']*'|[^>"'])*>/giu;
const HREF = /(\shref\s*=\s*)(?:"([^"]*)"|'([^']*)')/iu;

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&#38;': '&',
  '&#x26;': '&',
  '&#39;': "'",
  '&#x27;': "'",
  '&quot;': '"',
  '&#34;': '"',
  '&lt;': '<',
  '&gt;': '>',
};
const unescapeAttr = (value: string): string =>
  value.replace(
    /&(?:amp|quot|lt|gt|#3[489]|#x2[67]);/giu,
    (entity) => ENTITIES[entity.toLowerCase()] ?? entity,
  );
const escapeAttr = (value: string): string =>
  value
    .replace(/&/gu, '&amp;')
    .replace(/"/gu, '&quot;')
    .replace(/'/gu, '&#39;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;');

/**
 * 렌더된 글 본문 HTML 의 `<a href>` 중 게임 링크에만 UTM 을 붙인다(GH-218). 마크다운과 Markdoc,
 * 북마크 카드가 모두 같은 HTML 을 내므로 한 곳에서 처리한다. 코드 블록 속 글자는 `&lt;a` 로 이스케이프돼
 * 있어 태그로 잡히지 않는다. 바꿀 것이 없으면 입력 문자열을 그대로 돌려준다.
 */
export function decorateGameLinks(html: string, utm: GameLinkUtm): string {
  return html.replace(ANCHOR, (tag) =>
    tag.replace(HREF, (whole, prefix: string, double?: string, single?: string) => {
      const quote = double === undefined ? "'" : '"';
      const href = unescapeAttr(double ?? single ?? '');
      const next = withGameLinkUtm(href, utm);
      return next === href ? whole : `${prefix}${quote}${escapeAttr(next)}${quote}`;
    }),
  );
}

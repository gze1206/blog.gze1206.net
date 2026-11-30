import Markdoc from '@markdoc/markdoc';
import { httpUrl } from '@gze1206/content-contract';

interface Part {
  text: string;
  href?: string;
}

/** 소개는 원문을 보존하고, 단순 인라인 링크만 Markdoc과 콘텐츠 URL 계약으로 확인한다. */
export function portfolioSummary(source: string): Part[] {
  const parts: Part[] = [];
  const pattern = /(?<!!)(?<!\\)\[([^\]\n[]+)\]\(((?:[^()\n]|\([^()\n]*\))+)\)/gu;
  let end = 0;
  for (const match of source.matchAll(pattern)) {
    const label = match[1] ?? '';
    const parsed = Markdoc.parse(match[0]);
    const inline = parsed.children[0]?.children[0];
    const link = inline?.children[0];
    const href = link?.attributes['href'];
    if (
      inline?.children.length !== 1 ||
      link?.type !== 'link' ||
      link.children.length !== 1 ||
      link.children[0]?.type !== 'text' ||
      link.children[0]?.attributes['content'] !== label ||
      typeof href !== 'string' ||
      !httpUrl.safeParse(href).success
    )
      continue;
    if (match.index > end) parts.push({ text: source.slice(end, match.index) });
    parts.push({ text: label, href });
    end = match.index + match[0].length;
  }
  if (end < source.length || parts.length === 0) parts.push({ text: source.slice(end) });
  return parts;
}

import Markdoc, { type Node } from '@markdoc/markdoc';
import { httpUrl } from '@gze1206/content-contract';

interface Part {
  text: string;
  href?: string;
}

/** 원본 후보를 식별자로 바꿔 Markdoc이 해당 위치를 코드로 보는지 확인한다. */
function isTextContext(source: string, start: number, candidate: string): boolean {
  if (candidate.includes('`')) return false;
  let marker = 'PORTFOLIOSUMMARYMARKER';
  while (source.includes(marker)) marker += 'X';
  const probe = source.slice(0, start) + marker + source.slice(start + candidate.length);
  const containsText = (node: Node, inCode = false): boolean => {
    const code = inCode || node.type === 'code' || node.type === 'fence';
    if (!code && node.type === 'text' && String(node.attributes['content']).includes(marker))
      return true;
    return node.children.some((child) => containsText(child, code));
  };
  return containsText(Markdoc.parse(probe));
}

/** 소개는 원문을 보존하고, 단순 인라인 링크만 Markdoc과 콘텐츠 URL 계약으로 확인한다. */
export function portfolioSummary(source: string): Part[] {
  const parts: Part[] = [];
  const pattern = /(?<!!)(?<!\\)\[([^\]\n[]+)\]\(((?:[^()\n]|\([^()\n]*\))+)\)/gu;
  let end = 0;
  for (const match of source.matchAll(pattern)) {
    if (!isTextContext(source, match.index, match[0])) continue;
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

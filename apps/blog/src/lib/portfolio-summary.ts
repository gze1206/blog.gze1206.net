import Markdoc, { type Node } from '@markdoc/markdoc';
import { httpUrl } from '@gze1206/content-contract';

interface Part {
  text: string;
  href?: string;
}

/** 후보를 충돌 없는 식별자로 바꾼 뒤 한 번의 파싱으로 텍스트 문맥을 찾는다. */
function textContexts(source: string, candidates: RegExpExecArray[]): Set<number> {
  const textIndices = new Set<number>();
  if (candidates.length === 0) return textIndices;
  let marker = 'PORTFOLIOSUMMARYMARKER';
  while (source.includes(marker)) marker += 'X';
  const chunks: string[] = [];
  let end = 0;
  for (const [index, candidate] of candidates.entries()) {
    chunks.push(source.slice(end, candidate.index), `${marker}${index}Z`);
    end = candidate.index + candidate[0].length;
  }
  chunks.push(source.slice(end));
  const pattern = new RegExp(`${marker}(\\d+)Z`, 'gu');
  const visit = (node: Node, inCode = false): void => {
    const code = inCode || node.type === 'code' || node.type === 'fence';
    if (!code && node.type === 'text' && typeof node.attributes['content'] === 'string') {
      for (const match of node.attributes['content'].matchAll(pattern)) {
        textIndices.add(Number(match[1]));
      }
    }
    for (const child of node.children) visit(child, code);
  };
  visit(Markdoc.parse(chunks.join('')));
  return textIndices;
}

/** 소개는 원문을 보존하고, 단순 인라인 링크만 Markdoc과 콘텐츠 URL 계약으로 확인한다. */
export function portfolioSummary(source: string): Part[] {
  const parts: Part[] = [];
  const pattern = /(?<!!)(?<!\\)\[([^\]\n[]+)\]\(((?:[^()\n]|\([^()\n]*\))+)\)/gu;
  const candidates = [...source.matchAll(pattern)].filter((match) => !match[0].includes('`'));
  const textIndices = textContexts(source, candidates);
  let end = 0;
  for (const [index, match] of candidates.entries()) {
    if (!textIndices.has(index)) continue;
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

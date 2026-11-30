import Markdoc, { type Node } from '@markdoc/markdoc';
import { httpUrl } from './site.ts';
import { SLUG_PATTERN } from './slug.ts';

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

/** 공개된 프로젝트 상세로 연결되지 않는 사이트 내부 링크는 텍스트로 둔다. */
export function publicPortfolioSummary(
  source: string,
  publicProjectIds: readonly string[],
): Part[] {
  const publicIds = new Set(publicProjectIds);
  return portfolioSummary(source).map((part) => {
    if (!part.href) return part;
    try {
      const url = new URL(part.href);
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.port !== '' ||
        !['gze1206.net', 'www.gze1206.net', 'blog.gze1206.net'].includes(url.hostname)
      )
        return part;
      // 브라우저가 경로를 해석하는 단계를 한 번만 적용한다. 나머지 %xx는 다시 풀지 않는다.
      const path = decodeURIComponent(url.pathname);
      const normalized: string[] = [];
      for (const segment of path.split('/')) {
        if (segment === '.') continue;
        if (segment === '..') {
          if (normalized.length > 1) normalized.pop();
        } else normalized.push(segment);
      }
      const match = /^\/(?:en\/)?portfolio\/([^/]+)\/?$/u.exec(normalized.join('/'));
      if (match && SLUG_PATTERN.test(match[1] ?? '') && !publicIds.has(match[1] ?? ''))
        return { text: part.text };
    } catch {
      // 주소나 퍼센트 인코딩을 해석할 수 없으면 원래의 안전 파서 결과를 보존한다.
    }
    return part;
  });
}

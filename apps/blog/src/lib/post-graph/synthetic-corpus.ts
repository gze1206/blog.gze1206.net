/**
 * 시인성 측정과 테스트·스모크 화면이 함께 쓰는 합성 글 말뭉치 (NOR-269).
 *
 * 운영 글이 몇 편뿐이라 그래프의 배치·라벨 품질을 잴 수 없다. 그래서 실제 블로그와 비슷한 모양
 * (주제 덩어리, 흔한 태그, 시리즈, 본문 링크, 고립 글)을 가진 글을 **시드 고정**으로 만들어 낸다.
 */
import type { GraphPostInput } from './relations';

const TOPICS = [
  {
    name: 'dotnet',
    category: 'Programming',
    words: ['CIL', '어셈블리', 'JIT', '메타데이터', '스택', '디버깅'],
  },
  {
    name: 'web',
    category: 'Programming',
    words: ['Astro', '렌더링', '번들', '하이드레이션', '라우팅', '캐시'],
  },
  {
    name: 'algo',
    category: 'Algorithm',
    words: ['백준', '그래프', '탐색', '정렬', '동적계획', '재귀'],
  },
  {
    name: 'infra',
    category: 'Infra',
    words: ['Cloudflare', '배포', '도메인', '인증서', '캐시', '로그'],
  },
  { name: 'design', category: 'Design', words: ['타이포', '간격', '색상', '대비', '리듬', '토큰'] },
  { name: 'life', category: 'Life', words: ['회고', '독서', '습관', '기록', '목표', '휴식'] },
] as const;

const COMMON_TAGS = ['개발', '메모', '정리'];

/** 간단한 결정적 난수(mulberry32). */
function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildSyntheticCorpus(count = 120, lang: 'ko' | 'en' = 'ko'): GraphPostInput[] {
  const random = rng(20261201);
  const posts: GraphPostInput[] = [];
  const bySlug: string[][] = TOPICS.map(() => []);
  const isolateFrom = Math.floor(count * 0.92);

  for (let i = 0; i < count; i += 1) {
    const isolated = i >= isolateFrom;
    const topicIndex = isolated ? i % TOPICS.length : Math.floor(random() * TOPICS.length);
    const topic = TOPICS[topicIndex];
    if (topic === undefined) continue;
    const pick = (): string => topic.words[Math.floor(random() * topic.words.length)] ?? '';
    const slug = `${topic.name}-${i}`;
    const tags = isolated
      ? [`solo-${i}`]
      : [
          pick(),
          pick(),
          ...(random() < 0.5 ? [COMMON_TAGS[Math.floor(random() * COMMON_TAGS.length)] ?? ''] : []),
        ];
    const seriesIndex = !isolated && random() < 0.25 ? topicIndex : -1;
    const peers = bySlug[topicIndex] ?? [];
    const links = !isolated && peers.length > 0 && random() < 0.35 ? [peers[peers.length - 1]] : [];
    const title = isolated
      ? `Standalone note ${i} ${i * 7}`
      : `${pick()} ${pick()} ${i % 5 === 0 ? '입문' : '메모'} ${topic.name}`;

    posts.push({
      slug,
      title,
      description: isolated ? `unrelated words ${i} qwerty${i}` : `${pick()} 와 ${pick()} 이야기`,
      category: isolated ? `Misc${i}` : topic.category,
      tags: [...new Set(tags)],
      ...(seriesIndex >= 0
        ? { series: `series-${topic.name}`, seriesName: `${topic.name} 시리즈`, seriesOrder: i + 1 }
        : {}),
      publishedAt: new Date(Date.UTC(2024, 0, 1 + i * 3)),
      lang,
      draft: false,
      body: links
        .map((target) => `[관련](/${lang === 'en' ? 'en/' : ''}blog/${target})`)
        .join('\n'),
    });
    if (!isolated) peers.push(slug);
  }
  return posts;
}

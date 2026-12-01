---
issue: NOR-280
title: 포트폴리오 본문 마크다운 링크를 링크처럼 보이게
status: in-progress
---

# NOR-280 — 포트폴리오 본문 마크다운 링크를 링크처럼 보이게

> Linear 한도 초과로 일감을 만들지 못해 번호를 임시로 붙였다(NOR-279 다음 번호).

## 배경

Glitch Trick 상세 '개요'의 `[Bezi jam #15](https://itch.io/jam/bezi-jam-15)` 는 `<a>` 로 렌더링되지만, 링크 전용 스타일이 없어 본문과 같은 색·모양으로 보인다.

## 현황 조사 (필드 × 화면)

링크 구문(`[라벨](URL)`)은 `summary`·`tagline` 에서만 해석한다(`portfolioSummary`). `highlights`·`achievement`·`cases`·`about` 등 나머지 필드는 글자 그대로 출력하며 링크로 해석하지 않는다(현재 콘텐츠에도 없다).

| 화면                | 필드    | 변경 전            | 변경 후                                                   |
| ------------------- | ------- | ------------------ | --------------------------------------------------------- |
| 상세 개요           | summary | `<a>`, 스타일 없음 | `<a class="inline-link">` 스타일 적용                     |
| 상세 상단 tagline   | tagline | 글자만             | `<a class="inline-link">`                                 |
| 목록 카드 tagline   | tagline | `<a>`, 스타일 없음 | `<a class="inline-link">`(카드는 제목만 링크라 중첩 아님) |
| 캐러셀·홈 히어로    | tagline | 글자만             | 글자만(카드 전체가 링크, 중첩 금지)                       |
| 경력 상세 참여 카드 | tagline | 글자만             | 글자만(카드 전체가 링크)                                  |
| 메타 설명·OG        | summary | 글자만             | 글자만                                                    |
| 경력기술서 PDF      | summary | 링크 주석 + 밑줄   | 변경 없음                                                 |

## 동작

- 읽는 영역의 링크는 `.inline-link` 로 강조색(`--theme-accent-strong`), 밑줄, 호버(밑줄 굵게·`--theme-accent`), 포커스 표시(전역 `a:focus-visible`)를 갖는다.
- 사이트 밖 주소(`gze1206.net` 계열이 아닌 호스트)에는 `data-external` 을 붙이고 `↗` 표시를 CSS 로 덧붙인다. 표시는 읽기 순서에 들어가지 않는다.
- 다크·라이트 모두 본문 대비 4.5:1 이상을 유지한다(토큰 값으로 보장).

## 수용 기준

- **AC-1** 상세 개요의 링크 구문은 `.inline-link` 를 가진 `<a>` 로 렌더링되고, 사이트 밖 주소에는 `data-external` 이 붙는다.
- **AC-2** `.inline-link` 는 강조색 글자색, 밑줄, 호버 상태, 외부 링크 표시를 CSS 로 정의한다.
- **AC-3** 상세 상단 tagline 도 링크 구문을 `.inline-link` `<a>` 로 렌더링한다. 캐러셀·히어로·경력 참여 카드·메타 설명은 글자만 쓴다.
- **AC-4** (e2e) 상세 개요의 'Bezi jam #15' 는 href 가 맞는 `<a>` 이고, 계산된 글자색과 밑줄이 본문 문단과 다르다. 한·영, 다크·라이트에서 같다.

## 검증 방법

- 단위: `portfolio-inline-link.test.ts`(AC-1~3, 소스·CSS 검사).
- e2e: `portfolio-detail.spec.ts`(AC-4).
- 수동: 운영 화면 한·영, 다크·라이트, 모바일·데스크톱.

## 구현 계획

1. 수용 기준 + red 테스트.
2. `PortfolioSummary.astro` 클래스·`data-external`, CSS, 상세 tagline.
3. e2e.

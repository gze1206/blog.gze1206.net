---
issue: GH-234
title: 스크롤 등장 연출을 대상과 강도 모두 줄여 절제한다
status: in-progress
---

# GH-234 — 스크롤 등장 연출 절제

> GitHub: https://github.com/gze1206/blog.gze1206.net/issues/234

## 배경

GH-230 은 등장 연출을 요소 성격별로 강화했고, 대상이 문단·목록·표·코드 블록까지 퍼져 한 화면에서 여러 요소가 각자 움직인다. 운영자는 연출이 너무 많다는 의견을 냈다(산만하다는 뜻으로 해석, 추정). 이 명세는 GH-230 의 값(AC-1)과 대상 목록(AC-2)과 순차 규칙(AC-3)을 대체한다. 방식(관찰자와 시간 전환)과 안전장치(GH-230 AC-4~9)는 그대로다.

## 현재 연출 대상 (GH-230 기준)

모두 첫 화면 아래 요소만 대기하고, 종류별 시작 상태에서 800ms 감속으로 들어온다. 이동 32px, 스케일 0.96, 순차 지연은 90ms 간격으로 5번째까지다.

| 선택자 | 종류 | 순차 |
| --- | --- | --- |
| `.detail-nav__card--next` | right | 없음 |
| `.detail-nav__card` | left | 없음 |
| `.career-entry__period` | left | 없음 |
| `.portfolio-list > li`, `.related-list > li`, `.career-timeline > li`, `article.border-b` | up | 있음 |
| `.media-grid__item` | scale | 있음 |
| `.detail__cover` | scale | 없음 |
| 글 본문 직계 `figure, img, pre, table, .block-callout, .mermaid-container, .block-bookmark, .block-github-card` | scale | 없음 |
| `.home-section__heading`, `.home-section__action`, `.detail__title`, `.detail__prose`, `.task-list`, `.meta-panel` | up | 없음 |
| 글 본문 직계 `h2, h3, h4, p, ul, ol, blockquote, hr` | up | 없음 |

## 목표

한 화면에서 동시에 움직이는 단위를 소수로 하고 강도를 한 단계 낮춘다.

| 항목 | 변경 전 | 변경 후 |
| --- | --- | --- |
| 이동 | 32px | 22px |
| 지속 | 800ms | 650ms |
| 스케일 | 0.96 | 0.97 |
| 순차 간격 | 90ms, 6개까지 | 70ms, 6개까지(그 뒤는 6번째와 같은 시점) |
| 남기는 대상 | 위 표 전체 | 섹션 제목(`.home-section__heading`, `.detail__title`, 글 본문 `h2`), 카드 묶음(목록 항목, 미디어 격자), 대표 미디어(`.detail__cover`, 글 본문 `figure`·`img`), 좌우 배치 블록(이전·다음 글 카드), `.meta-panel` |
| 뺄 대상 | — | 글 본문 `h3`·`h4`·`p`·`ul`·`ol`·`blockquote`·`hr`·`pre`·`table`·콜아웃·머메이드·북마크·GitHub 카드, `.detail__prose`, `.task-list`, `.home-section__action`, `.career-entry__period` |

## 수용 기준

- **AC-1** 토큰: 등장 지속 시간 600~700ms, 이동량 20~24px, 스케일 0.95~0.98 이고 CSS 변수와 같다. 이동량은 NOR-278 의 8px 보다 분명하다. 동작 줄이기에서 지속 시간은 1ms, 이동량은 0px 다.
- **AC-2** 대상: 대상 목록은 네 종류를 모두 쓰고 섹션 제목, 카드 목록, 대표 미디어, 이전·다음 카드를 담는다. 문단·목록·인용·구분선·코드 블록·표·콜아웃·소제목(`h3`·`h4`)과 소개·할 일 목록·경력 기간·더 보기 링크는 담지 않는다.
- **AC-3** 순차: 지연은 6번째까지 커지고 간격이 60ms 이상이며 6번째 이후는 6번째와 같고 400ms 를 넘지 않는다.
- **AC-4** e2e: 글 본문의 문단·목록 항목·코드 블록·표에는 등장 속성이 붙지 않는다. 긴 글에서 대기 요소는 10개 이하이고 화면 높이 구간 하나 안에서는 4개 이하다.
- **AC-5** e2e: 한 번에 닿은 카드가 받는 지연은 순서대로 늘고 최대 350ms 를 넘지 않는다.
- **AC-6** 안전장치 유지: GH-230 AC-5~9(동작 줄이기, 관찰자 없음, 스크립트 꺼짐, 안전 타이머, 캐러셀 안 제외, 끝난 요소의 흔적 없음, 가로 넘침 없음)의 기존 테스트가 그대로 통과한다.
- **AC-7** (manual) 측정: 페이지 종류별 동시에 움직이는 요소 수의 전후를 이 명세 아래 표에 남긴다.

## 검증 방법

`apps/blog/src/lib/reveal-motion.test.ts`(AC-1~3), `apps/blog/e2e/site-motion.spec.ts`(AC-4~6), `pnpm verify`, `pnpm e2e`. 측정은 `GH-234-captures/measure.mjs` 로 한다.

## 구현 계획

1. 명세와 실패하는 테스트를 커밋한다(red).
2. 토큰·대상 목록·지연 함수(`lib/motion.ts`)와 CSS 값을 바꾼다(green).
3. 전후 측정 표를 남긴다.

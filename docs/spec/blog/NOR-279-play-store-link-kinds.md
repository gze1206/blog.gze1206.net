---
issue: NOR-279
title: 포트폴리오 링크 종류 play·store 추가와 PDF 링크 행
status: in-progress
---

# NOR-279 — 포트폴리오 링크 종류 play·store 추가와 PDF 링크 행

> Linear: https://linear.app/noru-kim/issue/NOR-279

## 배경

NOR-277 에서 링크에 표시명(`label`)을 붙일 수 있게 했지만, 링크 **종류**(kind)는 저장소·데모·영상·관련 글뿐이다. Glitch Trick 은 무료 웹게임이라 itch.io 링크가 데모가 아니라 본편인데 '플레이하기' 버튼을 만들 수 없다. 경력기술서 PDF 는 포트폴리오 링크를 아예 그리지 않는다.

## 동작

- 링크 종류에 `play`(본편으로 바로 가는 링크)와 `store`(상점·스토어 페이지)를 더한다. 기본 표시명은 `play` 가 '플레이하기'/`Play`, `store` 가 '스토어 페이지'/`Store page` 이다.
- 역할 분리: **kind 는 의미와 강조·순서**를 정하고, `label`·`labelEn` 은 **표시명만** 덮어쓴다(NOR-277). `label` 은 여전히 URL 이 하나인 항목에만 쓴다.
- 표시 순서는 `play` → `store` → `demo` → `repo` → `article` → `video` 이다. 항목을 쓴 순서와 상관없이 `play` 가 앞에 온다. 같은 종류끼리는 입력 순서를 지킨다.
- 웹 목록 카드와 상세 메타 패널에서 `play` 링크는 `data-kind="play"` 로 표시하고 윤곽 있는 버튼 모양으로 강조한다.
- 경력기술서 PDF 는 프로젝트마다 '링크' 행을 그린다. 같은 순서·한국어 표시명으로 이어 쓰고 링크마다 주석을 단다. 링크가 없으면 행을 그리지 않는다.
- 워크벤치 포트폴리오 폼의 링크 행에 `play`·`store` 열을 둔다.
- 콘텐츠(워크벤치 검토·확정 경로, 별도 한국어 검수): Glitch Trick 의 itch.io 링크는 `play`, Boss Toss 의 Steam 링크는 `store` 로 옮기고 표시명 `Steam 상점 페이지` / `Steam store page` 는 플랫폼 이름을 드러내므로 유지한다.

## 수용 기준

- **AC-1** 포트폴리오 스키마는 링크 항목의 `play`·`store` URL 을 http(s) 만 받고, URL 개수 계산과 `label` 규칙(URL 하나일 때만)에도 포함한다.
- **AC-2** 링크 표시 함수는 `play`·`store` 의 기본 표시명을 한·영으로 돌려주고, 입력 순서와 상관없이 `play` → `store` → `demo` → `repo` → `article` → `video` 로 정렬하며 같은 종류는 입력 순서를 지킨다.
- **AC-3** 워크벤치 포트폴리오 폼의 링크 행에 `play`·`store` 열이 있다.
- **AC-4** PDF 는 링크가 있는 프로젝트에 '링크' 행을 그려 표시명을 순서대로 쓰고, 각 URL 의 링크 주석을 만든다. 링크가 없으면 '링크' 행이 없다.
- **AC-5** (manual) 웹 목록·상세에서 `play` 링크가 맨 앞에 윤곽 있는 버튼으로 보이고 한·영 표시명이 맞다.
- **AC-6** (manual) 운영의 한·영 Glitch Trick 상세에 '플레이하기'/`Play` 버튼이 보이고 링크가 맞으며, PDF 링크 주석이 맞다. 운영 PDF 는 8쪽을 넘지 않는다.

## 검증 방법

- 단위: `site.test.ts`(AC-1), `portfolio-links.test.ts`·`career-display.test.ts`(AC-2), `siteForm.test.ts`(AC-3), `hierarchy.test.ts`(AC-4).
- 수동: 운영 화면과 PDF(AC-5·6).

## 구현 계획

1. 계약: 종류 목록과 표시 함수를 `content-contract` 로 옮겨 웹·PDF 가 함께 쓴다.
2. 웹 목록·상세 강조, 워크벤치 열, PDF 링크 행.
3. 콘텐츠 검토본 → 한국어 검수 → 확정.

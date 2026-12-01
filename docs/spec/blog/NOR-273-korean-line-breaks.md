---
issue: NOR-273
title: 한국어 줄바꿈 전반 점검
status: in-progress
---

# NOR-273 — 한국어 줄바꿈 전반 점검

> Linear: https://linear.app/noru-kim/issue/NOR-273

## 배경

운영 홈 캐러셀의 플레이스홀더에 '플레이어 / 블 광고'처럼 단어 중간에서 줄이 바뀐다는 제보가 있었다. 플레이스홀더는 NOR-272 후속(#181)에서 `word-break: keep-all` 로 막았고, 이 일감은 사이트 전반을 점검한다.

사이트의 `word-break: keep-all` 은 컴포넌트마다 흩어져 40곳 가까이 있고 전역 규칙이 없다. 운영 기준선(1366·1080·768·390 폭, 한국어 10개 주소)에서 단어 중간 줄바꿈 26건을 확인했다: 소개 목록(`li`), 홈 경력 요약(`dd`), 빈 목록 안내 문구(`p.text-muted`) 등 전역 규칙이 닿지 않는 곳이다. 한 글자 고아 줄과 가로 넘침은 0건이었다.

## 동작

- 한국어 문서(`html:lang(ko)`)에는 전역으로 `word-break: keep-all` 을 둔다. 줄은 띄어쓰기에서만 바뀐다. 영어 문서는 기본값이다.
- 모든 문서에 `overflow-wrap: break-word` 를 둔다. 긴 URL·영문 식별자는 넘칠 때만 끊긴다.
- 제목(`h1`~`h4`)은 `text-wrap: balance`, 본문 문단·목록·인용은 `text-wrap: pretty` 로 마지막 줄에 한 글자만 남는 것을 줄인다.
- 코드(`pre`, `code`, `kbd`, `samp`)는 한국어 규칙의 영향을 받지 않는다.
- 플레이스홀더 라벨은 `word-break: keep-all` 과 `text-wrap: balance` 로 '플레이어블 / 광고' 또는 한 줄로만 나온다.
- 경력기술서 PDF(`packages/resume-pdf`)는 글자 단위로 줄을 바꿔 한글 단어가 끊겼다. 줄바꿈을 `wrapText` 로 분리해 단어(공백이 아닌 글자의 연속, 24자 이하)째 다음 줄로 넘긴다.

## 수용 기준

- **AC-1** 한국어 주요 화면(홈·포트폴리오 목록·상세·소개·글 목록·탐색)은 1366·1080·768·390 폭에서 단어 중간 줄바꿈이 없다.
- **AC-2** 같은 화면에서 마지막 줄에 한글 한 글자만 남는 고아 줄이 없다.
- **AC-3** 한국어·영어 주요 화면은 네 폭에서 가로로 넘치지 않는다.
- **AC-4** 한국어 `html` 에는 `word-break: keep-all` 이 전역으로 적용되고 영어에는 적용되지 않는다.
- **AC-5** 경력기술서 PDF 의 줄바꿈(`wrapText`)은 한글 단어를 띄어쓰기에서만 끊고, 줄 끝에 문장부호만 홀로 남기지 않으며, 한 줄보다 긴 단어만 글자 단위로 끊는다.
- **AC-6** (manual) 1366·1080·768·390 폭 캡처와 경력기술서 PDF를 눈으로 확인한다.

## 검증 방법

- 단위: `typography.test.ts`(AC-4), `packages/resume-pdf/src/wrap.test.ts`(AC-5).
- e2e(`korean-wrap.spec.ts`, 측정 도우미 `e2e/helpers/korean-wrap.ts`): 글자마다 Range 로 줄 위치를 읽어 단어 중간 끊김·고아 줄·가로 넘침을 센다. AC-1 ~ AC-4.

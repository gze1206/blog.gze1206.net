---
issue: NOR-272
title: 플레이스홀더 표기 규칙 교정과 placeholderLabel 필드
status: in-progress
---

# NOR-272 — 플레이스홀더 표기 규칙 교정과 placeholderLabel 필드

> Linear: https://linear.app/noru-kim/issue/NOR-272

## 배경

대표 이미지가 없는 항목의 자리표시(NOR-268)는 한글 제목의 앞 두 글자를 크게 보여 준다. '게임듀오 플레이어블 광고' 는 '게임', '마비노기 모바일' 은 '마비' 로 보여, 단어 중간을 잘라 뜻이 어색하다.

## 동작

- 포트폴리오 스키마에 선택 필드 `placeholderLabel`(1~16자)과 영어판 `en.placeholderLabel` 을 둔다. 지정하면 그 문구를 그대로 표시한다. 영어판에 값이 없으면 한국어 값을 쓰지 않고 영어 제목에서 기본값을 구한다.
- 지정이 없을 때의 기본값:
  - 라틴 문자 제목: 앞 두 단어의 머리글자(기존).
  - 그 밖의 제목(한글 등): 첫 단어를 **자르지 않고 통째로**. 첫 단어가 6자를 넘으면 가운뎃점(`·`).
- 표기가 4자를 넘으면 글자 크기를 낮추고 줄바꿈을 허용해 칸 안에 들어가게 한다.
- 워크벤치 포트폴리오 편집 폼에 한국어·영어 `placeholderLabel` 입력을 둔다.
- 콘텐츠: 게임듀오 항목은 `플레이어블 광고` / `Playable Ads` 를 지정한다(워크벤치 검토·확정 경로, 별도 한국어 검수).

## 수용 기준

- **AC-1** 포트폴리오 스키마는 `placeholderLabel`·`en.placeholderLabel` 을 선택으로 받고, 빈 문자열과 16자 초과는 거절한다.
- **AC-2** `placeholderMark` 는 라벨이 있으면 그대로, 없으면 라틴 제목은 앞 두 단어의 머리글자, 한글 등은 첫 단어 통째(6자 초과면 `·`)를 돌려준다.
- **AC-3** `localizePortfolio` 는 영어판에서 `en.placeholderLabel` 만 쓰고 한국어 값으로 되돌아가지 않는다.
- **AC-4** 워크벤치 포트폴리오 폼에 `placeholderLabel` 과 `en.placeholderLabel` 이 있다.
- **AC-5** 라벨이 지정된 항목은 포트폴리오·홈 캐러셀·상세의 플레이스홀더에 그 문구가 보이고, 긴 문구도 칸을 넘치지 않는다.

## 검증 방법

- 단위: `image-placeholder.test.ts`(AC-2), `site.test.ts`(AC-1), `site-i18n.test.ts`(AC-3), `siteForm.test.ts`(AC-4).
- e2e(`image-placeholder.spec.ts`): AC-5.

---
issue: GH-218
title: 외부 게임 링크(itch.io·Steam)에 UTM 을 자동으로 붙인다
status: in-progress
---

# GH-218 — 외부 게임 링크(itch.io·Steam)에 UTM 을 자동으로 붙인다

> GitHub: https://github.com/gze1206/blog.gze1206.net/issues/218

## 목표

블로그에서 itch.io·Steam 으로 나가는 링크가 각 서비스의 GA4 에서 유입 경로(소스·매체·캠페인)로 보이게 한다. 원고(콘텐츠 JSON·글 본문)의 주소는 그대로 두고, 화면과 PDF 를 만드는 단계에서만 UTM 을 붙인다.

## 규칙

| 파라미터       | 값                                                                   |
| -------------- | -------------------------------------------------------------------- |
| `utm_source`   | `gze1206.net` (공통)                                                 |
| `utm_medium`   | `portfolio` · `resume_pdf` · `post` (링크가 놓인 위치로 정한다)      |
| `utm_campaign` | 포트폴리오·PDF 는 프로젝트 id(예: `glitch-trick`), 글 본문은 글 slug |
| `utm_content`  | 영문 화면의 링크에만 `en`. 한국어 화면과 PDF 는 붙이지 않는다        |

- **글 본문의 campaign 은 글 slug 로 정한다.** 글은 여러 프로젝트를 다룰 수 있어도, 어느 글이 유입을 만들었는지가 글 단위 분석에서 가장 쓸모 있다. 프로젝트별 집계는 `utm_medium=post` 안에서 링크 경로로 나눌 수 있다.
- **`utm_content=en` 은 붙인다.** 영문판은 같은 프로젝트·같은 글이 다른 페이지라서, source·medium·campaign 만으로는 언어별 전환을 나눌 수 없다. 한국어는 기본값이므로 비워 두어 주소를 짧게 유지한다.
- 같은 위치 규칙으로 다음에 적용한다.
  - `portfolio`: 포트폴리오 상세(링크 영역·개요·tagline 속 링크), 목록 카드(링크·tagline), 캐러셀·홈 미니 캐러셀, 경력 상세 참여 프로젝트 카드. 캐러셀·홈·참여 카드는 지금 카드 전체가 내부 링크이고 외부 링크가 없으므로 UTM 을 붙일 곳이 없다. 나중에 외부 링크가 생기면 같은 공용 함수를 쓴다.
  - `resume_pdf`: 경력기술서 PDF 의 링크 주석.
  - `post`: 글 본문(마크다운 링크, 북마크 카드 포함).

## 대상 판정

호스트의 허용 목록으로 판단한다. 그 밖의 외부 링크(GitHub 등)와 사이트 내부 링크에는 붙이지 않는다.

- `itch.io`, `*.itch.io`(예: `noru0806.itch.io`)
- `store.steampowered.com`
- 프로토콜은 `http:`·`https:` 만. 호스트는 대소문자를 가리지 않고, 끝의 점(`itch.io.`)도 같은 호스트로 본다.
- `evil-itch.io`, `itch.io.evil.test`, `notitch.io` 처럼 접미사만 닮은 호스트는 대상이 아니다.

## 동작

공용 함수 `withGameLinkUtm(url, { medium, campaign, lang? })` 는 `@gze1206/content-contract/utm` 에 둔다. 블로그와 PDF 생성기가 같은 규칙을 쓰기 위해서다.

- 대상이 아니거나 해석할 수 없는 주소는 입력을 그대로 돌려준다.
- 이미 `utm_` 로 시작하는 파라미터(대소문자 무관)가 하나라도 있으면 아무것도 바꾸지 않는다. 사람이 직접 단 값을 덮어쓰지 않고, 두 번 적용해도 결과가 같다.
- 기존 쿼리 문자열은 원문 그대로 두고 그 뒤에 `&utm_…` 을 이어 붙인다(쿼리가 없으면 `?`). 해시는 맨 끝에 그대로 남긴다. URL 을 다시 직렬화하지 않으므로 `+`·`%20` 같은 표기도 바뀌지 않는다.
- 값은 `encodeURIComponent` 로 인코딩한다. 순서는 source, medium, campaign, content.

글 본문은 렌더된 HTML 에서 `<a href>` 만 찾아 같은 함수로 바꾼다(`decorateGameLinks`). 마크다운(`.md`)과 Markdoc(`.mdoc`), 북마크·GitHub 카드가 모두 같은 `PostLayout` 을 지나므로 한 곳에서 처리한다. 대상 호스트가 하나도 없으면 렌더 결과를 건드리지 않는다.

## 외부 링크 rel·Referrer-Policy 현황 (보고용, 이 일감에서 바꾸지 않는다)

- 포트폴리오 상세·카드, 글 본문 카드, 영상 링크는 모두 `target="_blank" rel="noopener noreferrer"` 다. `noreferrer` 때문에 브라우저가 `Referer` 헤더를 보내지 않는다.
- `Referrer-Policy` 응답 헤더와 `<meta name="referrer">` 는 지정하지 않는다(`dist/_headers` 는 CSP 한 줄뿐). 브라우저 기본값은 `strict-origin-when-cross-origin` 이다.
- 그래서 itch.io 쪽 GA4 는 `Referer` 로는 `gze1206.net` 을 알 수 없고, UTM 이 유입 출처를 알리는 유일한 신호다. `noreferrer` 를 `noopener` 로 낮추면 UTM 이 없는 경로(주소창 복사 등)에서도 리퍼러가 `https://gze1206.net/`(origin 만)로 잡힌다. 바꿀지는 운영자가 정한다.

## GA4 외부 링크 클릭 기록 구조 (보고용)

- 블로그의 gtag 는 `config` 한 번(`allow_google_signals`·`allow_ad_personalization_signals` 끔)과 글 끝까지 읽음(`read_complete`) 이벤트만 코드로 보낸다. 외부 링크 클릭을 보내는 코드는 없다.
- 따라서 외부 링크 클릭은 GA4 스트림의 향상된 측정 중 '이탈 클릭(outbound click)' 설정에 전적으로 의존한다. 코드에서는 켜져 있는지 확인할 수 없고, 스트림 설정에서 켜져 있으면 `click` 이벤트(`outbound=true`, `link_url`, `link_domain`)로 쌓인다.
- CSP 는 `googletagmanager.com`·`google-analytics.com` 을 열어 두었고, 클릭 수집은 페이지 안의 gtag.js 가 하므로 CSP 때문에 막히지 않는다.

## 수용 기준

- **AC-1** 호스트가 `itch.io`, `*.itch.io`, `store.steampowered.com` 인 http(s) 링크만 대상이다. GitHub 등 다른 호스트, 접미사만 닮은 호스트, `mailto:`·`javascript:`·상대 경로·해석할 수 없는 문자열은 그대로 돌려준다.
- **AC-2** 대상 링크에 `utm_source=gze1206.net`, `utm_medium`, `utm_campaign` 을 이 순서로 붙이고, 영문(`lang: 'en'`)이면 끝에 `utm_content=en` 을 더한다. 한국어는 `utm_content` 가 없다.
- **AC-3** 기존 쿼리 문자열은 원문 그대로 보존하고 `&` 로 잇는다. 쿼리가 없으면 `?` 로 시작하고, 해시는 맨 끝에 그대로 남는다.
- **AC-4** 이미 `utm_` 파라미터(대소문자 무관)가 있으면 어떤 값도 바꾸거나 더하지 않는다. 두 번 적용해도 결과가 같다.
- **AC-5** 글 본문 HTML 에서는 대상 링크의 `href` 만 바꾼다. 다른 링크, 코드 블록 안의 글자, 속성의 `&amp;` 표기, 대상이 없는 문서는 그대로 둔다.
- **AC-6** 경력기술서 PDF 는 프로젝트 링크 행과 소개 속 링크의 대상 링크에 `utm_medium=resume_pdf`, `utm_campaign=<프로젝트 id>` 를 붙인다. 그 밖의 링크는 그대로다.
- **AC-7** (e2e) 운영 빌드의 포트폴리오 상세에서 Glitch Trick 플레이 링크와 Boss Toss Steam 링크의 href 가 `utm_medium=portfolio`, `utm_campaign=<id>` 를 갖고, 목록 카드와 영문판(`utm_content=en`)에서도 같다. GitHub 등 대상이 아닌 링크는 그대로다.
- **AC-8** (e2e) `/resume.pdf` 의 링크 주석에 Glitch Trick·Boss Toss 링크가 `utm_medium=resume_pdf` 로 들어 있다.
- **AC-9** 콘텐츠 원고(`src/content/portfolio/*.json`)의 링크 주소에는 `utm_` 가 없다.

## 검증 방법

- 단위: `packages/content-contract/src/utm.test.ts`(AC-1~5), `packages/resume-pdf/src/index.test.ts`(AC-6), `apps/blog/src/lib/game-link-html.test.ts`(AC-5), `apps/blog/src/content/game-link-source.test.ts`(AC-9), `apps/blog/src/lib/career-display.test.ts`(AC-2 배선).
- e2e: `apps/blog/e2e/game-link-utm.spec.ts`(AC-7·8).
- 수동: 병합·배포 뒤 운영 `/portfolio/glitch-trick`, `/portfolio/boss-toss`, `/resume.pdf`.

## 구현 계획

1. 수용 기준과 red 테스트(공용 함수).
2. 공용 함수와 글 본문 HTML 변환 구현(green).
3. 포트폴리오 상세·카드·요약 링크, PDF, `PostLayout` 에 연결.
4. e2e 와 `pnpm verify`.

## 완료 조건 (일감)

- [ ] 콘텐츠 원고를 바꾸지 않고, 화면·PDF 에서 대상 링크에만 UTM 이 붙는다.
- [ ] 운영에서 Glitch Trick 플레이 링크, Boss Toss Steam 링크, `/resume.pdf` 링크 주석을 확인한다.
- [ ] rel·Referrer-Policy 와 GA4 외부 클릭 기록 구조를 보고한다.

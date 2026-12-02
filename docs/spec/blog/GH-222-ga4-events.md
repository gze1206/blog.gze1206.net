---
issue: GH-222
title: 블로그 GA4 이벤트를 보강한다
status: in-progress
---

# GH-222 — 블로그 GA4 이벤트를 보강한다

> GitHub: https://github.com/gze1206/blog.gze1206.net/issues/222

## 목표

지금 블로그가 GA4 로 보내는 신호는 `page_view` 와 `read_complete` 뿐이다(향상된 측정이 `scroll`, 이탈 `click`, `file_download` 를 더한다). 방문자가 실제로 한 행동(경력기술서를 받았는가, 게임 링크를 눌렀는가, 연락했는가, 무엇을 검색했는가)을 알 수 있게 이벤트를 보강하고, 페이지 종류별로 나눠 볼 수 있게 콘텐츠 그룹을 단다.

## 이벤트 표

| 이벤트            | 언제                                 | 파라미터                                                             |
| ----------------- | ------------------------------------ | -------------------------------------------------------------------- |
| `resume_download` | 경력기술서 PDF(`/resume.pdf`) 링크 클릭 | `link_location`                                                      |
| `game_link_click` | itch.io·Steam 게임 링크 클릭         | `project_id`(포트폴리오 링크만), `link_kind`, `link_location`        |
| `contact_click`   | 이메일·GitHub 등 연락처 링크 클릭    | `contact_type`, `link_location`                                      |
| `search`          | Ctrl K 검색 결과가 정해졌을 때(GA4 권장 이벤트) | `search_term`(100자), `search_results`                          |
| `read_complete`   | (기존) 글을 끝까지 읽음              | `reading_minutes`, `engaged_seconds`                                 |

- `link_location`: `about`, `header`, `footer`, `portfolio_detail`, `portfolio_card`, `post`, `other`. 링크가 속한 영역의 `data-ga-location` 을 우선하고, 없으면 `<header>`·`<footer>` 조상, 그다음 `other` 다.
- `link_kind`: 포트폴리오 링크는 링크 종류(`play`·`store`·`demo`·`video`·…, `data-kind`), 글 본문 링크는 호스트로 정한다(Steam 은 `store`, itch.io 는 `play`).
- `contact_type`: `email`, `github`, `solved_ac`, `steam`, `linkedin`, `other`. 주소나 아이디는 보내지 않는다.
- `resume_download` 는 향상된 측정의 `file_download` 와 같은 클릭에서 중복으로 집계된다. 의도한 중복이다. `file_download` 는 파일 확장자 단위라 분석에서 쓰기 거칠어서, 의미가 분명한 이벤트를 따로 둔다. 주요 이벤트는 `resume_download` 만 지정하고 `file_download` 는 지정하지 않는다.
- 게임 링크와 외부 연락처 링크는 향상된 측정의 이탈 `click`(`outbound=true`) 과도 중복된다.

## 콘텐츠 그룹

모든 페이지의 gtag `config` 에 `content_group` 과 `site_language` 를 넣는다(첫 `page_view` 가 이 값을 갖는다).

| `content_group` | 경로(영문판 `/en` 접두 제거 뒤)                         |
| --------------- | ------------------------------------------------------- |
| `home`          | `/`                                                     |
| `blog`          | `/blog`, `/blog/<쪽 번호>`                              |
| `post`          | `/blog/<slug>`                                          |
| `portfolio`     | `/portfolio`, `/portfolio/<id>`                         |
| `about`         | `/about`                                                |
| `topics`        | `/topics`, `/category/…`, `/tags/…`                     |
| `series`        | `/series`, `/series/<slug>`                             |
| `books`         | `/books`, `/books/<id>`                                 |
| `experience`    | `/experience/<id>`                                      |
| `other`         | 그 밖(404, 개인정보 처리방침 등)                        |

`content_group` 은 한·영 공통값이다. 언어는 `site_language`(`ko`·`en`)로 따로 둔다. 같은 이름의 값을 언어별로 쪼개면 그룹 비교가 흩어지고, 언어는 `site_language` 를 맞춤 측정기준으로 등록하면 어느 보고서에서나 나눠 볼 수 있기 때문이다.

## 동작

- 전송 함수는 `sendEvent(name, params)` 하나다. `undefined` 값은 빼고, `window`·`dataLayer` 가 없거나(차단기가 지웠거나 배열이 아님) `push` 가 던지면 조용히 무시한다. 기존 `read_complete` 도 이 함수로 보낸다.
- 클릭 이벤트는 문서 수준 `click`(와 가운데 버튼 `auxclick`) 위임 핸들러 하나가 보낸다. 링크 판별은 순수 함수 `classifyLinkClick` 이 맡는다. 게임 링크 호스트는 `@gze1206/content-contract/utm` 의 `isGameLinkHost` 를 재사용한다.
- `project_id` 는 포트폴리오 링크의 `utm_campaign` 에서 읽는다. 글 본문 링크는 `utm_campaign` 이 글 slug 라서 `project_id` 로 보내지 않는다.
- 검색은 입력할 때마다 보내지 않는다. 결과가 정해진 뒤 입력이 1.5초 멈추면 한 번 보내고, 그 전에 결과를 열거나 팔레트를 닫으면 대기 중인 것을 곧바로 보낸다. 같은 검색어를 연달아 두 번 보내지 않는다.
- 개인 정보: 이메일 주소(`@` 가 든 검색어 조각 포함)와 링크 주소는 파라미터에 넣지 않는다. 검색어에 `@` 가 든 단어가 있으면 그 단어를 `[redacted]` 로 바꾼다.
- 로컬·미리보기에서는 GA 스크립트를 싣지 않지만(NOR-234 AC-2), 명령은 `dataLayer` 에 쌓는다. 그래서 e2e 가 쌓인 명령으로 이벤트를 검증할 수 있고, 외부로는 아무것도 나가지 않는다.
- CSP 는 바꾸지 않는다. 이벤트는 이미 열려 있는 `googletagmanager.com`·`google-analytics.com` 으로만 간다.

## 수용 기준

- **AC-1** `contentGroupFor(pathname)` 은 위 표대로 값을 돌려주고, 영문판(`/en/…`)도 같은 값이다. `langFromPath` 로 구한 언어는 `site_language` 가 된다.
- **AC-2** `sendEvent` 는 `dataLayer` 에 `['event', 이름, 파라미터]` 를 `arguments` 객체로 쌓고, `undefined` 파라미터는 뺀다. `dataLayer` 가 없거나 배열이 아니거나 `push` 가 던져도 예외를 내지 않는다.
- **AC-3** `classifyLinkClick` 은 `/resume.pdf` 링크를 `resume_download`(`link_location`)로 판별한다.
- **AC-4** `classifyLinkClick` 은 itch.io·Steam 링크를 `game_link_click` 으로 판별하고, 포트폴리오 링크의 `utm_campaign` 을 `project_id` 로, `data-kind` 또는 호스트로 `link_kind` 를 정한다. 글 본문 링크에는 `project_id` 가 없다. 다른 호스트·접미사만 닮은 호스트는 게임 링크가 아니다.
- **AC-5** `classifyLinkClick` 은 `mailto:`, 연락처 영역의 외부 링크를 `contact_click` 으로 판별하고 `contact_type` 을 호스트로 정한다. 어떤 파라미터에도 이메일 주소·링크 주소가 들어가지 않는다.
- **AC-6** 그 밖의 링크(내부 링크, 연락처 영역 밖의 다른 외부 링크)는 이벤트가 없다.
- **AC-7** 검색 보고기는 입력이 멈춘 뒤 한 번만 보내고, 빠르게 바뀌는 입력에는 마지막 값만 보내며, `flush` 하면 대기 중인 것을 곧바로 보내고, 같은 검색어는 연달아 보내지 않는다.
- **AC-8** `search_term` 은 앞뒤 공백을 자르고 100자로 자르며, 이메일 주소 모양의 단어는 `[redacted]` 로 바꾼다. `search_results` 는 결과 수다.
- **AC-9** 모든 페이지의 gtag `config` 가 `content_group` 과 `site_language` 를 갖고, 기존 `allow_google_signals`·`allow_ad_personalization_signals` 끔 설정을 유지한다(e2e).
- **AC-10** 경력기술서 링크, 게임 링크(포트폴리오 상세·카드, 글 본문), 연락처 링크를 눌렀을 때 해당 이벤트와 파라미터가 `dataLayer` 에 한 번 쌓인다(e2e).
- **AC-11** Ctrl K 검색에서 검색어를 입력하면 `search` 가 한 번만 쌓이고 `search_term`·`search_results` 를 갖는다(e2e).
- **AC-12** `read_complete` 는 그대로 한 번 보내고(기존 e2e), CSP 위반 없이 모든 이벤트가 동작한다.
- **AC-13** (manual) 배포 뒤 운영 페이지에서 `collect` 요청에 각 이벤트(`en=…`)와 파라미터가 실리는지 확인한다.

## 주인장이 GA4 에서 할 일

- 맞춤 측정기준(이벤트 범위) 등록: `content_group`(콘텐츠 그룹이 아니라 이벤트 범위 맞춤 측정기준으로도 쓴다), `site_language`, `link_location`, `link_kind`, `project_id`, `contact_type`. `search_term`·`search_results` 는 권장 이벤트 파라미터라 기본 보고서에 나온다.
- 주요 이벤트 지정: `resume_download`, `game_link_click`, `contact_click`.
- 탐색 보고서: 포트폴리오 목록 → 상세 → `game_link_click` 퍼널.

자세한 화면 단계는 [GA4 이벤트 문서](../../operations/blog/ga4-events.md)에 있다.

## 검증 방법 (= TDD 테스트 목록)

- [ ] `analytics-events.test.ts`: AC-1 ~ AC-6, AC-8
- [ ] `search-report.test.ts`: AC-7, AC-8
- [ ] `e2e/ga4-events.spec.ts`: AC-9 ~ AC-11
- [ ] 기존 `e2e/analytics.spec.ts`, `e2e/csp.spec.ts`: AC-12
- [ ] 운영 확인: AC-13

## 구현 계획 (plan)

1. 명세 커밋
2. red: 판별·전송·콘텐츠 그룹·검색 보고기 단위 테스트
3. green: `analytics-events.ts`, `search-report.ts`, `sendEvent`
4. 연결: Analytics 스크립트(config·클릭 위임), `data-ga-location` 표지, SearchPalette
5. red→green: e2e
6. 문서(`docs/operations/blog/ga4-events.md`), 검수, PR, 배포, 운영 확인

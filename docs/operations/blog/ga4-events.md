# GA4 이벤트와 주인장 설정

블로그가 GA4 로 보내는 이벤트와 파라미터, 그리고 GA4 화면에서 해야 하는 설정이다. 명세는 [GH-222](../../spec/blog/GH-222-ga4-events.md), 처음 GA4 를 붙인 일은 [NOR-234](../../spec/blog/NOR-234-ga4.md) 다.

## 보내는 이벤트

| 이벤트            | 언제                                         | 파라미터                                                      |
| ----------------- | -------------------------------------------- | ------------------------------------------------------------- |
| `page_view`       | 페이지를 열 때(config 가 자동으로)           | `content_group`, `site_language`                              |
| `resume_download` | 경력기술서 PDF(`/resume.pdf`) 링크 클릭      | `link_location`                                               |
| `game_link_click` | itch.io·Steam 게임 링크 클릭                 | `project_id`(포트폴리오 링크만), `link_kind`, `link_location` |
| `contact_click`   | 이메일·GitHub·solved.ac·Steam 등 연락처 링크 | `contact_type`, `link_location`                               |
| `search`          | Ctrl K 검색(GA4 권장 이벤트)                 | `search_term`(100자), `search_results`                        |
| `read_complete`   | 글을 끝까지 읽음                             | `reading_minutes`, `engaged_seconds`                          |

### 파라미터 값

| 파라미터        | 값                                                                                                                                 |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `content_group` | `home`, `blog`(목록), `post`, `portfolio`, `about`, `topics`(탐색·분류·태그), `series`, `books`, `experience`, `other`. 한·영 공통 |
| `site_language` | `ko`, `en`                                                                                                                         |
| `link_location` | `about`, `header`, `footer`, `portfolio_detail`, `portfolio_card`, `post`, `other`                                                 |
| `link_kind`     | 포트폴리오 링크의 종류(`play`, `store`, `demo`, `video` …). 글 본문 링크는 호스트로 정한다(Steam=`store`, itch.io=`play`)          |
| `project_id`    | 포트폴리오 프로젝트 id(예: `glitch-trick`). 글 본문 링크에는 없다                                                                  |
| `contact_type`  | `email`, `github`, `solved_ac`, `steam`, `linkedin`, `other`                                                                       |

### 알아 둘 점

- `resume_download` 는 향상된 측정의 `file_download` 와 같은 클릭을 두 번 센다. 의도한 중복이다. 주요 이벤트는 `resume_download` 만 지정한다.
- `game_link_click`·`contact_click` 은 향상된 측정의 이탈 `click`(`outbound=true`) 과도 겹친다.
- 개인 정보는 보내지 않는다. 이메일 주소와 링크 주소는 파라미터에 없고, 검색어에 든 이메일 모양의 단어는 `[redacted]` 로 바뀐다.
- `search` 는 입력마다 보내지 않는다. 입력이 1.5초 멈추면 한 번, 결과를 열거나 팔레트를 닫을 때는 곧바로 보낸다.
- 전송 코드는 `apps/blog/src/lib/analytics.ts` 의 `sendEvent` 하나다. gtag.js 가 없거나 차단기가 `dataLayer` 를 막아도 조용히 넘어간다.
- 카드와 개요 속 게임 링크는 `data-kind` 가 없어 `link_kind` 를 호스트로 정한다(itch.io=`play`, Steam=`store`). 같은 프로젝트라도 상세 메타 패널의 링크와 값이 다를 수 있다.
- 위치 표지는 `data-ga-location`(영역), 연락처 영역은 `data-ga-contact` 다. 새 영역에 링크를 두면 같은 표지를 달아야 `other` 로 떨어지지 않는다.
- 이벤트는 이미 CSP 가 열어 둔 `googletagmanager.com`·`google-analytics.com` 으로만 나간다.

## GA4 화면에서 할 일

### 1. 맞춤 측정기준 등록

관리 → 데이터 표시 → 맞춤 정의 → 맞춤 측정기준 만들기. 이벤트에 실린 값은 등록해야 보고서와 탐색에서 쓸 수 있다. 등록 이전의 데이터는 소급되지 않는다.

| 측정기준 이름 | 범위   | 이벤트 매개변수 | 설명                                     |
| ------------- | ------ | --------------- | ---------------------------------------- |
| 사이트 언어   | 이벤트 | `site_language` | 화면 언어(ko, en)                        |
| 링크 위치     | 이벤트 | `link_location` | 클릭한 링크가 놓인 영역                  |
| 링크 종류     | 이벤트 | `link_kind`     | 게임 링크 종류(play, store, demo, video) |
| 프로젝트 ID   | 이벤트 | `project_id`    | 게임 링크를 단 포트폴리오 프로젝트       |
| 연락처 종류   | 이벤트 | `contact_type`  | 연락처 링크 종류(email, github 등)       |

`content_group` 은 GA4 가 아는 매개변수라 기본 "콘텐츠 그룹" 차원으로 나오며 등록하지 않는다(보고서에서 안 보이면 데이터가 쌓인 뒤 하루 정도 기다린다). `search_term` 은 권장 이벤트 매개변수라 기본 보고서에 나온다. 별도 등록은 필요 없다. 내장 `page_location`·`page_title` 처럼 이미 있는 차원과 겹치지 않는지 한 번 확인한다.

### 2. 주요 이벤트 지정

관리 → 데이터 표시 → 이벤트에서 아래 이벤트가 목록에 보이면(한 번 발생해야 목록에 뜬다) "주요 이벤트로 표시"를 켠다.

- `resume_download`
- `game_link_click`
- `contact_click`

`file_download` 와 `click` 은 지정하지 않는다(중복 집계를 피한다).

### 3. 탐색: 포트폴리오 → 상세 → 게임 링크 퍼널

탐색 → 빈 탐색 → 기법 "유입 경로 탐색분석"으로 만든다.

1. 단계 1 "포트폴리오 목록": 이벤트 `page_view`, 조건 `content_group` = `portfolio` 이고 페이지 경로가 `/portfolio` 또는 `/en/portfolio` 와 정확히 일치.
2. 단계 2 "프로젝트 상세": 이벤트 `page_view`, 조건 `content_group` = `portfolio` 이고 페이지 경로가 `/portfolio/` 로 시작(또는 `/en/portfolio/`).
3. 단계 3 "게임 링크 클릭": 이벤트 `game_link_click`.
4. 단계를 "간접 후속"으로 두면 중간에 다른 페이지를 거쳐도 이어진다. 세그먼트 비교에 `site_language` 를 쓰면 한·영을 나눠 본다. 분석 기준 차원을 `project_id` 로 하면 프로젝트별 전환을 본다.

## 운영 확인

배포 뒤 운영 페이지에서 요청을 본다. GA4 DebugView 는 쓰지 않는다. 브라우저 개발자 도구 네트워크에서 `google-analytics.com/g/collect` 를 걸러, 요청 주소의 `en=` 이 이벤트 이름이고 `ep.<이름>`(문자열)·`epn.<이름>`(숫자) 이 파라미터다.

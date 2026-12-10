---
issue: GH-243
title: 워크벤치 ISBN 조회를 국립중앙도서관 서지정보로 복구
status: done
decisions: []
---

# GH-243 — 워크벤치 ISBN 조회를 국립중앙도서관 서지정보로 복구

> 이슈: https://github.com/gze1206/blog.gze1206.net/issues/243
> 상위 명세: [NOR-189](./NOR-189-book-management.md). 수기 입력이 기본이고 ISBN 조회는 보조라는 원칙을 그대로 따른다.

## 목표

국내서 커버리지가 부족한 Open Library, Google Books 대신 국립중앙도서관 ISBN 서지정보 OpenAPI를 1순위 제공처로 쓴다. 조회가 비어도 실패해도 수기 등록은 막히지 않는다.

## 공식 문서 근거

출처는 국립중앙도서관 Open API 안내(`https://www.nl.go.kr/NL/contents/N31101030500.do`)와 거기서 내려받는 가이드 `OPENAPI_GUIDE_v2.6.docx`의 3절이다.

- 요청 URL: `https://www.nl.go.kr/seoji/SearchApi.do`. 필수 변수는 `cert_key`, `result_style`(json, xml), `page_no`(1부터), `page_size`다. `isbn` 은 우절단 검색(접두 일치)이다.
- 출력 항목(문자열): `TITLE`, `VOL`, `AUTHOR`, `EA_ISBN`, `PUBLISHER`, `PUBLISH_PREDATE`(yyyymmdd), `TITLE_URL`(표지), `TOTAL_COUNT`, `PAGE_NO` 등.
- 오류 코드: `000` 시스템 오류, `010` 인증키 누락, `011` 유효하지 않은 인증키, `012` 필수 파라미터 누락, `013` 쪽당 출력건수 제한. 쿼터 초과 코드는 문서에 없다.
- 직접 확인한 사실(키 없이 호출): 오류는 HTTP 200 으로 오며 본문이 `{"RESULT":"ERROR","ERR_CODE":"011","ERR_MESSAGE":"…"}` 이다. 따라서 HTTP 상태만으로 성공을 판단하지 않는다.
- 문서에 없는 부분: 성공 응답의 최상위 모양(문서 표는 항목만 나열한다)과 결과가 없을 때의 본문이다. 커뮤니티에서 알려진 `docs` 배열과 `TOTAL_COUNT` 를 받되, 둘 중 어느 쪽으로도 해석되지 않으면 "없음"이 아니라 "제공처 장애(응답 해석 실패)"로 다룬다. 실제 키로 첫 호출을 확인하는 일은 운영자 몫이다.

## 입력 / 출력

`BookMetadataProvider.lookup(isbn13)` 은 결과 유니언을 돌려준다.

| status         | 의미                                                          |
| -------------- | ------------------------------------------------------------- |
| `found`        | 제목과 저자 등을 찾았다                                       |
| `not_found`    | 제공처가 정상 응답했으나 해당 ISBN 이 없다                    |
| `unconfigured` | 인증키가 설정되지 않았다. 장애가 아니다                       |
| `failed`       | 네트워크, 시간 초과, HTTP 오류, 인증, 쿼터, 응답 해석 실패 등 |

`failed` 는 `reason`(`network`, `timeout`, `http`, `auth`, `quota`, `parse`, `provider`)만 싣는다. 제공처가 준 문장이나 URL 은 싣지 않는다.

## 동작 / 상태 전이

제공처 순서는 국립중앙도서관, Open Library, Google Books 다. 앞이 `found` 가 아니면 다음으로 넘어간다. 최종 결과는 다음 우선순위로 합친다: `found` > `failed`(하나라도) > `unconfigured`(국립중앙도서관 미설정) > `not_found`.

> GH-249 가 이 규칙을 좁혔다. 국립중앙도서관이 정상적으로 없다고 답하고 폴백 일부만 조회하지 못한 경우는 `failed` 가 아니라 `not_found_partial` 이다. 주 제공처 장애는 그대로 `failed` 다. 자세한 규칙은 [GH-249](./GH-249-isbn-fallback-partial.md).

폴백을 유지하는 이유: 국립중앙도서관 서지는 국내 출판물 중심이라 외서와 미납본 자료를 놓칠 수 있고, 폴백은 키와 비용이 없으며 실패해도 `failed` 로 구분되어 손해가 없다. 국립중앙도서관이 `not_found` 일 때만 폴백이 의미를 가진다.

## 성공 / 실패 조건

- 인증키가 없으면 국립중앙도서관을 호출하지 않고 `unconfigured` 다.
- `isbn` 검색이 접두 일치이므로 `EA_ISBN` 이 요청 ISBN13 과 같은 문서만 채택한다. 없으면 `not_found` 다.
- 인증키는 서버 환경 변수 `NLK_SEOJI_CERT_KEY` 에서만 읽는다. 요청 URL 에 들어가므로 오류, 로그, 결과 어디에도 싣지 않고, 남을 수 있는 문자열은 마스킹한다.

## 엣지 케이스

HTTP 5xx, 4xx, 429(`quota`), 응답이 JSON 이 아님, `TOTAL_COUNT` 도 `docs` 도 없음, 표지 주소가 http 로 옴(https 로 맞춘다).

## 결정

서지 제공처를 바꾸는 것은 NOR-189 가 이미 정한 `BookMetadataProvider` 뒤의 교체이므로 새 ADR 은 만들지 않는다. 조회 계약을 `null` 에서 결과 유니언으로 바꾸는 것은 내부 계약 변경이며 저장 형식은 바뀌지 않는다.

## 수용 기준

- **AC-1** 국립중앙도서관 어댑터는 문서화된 요청 변수로 호출하고, `EA_ISBN` 이 일치하는 문서에서 제목, 저자, 발행처, 발행연도, 표지 URL 을 옮긴다.
- **AC-2** 정상 응답이지만 해당 ISBN 이 없으면(`TOTAL_COUNT` 0, 빈 `docs`, 접두만 일치) `not_found` 다.
- **AC-3** 네트워크 실패, 시간 초과, HTTP 오류, 인증키 오류(`010`, `011`), 쿼터(429), 그 밖의 오류 코드, 깨진 응답은 각각 `failed` 이며 `not_found` 가 아니다.
- **AC-4** 인증키가 없으면 `unconfigured` 이고 국립중앙도서관을 호출하지 않는다.
- **AC-5** 인증키는 결과, 오류, 로그에 나타나지 않고, 요청 URL 이 담긴 문자열은 키를 마스킹한다.
- **AC-6** 제공처는 국립중앙도서관, Open Library, Google Books 순이고 폴백으로 넘어가도 위 합침 규칙으로 장애와 없음이 구분된다.
- **AC-7** `GET /api/books/lookup` 은 `status` 와 `reason` 을 돌려주고 기존 `found`, `metadata` 필드를 유지한다.
- **AC-8** 화면은 찾음, 없음, 미설정, 장애에 서로 다른 문구를 보이며, 네 경우 모두 제목과 저자를 직접 입력해 등록할 수 있다.
- **AC-9** 서버 설정은 `NLK_SEOJI_CERT_KEY` 를 선택 항목으로 읽고, compose 와 `.env.example` 에는 변수 이름만 있고 값이 없다. 클라이언트 번들에는 키가 들어가지 않는다.
- **AC-10** e2e 픽스처 서버가 네 상태를 재현하고 수기 등록이 막히지 않음을 확인한다.

## 검증 방법 (= TDD 테스트 목록)

어댑터 단위 시험(모의 fetch: 정상, 없음, 키 오류, 시간 초과, 5xx, 깨진 응답), 라우트 시험, 문구 함수 시험, 설정 시험, 배포 파일 시험, e2e. 실제 키로 호출하는 시험은 없다. `pnpm verify`, `pnpm e2e`.

## 구현 계획

`core/books/nlk.ts`(응답 해석), `adapters/bookMetadata.ts`(제공처 체인과 상태 합침), `routes/books.ts`, `web/bookLookupNotice.ts` 와 `BookDialog`, `config.ts`, `docker-compose.yml`, `.env.example`, 배포 문서.

## 완료 조건

수용 기준과 저장소 검증을 통과하고, 독립 검수(코드, 보안)의 지적을 처리한 뒤 PR 을 연다.

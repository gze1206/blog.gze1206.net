---
issue: GH-249
title: ISBN 폴백 조회 실패를 주 제공처 없음과 구분해 폴백 한정 실패로 낮춘다
status: in-progress
decisions: []
---

# GH-249 — ISBN 폴백 조회 실패를 폴백 한정 실패로 낮춘다

> 이슈: https://github.com/gze1206/blog.gze1206.net/issues/249
> 상위 명세: [GH-243](./GH-243-nlk-isbn-lookup.md). 합침 규칙(AC-3, AC-6)의 "장애 > 미설정 > 없음"을 이 명세가 좁혀 고친다.

## 목표

국립중앙도서관이 정상적으로 없다고 답했는데 키 없는 폴백(Open Library, Google Books) 일부가 429 등으로 조회되지 않았을 때, 전체 조회가 실패한 것처럼 보이지 않게 한다. 다만 조회하지 못한 제공처가 있으므로 "없다"고 단정하지도 않는다. 수기 등록은 어느 경우에도 막지 않는다.

## 배경

GH-243 운영 반영에서 키는 정상이었지만 Google Books 가 운영 호스트 주소에서 429 를 돌려줘, 국립중앙도서관이 0건이라고 답한 ISBN 도 `failed`(`quota`) 로 보였다. 주 제공처는 답했는데 "한도에 걸렸다"는 문구가 나와 상황을 잘못 알린다. 반대로 `not_found` 로 낮추면 조회하지 못한 제공처가 있는데 없다고 단정하는 오류가 된다.

## 입력 / 출력

결과 유니언에 상태를 하나 더한다.

| status              | 의미                                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------------------ |
| `found`             | 찾았다 (변경 없음)                                                                                           |
| `not_found`         | 모든 제공처가 정상 응답했고 어디에도 없다. 이 값만 "없다"고 말할 수 있다                                     |
| `unconfigured`      | 국립중앙도서관 인증키가 없다 (변경 없음)                                                                     |
| `failed`            | 주 제공처 장애, 또는 주 제공처 없이 폴백만 물었는데 폴백이 실패했다 (변경 없음)                              |
| `not_found_partial` | **신규.** 주 제공처가 정상적으로 없다고 답했으나 폴백 일부를 조회하지 못했다. `reason` 과 `source` 를 싣는다 |

`reason` 은 기존 닫힌 목록(`network`, `timeout`, `http`, `auth`, `quota`, `parse`, `provider`)을 쓴다. `GET /api/books/lookup` 응답은 `status`, `reason` 을 돌려주고 `found` 는 `false`, `metadata` 는 `null` 이다.

## 동작 / 상태 전이

제공처 체인은 첫 번째가 주 제공처(국립중앙도서관), 나머지가 폴백이다. 찾으면 거기서 멈춘다. 못 찾았을 때의 합침 우선순위는 다음과 같다.

1. 주 제공처가 `failed` 면 `failed` (주 제공처를 못 물어봤으므로 없다고 할 수 없다).
2. 주 제공처가 `unconfigured` 면, 폴백이 하나라도 `failed` 이면 `failed`, 아니면 `unconfigured`. 주 제공처 미설정은 설정 상태라는 점이 계속 보여야 한다.
3. 주 제공처가 `not_found` 이고 폴백이 하나라도 `failed` 면 `not_found_partial`.
4. 그 밖에는 `not_found`.

폴백 묶음(Open Library, Google Books)은 둘 중 하나라도 `failed` 이고 찾은 곳이 없으면 `failed` 를 내보낸다. 이 묶음 결과를 체인이 위 규칙으로 해석한다.

화면은 `not_found_partial` 에 경고 어조로 "국립중앙도서관에는 이 ISBN 이 없고, 보조 제공처 일부를 조회하지 못했습니다. 잠시 뒤 다시 조회하거나 직접 적어 등록하세요." 라고 알린다. 사유 문구(`quota` 등)는 보조 제공처 이야기이므로 `failed` 문구와 다르게 쓴다.

## 성공 / 실패 조건

- 조회하지 못한 제공처가 하나라도 있으면 어떤 경로로도 `not_found` 가 되지 않는다(단정 오류 금지).
- 주 제공처의 장애를 폴백의 정상 응답이 가리지 않는다.

## 엣지 케이스

폴백 중 하나는 없음, 하나는 429 / 폴백 둘 다 429 / 주 제공처 미설정과 폴백 429 / 주 제공처 장애와 폴백 정상 없음 / 주 제공처가 없음이고 폴백이 모두 정상으로 없음.

## 결정

BookMetadataProvider 뒤의 결과 계약 확장이며 저장 형식은 바뀌지 않는다. 새 ADR 은 만들지 않는다.

## 수용 기준

- **AC-1** 주 제공처가 `not_found` 이고 폴백이 하나라도 `failed` 면 체인 결과는 `not_found_partial`(사유와 출처 포함)이며 `not_found` 도 `failed` 도 아니다.
- **AC-2** 주 제공처가 `failed` 면 폴백 결과와 무관하게 `failed` 이고, 주 제공처가 `unconfigured` 면 폴백 장애가 있을 때 `failed`, 없을 때 `unconfigured` 다.
- **AC-3** 모든 제공처가 정상 응답했고 어디에도 없을 때만 `not_found` 다. 조회하지 못한 제공처가 있는 어떤 조합도 `not_found` 가 되지 않는다.
- **AC-4** 폴백이 찾으면 `found` 이고, 폴백 묶음의 한쪽만 실패해도 다른 쪽이 찾으면 `found` 다.
- **AC-5** `GET /api/books/lookup` 은 `not_found_partial` 일 때 `status`, `reason` 을 돌려주고 `found` 는 `false`, `metadata` 는 `null` 이며 제공처 문장이나 URL 은 싣지 않는다.
- **AC-6** 화면은 `not_found_partial` 에 없음, 장애와 다른 문구와 경고 어조를 보이고 직접 입력으로 등록하도록 안내하며, 직접 입력 등록이 막히지 않는다.
- **AC-7** e2e 픽스처가 `not_found_partial` 을 재현하고 수기 등록이 막히지 않음을 확인한다.

## 검증 방법 (= TDD 테스트 목록)

체인 합침 단위 시험(위 엣지 케이스 전부, 어떤 조합에서도 조회 실패와 `not_found` 가 섞이지 않음), 운영 조합 시험(모의 fetch: 국립중앙도서관 0건 + Open Library 비어 있음 + Google Books 429), 라우트 시험, 문구 함수 시험, e2e. `pnpm verify`, `pnpm e2e`.

## 구현 계획

`core/books/metadata.ts`(유니언과 사유), `adapters/bookMetadata.ts`(체인이 주 제공처와 폴백을 구분해 합침), `routes/books.ts`, `web/api.ts`, `web/bookLookupNotice.ts` 와 `BookDialog`, e2e 픽스처, `GH-243` 명세의 합침 규칙 주석.

## 완료 조건

수용 기준과 저장소 검증을 통과하고 독립 검수의 지적을 처리한 뒤 PR 을 연다. 병합 뒤 운영 이미지 교체와 호스트 compose 확인은 별도로 한다.

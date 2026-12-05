---
issue: NOR-258
title: Google Calendar 동기화 순수 모델
status: draft
---

# NOR-258 — Google Calendar 동기화 순수 모델

운영 연결 없이 단발 일정 변환과 동기화 결정을 검증한다. 이 단계는 순수 모델이며 파일, 네트워크, 예약 실행, OAuth, UI에 연결하지 않는다. 실제 연결은 별도 내구성 설계와 운영 준비가 필요하다. 기존 일정은 자동 포함하지 않는다.

## 수용 기준

- **AC-1** 종일 일정의 포함 종료일과 원격 배타 종료일을 달력 기준으로 변환한다.
- **AC-2** 시각 일정은 명시적인 작업공간 시간대에서 정확히 하나의 instant로 해석할 수 있는 경우만 변환하고 DST gap/fold와 손실은 거부한다.
- **AC-3** 마지막 공통 기준에 비추어 한쪽 변경 및 삭제를 반대편에 계획하고 양쪽의 다른 변경은 충돌로 보류한다.
- **AC-4** 안정적인 원격 ID를 가진 생성은 불확실한 응답 뒤 재시도해도 중복되지 않는다.
- **AC-5** 일시적인 원격 실패는 제한된 횟수로 재시도하고 영구 오류는 즉시 전달한다.
- **AC-6** 만료된 커서는 기존 상태를 지우지 않고 전체 수집을 요구하며 최종 페이지 전에 새로운 커서를 확정하지 않는다.

## 구현 계획 및 검증

순수 변환과 3-way 계획을 테스트하고, in-memory 원격 구현을 이용해 재시도와 커서 만료·재수집을 검증한다. 실제 저장소에 연결하기 전에는 파일과 동기화 메타데이터 간의 충돌 안전한 내구성, tombstone, crash recovery, etag 조건부 쓰기, 수동 파일 편집 탐지, 다중 프로세스 잠금, OAuth 및 운영 보안을 별도로 구현·검증해야 한다. 이 단계에서 커밋은 요청받지 않았다.

## 후속 수용 기준: 격리된 저널

- **AC-7** 제목·장소·메모·시작과 종료 및 종일 여부의 변경을 각각 감지하며 완료는 로컬 전용이다.
- **AC-8** 단일 내구 저널에서 삭제 tombstone과 pending 작업을 기록하고 원격 성공 후 응답 유실과 재시작에도 동일 원격 ID로 복구한다.
- **AC-9** 원격 수정·삭제는 저장된 etag로 조건부 수행하고 충돌 시 로컬과 원격을 보존한다.
- **AC-10** 일시 장애의 재시도는 주입된 지연을 사용하고 상한을 지키며 410 재수집은 완료 전 cursor를 바꾸지 않는다.

저널은 단일 프로세스 격리 실험이며 기존 schedule 파일과 원자적으로 묶이지 않는다. 실제 자동 연동 전 프로세스 간 잠금, 소유권 및 파일 변경 탐지, 토큰 보관과 실제 provider 계약 검증이 필요하다.

이 실험의 receipt는 가짜 provider만 제공하는 기능이며 Google API의 보장이 아니다. 파일 저널은 한 레코드·단일 작성자만 다루며 기존 일정 파일과 묶여 있지 않고, 운영 수준의 고유 작업 ID·충돌 방지·삭제 확인·증분 동기화 통합·지터·공정한 재시도·시각 역변환·현실적인 모델 검증은 이후 필요하다. 파일 저널이 성공한 실험을 실제 동기화의 내구성 보장으로 간주하지 않는다.

## Google 일정 역변환 (격리)

- **AC-11** 단발 종일과 RFC3339 시각 일정의 제목·장소·메모·시작·배타 종료를 워크벤치 시간대 및 기존 입력 계약으로 무손실 변환하고, 반복·모호한 시각·범위 밖 값은 보류한다.

워크벤치의 현재 시각 모델로 표현할 수 없는 밤샘·종료 시각 없음·초 단위 값과 지원하지 않는 원격 필드는 변환 실패로 남기며 원본을 쓰지 않는다. 완료는 로컬 전용이고 반복은 제외한다.

## 별도 동기화 잠금 실험

- **AC-12** 별도 동기화 잠금은 같은 단일 호스트의 독립 프로세스를 배제하고 보유 프로세스가 강제 종료되면 대기 시간이나 PID 파일 삭제 없이 다른 프로세스가 다시 획득한다.

기존 `.workbench.lock`은 일지·일정·일반 문서 저장소가 공유하며 일부만 교체하면 구버전과 동시 쓰기를 배제하지 못한다. 시간 기반 만료와 PID 검사 후 unlink는 살아 있는 잠금을 제거하거나 PID 재사용·경합을 오인할 수 있어 채택하지 않는다. OS advisory lock은 적합하지만 Node 기본 fs는 flock을 제공하지 않고 macOS에 기본 flock CLI가 없으며 Linux arm64 런타임에도 native binding 추가·검증이 필요하다. 여기서는 macOS와 Node 26 Linux arm64에 내장된 SQLite의 단일 호스트 로컬 파일 트랜잭션 잠금을 **별도 동기화 전용 실험**으로 사용한다. [Node SQLite](https://nodejs.org/docs/latest-v26.x/api/sqlite.html), [SQLite 파일 잠금](https://www.sqlite.org/lockingv3.html).

잠금 DB에는 일정·토큰·저널을 넣지 않으며 파일을 잠금 해제 시 unlink하지 않는다. 실행 중인 동기화 프로세스만 서로 배제할 뿐 `.workbench.lock` 및 ScheduleStore와 상호 배제되지 않고, 파일 간 원자성이나 기존 잠금의 강제 종료 복구를 해결하지 않는다. 실제 활성화 전 안전한 저장 위치·권한과 백업/복원, 파일 시스템의 로컬 잠금 지원, 단일 호스트 전제, 운영 이미지 Linux arm64 시험 및 SQLite 빌드·Node 지원 상태, 동일 프로세스 사용 방식, 기존 잠금과의 조정이 필수다. 네트워크 filesystem·공유 호스트에서는 보장하지 않으며 원격 I/O 중 DB 트랜잭션을 잡지 않는다.

## Google Calendar HTTP 어댑터 (비활성)

- **AC-13** 주입한 fetch와 토큰만 사용하며 고정 Google API 출처와 단일 명시적 전용 calendar ID로 제한한다.
- **AC-14** 증분 및 전체 목록의 페이지 토큰을 유지하고 목록의 410만 cursor 만료로 구분하며 취소·반복은 단발 삭제로 오인하지 않는다.
- **AC-15** 단발 생성은 안정적인 ID와 소유 marker를 사용하고 불확실한 결과는 확인 전 성공으로 간주하지 않는다.
- **AC-16** 수정과 삭제는 유효한 etag의 If-Match를 요구하며 412 및 삭제의 404/410은 명시적 결과로 남긴다.
- **AC-17** 종일·시각 및 종료일 변환은 기존 검증을 통과하는 단발만 허용하고 정보가 손실되는 원격 항목은 보류한다.
- **AC-18** 네트워크 오류·레이트 제한을 분류하고 토큰·일정·응답 본문을 오류나 로그에 노출하지 않는다.

Google은 [calendar.app.created 범위](https://developers.google.com/workspace/calendar/api/auth)를 제공하며 [list](https://developers.google.com/workspace/calendar/api/v3/reference/events/list), [get](https://developers.google.com/workspace/calendar/api/v3/reference/events/get), [insert](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert), [patch](https://developers.google.com/workspace/calendar/api/v3/reference/events/patch), [delete](https://developers.google.com/workspace/calendar/api/v3/reference/events/delete)에 이 범위가 명시돼 있다. [조건부 쓰기](https://developers.google.com/workspace/calendar/api/guides/version-resources)에는 etag가 필요하며 [syncToken 410](https://developers.google.com/workspace/calendar/api/guides/sync)은 전체 재수집이 필요하다. 실제 OAuth·계정·자동 실행·일정 저장소에 연결하지 않는다.

어댑터는 생성 시 확정된 ID 한 개만 사용하지만 그 ID가 실제로 앱이 만든 전용 캘린더인지 증명하지는 않는다. 연결 계층이 이 소유권과 최소 scope를 검증해야 하며, 다른 캘린더의 ID를 전달하거나 더 넓은 토큰으로 우회해서는 안 된다. 취소 항목은 반복 여부 미상으로 반환하므로 호출자는 이미 연결된 단발 매핑을 확인해야 한다. 성공 여부가 불확실한 insert는 자동 재시도하지 않고 동일 ID·소유 marker·지원 필드를 `confirmInsert`로 재확인한다. `404`와 삭제 `410`도 자동 성공으로 간주하지 않는다. 지원되지 않는 원격 속성은 보류하고, 429 및 쿼터 403의 숫자형 Retry-After만 노출하며 재시도는 호출자의 책임이다.

## 승인된 단일 일정 정본: 격리 구현 단계

- **AC-19** 기존 Markdown 일정을 보존하며 ID·필드·반복·완료를 검증해 단일 state로 멱등 이전한다.
- **AC-20** 한 트랜잭션에서 일정 원문·revision·pending·tombstone을 함께 확정하고 실패하면 이전 상태를 보존한다.
- **AC-21** state에서 일정을 조회하고 Markdown 원문을 내보내며 state 백업으로 복원할 수 있다.
- **AC-22** 별도 프로세스 간 경합을 배제하고 중단 후 마지막으로 확정한 state만 읽는다.

이번 단계는 합성 파일에서 독립 저장소를 검증한다. 구버전 및 외부 파일 writer 차단, 기존 ScheduleStore·일일 로그 연결, 복수 파일 rollback 및 운영 백업·복원 검증이 끝나기 전에는 실제 저장 경로를 전환하지 않는다. 이 단계의 상태 변경에는 Google 호출이 없고 기존 일정을 자동 반출하지 않는다.

테스트 구성에서 기존 일정 API와 격리 저장소를 연결한다. 원격 변경은 수집 당시 revision을 조건으로 같은 저장소 트랜잭션에서 적용하며, 그 사이 API 편집이나 삭제가 있으면 적용을 거부하고 현재 일정을 보존한다. 이는 충돌 감지 경계의 실험이며 실제 동기화 엔진 연결과 기존 writer 차단을 구현한 것은 아니다.

AC-22 후속: 조건부 적용이 실패하면 호출자가 제공한 불투명 충돌 ID와 원격 원문 또는 삭제를 현재 로컬 revision과 함께 단일 state에 보관한다. 같은 ID의 동일 입력은 재시도해도 한 건이며 다른 입력은 거부하고, 다른 충돌은 덮어쓰지 않는다. 재시작 후 읽은 충돌 하나를 로컬 또는 원격 선택으로 해소할 때 기록 이후 로컬 revision이 바뀌었으면 거부하고, 같은 해소 요청의 재시도는 성공하되 다른 선택은 거부한다. 이 기능은 격리 실험이며 실제 provider 호출 및 기존 writer와의 조정은 범위 밖이다.

조건부 적용이 성공한 요청도 재시도 식별자를 보관한다. 이 실험은 원격 etag·동기화 기준·pending 갱신을 해소와 연결하지 않으므로, 이를 원자적으로 조정하는 동기화 엔진과 충돌 목록·보존 정책이 구현되기 전에는 운영 경로에서 사용하지 않는다.

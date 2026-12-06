# NOR-258 Google Calendar 양방향 연동 검토 초안

기준: 2026-12-01 fetch한 `origin/main` 9fce6f094158d6486b3875472b4c9727bb83b629. 승인된 명세나 구현이 아닌 제안이다. 실제 계정·일정·비밀·운영 설정은 조회하지 않았다.

## 현재 경계와 주요 발견

- `apps/workbench/src/core/schedule/event.ts`: `schedule/<ULID>.md` frontmatter + 메모가 원본. 날짜는 앱 시간대 벽시계, endDate는 포함, time/endTime은 선택, 완료·반복·예외는 별도 필드다. 현재 검증은 여러 날에도 endTime > time을 강제하므로 자정 넘는 일정의 일반적인 표현을 받지 않는다. strict schema라 모르는 frontmatter는 거부되며 serialize는 재작성한다. ADR 0018 D6의 미지 필드 보존과 별도 검토가 필요하다.
- `scheduleStore.ts`: 프로세스 큐와 `.workbench.lock`을 공유해 쓰기를 직렬화하고 각 파일을 atomic write한다. `runExclusive`는 rollback/다중 파일 원자성을 보장하지 않고 list/read는 잠금 밖이다. lock은 강제 종료 시 잔존할 수 있다. 네트워크 호출을 이 잠금 안에서 기다리지 않는다.
- `routes/schedule.ts`: CRUD, 완료, 반복의 this/following/all, 날짜 범위 목록. 완료는 편집 시 서버가 보존한다. 일지의 이벤트 불렛 이동은 일정 쓰기 후 일지 삭제를 별도 잠금으로 수행해 중간 실패 시 중복 가능하다. 동기화는 그 실제 생성 결과를 포착해야 하며 중첩 잠금을 피한다.
- `SchedulePage.tsx`, `EventDialog.tsx`, `scheduleForm.ts`: 월/일 목록, 완료, 단발·종일·여러 날 및 반복 편집. 일일 로그도 같은 일정 API의 occurrence를 사용한다. UI 저장 성공은 로컬 성공으로 유지한다.
- `docker-compose.yml`/Dockerfile: 읽기 전용 이미지, 비특권 UID, workspace만 쓰기 가능한 영속 mount, tmpfs, host network, digest 고정. 이미지 workflow는 arm64 및 main/tag 게시. 개인 workspace와 공개 저장소/발행 outbox는 분리(ADR 0016/0018). 비밀은 이미지 빌드 인자·환경 덤프·Git·백업·발행 outbox에 넣지 않는다.

## 범위와 선택지

단일 사용자의 앱이 새로 생성한 전용 secondary 캘린더 하나에서 단발의 생성·수정·삭제를 양방향 동기화한다. 반복 원본·예외·인스턴스와 참석자, 첨부, 알림, 회의 링크 등은 지원하지 않는다. 기본 선택은 **명시적 opt-in + 파일 원본 + 내구성 있는 동기화 저널**이다. 대안인 Google을 원본으로 삼기는 오프라인 편집을 깨고, 모든 파일 자동 업로드/기존 캘린더 선택은 프라이버시와 최소 권한 요구에 어긋난다. 이 선택은 제안이며 확정 결정이 아니다.

연결 직후 기존 로컬 일정은 전부 로컬 전용으로 남긴다. 사용자가 단발 일정을 개별 선택해 포함하거나 연결 이후 새 일정을 만들 때 명시적으로 동기화 여부를 선택한다(기본 로컬 전용). 일일 로그에서 이동한 일정도 기본 로컬 전용이다. 전용 캘린더에서 사용자가 직접 만든 지원 가능한 단발은 가져온다. 가져오기 전용 범위가 이 캘린더임을 연결 UI에 명시한다. 기존 타 캘린더 검색·복사·게시 없음. 완료 상태는 워크벤치 전용이며 remote로 전송하지 않는다. 메모는 전송되는 민감 정보임을 포함 선택 시 보여준다.

## 데이터와 동기화 계약

- title ↔ summary, location ↔ location, notes ↔ description을 소유 필드로 제한한다. Google에만 있는 필드는 읽어 보존하고 필요 필드만 조건부 patch한다. 지원하지 않는 속성이나 변환 불가능한 값은 무시·덮어쓰기 대신 해당 일정 동기화를 중지하고 사유를 표시한다. HTML description, 빈 제목, 길이 제한, 초/밀리초, time zone 차이 등은 손실 없는 경우에만 변환한다.
- 로컬 파일과 별도 비밀 없는 내구 상태(개인 workspace의 Git 제외 디렉터리 또는 별도 영속 mount)에 calendar ID, local ULID↔remote ID, 마지막 공통 소유 필드 스냅샷/hash, remote etag, 로컬 revision/hash, tombstone, 작업 단계, cursor를 둔다. 수동 파일 편집·삭제도 스캔 비교로 감지하며 unreadable 파일은 삭제로 취급하지 않는다. 로컬 데이터 자체를 캐시로 간주하지 않는다. Git ignore를 검증하고 백업/복구 범위와 접근 권한을 명시한다.
- 다중 파일 원자성이 없으므로 write-ahead intent를 fsync + atomic rename으로 먼저 기록하고, 작업마다 재실행 가능한 상태 전이를 사용한다. 로컬 변경과 의도 기록 사이 crash를 스캔으로 복구한다. 삭제 전 매핑·기준 스냅샷을 남겨 tombstone을 만든다. 파일 외부 수정과 API 수정을 잠금 아래 재검증하며, 두 파일의 동시 원자 커밋을 가정하지 않는다. 동일 workspace의 여러 프로세스/인스턴스에는 별도 sync 단일 실행 잠금과 stale lock 복구 정책이 필요하다.
- outbound 생성은 로컬 ID에서 안정적인 base32hex 소문자 ID를 유도해 요청 전 영속한다. 불확실한 응답 뒤 같은 ID로 조회하고 전용 소유 marker와 데이터 일치를 확인한다. 충돌/불일치는 격리해 사용자에게 표시하며 새 ID로 맹목 재생성하지 않는다. Google도 분산 처리상 충돌 탐지가 항상 보장되는 것은 아니므로 marker 확인은 필수다. [insert](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert), [생성 안내](https://developers.google.com/workspace/calendar/api/guides/create-events).
- 각 cycle: 짧은 잠금으로 revision·작업 snapshot을 잡고 해제 → Google 호출 → 잠금 재획득 후 revision과 연결 generation을 확인해 적용. 중간 편집 시 결과를 버리지 말고 수신 결과와 새 로컬 상태를 다시 비교한다. API 저장/삭제는 네트워크 상태와 무관하게 로컬 완료로 반환한다.
- 마지막 공통 기준 대비 local/remote를 비교한다. 한쪽만 변경이면 반대쪽 반영. 양쪽이 동일하게 바뀌면 기준 갱신. 양쪽이 다르게 바뀌거나 수정 대 삭제면 양쪽 값과 삭제 의도를 보존한 충돌 상태로 중지한다. 사용자가 로컬 유지/Google 유지/수동 병합을 선택하면 최신 revision과 etag를 재검증한다. delete/delete는 완료. LWW 및 자동 부활 금지. 원격 업데이트/삭제에 이전 etag의 `If-Match`를 사용하고 412는 재조회 후 충돌 판단한다([버전 관리](https://developers.google.com/workspace/calendar/api/guides/version-resources)). 원격 404/410은 성공으로 단정하지 말고 삭제/권한/캘린더 접근 불가를 구분한다.
- 전체 최초 목록과 증분 목록은 동일한 허용 query를 쓰고 모든 page를 처리한다. 중간 페이지/적용 실패 시 cursor를 전진시키지 않으며, 최종 `nextSyncToken`은 모든 변화와 tombstone이 내구적으로 적용된 후 기록한다. Google 410이면 기존 로컬/미전송 편집을 지우지 않고 전체 목록을 별도 세대로 수집해 완료 후 대조한다. 목록 누락이 곧 삭제임을 결정하기 전에 캘린더 접근 및 전체 수집 성공을 확인한다. 반복 항목도 추적은 하되 가져오기/쓰기 금지. [증분 동기화](https://developers.google.com/workspace/calendar/api/guides/sync).
- 연결 해제는 작업 중단 및 generation 증가 후 로컬 데이터 유지, 비밀 제거 및 가능한 경우 토큰 폐기. 원격 일정/캘린더 자동 삭제 금지. 폐기 실패를 알리고 로컬 비밀은 삭제한다. 재연결 시 계정·캘린더 소유 동일성 검증 전 기존 매핑 재사용 금지. 새 계정은 별도 연결로 취급하고 오래된 pending 작업을 내보내지 않는다. 외부에서 캘린더 삭제·권한 상실 시 자동 재생성하지 않고 사용자 선택을 요구한다.

## 날짜와 표현 불가능한 일정

종일: 로컬 `date=12-01,endDate=12-03`은 Google start.date 12-01, end.date 12-04(배타). 역변환은 end에서 달력 기준 하루를 뺀다. 시각 일정은 start/end를 IANA 시간대가 있는 구체적 instant로 보존하고 end는 배타다. 현재 모델에는 시간대/offset이 없어 외부 시간대·DST fold에서 동일 벽시각을 구별할 수 없다. 첫 버전은 연결 시 고정한 APP_TIME_ZONE을 쓰고 DST gap/ambiguous wall time 및 시간대 변경 시 자동 변환하지 않고 사용자 확인이 필요한 상태로 둔다. 초 단위·다른 시간대·자정 종료·여러 날 밤샘 등 기존 모델이 정확히 보존 못 하는 remote는 격리한다. 로컬 시각 일정에 endTime이 없으면 임의 길이를 만들지 않고 동기화 보류 후 종료 시각 입력을 요청한다. 여러 날 시각 일정의 날짜와 시각 비교 규칙은 별도 모델 개선 및 회귀 테스트 후 지원한다. [시간대](https://developers.google.com/workspace/calendar/api/concepts/events-calendars), [event end](https://developers.google.com/workspace/calendar/api/v3/reference/events).

로컬 반복은 포함 불가. remote의 recurrence, recurringEventId, originalStartTime이 있는 항목 및 취소된 반복 예외는 가져오지 않는다. 동기화 중 단발이 반복으로 바뀌면 remote 변경을 덮거나 로컬을 삭제하지 않고 충돌/지원 불가로 둔다. 기존 연결된 로컬 일정을 반복으로 바꾸는 경우도 같은 정책이다.

## OAuth 및 운영 선결 조건

`calendar.app.created`는 앱이 보조 캘린더를 만들고 그 이벤트를 읽고 쓰는 최소 범위다. 타 캘린더의 광범위 권한을 추가하지 않는다([scope](https://developers.google.com/workspace/calendar/api/auth)). 해당 scope로 필요한 각 calendars/events 메서드와 생성된 캘린더 재연결 권한을 실제 격리 테스트 계정에서 출시 전에 검증한다. 생성 성공 후 응답 유실 시 캘린더 중복 생성 가능성이 있어 자동 재시도하지 않고 사용자에게 확인/복구 절차를 제공한다.

서버 OAuth authorization code + offline access, 일회성 state와 세션 결합, 짧은 만료, PKCE, 고정 allowlist redirect URI, 코드/토큰 로그 제거를 적용한다. Google 웹 서버 redirect는 등록 URI와 완전 일치해야 하며 HTTPS와 공개 suffix 도메인이 원칙, localhost는 예외다. Tailnet 주소가 이 규칙을 만족하고 실제 브라우저에서 callback에 접근 가능한지는 **미검증**이며 raw 비-loopback IP는 허용되지 않는다. 공개 중계 endpoint를 만들거나 Tailnet 접근 경계를 열기 전에 별도 보안 설계·사용자 결정이 필요하다([웹 서버 OAuth](https://developers.google.com/identity/protocols/oauth2/web-server)).

External + Testing의 refresh token은 이 scope를 포함하면 7일 만료된다. `invalid_grant`는 재인증 필요로 표시하고 오프라인 편집/대기 작업을 유지한다([OAuth 토큰 만료](https://developers.google.com/identity/protocols/oauth2)). OAuth 동의 화면의 배포 상태, scope 심사/검증 필요성, test user, 실제 승인 가능한 도메인은 운영자가 사전에 확인해야 한다. 테스트에서 실제 서비스 데이터 사용 금지.

refresh token과 client secret은 코드·이미지·workspace Git 밖의 제한된 권한을 가진 별도 영속 secret mount 또는 호스트 secret manager에 둔다. 컨테이너 read-only, UID, backup/복원 및 키 회전과 유출 시 폐기 계획을 검증한다. 상태에는 access/refresh token을 저장하지 않는다. 비밀이 없거나 Google 장애여도 서버와 로컬 일정은 정상 사용한다. 429/5xx/네트워크에는 상한 있는 exponential backoff+jitter 및 Retry-After, 401은 한 번 refresh 후 재인증, 권한/설정/지원 불가는 사용자 조치 상태로 구분한다. UI에 대기·마지막 성공·충돌·재인증·재시도와 연결 해제를 보여주고 민감 내용 없는 로그/지표를 둔다.

## 수용 기준 및 실제 테스트 설계

아래는 정식 spec 전 검토용 기준이다. 실제 spec 채택 시 `docs/spec/workbench/NOR-258-*.md`에 프로젝트 형식의 AC와 `NOR-258 AC-n` 테스트 연결을 작성한다.

1. 가짜 adapter + 임시 workspace: 연결 전/후 기존 일정과 일지 이동 일정이 네트워크로 전송되지 않고 명시 포함만 전송된다. 전용 캘린더에 직접 만든 단발만 생성·수정·삭제가 로컬에 반영되며 완료 필드는 보존된다.
2. 날짜 table/property 테스트: 종일 1일·여러 날·월말/윤년; 시각의 명시 end·여러 날; DST gap/fold, 자정 종료, 다른 zone, 초, end 없는 로컬, 역변환 왕복과 거부/보류. 손실 발생 시 양쪽 변경 없음.
3. 두 방향 create/update/delete 조합, 동시 수정·수정/삭제·삭제/삭제, 412 뒤 재조회, 충돌 해결 중 추가 수정, 외부 파일 직접 편집·삭제·파싱 실패, 완료 토글과 동시 원격 수정. 각 경우 공통 기준과 양쪽 값 보존을 검사한다.
4. fault injection: remote insert 성공 후 timeout/프로세스 종료, 동일 ID 재조회, 충돌 marker 불일치, 로컬 intent/write/응답/etag/cursor 각 단계 crash 및 restart. 중복 없이 재개하고 변경 유실이 없어야 한다. 캘린더 생성 결과 불명은 자동 재생성하지 않는다.
5. 여러 페이지 증분·최종 토큰만 저장, 페이지 중 장애/replay, 410 이후 전체 재수집 중 로컬 pending 삭제·수정, 전체 목록 실패/접근 상실과 진짜 삭제 구분, 반복 master/instance/tombstone 제외 및 단발→반복 전환. 제한된 syncToken query를 사용한다.
6. 가짜 OAuth: state 재사용·불일치·만료, redirect allowlist, 미승인 scope, refresh 부재/rotation/invalid_grant, 연결 해제 중 in-flight 요청과 재연결 generation, revoke 실패, 429/5xx 재시도와 오프라인 CRUD 성공. 비밀이 로그·API·Git·이미지에 나타나지 않는지 검사한다.
7. 통합/UI: 기존 일정 CRUD·완료·일지 화면과 모바일 회귀, 포함 여부·충돌 선택·동기화 상태의 접근 가능한 표시. 두 store 동시 접근, 오래된 잠금, 외부 편집 및 프로세스 재시작을 검사한다. 운영 전 격리 테스트 계정에서 승인된 redirect, scope, 토큰 갱신, remote etag/410, 재시작·복구와 이미지 mount 권한을 수동 검증한다.

## 안전한 구현 순서와 차단 지점

1. 정식 spec/모델 손실 정책과 충돌 UI 확정; 시각 범위 검증 및 미지 frontmatter 보존 문제를 독립적으로 해결하고 기존 회귀를 고정한다.
2. 로컬 outbox/저널, 스캔 및 tombstone, crash recovery와 단일 실행 보장을 가짜 clock/filesystem으로 TDD한다. 기존 CRUD와 일지 이동이 계속 로컬에서 작동하는지 확인한다.
3. 가짜 Google adapter로 변환·ID·조건부 쓰기·증분/410·충돌 상태 기계를 TDD하고 UI와 가짜 OAuth 연결을 통합한다. 이 단계는 실제 Google 프로젝트 없이 수행 가능하다.
4. 비밀 저장 인터페이스와 배포 문서·이미지 테스트를 준비하되 설정 미존재 시 기능 비활성으로 둔다. 네트워크 호출은 실제 연동을 켜기 전까지 가짜만 사용한다.
5. 별도 승인된 격리 계정/Cloud 프로젝트, 등록 가능한 callback, 동의 화면/검증, secret mount·백업·복구, 운영 정책이 준비된 뒤 실제 adapter 계약 테스트와 제한된 수동 검증을 진행한다. 이후 보안 검수 및 배포는 별도 작업이다.

미결 결정: 충돌 해결 UX 및 포함 선택 기본값의 승인, timezone 변경 시 정책, 외부 비지원 필드의 정확한 허용 범위, 내구 저널과 secret mount 위치/백업, 안정적인 동일 계정 식별 방식(추가 scope 필요성 포함), Tailnet에서 허용 가능한 OAuth callback, stale lock 복구. 이번 초안은 이를 확정하거나 외부 설정을 변경하지 않는다.

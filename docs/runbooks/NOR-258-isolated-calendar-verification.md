# NOR-258 격리 Google Calendar 검증 준비

상태: 격리 캘린더에서 합성 일정 두 건의 실제 발신과 수신 smoke를 각각 한 번 확인했다. 일반 서버나 운영 동기화는 활성화하지 않는다.

## 준비 조건

운영자는 개인 계정과 분리된 전용 Google 테스트 계정을 명시하고 별도 Google Cloud 프로젝트에서 Calendar API와 OAuth 동의 화면을 설정한다. 테스트 계정을 해당 앱의 테스트 사용자로 등록하고 Desktop 앱 OAuth 클라이언트를 만든다. 클라이언트 파일은 저장소 밖의 소유자 전용 디렉터리에 보관하며 토큰도 같은 수준으로 보호한다. 파일이나 토큰을 대화, 이슈, 로그 또는 저장소에 넣지 않는다. 검증자에게 필요한 비밀이 아닌 입력은 격리 계정의 식별 확인, 프로젝트 및 클라이언트 식별자, 사용할 시간대다. 캘린더 ID는 하네스가 해당 인증으로 보조 캘린더를 생성한 응답에서 확보해야 한다.

Calendar 범위는 [Google 범위 문서](https://developers.google.com/workspace/calendar/api/auth)의 `https://www.googleapis.com/auth/calendar.app.created`만 요청한다. 계정 확인에는 `openid email`, 생성에는 `openid`를 추가로 요청한다. [Desktop OAuth 문서](https://developers.google.com/identity/protocols/oauth2/native-app)에 따라 시스템 브라우저, PKCE와 무작위 state, 루프백 IP의 임시 포트를 사용하고 콜백을 검증한다. 기본 캘린더, 기존 캘린더 ID, 범위가 넓은 토큰, 계정 불일치 또는 소유권 증거 불충분 시 중단한다. 서명된 ID 토큰과 응답 범위를 확인하며, 이메일 입력이나 CalendarList owner 역할만으로 앱 생성 사실을 증명하지 않는다. 실제 Calendar 응답은 별도로 검증해야 한다.

## 실행 전 구현 과제

계정 확인과 보조 캘린더 생성은 별도의 명시적 CLI로 제공한다. 일정 CRUD용 격리 작업공간, 안전한 grant 수명 관리, 전용 캘린더의 정리와 재시작 검증은 구현이 필요하다. 자격 증명, 응답 본문, 일정 내용, 인증 URL 및 콜백 쿼리는 로그에 남기지 않는다. 생성 응답 유실 시 재생성하지 않고 중단해 수동 확인한다. 정상 서버의 설정과 운영 저장소를 사용하지 않는다.

## 실제 검증 계획

테스트 전용 캘린더와 임시 로컬 저장소에서 고유 실행 ID로 표시한 합성 일정만 사용한다. 시간 지정과 여러 날 종일 일정 각각에 대해 로컬 생성·수정·삭제를 원격에서 확인하고 원격 생성·수정·삭제를 로컬에서 확인한다. 매 단계에서 재동기화하여 중복이 없음을 확인하고, 중간에 프로세스를 재시작해 state와 cursor 복구를 확인한다. 양쪽을 독립 변경해 충돌을 보존하는지 확인하고 오래된 etag 조건부 쓰기가 거부되는지 확인한다. 페이지 및 410 복구, 불확실한 응답과 삭제 증거는 별도 사례로 기록한다. 미지원 항목이나 불확실한 결과는 실패 또는 보류로 기록한다.

종료 시 이 실행에서 생성한 소유 marker와 ID가 일치하는 합성 레코드만 삭제하고 확인한다. 캘린더 자체의 삭제는 해당 앱이 이번 실행에서 생성한 전용 캘린더임을 확인한 경우에만 수행한다. 실패 시 대상을 추측해 삭제하지 않고 비밀과 일정 내용 없이 남은 정리 작업을 보고한다. 테스트 토큰은 폐기하고 보호된 임시 파일을 정리한다.

## 합성 dry-run 실행

저장소 루트에서 `pnpm --filter @gze1206/workbench exec tsx src/tools/calendarDryRunCli.ts --dry-run`을 실행한다. 명시적 플래그가 없거나 다른 인수가 있으면 거부한다. 고정 합성 응답으로 어댑터 목록 조회만 실행하며 외부 통신, OAuth, 계정·캘린더 소유권 증명 및 양방향 동기화는 구현하지 않았다.

## macOS 격리 계정 확인

운영자가 Google Cloud에서 Desktop OAuth 클라이언트 JSON을 직접 다운로드하고 저장소 밖의 사용자 전용 위치에 보관한다. 파일 권한은 소유자만 읽고 쓸 수 있어야 한다. 내용은 대화·터미널 인수·저장소에 넣지 않는다. 계정은 개인 계정과 분리된 전용 테스트 계정을 사용한다.

Mac에서 저장소 루트의 터미널을 열고 파일 경로, 프로젝트 ID, 클라이언트 ID, 테스트 계정 이메일을 각자 로컬 변수에 입력한다. 값은 셸 기록에 남기지 않도록 입력 프롬프트를 사용한다.

```zsh
read -r "CALENDAR_TEST_FILE?Desktop JSON 절대 경로: "
read -r "CALENDAR_TEST_CLIENT?Desktop 클라이언트 ID: "
read -r "CALENDAR_TEST_PROJECT?프로젝트 ID: "
read -r "CALENDAR_TEST_EMAIL?격리 테스트 계정 이메일: "
if CALENDAR_TEST_SUBJECT_DIR=$(mktemp -d /private/tmp/calendar-identity.XXXXXXXX); then
  CALENDAR_TEST_SUBJECT_FILE="$CALENDAR_TEST_SUBJECT_DIR/subject.txt"
  if (
    umask 077
    set -C
    trap 'rm -f -- "$CALENDAR_TEST_SUBJECT_FILE"' EXIT
    pnpm --filter @gze1206/workbench exec tsx src/tools/calendarIdentityCli.ts --confirm-identity --credentials "$CALENDAR_TEST_FILE" --client-id "$CALENDAR_TEST_CLIENT" --project "$CALENDAR_TEST_PROJECT" --email "$CALENDAR_TEST_EMAIL" > "$CALENDAR_TEST_SUBJECT_FILE" || exit 1
    trap - EXIT
  ); then
    printf '%s\n' '계정 확인 파일을 비공개로 보관했습니다.'
  else
    printf '%s\n' '계정 확인 실패: subject 파일을 삭제했습니다.' >&2
  fi
else
  printf '%s\n' '비공개 디렉터리를 만들지 못했습니다.' >&2
fi
```

이 명령은 `openid email`만 요청하고 시스템 브라우저를 연다. 운영자는 지정한 전용 계정과 동의 화면의 앱·범위를 직접 확인한다. 표준 출력은 새 0600 파일에 직접 기록되며 화면이나 명령 인수에 subject를 표시하지 않는다. 성공 시 파일에는 CLI가 출력한 `Verified subject: ...` 형식의 한 줄이 그대로 남고, 실패하거나 종료 신호를 받으면 부분 파일을 삭제한다. 강제 종료 시에는 0600 파일이 남을 수 있으므로 정리한다. 이 계정 확인 모드는 Calendar를 생성하거나 조회하지 않고 토큰을 저장하지 않는다. 기존에 이 형식과 0600 권한으로 저장된 파일이 있으면 재인증 없이 그 경로를 사용할 수 있다.

후속 Calendar 검증에서는 별도의 새 인증 grant에서 앞서 확인한 `sub`와 정확히 일치해야 한다. 전용 캘린더를 이 앱에서 생성한 뒤 합성 시간 지정·종일 CRUD, 재동기화·재시작·충돌과 생성한 항목만의 정리를 검증하는 별도 CLI는 아직 구현되지 않았다.

## 합성 일정 전송 smoke

저장소 루트에서 `pnpm --filter @gze1206/workbench exec tsx src/tools/calendarSyntheticSmokeCli.ts --synthetic`을 실행한다. 임시 작업공간과 메모리 제공처만 사용해 종일·시간 지정 일정의 로컬 생성, 수정, 삭제를 합성 원격에 전송하고 결과와 정리를 확인한다. 인수를 빼거나 다른 인수를 추가하면 실행하지 않는다. 이어지는 별도 임시 작업공간에서 원격의 종일·시간 지정 일정 생성·수정·삭제 수신, 초기·증분 cursor, 저장소 재열기, 오프라인 편집과 양쪽 변경 충돌을 확인한다. 충돌 시 양쪽을 보존한 뒤 로컬 선택으로 해소해 합성 원격에 반영한다. 이 명령은 실계정 인증이나 실제 Google 연동을 검증하지 않는다.

## 합성 전용 캘린더 생성 준비 시험

저장소 루트에서 `pnpm --filter @gze1206/workbench exec tsx src/tools/calendarSyntheticProvisionCli.ts --synthetic-provision`을 실행한다. 이 명령은 새 사용자 전용 임시 디렉터리에 합성 subject와 단독 복구 기록을 만들고, 합성 서명 grant를 검증한 뒤 합성 보조 캘린더 생성만 한 번 시도한다. 출력한 evidence 경로는 합성 기록이며, 생성 결과가 불확실하면 상태 `creating`을 남긴다. 이 명령은 실제 OAuth, Google Calendar, 일정 CRUD 또는 실계정용 준비 상태를 검증하지 않는다.

## 격리 보조 캘린더 생성 명령

이 명령은 명시적 호출 시 실제 Google에 연결해 보조 캘린더를 생성한다. 실계정 실행 전 독립 검수에서 확인한다. 앞서 확인한 subject 파일과 같은 계정의 새 grant가 필요하며, 기본 실행과 `--dry-run`은 네트워크를 시작하지 않는다.

운영자는 앞의 계정 확인 절차에서 사용한 로컬 변수와 생성된 subject 파일 경로를 같은 터미널에서 사용한다. 기존 파일을 사용할 때만 subject 파일 절대 경로를 입력한다. Desktop JSON 내용이나 subject 값은 명령행에 넣지 않는다.

```sh
# 기존 파일을 사용하는 경우에만 다음 줄을 실행한다.
# read -r "CALENDAR_TEST_SUBJECT_FILE?비공개 subject 파일 절대 경로: "
pnpm --filter @gze1206/workbench exec tsx src/tools/calendarProvisionCli.ts --provision-isolated --credentials "$CALENDAR_TEST_FILE" --client-id "$CALENDAR_TEST_CLIENT" --project "$CALENDAR_TEST_PROJECT" --email "$CALENDAR_TEST_EMAIL" --subject-file "$CALENDAR_TEST_SUBJECT_FILE"
```

명령은 새 `openid` 및 `calendar.app.created` grant의 서명된 subject가 파일과 같을 때만 생성한다. `$HOME/.workbench-calendar-isolated/` 아래 프로필별 0700 디렉터리와 0600 `evidence.json`을 남긴다. `prepared`는 생성 전 중단, `creating`은 결과가 불확실함, `created`는 응답으로 받은 전용 캘린더 ID가 기록됨을 뜻한다. 동일 프로필은 기록이 존재하는 한 자동 재실행하지 않는다. 불확실한 생성은 추측해 다시 만들거나 삭제하지 말고 기록을 보존해 별도 확인한다. 이 명령은 일정 CRUD 또는 자동 정리를 수행하지 않는다.

브라우저가 열리고 루프백 수신기가 대기 중일 때 `BROWSER_READY`를 출력한다. 같은 Mac에서 동의하며 수신 시작부터 10분이 지나면 대기가 종료된다. 토큰 교환 제한은 별도 2분이다. 실패 시 인증 정보나 응답 내용을 제외한 고정 단계 코드만 출력하며, 시간 초과와 콜백 거부만으로 원인을 단정하지 않는다.

## 생성 API 계약 확인

[calendars.insert](https://developers.google.com/workspace/calendar/api/v3/reference/calendars/insert)는 `summary`를 필수로 받으며 성공 시 생성된 보조 캘린더 리소스를 반환한다. [Calendars 리소스](https://developers.google.com/workspace/calendar/api/v3/reference/calendars)의 `id`는 문자열이고 `timeZone`은 선택적인 IANA 시간대다. 현재 생성 요청은 `summary`만 보내므로 캘린더의 기본 시간대는 명시되지 않는다. 시간대가 중요한 후속 일정 smoke는 별도로 시간대를 지정하고 응답을 검증해야 한다. 현재 ID 검증은 전형적인 보조 캘린더 ID 형식을 허용하지만 공식 문서는 ID의 허용 문자 집합을 보장하지 않으므로, 다른 유효한 형식이 반환되면 기록은 불확실 상태로 보존하고 재생성하지 않는다.

## 격리 캘린더 읽기 전용 확인

보조 캘린더 생성 기록이 `created`인 경우, 같은 로컬 변수와 subject 파일 경로를 사용한다. 이 명령은 새 `openid email calendar.app.created` grant에서 서명된 이메일과 subject를 모두 확인하고 기록된 캘린더의 목록 건수만 출력한다. 캘린더 ID나 일정 내용을 입력하거나 출력하지 않으며 Calendar 쓰기와 정리는 수행하지 않는다. 아래 실계정 명령은 독립 검수 전 실행하지 않는다.

```zsh
pnpm --filter @gze1206/workbench exec tsx src/tools/calendarReadOnlyCli.ts --read-only --credentials "$CALENDAR_TEST_FILE" --client-id "$CALENDAR_TEST_CLIENT" --project "$CALENDAR_TEST_PROJECT" --email "$CALENDAR_TEST_EMAIL" --subject-file "$CALENDAR_TEST_SUBJECT_FILE"
```

기본 실행과 다른 인수는 인증 전에 거부한다. 전체 목록 페이지의 제한 시간은 인증 완료 후 120초이며 제한을 넘기면 진행 중인 요청을 취소하고 부분 건수를 출력하지 않는다. 범위 불일치, 서명 오류, 계정 불일치, 미완료 생성 기록 또는 목록 조회 실패는 실패로 처리하며 토큰을 저장하지 않는다. 실제 제공처의 응답, 이벤트 수정 및 정리는 아직 이 명령의 검증 범위가 아니다.

## 격리 실행 결과

2026-12-06 격리 캘린더와 임시 작업공간에서 시간 지정 및 종일 합성 일정 두 건의 실제 발신을 확인했다. 별도 수신 실행에서도 두 건의 생성·수정·삭제 수신을 확인했고 최종 원장은 두 건 모두 `removed`였다. 오프라인 편집과 양쪽 변경 충돌은 메모리 합성 제공처에서만 검증했으며 실제 Google에서 검증하지 않았다. 인증 대기는 최대 10분이며 토큰 교환은 별도 제한을 적용한다. 수신 진단은 단계와 허용된 사유만 출력한다.

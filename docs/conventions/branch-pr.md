# 브랜치·PR 전략

**일감(GitHub 이슈) 단위**로 브랜치와 PR을 만듭니다.

## 브랜치 모델

```
main ──●──●──●──────────────   (기본·배포 브랜치)
       ▲  ▲
       │  └ feat/gh-16-blog-list
       └ feat/gh-9-content-schema
```

- **`main`** — 기본 브랜치이자 Cloudflare Pages 프로덕션 브랜치. 2026-11-15 에 재구축 통합 브랜치 `v4` 를
  병합했다(NOR-199). 옛 Nuxt 사이트는 태그 `legacy-nuxt` 에 남아 있다.
- **일감 브랜치** — GitHub 이슈 하나당 하나. `main`에서 분기 → `main`으로 PR.

> 즉, 개별 일감 PR의 **base 브랜치는 `main`** 입니다. 런칭 전까지 쓰던 통합 브랜치 `v4` 는 지웠습니다.

## 브랜치 네이밍

```
<type>/gh-<이슈 번호>-<짧은-영문-슬러그>
```

- `type`: `feat` / `fix` / `chore` / `docs` (커밋 type과 동일 어휘).
- 예: `feat/gh-16-blog-list`, `fix/gh-123-carousel-hidden`, `chore/gh-8-lint-setup`.
- 2026-12-02 이전에 만든 `feat/nor-N-…` 브랜치는 그대로 둔다. 새 브랜치만 `gh-` 를 쓴다.
- 워크벤치가 만드는 `content/*` 발행 브랜치는 이슈 번호가 없다.

## PR 규칙

- **PR은 [셀프 리뷰 루프](./workflow.md#셀프-리뷰-루프-pr-전-필수)를 통과한 뒤에 연다.** 사용자 피드백은 **PR에서** 받는다.
- **1 일감 = 1 PR.** 제목은 커밋 규약을 따르고 끝에 이슈 번호를 포함:
  `✨ feat(blog): 목록/상세 + 카테고리·태그·시리즈 페이지 (#16)`
- PR 본문 권장 항목(한국어):
  - **관련 일감**: `Closes #16`. 병합하면 이슈가 자동으로 닫히고 Project 보드에서 Done 이 된다. 이슈를 닫지 않는 부분 작업이면 `Refs #16` 을 쓴다. PR 템플릿(`.github/pull_request_template.md`)이 이 항목을 채워 준다.
  - **변경 요약**: 무엇을 왜.
  - **완료 조건 체크**: 해당 일감의 완료 조건을 체크리스트로.
  - **검증**: `pnpm verify`(필요 시 `pnpm e2e`, `pnpm tdd:evidence --base origin/main`) 통과 여부, 확인한 화면·경로.
  - **의존/후속**: 선행 일감, 남긴 TODO.
- **PR 을 열면 `review N -Pr M`**(gh-issue-flow)을 실행해 이슈와 PR 을 In Review 로 옮긴다. 스킬이 없으면 생략하고 PR 본문에 적는다.
- PR 에이전트 본문 하단:

  ```
  🤖 Generated with [Claude Code](https://claude.com/claude-code)
  ```

## 병합

- **Squash merge** 권장(일감 단위로 히스토리를 깔끔하게).
- 병합 전 조건: CI(`ci.yml` 의 `verify`·`e2e`·`spec-check`·`tdd-evidence`) 통과, 일감 완료 조건 충족, 리뷰 확인.
- 병합 후 일감 브랜치는 삭제.

## GitHub 이슈 연동

- PR 본문의 `Closes #n` 이 이슈와 PR 을 잇는다. Done 은 Project 보드의 기본 워크플로가, In Progress·In Review 는 gh-issue-flow 가 맡는다. 자세한 흐름은 [workflow.md](./workflow.md#github-이슈-연동) 참고.

## 관련 문서

- 커밋 메시지: [commits.md](./commits.md)
- 작업 흐름(PRD/ADR/spec/plan/TDD): [workflow.md](./workflow.md)

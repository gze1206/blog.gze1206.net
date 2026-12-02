---
issue: GH-203
title: 이슈 관리를 GitHub Issues·Projects 로 이전
status: in-progress
---

# GH-203 — 이슈 관리를 GitHub Issues·Projects 로 이전

> GitHub: https://github.com/gze1206/blog.gze1206.net/issues/203

## 목표

Linear 무료 한도 때문에 새 일감을 만들 수 없으므로, 앞으로의 일감은 이 저장소의 GitHub 이슈로 관리한다. 명세 파일 이름과 `spec:check` 가 새 형식 `GH-N` 과 기존 형식 `NOR-N` 을 모두 받는다.

## 수용 기준

- **AC-1** `parseSpecCriteria` 는 `GH-N-*.md` 파일명에서도 일감 번호를 읽는다.
- **AC-2** `findCriterionReferences` 는 `GH-N AC-n` 참조를 `NOR-N AC-n` 과 함께 찾는다.
- **AC-3** `GH-N` 과 `NOR-N` 이 같은 숫자여도 서로 다른 일감으로 구분한다.
- **AC-4** (manual) 규칙 문서가 GitHub 이슈 기준(`Closes #n`, `GH-N` 명세, `gh-N` 브랜치)으로 바뀌었고 PR 템플릿이 있다.

## 구현 계획

1. 정규식을 `(?:NOR|GH)-\d+` 로 넓힌다.
2. 문서와 PR·이슈 템플릿을 갱신한다.

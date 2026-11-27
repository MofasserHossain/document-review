---
{
  "schema_version": 1,
  "id": "01-align-database-models",
  "status": "done",
  "execution": "afk",
  "review": "human",
  "blocked_by": []
}
---
# Rename persisted models and keep the API contract

## Context

[Upload tracking and review status](../spec.md)

## Requirements covered

[R1](../spec.md)

## Expected behavior

Rename persisted models and keep the API contract.

## Acceptance criteria

- [x] A single fresh baseline creates the six renamed tables and uses Prisma 7. The requested local reset replaces the previous test data.
- [x] New enums store uppercase values. API and queue behavior preserve existing callers, including lowercase extraction statuses and review decisions.
- [x] Fresh migration, seeded v1 startup, and existing integration tests pass.

## Verification

Use the focused assertions listed above and the isolated `pnpm test:e2e` suite for end-to-end verification.

## Scope

The upload and review status changes described in the spec.

## Evidence

Prisma 7.10.1 generates a TypeScript client with the PostgreSQL driver adapter. A single baseline creates the renamed models and direct uppercase enum values. The isolated Compose and Chromium suites passed, including version carry-over and Redis recovery. The authorized demo reset applied just the replacement baseline and seeded exactly three v1 documents. The host Turbopack process could not bind a port in the sandbox. The Docker production build and host Webpack build passed.

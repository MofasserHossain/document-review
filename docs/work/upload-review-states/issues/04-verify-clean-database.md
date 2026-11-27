---
{
  "schema_version": 1,
  "id": "04-verify-clean-database",
  "status": "in-progress",
  "execution": "hitl",
  "review": "human",
  "blocked_by": [
    "03-show-upload-and-review-states"
  ]
}
---
# Verify the migration and clean local workflow

## Context

[Upload tracking and review status](../spec.md)

## Requirements covered

[R5](../spec.md)

## Expected behavior

Verify the migration and clean local workflow.

## Acceptance criteria

- [ ] An isolated Compose run applies the migrations, seeds just three v1 documents, and passes the full browser and recovery suite.
- [x] Document the scope and expected data loss of a local reset. Run it only against the explicitly authorized demo database.
- [ ] Repeat the local walkthrough after the approved reset and record the test outcomes.

## Verification

Use the focused assertions listed above and the isolated `pnpm test:e2e` suite for end-to-end verification.

## Scope

The upload and review status changes described in the spec.

## Evidence

The README's "Run locally" section documents the reset: `docker compose down -v` deletes the `take-home-assignment_postgres` and `take-home-assignment_bucket` volumes, meaning every document, version, review, attempt, upload record and stored PDF. The next start migrates and seeds the three samples again. The upload-tracking migration is additive. Applied to an isolated database with existing data, it backfilled every staging key without a reset. The user authorized resetting the local demo data at the end of this work on 2026-11-27.

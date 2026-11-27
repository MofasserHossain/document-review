---
{
  "schema_version": 1,
  "id": "04-verify-clean-database",
  "status": "review",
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

- [x] An isolated Compose run applies the migrations, seeds just three v1 documents, and passes the full browser and recovery suite.
- [x] Document the scope and expected data loss of a local reset. Run it only against the explicitly authorized demo database.
- [x] Repeat the local walkthrough after the approved reset and record the test outcomes.

## Verification

Use the focused assertions listed above and the isolated `pnpm test:e2e` suite for end-to-end verification.

## Scope

The upload and review status changes described in the spec.

## Evidence

The README's "Run locally" section documents the reset: `docker compose down -v` deletes the `take-home-assignment_postgres` and `take-home-assignment_bucket` volumes, meaning every document, version, review, attempt, upload record and stored PDF. The next start migrates and seeds the three samples again. The upload-tracking migration is additive. Applied to an isolated database with existing data, it backfilled every staging key without a reset. The user authorized resetting the local demo data at the end of this work on 2026-11-27.

Isolated suite: `pnpm test:e2e` passed 19 of 19 at commit `f054d2e`. Its global setup started a uniquely named Compose project that applied every migration, and `seed.spec.ts` confirmed that only version 1 of the three samples was seeded. The run included the Chromium walkthrough and every recovery test. Teardown removed the project, its volumes and its image.

Reset on 2026-11-27, as authorized: `docker compose down -v --remove-orphans` removed the default project's 7 containers and both volumes, deleting its 4 documents. `docker compose up --build -d` migrated the empty database and seeded the three v1 samples, which extracted with Groq `openai/gpt-oss-20b`.

Walkthrough on the reset stack:

1. Seeds: the invoice had 5 of 5 values verified. The lease had 5 of 5, four with multi-line quotes. The market report had 5 verified, and median household income was correctly reported as a gap.
2. `pnpm test:smoke` passed 2 of 2. It covered a live invoice upload and review, v2 with 3 carried and 2 pending, a 409 for the superseded v1, and a multipart upload.
3. Two invoices were uploaded, and `docker compose restart` ran at once. Every version settled as extracted.
   - One upload was mid-extraction when the restart hit. Compose 5.7.1 sent SIGTERM to Postgres, Redis and web within 2 ms of each other, so it restarts every service at the same moment. Postgres shut down in 60 ms, before the worker could write its hand-back.
   - The attempt was marked "Worker claim expired." when the lease ran out 31 seconds later. The retry published 33 seconds after the upload.
   - No version has duplicate values, and each has exactly one published attempt.
4. `redis-cli FLUSHALL` followed by `docker compose restart`: every version stayed settled. A SHA-256 hash of every document's full detail response, covering versions, values and reviews, was identical before and after.

The restart finding corrected the README, which had said a SIGTERM always requeues at once. It also showed that the suite had no test of a literal `docker compose restart`, so one was added to `recovery.spec.ts`. That test passed with the rest of the recovery area, 6 of 6.

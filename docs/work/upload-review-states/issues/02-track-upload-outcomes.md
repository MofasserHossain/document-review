---
{
  "schema_version": 1,
  "id": "02-track-upload-outcomes",
  "status": "review",
  "execution": "afk",
  "review": "human",
  "blocked_by": [
    "01-align-database-models"
  ]
}
---
# Track upload acceptance and failures separately

## Context

[Upload tracking and review status](../spec.md)

## Requirements covered

[R2](../spec.md)

## Expected behavior

Track upload acceptance and failures separately.

## Acceptance criteria

- [x] Both upload entry points create durable upload records. Signed uploads use the recorded staging key and store a failure reason when a transfer fails or an intent expires.
- [x] Failed uploads create no DocumentVersion and leave an existing revision current.
- [x] Finalization links one queued version and a completed upload in one transaction. Concurrent retries return that version and cannot overwrite its PDF.
- [x] Integration tests exercise failed uploads, expiry, repeat finalization, and failure during revision upload.

## Verification

Use the focused assertions listed above and the isolated `pnpm test:e2e` suite for end-to-end verification.

## Scope

The upload and review status changes described in the spec.

## Evidence

An additive migration, `20261128000000_upload_tracking`, adds the staging key, size, failure reason, dismissal and timestamps to `UploadDocument`. It backfills the staging key for existing signed uploads. Applied to an isolated database with existing data, it backfilled all 11 rows, and `prisma migrate diff --exit-code` reported no drift from the schema.

Signed and multipart uploads both create an upload record. A finalize error, a transfer failure reported by the browser, or expiry (swept by the worker 30 seconds after the signed URL lapses) marks the upload failed with its reason and creates no version. Finalization rechecks the locked record, so a failed upload can't be accepted. A finalize that loses a race returns the winning version. `GET /api/upload-intents`, `POST /api/upload-intents/:id/failure` and `POST /api/upload-intents/:id/dismiss` expose this.

The checks were written with the implementation, since the routes and columns didn't exist before. A focused run against the isolated mock stack passed: finalize before transfer (409, failed), reported failure (finalize then 410), SQL-forced expiry (swept to failed), invalid new and revision PDFs (422, failed; the lease document kept its current version and version count), and dismiss. The same checks are in `apps/web/e2e/tests/uploads.spec.ts`, which moved there from `scripts/test-integration.mjs`. The smoke script's concurrent finalization still returned one version.

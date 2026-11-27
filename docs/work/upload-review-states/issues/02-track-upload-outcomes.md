---
{
  "schema_version": 1,
  "id": "02-track-upload-outcomes",
  "status": "ready",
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

- [ ] Both upload entry points create durable upload records. Signed uploads use the recorded staging key and store a failure reason when a transfer fails or an intent expires.
- [ ] Failed uploads create no DocumentVersion and leave an existing revision current.
- [ ] Finalization links one queued version and a completed upload in one transaction. Concurrent retries return that version and cannot overwrite its PDF.
- [ ] Integration tests exercise failed uploads, expiry, repeat finalization, and failure during revision upload.

## Verification

Use the focused assertions listed above and the isolated `pnpm test:e2e` suite for end-to-end verification.

## Scope

The upload and review status changes described in the spec.

## Evidence

Pending implementation.

---
{
  "schema_version": 1,
  "id": "09-rejected-upload-staging-cleanup",
  "status": "ready",
  "execution": "afk",
  "review": "human",
  "blocked_by": []
}
---
# Remove the staged PDF of a failed upload

## Context

Found on 2026-11-28 during QA of [task 08](08-gcs-storage-adapter.md), on a fresh root `docker compose up`. The behavior predates task 08: `main` at `a55fb61` has the same finalize path.

When finalization rejects a staged upload, `recordingFailure` marks the upload `FAILED` but leaves its `staging/<id>` object in the bucket. Examples are 413 `PDF exceeds 10 MiB.`, 422 for a missing PDF header, and 409 while a revision is extracting. Nothing removes the object later:

- The expiry sweep only handles uploads that are still `UPLOADING`.
- The failure route only runs when a client reports a transfer.
- The orphan sweep lists only `pdf/`.

The upload URL also accepts bytes after its upload has failed. Locally a leaked object stays until the volume is reset. In production it stays until a bucket lifecycle rule deletes it.

Reproduction on the QA stack:

1. Create an upload intent.
2. Send 11 MiB beginning with `%PDF-` to its URL.
3. Finalize it.

The API returns 413 and records the failure. The bucket still holds `staging/<id>`, at 11,534,341 bytes.

## Requirements covered

The [spec](../spec.md)'s acceptance boundary: "Expire abandoned staging uploads and reconcile unreferenced final objects."

## Expected behavior

A staged object does not outlive its upload. When finalization rejects an upload, its staged object is deleted. Bytes sent to the URL of an upload that has already failed or expired are removed by a later sweep. A failed deletion is logged and doesn't change any API response.

## Acceptance criteria

- [ ] After a rejected finalization, such as 413, 422 or 409 while a revision is extracting, the upload is `FAILED` with its reason and has no `staging/<id>` object.
- [ ] A staged object written after its upload failed or expired is gone after the next sweep.
- [ ] Finalizing an upload that was already accepted still returns the existing version, and the accepted PDF is unchanged.
- [ ] An e2e test covers the oversized case and a transfer that lands after the failure.

## Verification

- `pnpm test:e2e`, including the new test.
- `pnpm verify`.

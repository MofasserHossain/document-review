---
{
  "schema_version": 1,
  "id": "03-show-upload-and-review-states",
  "status": "ready",
  "execution": "afk",
  "review": "human",
  "blocked_by": [
    "02-track-upload-outcomes"
  ]
}
---
# Show upload progress and derived review status

## Context

[Upload tracking and review status](../spec.md)

## Requirements covered

[R3](../spec.md), [R4](../spec.md)

## Expected behavior

Show upload progress and derived review status.

## Acceptance criteria

- [ ] The document list shows uploading and failed upload cards. A completed upload gives way to its accepted version without a duplicate card.
- [ ] The revision page shows transfer and verification progress alongside the current version. A failed transfer leaves that version selectable.
- [ ] After extraction, both the selected version and document list show In review with its pending count or Review complete as appropriate.
- [ ] Browser tests cover the transition from upload to queued extraction, then two pending fields on v2 to Review complete, with v1 still accessible.

## Verification

Use the focused assertions listed above and the isolated `pnpm test:e2e` suite for end-to-end verification.

## Scope

The upload and review status changes described in the spec.

## Evidence

Pending implementation.

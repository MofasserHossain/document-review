---
{
  "schema_version": 1,
  "id": "03-show-upload-and-review-states",
  "status": "review",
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

- [x] The document list shows uploading and failed upload cards. A completed upload gives way to its accepted version without a duplicate card.
- [x] The revision page shows transfer and verification progress alongside the current version. A failed transfer leaves that version selectable.
- [x] After extraction, both the selected version and document list show In review with its pending count or Review complete as appropriate.
- [x] Browser tests cover the transition from upload to queued extraction, then two pending fields on v2 to Review complete, with v1 still accessible.

## Verification

Use the focused assertions listed above and the isolated `pnpm test:e2e` suite for end-to-end verification.

## Scope

The upload and review status changes described in the spec.

## Evidence

The browser runs each signed transfer through XHR, so upload cards show transfer progress and then verification. A failed transfer is reported to the server, and a page closed mid-transfer reports through `sendBeacon`. The list and review pages merge local progress with server upload records. A failed card shows its reason until dismissed, and an accepted upload gives way to its version. The review page shows revision uploads beside the current version, which stays selectable when a transfer fails.

`reviewState` in `packages/core` derives "In review · N pending" or "Review complete" from the version's field decisions. Its unit test failed first on the missing export. Both pages show it as a colored badge beside the extraction status.

`scripts/browser-review.mjs` passed in Chrome against the isolated mock stack:

1. A non-PDF upload showed a failed card with its reason, and Dismiss removed it.
2. A real upload moved from queued or extracting to "In review · 5 pending".
3. v2 showed "In review · 2 pending", and approving the two changed fields reached "Review complete".
4. Version 1 showed the read-only banner with no review buttons.

Screenshots of the list, v2 and v1 were checked during QA.

On 2026-11-27, `pnpm test:e2e` passed with the walkthrough above, in Chromium from the integration suite's clean Compose project.

---
{
  "schema_version": 1,
  "id": "02-review-and-revisions",
  "status": "review",
  "execution": "afk",
  "review": "human",
  "blocked_by": [
    "01-upload-to-evidence"
  ]
}
---
# Review fields and upload a revision

## Context

See the [PDF extraction and review PRD](../spec.md).

## Requirements covered

[R2](../spec.md#requirements), [R5](../spec.md#requirements), [R6](../spec.md#requirements), [R8](../spec.md#requirements)

## Expected behavior

Review fields and upload a revision through the local Compose stack.

## Acceptance criteria

- [x] Show the document list, active extraction polling, and progress. Open the matching version PDF in the split view.
- [x] Approve and correct fields with optional notes. Show gap reasons, prior values, review provenance, and accessible history.
- [x] Extract all fields on v2, retain three prior reviews and return the due date and total to pending.
- [x] Return 409 on an overlapping revision. Make the version check and allocation atomic.

## Verification

- [x] Drive the split-view workflow from the browser and exercise the review/progress endpoints.
- [x] Test approval and correction carry-over, shifted quote position, changed or missing evidence, and concurrent revision requests.

## Scope

Local application and evaluator delivery as defined in the PRD.

## Evidence

The deterministic smoke test verified approval and correction carry-over, previous values and review notes, and the historical PDF. Headless Chrome approved all five initial fields and uploaded v2. It showed three carried reviews and two pending fields. The implementation uses a responsive split view with the browser PDF viewer and an open-file link.

An overlapping revision returned HTTP 409 while the current version was active.

Carry-over verification on 2026-11-27. `pnpm test:e2e` passed 24 of 24 on an isolated stack:

- **Approval and correction carry-over:** in `revisions.spec.ts`, v2 carries the corrected vendor and two approvals.
- **Shifted quote position:** v2's header reads "INVOICE (REVISED)", so the invoice number and issue date quotes sit 10 characters later in v2's parsed text. Both still carry, because the comparison uses the quote text and never its offset. The core unit tests also cover padded and rewrapped quotes.
- **Changed evidence:** the due date and total return to pending with their v1 values. The core unit tests also cover changed quotes.
- **Missing evidence:** a new test reviews the market report, correcting its income gap to `61250`, then uploads a revision. The gap returns to pending with the v1 correction shown as its previous review. The other five fields carry. The core unit test covers a null quote on either side.
- **Concurrent revision requests:** a new test sends two revisions of one document at the same moment. One returns 202 and the other 409, and the document has exactly versions 1 and 2. The test that sends a revision while v2 is extracting still returns 409.

The two new tests check behavior that already existed, so they passed on their first run.

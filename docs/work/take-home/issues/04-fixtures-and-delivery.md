---
{
  "schema_version": 1,
  "id": "04-fixtures-and-delivery",
  "status": "in-progress",
  "execution": "hitl",
  "review": "human",
  "blocked_by": [
    "02-review-and-revisions",
    "03-retry-and-recovery"
  ]
}
---
# Verify a clean Compose run and prepare delivery

## Context

See the [PDF extraction and review PRD](../spec.md).

## Requirements covered

[R1](../spec.md#requirements), [R3](../spec.md#requirements), [R4](../spec.md#requirements), [R5](../spec.md#requirements), [R6](../spec.md#requirements), [R7](../spec.md#requirements), [R9](../spec.md#requirements)

## Expected behavior

Verify a clean Compose run and prepare delivery through the local Compose stack.

## Acceptance criteria

- [x] Seed only version 1 of each fixture during startup. A second startup preserves existing versions and reviews.
- [ ] Pass build, lint, automated tests and the Compose walkthrough. Verify all four fixture PDFs using the live provider.
- [x] Document startup, first clicks, key setup, monorepo and schema, recovery, design choices, scope cuts and scaling.
- [ ] Prepare the accessible repository and public session-log Gist. Check links in a private browser window before submission.

## Verification

- [ ] Run the stack from a clean Compose environment and repeat startup. Exercise the invoice, lease, and market report.
- [ ] Check that the market report reports the absent income as a gap, the lease supports multiline evidence, and invoice v2 shows three carried reviews and two pending.

## Scope

Local application and evaluator delivery as defined in the PRD.

## Evidence

The default Compose startup applied the schema and seeded v1 of the invoice, lease, and market report. Setup was rerun while retaining existing versions and reviews. The README documents local startup, controls, design, and the verification commands. The live four-fixture pass and submission links remain outstanding.

`pnpm verify` passed, and the Compose API and Chrome walkthroughs passed with the deterministic invoice model.

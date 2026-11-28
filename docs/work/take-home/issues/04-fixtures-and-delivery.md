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
- [x] Pass build, lint, automated tests and the Compose walkthrough. Verify all four fixture PDFs using the live provider.
- [x] Document startup, first clicks, key setup, monorepo and schema, recovery, design choices, scope cuts and scaling.
- [ ] Prepare the accessible repository and public session-log Gist. Check links in a private browser window before submission.

## Verification

- [x] Run the stack from a clean Compose environment and repeat startup. Exercise the invoice, lease, and market report.
- [x] Check that the market report reports the absent income as a gap, the lease supports multiline evidence, and invoice v2 shows three carried reviews and two pending.

## Scope

Local application and evaluator delivery as defined in the PRD.

## Evidence

The default Compose startup applied the schema and seeded v1 of the invoice, lease, and market report. Setup was rerun while retaining existing versions and reviews. The README documents local startup, controls, design, and the verification commands. The live four-fixture pass and submission links remain outstanding.

`pnpm verify` passed, and the Compose API and Chrome walkthroughs passed with the deterministic invoice model.

Clean run on 2026-11-27, after the authorized reset (details in [upload-review-states issue 04](../../upload-review-states/issues/04-verify-clean-database.md)):

- `docker compose up --build -d` on empty volumes migrated, then seeded v1 of the three samples.
- Live results with Groq `openai/gpt-oss-20b`:
  - Invoice: 5 of 5 verified.
  - Lease: 5 of 5 verified, four of them with multi-line quotes.
  - Market report: 5 verified, with median household income reported as a gap.
  - Invoice v2, uploaded by `pnpm test:smoke`: 5 verified, with 3 carried reviews and 2 pending.
- `docker compose restart` mid-extraction recovered through the lease in 33 seconds.
- `FLUSHALL` with a restart left every document, value and review unchanged.

The remaining item is the user's submission step:

- Give reviewers access to the private GitHub repository, or make it public, after merging `e2e-workspace` into `main` if wanted.
- Publish the session-log Gist.
- Check both links in a private window.

## Architecture audit, 2026-11-28

Reviewed the pasted client brief and README against the working tree based on `969b4a2`, including the unstaged UI changes and new upload mutation. The monorepo, fixture seed, REST paths, Postgres/BullMQ recovery design, structured extraction, version history and review UI cover the requested architecture. Upload cards expose active and failed extraction, and the table exposes extracted versions and review progress.

The brief requires verbatim model evidence. The validator accepts internal whitespace differences and stores the exact matched source substring. This is documented but remains a compatibility risk for a strict evaluator. The README also repeats the full brief despite the request for a short README, and its cleanup notes should distinguish successful staging cleanup from unhandled storage cleanup failures. The repository index does not yet include the new upload query and contains only some UI changes.

`pnpm test` passed all 30 unit tests and `git diff --check HEAD` passed. This audit did not rerun the live provider or the recovery suite. Earlier Chromium evidence for the current upload cards is recorded in task 07.

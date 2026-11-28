---
{
  "schema_version": 1,
  "id": "10-carry-over-with-live-quotes",
  "status": "review",
  "execution": "afk",
  "review": "human",
  "blocked_by": []
}
---
# Carry reviews over when a live model quotes an unchanged field differently

## Context

Found during QA of [task 08](08-gcs-storage-adapter.md). With a live model, the revised invoice carried 2 reviews over and left 3 pending instead of 3 and 2. The model quoted the vendor name alone in version 1, and the name with its two address lines in version 2. The vendor didn't change, but the two quotes differed.

The rule in `packages/core/src/reviews.ts` treats evidence as unchanged only when the two quotes match after collapsing whitespace. It never looks at the value, so an identical quote with a different value carries the old review onto a value nobody reviewed.

The user approved the plan on 2026-11-28, with a README decision row for revisions uploaded while fields are still pending.

## Requirements covered

[R6](../spec.md#requirements). The [assignment brief](../../../assignment-brief.md#3-re-extraction-and-review-carry-over): "after uploading it, a reviewer should have exactly the changed values to re-review."

## Expected behavior

A review carries over to the next version only when:

1. Both versions found the field.
2. The values are the same. Numbers compare as numbers, and text ignores case and spacing.
3. The quotes match after collapsing whitespace, or each version's quote is found in the other version's parsed text.

The worker applies this rule when it publishes a version, and `GET /documents/:id` uses it to decide which fields show their previous value and review.

## Acceptance criteria

- [x] After all five invoice fields are approved, the revised invoice leaves exactly `due_date` and `total_amount` pending, with 3 carried over. This holds with the deterministic model, and with a mode that quotes the unchanged fields differently in version 2.
- [x] A field whose value changed doesn't carry over, even when its quote is identical.
- [x] A field quoted from text that is new in the later version doesn't carry over.
- [x] Changed fields show their previous value and review. Carried fields don't.
- [x] The README describes the rule, and records that a revision is accepted while fields are still pending.

## Verification

- Focused unit tests: `pnpm --filter @review/core exec node --test src/reviews.test.ts`.
- Focused end-to-end tests: `pnpm --filter @review/web e2e:test --grep "revision|v2"`.
- Final checks: `pnpm verify` and `pnpm test:e2e`. The end-to-end suite is required because the worker, core and an API route change.
- Live check: on a separate Compose project with the real provider, approve version 1 of the invoice and upload version 2, at least twice. Expect 3 carried over and 2 pending each time.

## Scope

This task covers the carry-over rule, its two call sites, tests and the README. It doesn't change the field order, the badges or the extraction prompt.

## Evidence

Branch `carry-over-live-quotes`, from `main` at `a61a6dc`, checked on 2026-11-28 before committing.

**Unit tests:** `pnpm --filter @review/core exec node --test src/reviews.test.ts`.
- Against the old rule, the two new tests failed, because the rule accepted only the two quote strings.
- With the new rule, 5 of 5 pass. The cases include the vendor quoted with its address, a bare invoice number, an identical quote with a different value, a quote from the revision's new sentence, and amounts compared as numbers.

**End-to-end, red:** with the three fix files set aside, `pnpm --filter @review/web e2e:test --grep "quotes them differently"` failed. It got `{ pending: 5, carriedOver: 0 }` instead of `{ pending: 2, carriedOver: 3 }`.

**End-to-end, green:** `pnpm --filter @review/web e2e:test revisions` passed 7 of 7.

**Full checks:**
- `pnpm test:e2e` passed 42 of 42 in 4.5 minutes.
- `pnpm verify` passed: lint, typings, Knip, formatting, unit tests (core 21, worker 7, web 14) and the build.

**Live:** three trials on a separate Compose project with Groq `openai/gpt-oss-20b`. Each trial uploaded the invoice, approved all five fields and uploaded version 2.
- All three gave `{ pending: 2, carriedOver: 3 }`, with only `due_date` and `total_amount` pending.
- In these trials the model quoted every field identically in both versions. The case where the quotes differ is covered by the deterministic end-to-end test and the unit tests, not by these live runs.

**Related fix in the end-to-end setup:** the first end-to-end run failed before any test started. This morning's `package.json` change invalidated Docker's cached `pnpm install`, and that step then took 470 seconds, beyond the 300-second limit on every Docker command. The image build now has its own 30-minute limit, and the other Docker commands keep 5 minutes. The README says that a first run can take more than 10 minutes.

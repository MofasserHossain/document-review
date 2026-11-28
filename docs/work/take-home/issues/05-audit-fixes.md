---
{
  "schema_version": 1,
  "id": "05-audit-fixes",
  "status": "review",
  "execution": "afk",
  "review": "human",
  "blocked_by": []
}
---
# Fix the gaps found in the requirements audit

## Context

A requirements audit on 2026-11-27 compared the app with the [assignment brief](../../../assignment-brief.md) and the [PDF extraction and review PRD](../spec.md). The core extraction and recovery design holds. These fixes close the remaining contract, carry-over, history, restart and evidence gaps.

## Requirements covered

[R2](../spec.md#requirements), [R4](../spec.md#requirements), [R6](../spec.md#requirements), [R7](../spec.md#requirements), [R8](../spec.md#requirements), [R9](../spec.md#requirements)

## Expected behavior

The API identifies documents consistently. A revision carries reviews forward from the latest extracted version, even after a failed revision. Older versions are read-only. A restarted or stopped worker hands its in-progress version back quickly. Evidence holds up when PDF text spacing changes between versions.

## Acceptance criteria

- [x] `POST /documents` and `POST /documents/:id/versions` return `{ id: documentId, status, currentVersion: { id, number, status } }`, with no storage keys, parsed text or lease fields. `GET /documents/:id` returns a top-level `status`. The `id` from an upload opens the document.
- [x] Carry-over and previous values compare against the latest extracted earlier version. After v1 is reviewed and v2 fails, v3 carries three reviews and leaves two fields pending with their v1 values.
- [x] Reviewing a value from a superseded version returns HTTP 409. The UI shows older versions as read-only.
- [x] An extraction lease lasts 30 seconds and renews while work continues. A killed worker's version is reclaimed after the lease expires. A stopped worker releases its version to queued at once. Storage requests time out.
- [x] The web image contains the production Next.js build, so restarting the web container does not rebuild it.
- [x] Evidence matches the stored PDF text exactly except for whitespace runs. A space may stand for a line break, but never a page break. The stored evidence is the exact source passage. The prompt sends the document text unescaped, and carry-over ignores whitespace-only quote differences.
- [x] A live-model smoke run is recorded for the configured provider.

## Verification

- Unit: `node --test packages/core/src/*.test.ts` and `node --test apps/worker/src/extraction/*.test.ts`.
- End to end: `pnpm test:e2e` runs the Playwright suite in `apps/web/e2e`. Run one area with `pnpm --filter @review/web e2e:test --grep <area>`.
- Final: `pnpm verify` and `pnpm test:e2e`.
- Live: `pnpm test:smoke` against a running stack that uses the `.env` provider.

## Scope

Contract, carry-over baseline, read-only history, worker leases and shutdown, web image build and PDF text whitespace. Typed corrections, review-state colors, provider retries and a typed per-field model schema are follow-ups.

## Evidence

Baseline before changes: 11 of 11 unit tests passed (`node --test` in `packages/core` and `apps/worker`).

Live baseline on 2026-11-27 with an isolated stack (`docker compose -p review-live`) and Groq `openai/gpt-oss-20b`, before any change:

- Seeded invoice: 5 of 5 fields verified, including the layout-padded `Total Due:` quote.
- Seeded lease: 2 of 5 verified. Tenant, security deposit and term became false gaps. The deposit and term quotes replaced a source line break with a space. The tenant quote copied JSON escaping (`\"Tenant\"`) from the JSON-encoded prompt text.
- Seeded market report: 5 of 6 correct. The vacancy-rate quote joined three source lines with spaces and became a false gap. Median household income was correctly reported as a gap.
- `scripts/smoke-review.mjs` run 1 passed: signed upload, concurrent finalization, review, v2 carry-over (3 carried, 2 pending) and historical PDF.
- Run 2 failed when Groq's free tier returned a tokens-per-minute rate limit (limit 8,000). The version was correctly marked failed and retryable, but the provider call made no automatic retry.

Decisions from this evidence, confirmed on 2026-11-27: match quotes exactly except that whitespace runs may differ (a space may match a line break, never a page break), store the exact source passage as evidence, send the document text unescaped in the prompt, and retry provider calls that fail with a rate limit or server error.

Checkpoint A on 2026-11-27, after the contract, carry-over, read-only history, lease, image build and evidence changes:

- Unit: 7 of 7 tests in `packages/core` and 7 of 7 in `apps/worker`. Each new behavior was seen failing first: missing `baselineVersion`, whitespace-only quote differences rejected, carry-over comparing raw quotes, and prompt text inside a JSON string.
- API, against an isolated mock stack (`docker compose -p review-audit`): the smoke script failed on the old upload response and on a 200 for a superseded review, then passed. A focused scenario left v3 with 5 pending and 0 carried after a failed v2, then passed with 3 carried, 2 pending and v1 previous values.
- Stop: with the worker running `node src/main.ts` under `init`, `docker compose stop worker` mid-extraction left the version `queued` at once, and the attempt recorded "Worker stopped; extraction requeued." The next worker completed it. Through the old `pnpm` dev wrapper the worker was killed before it could release, so the dev overlay now runs `node --watch` directly.
- `pnpm verify` passed: lint, typings, Knip, format, unit tests and build.
- `pnpm test:integration` passed, including the new failed-revision carry-over, natural lease recovery without the SQL lease shortcut, and the stop-and-requeue case.

Checkpoint B on 2026-11-27, after upload tracking and the upload and review-state UI were added:

- `pnpm verify` passed.
- `pnpm test:e2e` passed with `PLAYWRIGHT_CHROMIUM_EXECUTABLE` set to the installed Chrome. It covered every integration case, including the new upload-tracking checks, and then the Chromium walkthrough.
- Code review of `git diff` against the staged baseline found no spec or standards defects. Optional suggestions: share `dismissCard` between the two pages, rename the `UploadError` and `uploadResponse` helpers now used by non-upload routes, and stop repeating the value in "Previous (v1): … approved 2025-10-14".

Live check on 2026-11-27 with the final code, on a fresh isolated stack (`docker compose -p review-live`, ports 3200 and 9200) and Groq `openai/gpt-oss-20b`:

- Seeded invoice: 5 of 5 verified.
- Seeded lease: 5 of 5 verified, including the multi-line tenant, deposit and term quotes, stored as exact source passages.
- Seeded market report: 5 of 6. Vacancy rate is now verified. The one gap is median household income, which the report doesn't contain.
- `scripts/smoke-review.mjs` passed twice, 65 seconds apart: signed upload, concurrent finalization, review, the 409 for a superseded review, v2 carry-over (3 carried, 2 pending), historical PDF and multipart.

The first live rerun showed two more provider behaviors, now handled:

- The model returned a money amount as the JSON number `1985`. The validator now stores a finite money number as its decimal string; this has a unit test.
- Groq once rejected an empty generation with `json_validate_failed`. The version showed as failed and retryable, and Retry extracted it. The output limit rose from 4,096 to 16,384 tokens, because reasoning models count their reasoning toward it.

OpenAI with the default `gpt-5.4-mini` wasn't run, because no OpenAI key is configured.

End-to-end reorganization on 2026-11-27, at the user's request and following the user's spensa layout:

- The Compose and browser checks moved from `scripts/test-integration.mjs`, `scripts/browser-review.mjs` and `scripts/smoke-review.mjs` into a Playwright Test suite in `apps/web/e2e`.
- Global setup starts the isolated stack, and global teardown removes it. Six spec files group 19 named tests by area. `live/` holds the real-model smoke test.
- The deterministic model moved to `apps/web/e2e/mock-model.mjs`. `pnpm test:e2e`, `pnpm test:integration` and `pnpm test:smoke` run the suite through Turbo and the web package.
- `pnpm test:e2e` passed 19 of 19 in 4.4 minutes, and teardown left no containers or images.

Live walkthrough after the authorized reset, on 2026-11-27 (details in [upload-review-states issue 04](../../upload-review-states/issues/04-verify-clean-database.md)):

- Every fixture and the README flow passed with Groq.
- `FLUSHALL` with a restart changed nothing.
- `docker compose restart` mid-extraction showed a gap between the README and the behavior.
  - Compose restarts every service at the same moment. Postgres was already down when the stopping worker tried to hand its version back, so the hand-back was never written.
  - The 30-second lease recovered the version, which published 33 seconds after upload, with no duplicate values.
  - This meets the brief, which asks that the version completes or is retryable and is never stuck. The README had said a SIGTERM always requeues at once.

Changes from this finding:

- The README now separates the two cases. A worker stopped on its own hands back at once. A full `docker compose restart` or a killed worker relies on the lease.
- A recovery test now runs a literal `docker compose restart` mid-extraction. It accepts either outcome, and requires one published attempt and five distinct fields.
- Retrying the hand-back until Postgres returns, and logging a failed hand-back, is listed under "Cut and next".
- `pnpm --filter @review/web e2e:test --grep recovery` passed 6 of 6 in 1.8 minutes, including the new test, and teardown left no containers or images. Lint, typings, Knip and the format check passed.

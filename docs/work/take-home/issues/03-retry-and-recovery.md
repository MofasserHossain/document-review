---
{
  "schema_version": 1,
  "id": "03-retry-and-recovery",
  "status": "review",
  "execution": "afk",
  "review": "human",
  "blocked_by": [
    "01-upload-to-evidence"
  ]
}
---
# Recover interrupted extraction and Redis loss

## Context

See the [PDF extraction and review PRD](../spec.md).

## Requirements covered

[R3](../spec.md#requirements), [R7](../spec.md#requirements), [R8](../spec.md#requirements)

## Expected behavior

Recover interrupted extraction and Redis loss through the local Compose stack.

## Acceptance criteria

- [x] Queued versions survive Redis downtime or a missed enqueue and are reconciled.
- [x] An expired worker claim recovers after restart. A stale worker cannot publish, and duplicate delivery cannot duplicate results.
- [x] Parsing and provider failures persist a visible status and reason. Retrying creates another attempt on the same version.

## Verification

- [x] Run integration checks that kill a worker mid-job, flush Redis, deliver duplicate jobs, expire a claim, and inject parsing and provider failures.
- [x] Verify successful results and reviews survive a Redis flush. Repeat the review preservation check once issue 02 is integrated.

## Scope

Local application and evaluator delivery as defined in the PRD.

## Evidence

Killed the worker during a delayed test-model request, flushed the local Redis, and verified the previously reviewed document stayed intact. Advanced the interrupted attempt’s lease past expiry in Postgres to exercise recovery promptly. Restarting the worker created a second attempt and one result per field. The initial missing-key failure was also retried successfully using the deterministic model.

A corrupt PDF also reached durable failed status with a visible reason.

`pnpm test:integration` now reproduces these checks in its own Compose project. It also injects duplicate BullMQ deliveries and submits new work during a Redis outage. Both cases passed with persisted results and no duplicate extraction fields.

On 2026-11-27, `pnpm test:integration` passed with the 30-second renewable lease. The killed worker's claim now expires on its own rather than through the earlier SQL shortcut. A separate case stops the worker mid-extraction and sees the version requeued at once.

## Queue lifecycle architecture audit, 2026-11-28

Reviewed the working tree based on `969b4a2` with `git diff HEAD`. Postgres is the durable queue source as well as the result store. BullMQ dispatches version IDs, and a transactional claim plus the attempt ID and lease guard terminal writes. Upload commits and manual retry need no Redis write. The existing version row already supplies the durable information a separate outbox would hold for this workflow.

- A revision upload holds the parent document lock, but field review checks for a newer version and then upserts outside that lock. A concurrent revision can pass between the check and the write, allowing a stale review save. Use the same document lock for the supersession check and review write in a transaction.
- Reconciliation runs signed-upload expiry cleanup before dispatch and awaits object-store deletes. Slow staging cleanup can delay dispatch even when Postgres and Redis are healthy. Move cleanup out of the dispatch loop. The signed-upload protocol is a separate optional simplification because the browser already uses multipart and existing API tests cover the signed path.
- A multipart retry after an accepted response is lost can create a second document or, after extraction settles, another version. Consider a submission-scoped idempotency key if retries need to be safe. Keep filename and content independent from request identity.
- An object saved before a database failure can be orphaned. Use an age-based sweep of unreferenced objects and retain the guard against deleting an object referenced by a committed version.

Existing recovery tests cover Redis flush, worker death, stack restart and duplicate delivery. The audit reran unit tests only. No runtime architecture was changed.

### Minimal lifecycle follow-up

The parent Document already has no status column. DocumentVersion owns extraction state, per-field decisions determine review progress, and UploadDocument owns the separate upload attempt. Home can keep one list query and group its results into processing or extracted entries, regardless of whether it renders a table or cards.

Keep version acceptance, atomic claim and terminal publication as short separate database transactions. The PDF read, parser and provider call run between transactions. Keep the Postgres ownership guard, lease and final field uniqueness. The optional filtered document-list view and signed-upload protocol are removal candidates only after checking API compatibility. Separate upload expiry from queue dispatch and keep the review-write concurrency fix first. No runtime code changed in this review. The working-tree whitespace check passed.

### Worker entry-point refactor

Moved the job processor, PDF parsing, attempt persistence and reconciliation into focused modules. The entry point configures BullMQ, starts the processor and reconciler, and coordinates shutdown. The reconciliation order, lease timing, conditional claims, publish transaction and shutdown hand-back are preserved. The upload-expiry sweep still runs in reconciliation so this change stays scoped to code organization.

Full `pnpm verify` passed inside the isolated Docker image. Four focused end-to-end checks passed with the deterministic provider, covering provider failure and retry, worker kill with Redis flush and restart, duplicate delivery, and graceful shutdown with immediate requeue. The host Turbopack build hit the sandbox port-binding restriction.

### Typed queue and worker setup

The extraction entry point defines its BullMQ queue name, Redis URL and typed job handler in one place. The shared setup function opens the queue and worker, attaches the existing error handlers and closes the worker before its queue. The entry point still starts and stops extraction reconciliation and shuts down Postgres last. This uses a small factory for the single queue without introducing a registry.

Full `pnpm verify` passed in Docker. Three focused integration tests passed covering provider retry, graceful worker shutdown and Redis outage recovery. The host build hit the sandbox port-binding restriction.

### In-flight outage follow-up

Source review distinguishes a Redis-only interruption from a lost worker. Redis alone cannot clear or invalidate a live Postgres claim. A live processor can publish through Postgres even if BullMQ cannot acknowledge the job. A lost or expired claim is requeued by reconciliation, and a late delivery cannot claim an already extracted version. Web or Postgres fetch errors leave the last known home status on screen with the existing load error.

The recovery suite covers worker kill plus Redis flush and restart, graceful worker stop, Redis unavailable before acceptance, and API recovery after Postgres downtime. It does not directly cover flushing Redis with the worker still active or interrupting Postgres during result publication. Those cases were reviewed from source. No runtime change was made.

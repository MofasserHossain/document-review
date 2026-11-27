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

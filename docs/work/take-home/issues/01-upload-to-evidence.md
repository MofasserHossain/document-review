---
{
  "schema_version": 1,
  "id": "01-upload-to-evidence",
  "status": "review",
  "execution": "afk",
  "review": "human",
  "blocked_by": []
}
---
# Upload a PDF and see verified evidence

## Context

See the [PDF extraction and review PRD](../spec.md).

## Requirements covered

[R1](../spec.md#requirements), [R2](../spec.md#requirements), [R3](../spec.md#requirements), [R4](../spec.md#requirements), [R8](../spec.md#requirements)

## Expected behavior

Upload a PDF and see verified evidence through the local Compose stack.

## Acceptance criteria

- [x] Start the Compose stack with Prisma migrations, a private persistent bucket, and runnable Turbo build, test and lint tasks.
- [x] Select Invoice, upload from the browser by signed PUT, and finalize. Return 202 before the model call finishes. Show the document status and its results.
- [x] Keep multipart upload working. Repeating or racing finalization returns a single version, and replaying the signed upload cannot change the accepted PDF.
- [x] Use the versioned full-text prompt and record the rendered prompt and raw response. Produce exactly one result or gap for every expected field.

## Verification

- [x] Unit test structured values, multiline evidence, absent fields and fabricated quotes using deterministic response data.
- [x] Exercise signed PUT and CORS in the browser, multipart in an API test, concurrent finalization in Postgres, and retrieval after the storage container restarts.
- [x] Smoke test real invoice extraction with a worker-side LLM key.

## Scope

Local application and evaluator delivery as defined in the PRD.

## Evidence

Default Compose built and started the stack, applied the migration, and seeded three v1 files. The source PDF hash was unchanged after restarting RustFS. The deterministic invoice smoke test verified signed PUT, CORS, concurrent finalization, staging URL replay, multipart upload, and persisted evidence. Chrome exercised the browser upload and observed five exact-quote fields. Live OpenAI verification requires a configured key.

Extraction now uses AI SDK structured output and Zod. Automated checks validate request shape and unchanged source text, verify a strict schema reaches the provider, and confirm the raw response is captured even when schema validation fails. Field typing and exact evidence matching run after structured decoding.

The isolated signed-upload regression passed with a `lune.localhost` request origin. Both the bucket preflight and PUT returned matching CORS headers, and extraction completed.

The worker SDK regression verifies Groq requests target `/openai/v1/chat/completions`, whether the configured base URL includes `/v1` or omits it. Worker tests, lint, typings, and Knip passed. No live provider call was made for this regression.

Live check on 2026-11-27, with the worker-side key for Groq `openai/gpt-oss-20b`:

- The invoice was extracted with 5 of 5 values verified, on an isolated stack and again after the authorized local reset.
- `pnpm test:smoke` passed against both stacks. It covered signed upload, concurrent finalization, review, v2 carry-over with 3 carried and 2 pending, and multipart upload.
- Details are in [issue 05](05-audit-fixes.md) and [upload-review-states issue 04](../../upload-review-states/issues/04-verify-clean-database.md).
- OpenAI's default model wasn't run, because no OpenAI key is configured.

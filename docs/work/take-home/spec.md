# PDF extraction and review PRD

## Outcome

A reviewer can run the app locally, upload a text-layer PDF, verify extracted fields against their source, and review a revision without repeating work backed by unchanged evidence. The [assignment brief](../../assignment-brief.md) is the source of requirements. The original invoice and its revision provide the main acceptance walkthrough.

## Requirements

| ID | Requirement |
|---|---|
| R1 | One root `docker compose up` starts Next.js, a separate Node.js worker, PostgreSQL, Redis, and a local Google Cloud Storage emulator. Apply Prisma migrations, initialize the private bucket, and idempotently seed only v1 of the invoice, lease, and market report. Connect build, lint, and test to Turborepo with pnpm workspaces. |
| R2 | New uploads require one of `invoice`, `lease`, or `market_report`. Revisions inherit the parent type. The browser uploads the PDF directly to the bucket and finalizes through the API. On Google Cloud Storage the upload URL is signed and short-lived. The local emulator does not check signatures, so finalization enforces the expiry there. An accepted upload returns promptly with a version ID and queued status. |
| R3 | A BullMQ worker extracts one accepted version at a time per job. Use local PDF text parsing and a real structured LLM call. Select the fields using the supplied definitions and add type-specific prompt guidance. Save the exact parsed text and the rendered prompt and raw response where available. |
| R4 | Materialize one result for every expected field. A found result requires a correctly typed value and a nonempty contiguous quote that occurs verbatim in that version's parsed text. Display missing or invalid results as gaps with reasons. Parsing and provider failures are version failures. |
| R5 | Provide a document list with current version, extraction status and progress, plus a review screen with fields, exact quotes, and the original PDF for the selected version. Allow approval and corrections with optional notes. Poll active extractions and expose retry for failed versions. |
| R6 | Extract revisions independently. Compare validated evidence for matching field keys with the preceding version. Carry over approvals and corrections for unchanged evidence and show carried-over status. Changed evidence is pending and shows the previous value and review. Preserve earlier files, values, and reviews. |
| R7 | Recover queued work when Redis is unavailable and after Redis flush or restart. Recover expired extraction claims after worker interruption. Duplicate delivery cannot duplicate field rows or allow stale attempts to publish. Persist failures and allow a retry of the same PDF version. |
| R8 | Support the brief's REST endpoints and multipart inputs. Add browser upload intents, version history and version-scoped preview, document listing, and retry routes. |
| R9 | Verify a clean evaluator run, document the setup, decisions, recovery model, scope cuts, and what changes at 10,000 documents. Submit the accessible repo and public coding-session Gist. Video and live deployment are optional. |

## User flows and API

- **New PDF:** Select the type and a PDF. The browser requests an upload intent, uploads bytes directly to the private local bucket, then finalizes via `POST /documents`. The UI separates upload progress from extraction status.
- **Existing PDF revision:** Upload the new file from the document detail page and finalize via `POST /documents/:id/versions`. While the current version is queued or extracting, return `409 Conflict` and explain when to try again. Serialize the check and version allocation.
- **Review:** Open the resizable split view. The fields and review controls are on the left, the selected version's PDF on the right. Use shadcn/ui primitives and react-pdf. Record a correction alongside the original extracted value. Always show gaps with their reasons.
- **REST contract:** Preserve multipart `type + file` for `POST /documents` and multipart `file` for `POST /documents/:id/versions`. These routes also accept an upload intent ID from the browser. Keep `GET /documents/:id`, `POST /values/:id/review`, and `GET /documents/:id/progress`. Report pending, approved, corrected and carried-over counts. Document whether carried-over is a subset or a separate count in the response contract.
- **Revision fixture:** After all five invoice v1 fields are reviewed, upload v2. Invoice number, issue date, and vendor retain their reviews. The due date changes from 2025-10-14 to 2025-11-13 and the total changes from 5230.29 to 6126.45. Both are pending with their previous reviews visible.

## Architecture and durable state

The pnpm monorepo contains a Next.js web/API app, a separate BullMQ worker, and shared modules for Prisma operations, storage, and document rules. PostgreSQL is the system of record. Google Cloud Storage holds PDF bytes. Redis coordinates work using version IDs. Only the worker consumes the LLM credential. Run storage locally in Compose with fake-gcs-server and a persistent volume. The same adapter can be configured for a private Google Cloud Storage bucket, with hosted compatibility subject to a real smoke test.

Amended by the user on 2026-11-28, replacing S3-compatible storage: the app has one storage adapter, for Google Cloud Storage. A `StorageProvider` class holds the storage rules and receives the adapter through its constructor, so a later vendor such as S3 is a new adapter class wired in one place. See [task 08](issues/08-gcs-storage-adapter.md).

| Record | Responsibilities and invariants |
|---|---|
| Document | Stable identity, type, title, and current version. |
| Upload intent | Unique staging key, target or new document type, expiry, and the accepted version ID. Repeated finalization returns the same version. |
| Document version | Unique document and version number, immutable finalized object reference, PDF metadata, parsed text, current extraction status and active attempt reference. |
| Extraction attempt | Claim and lease, timestamps, model, prompt revision and rendered messages, raw response when available, outcome and failure information. |
| Field result | Unique version and field key, typed value with verified quote or a gap with reason. |
| Review | Approval or correction, note, and provenance for a carried review. A carried approval retains the value the human approved. |

### Upload boundary

On Google Cloud Storage, sign a browser-reachable V4 URL and allow the web origin through the bucket's CORS rule. The local emulator accepts unsigned uploads from any origin, so local runs rely on finalization's expiry check and on a bucket port bound to `127.0.0.1`. Server-side storage operations use an internal Compose endpoint. Finalization verifies the staged upload and snapshots it to a server-only immutable object reference. Verify the finalized bytes so a reused signed URL cannot change the PDF that gets processed. Commit the version as queued with the intent link in one Postgres transaction and return `202 Accepted`. Reuse this acceptance boundary for multipart. Expire abandoned staging uploads and reconcile unreferenced final objects. Verify durable references before cleanup when a commit outcome is uncertain. Seed through the same durable queue boundary.

### Extraction boundary

The durable queued version is the recovery source for the handoff to BullMQ. A startup and periodic reconciler schedules queued versions and recovers expired claims. Queue deduplication is an optimization. A database claim and attempt ownership check protect correctness. Successful publication commits results, carry-over reviews and the terminal state together. A stale attempt may finish computation, but its result cannot commit. Failed extraction is visible and retryable. A gap on one field still allows the version to complete.

Use the existing versioned prompt builder with full PDF text and field definitions as input. Retain the exact text used by the model. Compare evidence by quote text and field key independently of page position. Carry forward only when both versions have verified evidence and a prior review exists. If an unchanged quote yields a different model value, preserve the reviewed value and its provenance, and keep the new model value separately visible.

## Verification seams

- **Unit checks:** Prompt request round-trips text unchanged, including line breaks. Validate typed output, missing fields, invalid quote gaps, and unchanged or changed evidence. A model stub can produce deterministic invalid responses.
- **Integration checks:** Use real PostgreSQL, Redis and local bucket. Exercise the browser's direct upload, repeated and concurrent finalization, private version references, multipart routes, duplicate delivery, stale attempts, failure, retry, worker termination, and a Redis flush. Use a deterministic provider for controlled failures.
- **Browser smoke:** Use the signed URL from the actual browser, open the matching version's PDF, complete an approval and correction, upload invoice v2, and observe three carried and two pending.
- **Live model smoke:** With a server-side key, verify the four fixtures, including multiline lease quotes and the market report's missing median household income. Keep deterministic tests runnable without a paid key.

## Scope and remaining checks

Local Compose is the delivery target. Scanned PDFs with no text layer get a visible failure. OCR, automatic classification, PDF coordinate highlighting, and cloud deployment are outside this scope. Verify the local storage emulator's browser-facing uploads, CORS, and persistence. Exact retry intervals, lease duration, and upload limits are implementation settings. Document their selected values and test the behaviors they protect.

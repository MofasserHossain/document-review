# Document Review

A local PDF extraction and review app for invoices, leases and market reports. A worker extracts each field with an LLM and keeps a value only when its quote is found in the PDF's text. A reviewer approves or corrects each value. When a revised PDF arrives, reviews whose evidence didn't change carry forward. The original assignment is in [docs/assignment-brief.md](docs/assignment-brief.md).

## Run locally

1. Copy `.env.example` to `.env` and set `OPENAI_API_KEY`. Only the worker receives the key. `OPENAI_MODEL` selects a model with structured output, and `OPENAI_API_URL` selects another OpenAI-compatible provider.
2. Run `docker compose up --build` from the root. Setup applies the Prisma migrations, creates the private bucket and seeds version 1 of the three sample documents.
3. Open `http://localhost:3000`. The list shows each document's extraction status and review state.
4. Open the invoice. Its five fields sit beside the PDF, each with its source quote. Approve or correct all five.
5. Use **Upload revision** to upload `fixtures/documents/invoice-001.v2.pdf`. Three reviews carry over. The due date and total return to pending, with their version 1 values and reviews shown beside them.

If port 3000 or 9000 is already in use, choose others, for example `REVIEW_WEB_PORT=3001 REVIEW_BUCKET_PORT=9001 docker compose up --build`, and open the web port you chose.

Without a key, upload submissions and extraction retries return setup instructions. Queued extraction waits for the worker. After setting the key in `.env`, run `docker compose up -d web worker` and reload the page. Uploads over 10 MiB are rejected. The worker sends all pages of a text-layer PDF in one request, up to 50 pages, 1 MiB of text and 15 seconds of parsing. A PDF beyond these limits, or with no readable text, fails with a specific message.

To reset local data, run `docker compose down -v`. It deletes the `take-home-assignment_postgres` and `take-home-assignment_gcs` volumes: every document, version, review, extraction attempt, upload record and stored PDF. The next `docker compose up` migrates an empty database and seeds the three samples again. Migrations are additive, so an existing database upgrades in place without a reset.

## PDF storage

PDFs are stored in Google Cloud Storage. Local Compose runs [fake-gcs-server](https://github.com/fsouza/fake-gcs-server) as its `bucket` service, with a persistent volume, so `docker compose up` needs no Google account.

The browser requests an upload intent, sends the PDF to the bucket with the URL, method and headers in the response, then finalizes with the upload ID. The API validates the staged bytes and saves a separate version object before it commits `queued` in Postgres. The worker reads that version's object from the bucket. Multipart uploads remain supported for API clients.

The storage code in `packages/core` keeps the vendor behind one interface:

- `StorageProvider` holds the app's storage rules: the PDF content type, the 10 MiB read limit, the 30-second read deadline and the `pdf/` prefix that the orphan sweep lists.
- `StorageAdapter` is the interface a bucket vendor implements. `GcsStorageAdapter` is the only code that imports the Google SDK. On Google Cloud Storage it returns a V4 signed `PUT` URL. On the emulator, which does not verify signatures, it returns the media upload `POST` URL.
- `getStorage()` in `packages/core/src/storage.ts` builds `new StorageProvider(new GcsStorageAdapter(...))` once per process for the web app and the worker. Another vendor needs its own `StorageAdapter` class passed in there, and no caller changes. Existing PDFs must be copied to the new bucket with the same keys before switching.

| Variable | Local Compose | Production |
|---|---|---|
| `GCS_EMULATOR_ENDPOINT` | `http://bucket:4443`, for the web app and worker | Unset |
| `GCS_EMULATOR_PUBLIC_ENDPOINT` | `http://localhost:9000`, or the port `pnpm dev` chose, for the browser | Unset |
| `GCS_BUCKET` | Unset, so the emulator uses `documents`, which setup creates | Required: an existing private bucket |
| `GCP_PROJECT_ID` | Unset, so the emulator uses `local-review` | Optional |
| `GCP_SERVICE_ACCOUNT_KEY` | Ignored | Base64 service-account JSON, or unset for Application Default Credentials |

Local runs need none of these in `.env`. Compose sets the emulator values, `pnpm dev` sets the browser endpoint for its port, and the e2e suite sets all five so it never reaches a bucket named in `.env`. Outside the emulator, a missing `GCS_BUCKET` stops setup with `Set GCS_BUCKET to the private bucket that stores PDFs.`, because bucket names are global and a default could name someone else's bucket.

A production bucket needs:

- A CORS rule that allows `PUT` with `Content-Type` from the app's origin. Apply `[{"origin": ["https://review.example.com"], "method": ["PUT"], "responseHeader": ["Content-Type"], "maxAgeSeconds": 3600}]` with `gcloud storage buckets update gs://<bucket> --cors-file=cors.json`.
- An identity that can read, write, list and delete objects, and sign URLs. A service-account key signs locally. Application Default Credentials sign through the IAM `signBlob` API, which needs the Service Account Token Creator role on that service account.
- A lifecycle rule that deletes stale `staging/` objects.

Setup checks that the production bucket's objects can be listed and never creates the bucket. To run the local stack against a real bucket, export `GCS_EMULATOR_ENDPOINT=` (empty), `GCS_BUCKET`, `GCP_PROJECT_ID` and `GCP_SERVICE_ACCOUNT_KEY="$(base64 < key.json | tr -d '\n')"` before `docker compose up`, and allow `http://localhost:3000` in the bucket's CORS rule. The emulator can't check signatures, CORS or IAM, so smoke-test one upload and one PDF preview against the real bucket before relying on it.

## Development

Docker installs the dependencies, applies Prisma migrations and initializes storage before it starts Next.js and the watched worker.

```sh
pnpm dev               # Configured model provider, no seeding
pnpm dev --seed        # Seed the three v1 fixtures
pnpm dev --mock        # Deterministic provider, no API key
pnpm dev --mock --seed # Deterministic provider and fixtures
```

The launcher prints the URL. It prefers port 3000 for the app and 9000 for the bucket, and tries the next free port if either is busy. Existing data is kept. Use Ctrl+C to stop, and rerun after dependency or migration changes. Compose definitions live in `devservices/`. A root `docker compose up` seeds the fixtures by default.

## Layout

| Package | Role |
|---|---|
| `apps/web` | Next.js review UI, the REST API route handlers, and the end-to-end suite in `e2e/` |
| `apps/worker` | BullMQ worker that claims a version, parses it with Poppler, calls the model, validates the result and publishes it |
| `packages/core` | Prisma 7 client and migrations, PDF storage behind a Google Cloud Storage adapter, evidence matching and review rules |
| `packages/tsconfigs`, `packages/oxlint-configs` | Shared compiler and lint settings |

Inside `apps/web/src`:

- `app/` holds the pages, which are Server Components, and the route handlers.
- `components/` holds the UI.
- `queries/` holds the TanStack Query hooks for each API resource.
- `hooks/` holds the other hooks, `context/` the providers, and `lib/` plain helpers and server modules.

The web app and the worker are separate processes. A slow or failing model never blocks an upload or a review, and the worker can restart on its own. The rules both sides must agree on (how evidence is matched, when a review carries over and how progress is counted) live once in `packages/core`. Turborepo runs build, lint, typings and tests for each package. The core build generates the Prisma client the other tasks depend on.

## Schema

Each `Document` has one `DocumentVersion` per uploaded PDF. Each version has one `ExtractedField` per expected field, and each field has at most one `FieldReview`. When a review carries over, the new version's field gets its own copy of the review, with `carriedFrom` naming the review it was copied from, so every version keeps its own reviews. A version also keeps all its `ExtractionAttempt` rows, and an accepted `UploadDocument` links to the version it created.

| Table | Holds | Why |
|---|---|---|
| `Document` | Type and title | A stable identity across revisions |
| `DocumentVersion` | Number, immutable PDF key, parsed text, status, active attempt and lease | One row per uploaded PDF. Old versions stay queryable, and version N's evidence is always checked against version N's own text. |
| `ExtractionAttempt` | Rendered prompt, raw model response, model and outcome | Every try is kept for debugging, including interrupted and failed ones |
| `ExtractedField` | Field, typed value and exact quote, or a gap reason | Unique per version and field, so repeating an extraction can't duplicate values |
| `FieldReview` | Decision, reviewed value, note and the review it was carried from | Kept apart from the model's value, so a correction sits beside the extraction and both stay visible |
| `UploadDocument` | One upload attempt: staging key, status, failure reason, expiry and dismissal | Keeps an audit record of failed uploads, which create no version |

## Extraction and consistency

Postgres is the system of record. An accepted upload commits its version as `queued`, and the web app never talks to Redis. Every two seconds, the worker's reconciler adds queued versions to BullMQ, using the version ID as the job ID. It also requeues any version whose lease has expired. Redis only distributes work, so a lost or duplicated job is harmless.

- **Claim:** a worker moves a version from `queued` to `extracting` in one conditional update and records an attempt. It holds a 30-second lease and renews it every 10 seconds. A second delivery of the same job finds nothing to claim.
- **Publish:** fields, carried reviews and the `extracted` status commit in one transaction, and only while the attempt still owns the version. A stale attempt may finish its work, but it can't publish.
- **Failure:** a parsing or model error stores `failed` with its reason, and Retry queues the same version again. Rate limits and provider server errors are retried three times before that.
- **Restart:** stopping the worker alone sends SIGTERM. The worker aborts its model call and returns the version to `queued` at once. `docker compose restart` stops Postgres at the same moment, so that hand-back usually can't be written, and a killed worker can't write it at all. In both cases the 30-second lease expires and the reconciler requeues the version. In a live check, an invoice interrupted by `docker compose restart` was extracted 33 seconds after upload. An attempt that runs longer than three minutes fails.
- **Redis loss:** after a flush or an outage, the next pass re-enqueues queued versions from Postgres. Extracted values, reviews and visible failures are unaffected.
- **Postgres loss:** requests fail with a JSON error until Postgres returns. Values and reviews commit in single transactions, so none is half-written. The worker can't renew its lease or publish, so the interrupted version's lease expires and the reconciler requeues it once Postgres is back.

Upload expiry and storage cleanup run independently of extraction dispatch. The worker sweeps final PDF objects older than 24 hours and deletes them only if no version references their storage key. Multipart clients can send a UUID in `Idempotency-Key` and reuse it for a retry of the same submission. Replaying an accepted request returns its existing version, and reusing the key for another PDF or target returns 409. The browser reuses the key when retrying a network or server error within the same dialog.

## Decisions

| Decision | Choice | Why |
|---|---|---|
| API framework | Next.js route handlers | One deployable serves the UI and API from the same origin. The separate worker carries the slow, failure-prone work. |
| Status updates | Home fetches one cursor page of documents. A separate lightweight query polls every two seconds while a version is queued or extracting and refreshes the document page when processing settles. Load or refocus Home to discover external uploads when idle. Review detail polls every two seconds during extraction. | Keeps status current without polling document history. |
| Client data | Pages are Server Components, and the review page reads only the document's title on the server. Lists, statuses, fields and uploads load through TanStack Query hooks in client components. Every write refetches instead of updating optimistically. | Static markup ships no JavaScript, and a title never changes. Everything that changes during extraction and review shares one cached query per resource. The server computes progress and carry-over, so the browser never repeats those rules. |
| Upload flow | One React Query mutation requests an upload intent, sends the PDF to the bucket, and finalizes the upload. It shows errors inline and closes on success. The flat document list shows one row per document. The version and status columns update on that row as the current version changes. | Keeps the document in the same list from acceptance through review. |
| Corrections | A review sits beside the model's value | Reviewers and audits can see both. The effective value is `reviewedValue`, falling back to `value`. |
| Correction format | Checked against the field's type, then stored in the same form as an extracted value | `$1,985.00` becomes `1985.00` and `4.2%` becomes `4.2`, so a corrected value compares and exports like an extracted one. An impossible date or a non-numeric amount is rejected with a message for that type. |
| Request validation | Zod schemas in `apps/web/src/lib/schemas.ts`, shared by every route handler and by the React Hook Form forms | One definition describes what the API accepts, and the browser shows the error the server would return before anything is sent. Malformed input returns 400 and names each failing field. Limit and state errors keep 404, 409, 410, 413 and 422. |
| Revision during extraction | Rejected with `409 Conflict` | A revision always compares against a finished version, so carry-over stays deterministic. |
| Revision while fields are pending | Accepted. Reviewed fields carry over when their evidence is unchanged, and pending fields stay pending in the new version. | A revision arrives when the client sends it. Blocking it would make reviewers approve values that are about to be replaced, and nothing already reviewed is lost. |
| Parsed text | Stored per version | An old version's evidence stays checkable and visible against its own text after newer versions exist. |
| Evidence | The quote must match the stored text character for character, except that runs of whitespace may differ. A space may match a line break but never a page break. The stored evidence is the exact source passage. | A live run showed models rewrite PDF line wrapping, quoting `twenty-four (24)\nmonths` as `twenty-four (24) months`. Requiring every other character still rejects invented quotes. The prompt sends the document text unescaped, because JSON-escaped text led the model to copy `\"` into its quotes. |
| Unchanged evidence | Compared with the latest extracted earlier version. A review carries over when both versions found the field and the values match (amounts as numbers, text ignoring case and spacing). The quotes must also match after collapsing whitespace, or each version's quote must occur in the other version's text. | A live run showed models quote an unchanged field with more or less context from run to run, such as the vendor alone and then with its address. Comparing only the quotes sent that field back to review. Finding each quote in the other version's text ignores position, inserted paragraphs and reflowed layout, and a quote taken from new text still counts as changed. A different value never carries an approval, and gaps never carry over. If the comparison is wrong, the cost is an extra review, never a trusted changed value. A failed revision is skipped, so its successor still carries reviews forward. |
| Progress counts | Pending, approved, corrected and carried over are separate counts | A carried review counts once, as carried over. |
| Old versions | Read-only. Reviewing a superseded version returns 409. | History stays the record that later versions carried from. |
| Upload outcomes | Signed and multipart attempts are recorded. The upload form shows the API error inline. | A rejected PDF or interrupted signed transfer creates no version. |
| Storage mode | A set `GCS_EMULATOR_ENDPOINT` selects fake-gcs-server. Without it, the adapter uses Google Cloud Storage. `NODE_ENV` plays no part. | `NODE_ENV` describes the build, not the bucket. The reviewer's `docker compose up` runs a production build without a Google account. Under `pnpm dev` the web app runs in development while the worker has no `NODE_ENV`, so a mode switch would split them across two stores. |

The document list returns `{ documents, nextCursor, prevCursor }`, defaults to 10 results and accepts integer limits from 1 to 50. Pass `nextCursor` as `lowerCursor` or `prevCursor` as `upperCursor`. Home uses these API cursors for **Next** and **Previous**. Documents are ordered by creation time and ID. `GET /api/documents/processing` returns queued, extracting and failed latest versions without review data for status tracking.

## Verification

- `pnpm verify` runs lint, typings, Knip, formatting, unit tests and the build as separate checks. Lint and typings also cover the end-to-end suite.
- `pnpm test:e2e` runs the Playwright suite in `apps/web/e2e` through Turbo, and needs no provider key.
  - Global setup builds a uniquely named Compose project on free local ports, with real Postgres, Redis, fake-gcs-server storage and a deterministic model, then waits for the seeded samples. Global teardown removes the project, its volumes and its image.
  - The first run builds the image from scratch, which downloads every dependency and can take more than 10 minutes. Later runs reuse Docker's cache.
  - The 42 tests run one at a time, because several kill the worker, flush Redis or restart the stack.

  | File | Covers |
  |---|---|
  | `seed.spec.ts` | Version 1 of each sample, multi-line evidence and the missing-income gap |
  | `uploads.spec.ts` | Signed and multipart uploads, upload limits, and failed, expired and dismissed uploads |
  | `extraction.spec.ts` | Evidence on a later page, the page limit, unparseable PDFs, invented quotes, and provider failure and retry |
  | `revisions.spec.ts` | v2 carry-over, carry-over when the model quotes unchanged fields differently, carry-over after a failed revision, a corrected gap returning to pending, two simultaneous revisions, 409 during extraction, read-only history |
  | `recovery.spec.ts` | A worker kill with a Redis flush and full restart, `docker compose restart` mid-extraction, duplicate jobs, a worker stop, a Redis outage, a Postgres outage and a bucket restart |
  | `validation.spec.ts` | Malformed IDs, queries and bodies, and corrections checked and stored by field type |
  | `review-ui.spec.ts` | The server-rendered review title. Chromium checks tagged `@browser`: a walkthrough of form validation, upload errors, review, revision, history and gaps; the 404 and error pages; polling that stops when idle and pauses in a hidden tab; missing OpenAI configuration; recovery after a failed review load; `?version=` across a reload; field cards that save on their own; and discovery of an external upload and its clickable row through extraction and revision |

- `pnpm test:integration` runs the same suite without the `@browser` walkthrough.
  - To run one area, use `pnpm --filter @review/web e2e:test --grep recovery`.
  - Set `E2E_KEEP=1` to keep a failed run's stack for inspection.
  - The browser test needs Chromium. Run `pnpm --filter @review/web exec playwright install chromium` once, or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to your Chrome binary.
- `pnpm test:smoke` runs `apps/web/e2e/live` against a stack that is already running with a real provider key. It targets `http://localhost:3000` unless `REVIEW_URL` is set. It makes live model calls for signed uploads, concurrent finalization, review, v2 carry-over, read-only history and a multipart upload. Its documents stay in that stack.

## Cut and next

- OCR for scanned PDFs, quote highlighting inside the PDF, automatic document classification and cloud deployment are out of scope. The split view uses the browser's PDF viewer, with a link to open the file.
- Prefetch the document list and detail on the server and hand them to TanStack Query with `HydrationBoundary`, so the first paint has data. The route handlers' Prisma queries would move into shared server functions.
- Give the model a per-field structured-output schema, so the provider enforces each value's type.
- Move the document and field type definitions into `packages/core`. Today the web schemas and the worker's extraction schema each declare them.
- Retry staging deletions that fail after upload finalization or expiry.
- Keep a history of review decisions. Today a new decision replaces the previous one on the same field.
- On shutdown, retry the hand-back until Postgres returns, and log it when the hand-back fails. Then `docker compose restart` would requeue interrupted work in seconds instead of after the lease. Today a failed hand-back is silent.

## At 10,000 documents

- Index the ordering columns used for document pagination and measure the processing-list query as document volume grows.
- Reconcile in bounded batches using a partial index on queued and expiring versions. Run several workers, all claiming through the same conditional update.
- Rate-limit model calls per provider, and add retention policies for attempts and upload records.
- Track queue lag, attempt duration, failure reasons and the rate of false gaps for each model.
- Serve PDFs from the bucket through short-lived signed URLs instead of through the web app.

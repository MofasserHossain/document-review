---
{
  "schema_version": 1,
  "id": "08-gcs-storage-adapter",
  "status": "review",
  "execution": "afk",
  "review": "human",
  "blocked_by": []
}
---
# Store PDFs in Google Cloud Storage behind one adapter

## Context

On 2026-11-28 the user asked for PDF storage built from classes and design patterns, so the bucket vendor can change without changing upload, review or worker logic. An earlier session on the `storage-provider-signed-uploads` branch ran out of credits midway. It had added S3 and GCS implementations selected by `STORAGE_PROVIDER`, a Compose override for fake GCS, and moved the browser to the signed-upload flow. Its replaced files are kept outside the repository, not committed.

## Requirements covered

[R1](../spec.md#requirements), amended on 2026-11-28, and the user's storage requests of the same day.

## Decisions

Settled with the user on 2026-11-28:

- **One adapter, for Google Cloud Storage.** S3, RustFS, the AWS SDK and the `STORAGE_PROVIDER` switch are removed.
  - Why: the user plans Google Cloud only for now, and `packages/core` should depend on one storage SDK. S3 can return later as another adapter.
- **`new StorageProvider(new GcsStorageAdapter(config))`.**
  - `StorageAdapter` is the interface a vendor implements: sign an upload, read, write, delete, list and check the bucket.
  - `GcsStorageAdapter` is the only code that imports `@google-cloud/storage`. It turns the SDK's 404 into `StorageObjectNotFoundError`.
  - `StorageProvider` holds the app's storage rules and receives its adapter through the constructor.
  - `getStorage()` in `packages/core/src/storage.ts` is the composition root and builds the provider once per process. A new vendor means a new adapter class passed in there.
  - Why: the Adapter and Bridge patterns in the user's design-pattern notes. Callers depend on `StorageProvider`, never on a vendor SDK.
- **fake-gcs-server replaces RustFS in the main Compose file**, with no override file. Requested by the user on 2026-11-28.
- **The environment selects the emulator or a real bucket**, following Spensa's `GCP_PROJECT_ID` and base64 `GCP_SERVICE_ACCOUNT_KEY`.
  - A set `GCS_EMULATOR_ENDPOINT` selects the emulator.
  - Production leaves it unset and uses the key or Application Default Credentials.
- **Emulator uploads go to its media upload API by `POST`.**
  - The emulator does not verify signatures, and local Compose has no service account to sign with.
  - Production returns a V4 signed `PUT`.
  - The browser follows the method and headers in the upload intent either way.

Settled with the user later on 2026-11-28, after the user asked whether `NODE_ENV` could choose the emulator:

- **The emulator variable chooses the store, never `NODE_ENV`.**
  - Why: the reviewer's `docker compose up` runs a production build without a Google account. Under `pnpm dev` the web app runs in development while the worker has no `NODE_ENV`. A mode switch would also still need the emulator's addresses from config.
- **Outside the emulator, `GCS_BUCKET` is required.** Compose no longer supplies `documents`. Only the emulator defaults to it.
  - Why: bucket names are global, so a default could name someone else's bucket.
- **The emulator ignores `GCP_SERVICE_ACCOUNT_KEY`**, so a placeholder value can't stop a local run.
- **`.env.example` lists only commented production settings.** It no longer shows `GCS_EMULATOR_ENDPOINT=`.
- **The e2e suite and `pnpm dev` set their own storage values.**
  - The suite sets all five variables, because its orphan-sweep test deletes unreferenced PDFs and must never reach a bucket named in `.env`.
  - `pnpm dev` sets the browser endpoint for the port it chose.
  - Why: a storage line in `.env` overrode the chosen port, and could have pointed the suite at a real bucket.
- **No rename to `STORAGE_EMULATOR_HOST`.** The user approved it as an option, but it was skipped. The SDK reads that variable itself and treats an empty value as an emulator at `https:` with authentication off. An empty value is how the local stack is pointed at a real bucket.

## Acceptance criteria

- [x] `packages/core` depends on `@google-cloud/storage` and on no `@aws-sdk` package. The lockfile has no `@aws-sdk` entry.
- [x] `StorageProvider` receives a `StorageAdapter` through its constructor. Only `gcs-storage-adapter.ts` imports the Google SDK, and every caller goes through `getStorage()`.
- [x] A missing object fails with `StorageObjectNotFoundError` and an oversized read with `PdfTooLargeError`. The web app no longer matches S3 error names or messages.
- [x] `docker compose up` starts fake-gcs-server as `bucket` with a persistent volume. Setup creates the bucket and seeds the samples.
- [x] Production signing returns a V4 signed `PUT` that signs `Content-Type`. This is verified offline with a throwaway key.
- [x] The e2e suite passes on the fake GCS stack. It covers the browser's direct upload and CORS preflight from two origins, replay safety, the orphan sweep, persistence across a bucket restart and the browser upload walkthrough.
- [x] The README, `.env.example` and spec describe Google Cloud Storage only.
- [x] Outside the emulator, a missing `GCS_BUCKET` fails with `Set GCS_BUCKET to the private bucket that stores PDFs.` With the emulator, an empty bucket means `documents` and any service-account key is ignored.
- [x] The e2e stack uses its own emulator, port and bucket even when `.env` sets storage variables. The full suite passes with the developer's `.env` in place.

## Verification

- Unit: `pnpm --filter @review/core test`.
- Static: `pnpm lint`, `pnpm typings`, `pnpm knip` and `pnpm format:check`.
- Build: `pnpm --filter @review/web build`.
- End to end: `pnpm test:e2e`.
- Final: `pnpm verify`.

## Scope

In scope:

- The storage code in `packages/core` and its callers in the web app and worker.
- Compose, the e2e helpers and tests, the README, `.env.example` and the spec.

Out of scope:

- A smoke test against a real Google Cloud Storage bucket. It needs the user's project, bucket CORS rule and credentials.
- Serving PDFs to the browser through signed read URLs.

## Evidence

Verified on 2026-11-28 against the working tree on `storage-provider-signed-uploads`, uncommitted.

| Criterion | Check | Observed |
|---|---|---|
| One storage SDK | `packages/core/package.json` and the lockfile | `@google-cloud/storage` is the only storage dependency. The lockfile has no `@aws-sdk` entry. |
| Injected adapter | Source review, typings and Knip | `StorageProvider` receives a `StorageAdapter` through its constructor. Only `gcs-storage-adapter.ts` imports the SDK, and the seven callers use `getStorage()`. |
| App errors | Core unit tests and e2e | A 20 MiB object fails with `PdfTooLargeError` after its 11th 1 MiB chunk, with the read closed. The orphan sweep test gets `StorageObjectNotFoundError` from the GCS adapter. An early finalize returns 409 through the Next.js bundle. |
| Compose | e2e setup, seed and bucket restart tests, and the user's local stack | fake-gcs-server runs as `bucket`. Setup created the bucket and seeded the samples, and PDFs survived a bucket restart. On the user's `pnpm dev` stack, the three fixtures were stored as `application/pdf` with their file sizes, and each preview returned 200. |
| Production signing | Core unit test with a throwaway key | The upload is a V4 `PUT` to `https://storage.googleapis.com/documents/staging/abc`, with `X-Goog-SignedHeaders=content-type;host` and `X-Goog-Expires=300`. |
| e2e on fake GCS | `pnpm test:e2e`, then `--grep @browser` with the installed Chrome | 29 tests passed. The 12 `@browser` tests could not launch, because Playwright 1.65.1 expects Chromium 1255 and the cache has 1248. They passed with `PLAYWRIGHT_CHROMIUM_EXECUTABLE` set to Google Chrome, for 41 of 41. |
| Docs | README, `.env.example` and spec | Each describes Google Cloud Storage only. The spec records the user's amendment. |

Other results:

- `pnpm verify` passed on the host: lint, typings, Knip, formatting, 39 unit tests (18 core, 14 web, 7 worker) and the build.
- fake-gcs-server 1.52.3 applies `maxResults` but never returns `nextPageToken`. The adapter lists without a page size, so the emulator returns everything at once while real GCS pages by token.
- At the user's request, the local database was emptied and reseeded. The live model then extracted the invoice and lease with 5 of 5 fields, and the market report with 5 of 6, leaving the expected `median_household_income` gap.
- Bucket and key rules, after the `NODE_ENV` discussion:
  - Unit tests: a missing bucket outside the emulator fails with the new message, with no variables or with empty ones. In emulator mode, a placeholder key is ignored and an empty bucket means `documents`.
  - The user's running worker container, with the new code mounted, gave the same results. In emulator mode, with `GCS_BUCKET` empty and a placeholder key, it read the seeded invoice's 1624 bytes. With the emulator off and no bucket, it stopped with the message.
- The isolated e2e stack: `docker compose config` with the suite's variables resolved the browser endpoint to the suite's port. The user's `.env` sets it to `localhost:9000`, and set values, including empty ones, override `.env`.
- The full `pnpm test:e2e` run with the installed Chrome passed 41 of 41 in one run, with the user's `.env` storage lines in place. `pnpm verify` passed again: 40 unit tests (19 core, 14 web, 7 worker) and the build.
- Code review against `main` (`a55fb61`) found three Spec issues and no Standards breach:
  - Fixed: the message of `StorageObjectNotFoundError` named the object key. A worker failure reason could carry it to the API. The key is now a property for server logs, and a unit test checks the message.
  - Fixed: spec R2 and the architecture section still described signed, origin-limited uploads for the local stack. They now describe the emulator's unsigned uploads, which finalization's expiry check bounds.
  - Not changed: a failed browser transfer stays `UPLOADING` until the expiry sweep records a generic reason. PR #4 removed the upload cards, so no screen shows it, and a retry in the dialog reuses the same attempt.
- Browser tests with Playwright's own Chromium, after installing the build Playwright 1.65.1 expects:
  - The default headless shell has no PDF viewer, so the review page's PDF frame never loaded. The loading-placeholder test failed, with 40 of 41 passing.
  - The e2e config now uses full Chromium in headless mode (`channel: 'chromium'`). On the user's stack, the PDF placeholder cleared with Playwright's Chromium 159 and with Chrome 158 through `PLAYWRIGHT_CHROMIUM_EXECUTABLE`. It never cleared with the headless shell.
- At the user's request, the worker builds its `StorageProvider` once, when it creates the extraction processor, and reads the PDF into a variable before parsing it. A storage misconfiguration now stops the worker at startup.
- Final checks on the committed revision: `pnpm test:e2e` passed 41 of 41 with Playwright's Chromium and no override. `pnpm verify` passed, with 40 unit tests and the build.
- Not verified: signing, CORS and IAM against a real Google Cloud Storage bucket.

## QA, 2026-11-28

Revision: the working tree on `storage-provider-signed-uploads`, uncommitted, on base `a55fb61`. Diff fingerprint `756c06e5555ae686`, after the code review fixes. The built image's storage files matched the working tree.

Environment: a fresh root `docker compose up --build` as the separate Compose project `review-qa`, on web port 3100 and bucket port 9100. It used the live model from `.env` (Groq `openai/gpt-oss-20b`) and the Chromium build 1255 for Playwright. The user's dev stack was not touched.

| Criterion | Check | Expected | Actual | Status |
|---|---|---|---|---|
| R1: one root `docker compose up` with fake GCS | Start the fresh project from the repository root | Every service starts. `bucket` is fake-gcs-server with a persistent volume. Setup exits 0, creates `documents` and seeds three PDFs. | `review-qa_gcs` was mounted at `/storage` and setup exited 0. The bucket held three `fixtures/…/1.pdf` objects as `application/pdf`, at the fixtures' sizes. | Passed |
| One storage SDK | List the packages in the built image | No `@aws-sdk` package; the GCS SDK present | 0 `aws-sdk` entries and 1 `@google-cloud/storage` | Passed |
| Seed extraction, live model | Read the three seeded documents | Each is extracted, and the market report is missing median household income | Invoice 5 of 5, lease 5 of 5, market report 5 of 6 with the `median_household_income` gap | Passed |
| README walkthrough in Chromium | Open the list and the invoice review, approve all five fields, upload v2 through the dialog | The fields sit beside the PDF. The revision goes straight to the bucket and v2 extracts. | 3 rows, and the PDF returned 200 `application/pdf`. The review completed. The revision was `POST :9100` → 200 and finalize → 202. v2 extracted, and the v1 and v2 PDFs returned 1,624 and 1,718 bytes, matching the fixtures. | Passed |
| New upload from Home in Chromium | Upload a lease through **Upload PDF** | The PDF goes straight to the bucket and the row reaches Extracted | `POST :9100` → 200, finalize → 202, and the row showed Extracted, In review · 5 pending | Passed |
| Missing staged object | Finalize before sending the PDF | 409 `Upload the PDF before finalizing.` | 409 with that message | Passed |
| Oversized staged PDF | Send 11 MiB beginning with `%PDF-` to the intent URL, then finalize | 413 `PDF exceeds 10 MiB.` | 413 with that message. The staged object remained: see task 09. | Passed, defect filed |
| Object key stays server-side | Stop the worker, accept an upload, delete its object, start the worker | The version fails with a message that names no key, and the log keeps the key | The version failed with `The PDF is missing from storage.`, and the API body contains neither its key nor `pdf/`. The worker log shows `key` and the cause `ApiError: Not Found`. | Passed |
| Bucket rules | Run setup alone with `GCS_EMULATOR_ENDPOINT=` and no bucket, then with the emulator and a placeholder key | Exit 1 with the message, then exit 0 | Exit 1 with `Error: Set GCS_BUCKET to the private bucket that stores PDFs.`, then exit 0 | Passed |
| R1 persistence | `docker compose down` without `-v`, then `up -d` | The documents and PDFs remain | 5 documents and 6 objects before and after. The invoice v1 and v2 PDFs were unchanged. | Passed |
| Production signing | Sign against a real bucket | A V4 `PUT` that a real bucket accepts | Not performed: it needs a Google Cloud project. The offline unit test covers the signed URL. | Not performed |

Remaining manual checks:

- Upload and preview against a real Google Cloud Storage bucket, which covers signing, CORS and IAM.
- Visual PDF rendering in a headed browser. Headless Chromium has no PDF viewer, so the panel was blank. The PDF responses themselves were checked.

Defects and observations:

- [Task 09](09-rejected-upload-staging-cleanup.md): a rejected finalization leaves its staged object in the bucket. The behavior predates this task and is outside its criteria.
- README step 5 with a live model: v2 carried 2 reviews over and left 3 pending, not 3 and 2. The model quoted the vendor's address lines in v2 only, so the unchanged-evidence rule kept the vendor pending. Extraction and carry-over code are unchanged here, and an earlier live run (task 05) got 3 and 2. The deterministic suite still asserts 3 and 2.

Verdict: accepted for this task's criteria. The real-bucket check stays pending until a Google Cloud project is available.

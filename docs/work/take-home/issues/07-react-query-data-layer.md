---
{
  "schema_version": 1,
  "id": "07-react-query-data-layer",
  "status": "review",
  "execution": "afk",
  "review": "human",
  "blocked_by": []
}
---
# Fetch through TanStack Query, with pages as server components

## Context

On 2026-11-27 the user asked to move the web app's API calls to TanStack Query (React Query), so that page and component code is cleaner. The change applies to every page in `apps/web`: `/` and `/review/[id]`.

Both pages are client components today, and each fetches its own data:

- A `useEffect` polls with `setTimeout`, a `cancelled` flag and a `refreshKey` counter.
- On the review page, every write goes through one `mutate(url, data)` function with a page-wide `saving` flag.

The review detail retains the two-second extraction polling from the README. The final upload decisions below change home-page polling.

## Requirements covered

The user's request of 2026-11-27. The [R5](../spec.md#requirements) behavior stays the same: the document list, the review screen, polling of active extractions and retry.

## Decisions

Settled while grilling on 2026-11-27:

- **Scope: queries and a component split.** Fetching, polling and writes move into query and mutation hooks, and page sections become components that own their own data.
  - Why: today the pages mix fetching, timers, request state and markup. The review page alone is 285 lines.
- **Pages are Server Components.** No `page.tsx` has `'use client'`.
  - A page renders its static parts itself: headings, description, links and the tab title.
  - It places client components, or further server components, for the interactive and live parts.
  - Why: this is current Next.js App Router practice. `'use client'` stays at the leaves, and static markup ships no JavaScript.
  - Consequence: a server page can't pass callbacks to client components. Behavior such as what happens after an upload is accepted must live in client code.
- **React Query runs only in client components**, and queries fetch in the browser.
- **The server reads only the review page's title.**
  - The home page reads no data, so it stays a static page.
  - The review page reads the document's title from Postgres on the server. The heading and the browser tab show it on first paint, and an unknown or malformed ID renders a 404 page.
  - Fields, statuses and uploads still load and poll in the browser.
  - Why: a document's title is set once, when the document is created, so a title rendered on the server never goes stale. A full prefetch would have to move the route handlers' Prisma queries into shared server functions, and convert dates to match the API's JSON.
- **Load errors behave the same on both pages.**
  - The last loaded data stays on screen with the error.
  - Network and 5xx failures retry every 3 seconds, and a 4xx such as a missing document is not retried.
  - Review detail polls every two seconds during extraction. The upload list polls every four seconds while it tracks a transfer or extraction.
  - A query refetches once when the tab regains focus.
  - Why: today the home page recovers by itself after a database outage, but the review page stops until the reviewer reloads. Retrying a missing document can't succeed.
- **Writes refetch instead of updating optimistically.**
  - After an approve, correction, retry, dismissal or accepted upload, the affected queries are marked stale and refetched.
  - The button stays disabled until the fresh data arrives.
  - Why: the server computes progress and carry-over with the rules in `@review/core`, and copying those rules into the browser could let them drift.

- **The selected version lives in the URL**, as `/review/<id>?version=<versionId>`.
  - Without the parameter, the page shows the current version.
  - An accepted revision clears the parameter, so the new current version shows.
  - Why: several client components need the selection. The URL shares it without a context, React Query keeps one cached request per version, and a reload or a copied link keeps the version.
- **An uploads context provider shares the upload state.**
  - The provider runs the existing upload steps from `useUploads`.
  - Why: the header's upload button and the upload cards below it need the same browser-only state, and a server page can't pass them callbacks. A context needs no new dependency.
  - Amended by the user on 2026-11-27: the provider sits once in the root layout instead of wrapping each page.
    - It reads the review page's document with `useParams()`.
    - Each upload keeps the document it was started for. The cards show only the current page's uploads, and an upload keeps going if the reviewer moves to another page.
- **After an upload, the page stays where it is.** Decided by the user on 2026-11-27, replacing "a new document opens its review page".
  - On the document list, the upload stays in a section above the table until extraction settles. Active cards show only the filename and a spinner. The section is hidden after a successful empty response. The initial request shows a loading state. A failed request shows a retry action and retains the last loaded cards. Transfer failures retain their reason and dismissal action.
  - The upload list API tracks accepted uploads through queued and extracting states and returns only ID, filename, status, failure and document ID. The document table refreshes when a tracked extraction settles and shows the extracted or failed document. It also loads on mount and focus.
  - On a review page, an accepted revision of that document clears the version parameter, so the new current version shows.
- **Global not-found and error pages.** Requested by the user on 2026-11-27.
  - `app/not-found.tsx` serves any unknown address.
  - `app/error.tsx` catches a render error on any page. Its Try again clears the cached API data and retries the route.
  - `app/global-error.tsx` catches a failure in the root layout, which now runs the query and upload providers.
  - The review page keeps its own "Document not found" for a missing document.

- **Each field card owns its actions.**
  - A `FieldCard` client component sends its own approve or correction request and disables only its own buttons while saving.
  - A failed save shows inside that card.
  - Several correction forms can be open at once.
  - Load errors still show in one banner at the top of the page.
  - Why: a card that owns its request needs no shared review context under a server page. The reviewer can keep working on other fields while one saves, and an error appears beside the value it concerns.
- **Code is organized by kind, in top-level folders.** The user amended the first proposal, which put everything under `lib/queries`.
  - `src/queries/` holds the query code for each API resource.
  - `src/context/` holds context providers.
  - `src/hooks/` holds hooks.
  - Components stay in the flat `src/components/`. Plain helpers stay in `src/lib/`.
  - The React Query hooks sit in `src/queries/<resource>.ts`, with that resource's keys, response types, queries and mutations. The files are `documents.ts`, `upload-intents.ts` and `reviews.ts`.
  - `src/hooks/` holds the hooks that don't call the API through React Query: `use-uploads.ts` and `use-selected-version.ts`.
  - `src/context/` holds `query-provider.tsx` and `uploads-context.tsx`.
  - Why: a write stays next to the queries it refreshes.
- **Tests: unit rules and browser checks.**
  - Unit tests cover the polling and retry rules as pure functions.
  - New `@browser` checks, with failures simulated through `page.route`:
    - an unknown document shows a 404 page;
    - `?version=` survives a reload;
    - polling stops once extraction finishes;
    - a failed approve shows its error in its card;
    - the review page recovers on its own after a failed load.
  - The existing walkthrough must still pass.
  - Why: the logic that can break quietly is in the polling and retry rules, which are pure functions. The hooks themselves are exercised in a real browser, without adding a second test runner next to `node --test`.

Proposed with the design and confirmed by the user on 2026-11-27, together with the design as a whole:

- Response types stay hand-written in each `src/queries/<resource>.ts`, with no runtime check of API responses.
- `@tanstack/react-query-devtools` renders in development only.
- Polling pauses while the tab is hidden, which is TanStack Query's default. The refetch on focus catches up when the reviewer returns.
- When an upload running in another window finishes, the document list refetches, so the new document appears without a reload.
- Work happens on the `react-query-data-layer` branch.

## Expected behavior

Both pages are Server Components.

- The home page renders its heading and description on the server.
- The review page renders the document's title, as the heading and the tab title, on the server. It shows a 404 page for an unknown document.

Everything live is a client component that reads through the hooks in `src/queries/`: the document list, upload cards, statuses, fields, version picker and PDF. Polling, retries and refreshes after a write follow the decisions above. No page or component manages timers or refresh counters.

## Acceptance criteria

- [x] `src/app/page.tsx` and `src/app/review/[id]/page.tsx` have no `'use client'`.
  - The build still prerenders `/` as static.
  - The server HTML for `/review/<id>` has the document's title in the heading and in `<title>`.
- [x] An unknown or malformed ID at `/review/<id>` renders a 404 page with a link to the document list. Any other unknown address renders the global 404 page.
- [x] A render error on any page shows the error page. Try again recovers once the cause is gone.
- [x] No component uses `useEffect`, `setTimeout` or a refresh counter to load or poll data. Reads go through the query hooks in `src/queries/`, and writes go through its mutation hooks.
- [x] Polling:
  - Review detail polls every 2 s while a shown version is queued or extracting. The upload list polls every 4 s while it has active items. The document table has no successful-load polling.
  - Polling stops once that work finishes.
  - A hidden tab pauses polling, and focusing the tab refetches once.
- [x] Load failures:
  - The last loaded data stays on screen with the error.
  - Network and 5xx failures retry every 3 s on both pages until a load succeeds.
  - A 4xx is shown and not retried.
- [x] Writes:
  - After an approve, correction, retry, dismissal or accepted revision, affected queries refetch. An accepted new upload refreshes the upload list, and its completed extraction refreshes the table.
  - The button that started the write stays disabled until the fresh data arrives.
  - Nothing updates optimistically.
- [x] Each field card sends its own review request, disables only its own buttons while saving, and shows a failed save inside the card. Several correction forms can be open at once.
- [x] Versions:
  - The selected version is in the URL as `?version=<versionId>`, and it survives a reload.
  - After an accepted revision, the parameter is cleared and the new current version shows.
- [x] Uploads:
  - The uploads provider sits in the root layout and shares the upload state between the upload button and the upload cards.
  - After a new upload, the page stays on the list. A filename and spinner appear above the table through extraction. The new row appears only after extraction settles and the emptied upload section disappears. Initial loading and fetch failures have their own states, with cached cards kept visible after a failed refresh.
  - An upload tracked from another window appears in the table after extraction without a reload.
- [x] Layout:
  - Query hooks are in `src/queries/`, the other hooks are in `src/hooks/`, and the providers are in `src/context/`.
  - `request()` and `RequestError` are in `src/lib/http.ts`, and the polling and retry rules are in `src/lib/polling.ts`.
  - `src/lib/review-client.ts` is gone.
- [x] Tests:
  - The unit tests for the polling and retry rules pass.
  - The new `@browser` checks pass:
    - the document and global 404 pages;
    - the error page;
    - `?version=` after a reload;
    - polling that stops once extraction finishes, and pauses in a hidden tab;
    - a failed approve's error in its card;
    - recovery after a failed load;
    - an upload finished in another window.
  - The existing walkthrough still passes, with the upload assertions exercising the revised flow.
- [x] The README's Decisions table describes the client data approach and the updated polling rules. Its test count and the `review-ui.spec.ts` row are current.

## Verification

- Unit: `pnpm --filter @review/web test`.
- Build: `pnpm --filter @review/web build` lists `/` as static and `/review/[id]` as dynamic.
- End to end, focused: `PLAYWRIGHT_CHROMIUM_EXECUTABLE=<Chrome> pnpm --filter @review/web e2e:test --grep @browser`.
- Final: `pnpm verify` and `pnpm test:e2e`.

## Scope

In scope:

- The `apps/web` pages and components.
- The new `src/queries/`, `src/context/` and `src/hooks/` folders, and the `src/lib` helpers.
- The upload list response and an opt-in document table view that filters active new uploads.
- The e2e suite and the README.

Out of scope:

- Changes to other API responses, the worker and `packages/core`.
- Server prefetching and optimistic updates.

## Evidence

Continuation source: local Claude session `9b3e8d9b-b9fd-4d61-bfe4-4ae524325559`. Claude's 34-test run preceded the final upload-area decisions. Verification below covers the working tree on `react-query-data-layer`, based on `7d871c8`.

| Criterion | Check | Observed |
|---|---|---|
| Server pages and metadata | Production build and review title test | `/` is static, `/review/[id]` is dynamic, and the server response contains the review title in the heading and tab. |
| 404 and route error | Browser tests with an unknown URL, invalid IDs and an injected render failure | Both 404 screens and the retry action passed. |
| Review writes | Browser card isolation and walkthrough | The failing save stayed in its card, two correction forms could open, and a successful save stayed pending through refetch. The walkthrough covered approval, correction and dismissal. |
| Versions and recovery | Browser version, review recovery and walkthrough checks | The selected version survived a reload, the page recovered after a failed load, and the revision kept its carry-over and history. |
| Queries and layout | Source review, lint, typings, Knip and build | Client API reads use the query hooks. Pages are Server Components. Shared helpers and providers are in the agreed folders. |
| Polling and retries | Web unit tests and Chromium | 16 web unit tests pass. The upload area polls every 4 s while active, the document table skips interval polling after a successful load, and review detail polls every 2 s while extracting. The unit tests cover 3 s recovery and 4xx handling. |
| Upload flow | Cross-window polling check and signed-upload walkthrough | The tests verify the spinner, absence of an active upload from the table, reload during extraction, table refresh when finished, emptied upload section and no redirect. |
| Docs | README Decisions and Verification | Both reflect the upload area, updated intervals and 34-test count. |

The host `pnpm verify` passed through tests, then Turbopack failed when binding a local port. `pnpm verify` passed in the isolated Linux Docker image (32 unit tests across the workspace), and `pnpm --filter @review/web exec next build --webpack` passed on the host. The focused upload browser run passed both tests. The root-layout error boundary is checked by source inspection and build; the browser test exercises the route error boundary and recovery.


The full `pnpm test:e2e` rerun passed **34/34** in isolated Docker Compose with local Chrome. The earlier run missed a poll while another Chrome run was active. The polling regression now sets the test tab's visibility explicitly, and a separate focused run passed with that setup. Source review covered the issue criteria and repository conventions, and `git diff --check` passed. Human review is pending.

The upload-list state follow-up shows an initial loading status, keeps cached filenames visible when a refresh fails, and offers manual retry while recoverable errors continue to retry automatically. A successful empty response removes the upload section. The regression reproduced the missing loading status on the previous code and passed after the change. All 10 `@browser` checks passed on the follow-up image, as did `pnpm verify` in Docker.

The OpenAI configuration follow-up disables new uploads and revisions before transfer and returns an actionable 503 for direct uploads and extraction retries. Without a key, the worker exits before connecting to Redis so queued versions can resume after configuration. Compose passes only a presence flag to the web service. The focused Docker checks passed for missing configuration and normal upload/review behavior, the worker exited successfully in an isolated container without a key, and `pnpm verify` passed in Docker.

The document list already returns Prisma-derived review counts. Review links now opt out of automatic Next.js prefetching. The production Chrome walkthrough verified that the count is visible and that neither the review route nor its detail API is requested on list load or hover. Opening a review still works.

Each document row now acts as a link while retaining the document title as the keyboard focus target. The upload area keeps a server-confirmed upload visible through a failed first status refresh, then moves it to the table after extraction settles. The cross-window polling check and the Chrome walkthrough passed, including a 503 during the upload handoff and opening the review from the row’s status cell. `pnpm verify` passed for the implementation in Docker.

## Upload lifecycle audit, 2026-11-28

Follow-up to the home visibility and full-row click request. This supersedes the original home display and idle polling decisions above.

1. An upload intent records an attempt and issues a signed URL. The browser transfers the PDF to staging. A rejected transfer has a reason and no document version.
2. The finalize call validates and snapshots the PDF. One Postgres transaction creates the document for a new upload, inserts its queued version and marks the upload completed. A revision inserts a version under the existing document. Replaying a completed finalize returns the existing version.
3. The worker reconciles queued versions every two seconds and uses the version ID as the BullMQ job ID. It claims a version in Postgres, parses the stored PDF, calls the configured structured extraction provider and validates evidence against that version's text. It publishes results and eligible carried reviews atomically or records an extraction failure.
4. The home query previously used the filtered review view and relied on seeing an active upload disappear to refresh the table. An idle page could miss a transfer that started after its initial load. Home now fetches the full list, refreshes immediately on acceptance from the same page and polls both lists every four seconds while visible. The document row is clickable from acceptance onward. The transfer area shows uploads being transferred or rejected.

Reviewed against base `969b4a2`, using `git diff HEAD`, this task and the repository's AGENTS.md. The diff retains the document API's existing filtered view for callers and uses the existing row link and query polling rules. No outstanding spec or standards findings in the changed code.

| Criterion | Check | Expected | Actual | Status |
|---|---|---|---|---|
| Discover an external upload | Start a signed upload after an idle home page has loaded | Transfer appears, then its document row shows queued or extracting and eventually extracted | Chromium observed each stage against the isolated Compose stack | Passed |
| Open the full document row | Click the extraction status cell | Opens the review URL for that document | Chromium navigated to the matching document | Passed |
| Same-page upload and recovery | Return a 503 on the first upload-list refresh after finalization | Accepted document shows on home and stays available for review | Chromium passed the upload, correction, revision and history walkthrough. Its first run timed out on a mis-scoped test locator, which was corrected for the passing rerun | Passed |
| Upload load errors | Inject initial and subsequent upload-list errors, then retry | Show loading, keep cached upload visible and recover | Chromium observed each state | Passed |

Three focused Chromium checks passed against isolated Docker Compose with the deterministic provider. `pnpm verify` passed in that image, including the production build and 32 unit tests. The host Turbopack build hit a port-binding restriction, and the host Webpack build passed. The live provider smoke suite was not run.

## Simplified browser uploads, 2026-11-28

This follow-up replaces the browser progress workflow above. The form sends one multipart request through a React Query mutation using the existing document and revision endpoints. Success refreshes the document queries and closes the form on the current page. Errors stay in the form. The upload cards, progress state, root upload provider and upload-list polling are removed. The document list still shows extraction status.

Source review checked the single request path, existing server validation, pending submit and query invalidation. Chromium passed the new upload and revision walkthrough, including inline errors, no redirect after a new upload and opening the document by clicking its status cell. External document discovery and the missing-provider guard also passed. `pnpm verify` passed in isolated Docker, including the production build and 30 unit tests. The default host build hit the port-binding restriction. The live provider smoke suite was not run.

The form now delegates submission to a named handler in the component body. Web lint, web typings and the whitespace check passed.

The localhost navigation follow-up found that the web container on port 3000 predated the multipart mutation. Rebuilt and recreated only the web service with `docker compose up -d --build --no-deps web`. Confirmed the running container includes the named submit handler and upload mutation, and that home and the document list API both return HTTP 200. The isolated Chromium upload walkthrough previously verified that home stays at `/` through upload acceptance and opens a review on a deliberate row click.

## Show the queued row immediately, 2026-11-28

An immediate list refetch could race the worker and return a newer status before the accepted document ever appeared as queued. After a successful home upload, the mutation now puts the server-confirmed version into the document list cache. The same row polls for authoritative status every second while queued or extracting. Home still checks every four seconds when idle to discover external uploads.

Chromium verified Queued → Extracting → Extracted on the same row, successful upload staying on home, and external upload discovery. Both focused browser checks and `pnpm verify` passed in isolated Docker. The host Turbopack build hit the port-binding restriction. The tests used temporary ports.

## Upload cards and extracted list, 2026-11-28

Home now uses one document query for both views. Queued, extracting and failed latest versions appear as clickable upload cards. A document appears in the table when its latest version is extracted. A new revision creates a fresh queued version, runs extraction against the new PDF and preserves earlier versions. Reviewing an extracted field changes review data only. A new upload submitted from home creates a separate document even if its filename matches an existing one.

Both focused Chromium checks passed in isolated Docker, including the initial queued card, its move to the extracted table, and the return to a card during version 2 extraction. Full `pnpm verify` passed in Docker. The host build hit the Turbopack port-binding restriction.

## Document API page size

The document list now defaults to 20 records and rejects limits outside the integer range 1–50. The server limits the Prisma query and supports an optional cursor using the last document ID. Results use creation time and ID for a deterministic order. Existing API callers still receive an array. This follow-up covers the API contract only. The home page currently requests the first page.

The schema regression reproduced the missing default before the change. All 31 unit tests and full `pnpm verify` passed in Docker. The focused API test exercised page ordering, cursor continuation and HTTP 400 above the maximum. The host default build hit a sandbox port restriction, and the host Webpack build passed.

## Cursor navigation and processing polling

Home now reads extracted entries from a cursor page and uses cursor history for Previous. The API returns a next cursor only when more results exist, and computes review counts in SQL for the selected page. The default and maximum remain 20 and 50. The response is now an object with `documents` and `nextCursor`.

The separate processing endpoint serves only card metadata. Home polls it every two seconds during active extraction and invalidates the extracted page when it observes an attempt settle. A failed card stays available through its review link and does not keep polling alive. External uploads that start while Home is idle are discovered on focus or refresh.

Full `pnpm verify` passed in Docker. Focused tests passed for cursor continuation and limit validation, processing cards moving to extracted rows, revision and review flow, and browser Next and Previous navigation. The first pagination assertion included hidden mobile text and passed after comparing document links. Web lint and typings passed after that test-only correction.

The document page default is now 10, with an API maximum of 50. All 14 web unit tests and the whitespace check passed.

## Flat Home list

Home renders one paginated row per document ID for every extraction state. The version has its own column, and queued and extracting versions share the Processing label. A revision updates the same row, and review detail still exposes earlier versions. The list API now uses Prisma `findMany` with a latest-version include because it no longer filters by version status before pagination. The lightweight endpoint still drives refreshes when processing settles.

Full `pnpm verify` passed in Docker. Four focused integration checks passed for the API cursor, browser Next and Previous navigation, in-place processing and revision status, and the upload and review walkthrough. The host Turbopack build hit the sandbox port-binding restriction.

The document route now delegates cursor query arguments, page trimming and next-cursor calculation to `withCursorPagination`. Previous continues to use Home’s cursor history. Web lint, typings and all 14 web unit tests passed. The focused API pagination test passed in Docker. The root verification passed through unit tests before the host Turbopack port-binding restriction.

The cursor helper now returns both directions. Home sends `lowerCursor` for Next and `upperCursor` for Previous. The API still accepts legacy `cursor` for forward paging. Browser navigation and the API test passed in Docker, including backward ordering and page boundaries. Root verification passed through unit tests before the host Turbopack port restriction.

## Loading feedback

Home shows skeleton rows on its first load and keeps the previous rows visible with a loading message during cursor navigation. The review page shows field, status, control and PDF placeholders while detail loads. Version switches temporarily replace the prior version's fields with placeholders, which also prevents edits to stale fields. The PDF keeps its placeholder until the iframe loads. Upload, approve, correction and retry buttons show their own pending labels. Background refetches keep active content visible.

Full `pnpm verify` passed in Docker. Five focused Chromium tests passed, including held list, review, PDF and version requests, field-level pending states, pagination and the upload walkthrough. The host default build hit its sandbox port-binding restriction.

Removed the preflight configuration endpoint and query. The existing upload and revision endpoints enforce configuration on submit and the dialog displays the returned error. Two Chromium checks passed in Docker for missing configuration and normal uploads, and full `pnpm verify` passed in the Docker image.

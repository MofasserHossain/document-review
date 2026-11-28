# Document review: Lomi Labs take-home

A Turborepo monorepo that takes in PDFs, extracts fields with an LLM, checks each value's quote against that PDF's text, and lets a reviewer approve or correct every value, including across revisions. Everything runs in local Docker Compose. The assignment brief at the end of [README.md](README.md#original-assignment-brief) is the contract, and [docs/work/take-home/spec.md](docs/work/take-home/spec.md) holds the agreed requirements R1–R9.

## Rules that always apply

- **Postgres is the system of record** for documents, versions, extracted values, reviews, upload records and extraction outcomes. Redis only hands out jobs, so a Redis flush or outage must never lose anything a user can see.
- **The web app never talks to Redis or to the model.** It saves a version as `queued`. The worker's reconciler adds it to the queue, using the version ID as the job ID.
- **One job per PDF version.** Each worker state change is a conditional update that only the active attempt can make while it holds the lease. Fields, carried reviews and the `extracted` status are saved in one transaction, so a repeated or duplicate run never duplicates values.
- **Evidence or a gap.**
  - Parse PDF text locally, then make a real structured model call with the document type's fields from `fixtures/expected-fields.json`.
  - Keep a value only when its quote is found in its own version's parsed text.
  - Record a missing field, or a quote that isn't found, as a gap with a reason. Never guess a value.
- **History is permanent.** Never delete or rewrite earlier versions or their reviews. Superseded versions are read-only.
- **Fixtures are input.** Seed only version 1 of each sample, and never edit `fixtures/`.
- **Secrets.**
  - Only the worker receives the model key; the web app gets only the `EXTRACTION_CONFIGURED` flag.
  - Keep keys out of commits, browser code, logs and public session logs.
  - Never print `.env` values.
- **Ask first.**
  - Commit, push, open or merge a pull request, publish anything, or reset Docker volumes (`docker compose down -v`) only when the user asks.
  - Work on a branch, never on `main`.
  - Submitting the assignment is the user's own step.

## Repository map

| Path | Contents |
|---|---|
| `apps/web/src/app/` | Pages (Server Components) and the `api/` route handlers. The brief's paths (`/documents`, `/values`) are rewrites in `apps/web/next.config.mjs`. |
| `apps/web/src/components/` | UI components. `ui/` holds the shadcn/ui primitives. |
| `apps/web/src/queries/` | TanStack Query hooks, one file per API resource, using the `documentKeys` query keys |
| `apps/web/src/hooks/`, `apps/web/src/context/` | Other hooks, and React providers |
| `apps/web/src/lib/` | Route helpers (`api-route.ts`, `schemas.ts`, `api-status.ts`, `uploads.ts`) and browser helpers (`http.ts`, `polling.ts`) |
| `apps/web/e2e/` | The Playwright suite: `tests/`, `helpers/`, the deterministic `mock-model.mjs`, and the live smoke test in `live/` |
| `apps/worker/src/` | The `main.ts` entry point, the queue reconciler, BullMQ setup, upload maintenance and `seed.ts` |
| `apps/worker/src/extraction/` | Claim a version, parse it with Poppler, build the prompt, call the model, validate the result and save it |
| `packages/core/src/` | Rules and services both apps share: `db.ts` (the Prisma client), `evidence.ts`, `reviews.ts`, `pdf-limits.ts`, `storage.ts` and `storage/` |
| `packages/core/prisma/` | `schema.prisma` and the migrations. The client is generated into `packages/core/generated/`, which git ignores. |
| `packages/oxlint-configs/`, `packages/tsconfigs/` | Shared lint and compiler settings. They are plain folders, not workspaces. |
| `devservices/` | Compose files: `compose.yaml` for the stack, `compose.dev.yaml` for the `pnpm dev` file watching, and `compose.test.yaml` for the mock model |
| `compose.yaml`, `Dockerfile` | The root entry point for `docker compose up`, and the one image every service runs |
| `scripts/` | `dev.mjs`, which `pnpm dev` runs, and `check-filenames.mjs` |
| `docs/work/<feature>/` | A feature's `spec.md`, and its tasks in `issues/` |

Imports go one way. The apps import core through `@review/core/<module>`. Core never imports from an app, and the web app and the worker never import each other. A rule both apps need, such as evidence matching, carry-over or progress counts, lives once in core.

## Read before you change

| Change | Read first |
|---|---|
| Any task | Its file in `docs/work/<feature>/issues/`, and that feature's `spec.md` |
| Worker, queue or recovery | [Extraction and consistency](README.md#extraction-and-consistency) |
| Schema or migrations | [Schema](README.md#schema) and `packages/core/prisma/schema.prisma` |
| API routes or forms | [Decisions](README.md#decisions) and `apps/web/src/lib/schemas.ts` |
| UI | [Decisions](README.md#decisions) (status updates and client data) and `apps/web/src/queries/` |
| Storage or another vendor | [PDF storage](README.md#pdf-storage) and `packages/core/src/storage/` |
| Tests | [Verification](README.md#verification) |
| Docker, ports or environment variables | [Run locally](README.md#run-locally), [Development](README.md#development) and `devservices/compose.yaml` |

## Code conventions

Oxlint, Oxfmt and `pnpm lint:filenames` enforce these. Oxlint is type-aware, and any warning fails the check.

- Use lowercase kebab-case filenames for all source files, including components. Use PascalCase for React components, and camelCase for functions and variables. Next.js route files keep the names the framework requires (`page.tsx`, `route.ts`, `[id]`).
- Use `import type` for type-only imports, and braces around every `if`, `for` and `while` body.
- Handle every promise: await it, return it, or mark it with `void`. Don't use `any`.
- Let Oxfmt handle formatting, import order and Tailwind class order. Run `pnpm format:fix` instead of formatting by hand.

**Runtime:**

- Use Node 24, as in the Dockerfile.
- The worker, core and every unit test run TypeScript directly through Node's type stripping, so:
  - use only syntax Node can strip: no `enum`, no `namespace`, and no constructor parameter properties.
  - write relative imports with the `.ts` extension.
- Import core by module path, such as `@review/core/db`. There is no barrel file.
- Web code may use the `@/` alias, except in modules that unit tests load, because plain Node runs those.

**Design:**

- Put each external vendor behind an interface in core, with one adapter class built once in a composition root. For example, `getStorage()` returns `new StorageProvider(new GcsStorageAdapter(...))`. Implement only the vendor in use. Switching vendors means writing a new adapter class, not adding an environment switch.
- Write comments that explain why, in full sentences.
- Write error messages users can see as short full sentences, without object keys, stack traces or secrets.

**API routes:**

- Wrap each handler in `respond(action, status)`.
- Parse the params, query and body with `parseInput` and a Zod schema from `apps/web/src/lib/schemas.ts`. The forms use the same schemas.
- For expected failures, throw `ApiError(status, message)`:

  | Status | Use |
  |---|---|
  | 400 | Invalid input |
  | 404 | Not found |
  | 409 | State conflict |
  | 410 | Expired |
  | 413 | Too large |
  | 422 | Not a PDF |

- Return API responses through `apps/web/src/lib/api-status.ts`, which turns database enums into lowercase API values.
- When a write could race with another write to the same document, lock its `Document` row (`SELECT … FOR UPDATE`) inside the transaction.

**UI:**

- Pages are Server Components. Add `'use client'` only to components that need state, effects or event handlers.
- The browser reads and writes data only through the hooks in `apps/web/src/queries/`. After a write, invalidate `documentKeys` and refetch.
- The API computes progress and carry-over. Don't recompute them in the browser.
- Build with the shadcn/ui primitives in `components/ui/`. Add a new one with `pnpm --filter @review/web exec shadcn add <name>`. Keep the jsx-a11y accessibility rules passing.

**Database:**

1. Change `packages/core/prisma/schema.prisma`.
2. Add a new timestamped migration folder under `packages/core/prisma/migrations/`. Migrations only add to the schema; never edit one that has already been applied.
3. Regenerate the client with `pnpm --filter @review/core build`.

## Commands

Run these from the repository root. The stack and the end-to-end suite need Docker.

| Purpose | Command |
|---|---|
| Evaluator path: start, migrate and seed | `docker compose up --build` |
| Development stack with file watching | `pnpm dev`. Add `--seed` for the fixtures, or `--mock` for the deterministic model. |
| Final check for every change | `pnpm verify`. It checks filenames, lint, typings, Knip and formatting, then runs the unit tests and the build. |
| Focused checks | `pnpm lint`, `pnpm typings`, `pnpm knip`, `pnpm format:check`, `pnpm test`, or `pnpm --filter @review/<web\|worker\|core> <script>` |
| One unit test file | `pnpm --filter @review/core exec node --test src/reviews.test.ts` |
| End-to-end suite, about 8 minutes on its own stack | `pnpm test:e2e`. Without the browser walkthrough: `pnpm test:integration`. One area: `pnpm --filter @review/web e2e:test --grep recovery` |
| Live model smoke test, with a real key and real cost | `pnpm test:smoke`, against a running stack, only when the user asks |

## Testing

- Put unit tests next to the code as `*.test.ts`, anywhere under a package's `src/`, using `node:test` and `node:assert/strict`. Each package's `test` script runs all of them.
- Test behavior that spans services in the Playwright suite in `apps/web/e2e/`, never in one-off scripts. The suite:
  - runs one test at a time on its own Compose project, with the deterministic model.
  - has tests that may kill containers or flush Redis.
  - always uses its own storage emulator.

  Tag browser tests `@browser`.
- Run `pnpm test:e2e` as well as `pnpm verify` when a change touches API routes, the worker, `packages/core`, the Compose files or the Dockerfile.
- Take expected values from the brief, the fixtures or a worked example, never from the code under test.

## Work tracking and delivery

- Track a feature in `docs/work/<feature>/`. `spec.md` holds its requirements, and each task is an `issues/NN-<slug>.md` file with JSON front matter.
- Task statuses are draft, ready, in-progress, blocked, review and done.
- On the task, record the commands you ran, their results and any QA table.
- When behavior, commands, environment variables or the schema change, update the matching README section in the same change.
- Start each task on a new branch from `main`.
- Write commit subjects as short imperative sentences, such as "Store PDFs in Google Cloud Storage behind a storage adapter".
- Skills live in `.agents/skills/`, and Claude finds them through the links in `.claude/skills/`. Load a skill's `SKILL.md` when you use it. Skills take their checks from the Commands section above.

---
{
  "schema_version": 1,
  "id": "06-request-validation",
  "status": "review",
  "execution": "afk",
  "review": "human",
  "blocked_by": []
}
---
# Validate API requests and forms with Zod

## Context

The user asked on 2026-11-27 for Zod validation of everything the Next.js API routes accept, and for React Hook Form with Zod on the Next.js forms. Until now, each route checked its input by hand, and the forms relied on native `required` attributes. The [README](../../../../README.md) listed corrections as stored as entered, with type validation as the next step. The [PRD](../spec.md) defines the request contract.

## Requirements covered

[R2](../spec.md#requirements), [R5](../spec.md#requirements), [R8](../spec.md#requirements)

## Expected behavior

- One schema module in `apps/web` describes what each route accepts and what each form submits. Route handlers and components import the same schemas.
- Every route parses its path parameters, query string and body before acting.
  - Malformed input returns 400 with `{ error, issues: [{ path, message }] }`.
  - Limit and state errors keep their status codes: 404, 409, 410, 413 and 422.
- A correction is checked against the field's type, then stored in the same form as an extracted value.
- The forms validate in the browser with the same rules and show each error beside its input.

## Acceptance criteria

- [x] Each API route parses its path parameters, query string and JSON or multipart body with a Zod schema. Malformed input returns 400 with `error` and `issues`. The existing 404, 409, 410, 413 and 422 responses keep their codes and messages.
- [x] A correction must match the field's type, and is stored in the type's form:
  - money as a decimal string, so `$1,985.00` becomes `1985.00`;
  - a date as a real calendar date in `YYYY-MM-DD`;
  - a number or percentage as a JSON number, so `4.2%` becomes `4.2`;
  - text trimmed.

  An invalid correction returns 400 with a message for that type. `GET /documents/:id` returns each value's field type.
- [x] The upload dialog validates with React Hook Form and a Zod resolver. A new document needs a type, and the file must be a PDF of at most 10 MiB. Errors appear beside their inputs, and no request is sent. A PDF without a valid header is still rejected by the server with 422 and appears as a failed upload card.
- [x] The correction form validates with React Hook Form and the same Zod schema the API applies for that field type, and shows the type's error beside the value. Dates use a date input, and amounts and numbers use a decimal keypad.

## Verification

- Unit: `pnpm --filter @review/web test` runs `node --test` on the schema module.
- End to end, focused: `PLAYWRIGHT_CHROMIUM_EXECUTABLE=<Chrome> pnpm --filter @review/web e2e:test --grep "validation|@browser"` runs `tests/validation.spec.ts` and the browser walkthrough.
- Final: `pnpm verify` and `pnpm test:e2e`.

## Scope

In scope:

- `apps/web`: route handlers, the shared schema module, the upload and correction forms, and the e2e suite.

Out of scope:

- The worker and `packages/core`.
- A per-field structured-output schema for the model.
- A history of review decisions.

## Evidence

Work is on the `request-validation` branch, which starts from `e2e-workspace` at `da1a993`.

Red, on 2026-11-27, against the code before the change (`--grep "validation|@browser"`, isolated stack):

- `validation.spec.ts`, malformed input: `POST /values/not-a-field/review` returned 404 "Field not found." instead of 400.
- `validation.spec.ts`, typed corrections: `GET /documents/:id` returned no field type for any value.
- `review-ui.spec.ts`: submitting the upload dialog without a file showed no error beside the input, because the native `required` check blocked the submit silently.

Unit slices, run with `pnpm --filter @review/web test`. Each failed first on assertions against a stub that kept the old behavior:

- Correction values:
  - money kept `$1,985.00`;
  - `2025-02-30` was accepted;
  - `24` stayed a string;
  - a blank value was accepted.
- Request schemas: review decisions, upload intents, route IDs and the upload form's file rules, each against an accept-anything stub.
- Field types: every field reported `string`.

All 9 tests then passed.

`pnpm verify` passed after the change:

- Lint found no warnings or errors in core, worker or web.
- Typings, Knip and the format check passed.
- Unit tests passed: core 9, worker 7, web 9.
- The Next.js build compiled with the field definitions imported as JSON.

Green, on 2026-11-27: `pnpm test:e2e` passed 22 of 22 in 5.4 minutes on an isolated stack, with Chrome. Teardown left no containers or images.

- `validation.spec.ts`, malformed input:
  - Malformed field, upload, version and document IDs return 400.
  - A malformed `version` or `documentId` query returns 400.
  - An untyped new upload, a negative size, an unknown decision and an unparseable body return 400.
  - Each response lists the failing input under `issues`.
- `validation.spec.ts`, typed corrections:
  - `GET /documents/:id` reports `string`, `date` or `money` for each invoice field.
  - `$1,985.00` is stored as `1985.00`, and `2025-10-14` as itself.
  - The lease's `24` is stored as the number 24, and the market report's `4.2%` as 4.2.
  - Text is trimmed.
  - Words in an amount, the date `2025-02-30`, `24 months` and a blank value each return 400 with the type's message.
- `review-ui.spec.ts`:
  - Submitting the upload dialog without a file shows "Choose a PDF file." beside the input.
  - A PDF without a valid header still reaches the server and appears as a failed upload card.
  - In the amount correction, the input opens a decimal keypad, and "about two thousand" shows "Enter an amount such as 1985.00." without saving.
  - The date correction uses a date input.
  - The rest of the walkthrough is unchanged: correction, approvals, v2 with 3 carried and 2 pending, read-only v1 and the gap.
- The existing 400, 404, 409, 410, 413 and 422 checks in `uploads.spec.ts` and `revisions.spec.ts` still pass with the same messages.

Remaining manual check: in a real browser, open a correction on each field type, and try a mobile keypad for the amount fields.

Code review on 2026-11-27, of the uncommitted diff against `da1a993`, on the Spec and Standards axes:

- Spec, fixed: the two revision upload paths treated a submitted `type` differently.
  - A JSON upload intent rejected an unknown type.
  - A multipart revision silently dropped any type.
  - Now both check a submitted type and then use the document's type, as R2 requires.
  - A unit test failed first on the multipart schema and now passes. The web unit suite passes 10 of 10.
- Spec, accepted as support for the first criterion:
  - `UploadError` and `uploadResponse` became `ApiError` and `respond`, because every route now uses them.
  - A malformed multipart body returns 400 instead of 500.
  - Filenames are trimmed.
- Standards, judgement call, follow-up: document types and field types are declared in the web schemas and again in the worker's extraction schema. The task kept `packages/core` and the worker out of scope. Moving the definitions schema and its loader into `packages/core` would give both apps one source.
- Standards, nits left as they are:
  - The review route checks the note with `reviewBody` and the value with `correctionFormSchema`.
  - The upload dialog can render a type error that the select's default never triggers.

Final checks on the reviewed code, after the revision-type fix:

- `pnpm verify` passed:
  - lint found no warnings or errors in any package;
  - typings, Knip and the format check passed;
  - unit tests passed: core 9, worker 7, web 10;
  - the build compiled.
- `pnpm --filter @review/web e2e:test --grep "uploads|revisions|validation"` passed 10 of 11. Its one failure was the browser walkthrough, which the pattern also matched. Run without `PLAYWRIGHT_CHROMIUM_EXECUTABLE`, Chromium failed to launch ("Executable doesn't exist"), so the test never ran.
- Rerun with Chrome, `--grep @browser` passed 1 of 1.
- The full 22-test suite passed on the code before the one-line revision-type fix. That fix touches only the multipart revision schema, which the uploads and revisions areas cover above.

The full suite then passed on the final code with Chrome: `pnpm test:e2e` ran 24 of 24 in 3.5 minutes, including two new revision tests recorded in [issue 02](02-review-and-revisions.md). Teardown left no containers or images.

Follow-up on 2026-11-27, from the user's review: `GET /api/documents` was the one handler outside `respond()`, because it takes no input.

- During a database outage it returned 500 with an empty body.
- The client's `response.json()` then failed with "Unexpected end of JSON input", which is the message the document list would have shown.
- Red: a new recovery test stops Postgres and calls the list endpoint. It failed with that `SyntaxError`.
- Green: the handler is now wrapped. During the outage it returns 500 with `{ error: "The request could not be processed." }`, and the app serves again once Postgres returns.
- The recovery and upload areas passed after the change. Every API handler now goes through `respond()`.

Final run on 2026-11-27, after the `GET /api/documents` fix: `pnpm test:e2e` passed 25 of 25 in 3.6 minutes with Chrome, on an isolated stack. That included the Postgres outage test and the browser walkthrough, which loads the list endpoint. Teardown left no containers or images.

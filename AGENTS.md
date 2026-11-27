# Lomi Labs take-home

- Follow the assignment in [README.md](README.md) and the supplied [fixtures](fixtures/). Use the local [task tracker](docs/work/take-home/issues/) to record progress and verification.
- Build for local Docker Compose. Use Next.js for the React review interface and Node.js/TypeScript API routes, with a separate BullMQ worker in the Turborepo.
- Use one job per PDF version. Seed only version 1 of each sample. Parse the PDF text locally and use the selected document type's field definitions for a real structured LLM call.
- Validate quotes verbatim against their own version's parsed text. Store missing fields or invalid evidence as gaps with reasons. Keep old versions and reviews queryable.
- Keep extraction outcomes and review data in Postgres. Redis coordinates jobs. Repeated extraction must preserve consistency and avoid duplicate values.
- Keep API keys out of committed files, browser code, and public session logs. Run local checks and record the results on the relevant task. External submission is a separate user action.

## Local skills

Skill files are bundled in [.agents/skills](.agents/skills/). Read the selected skill's `SKILL.md` and its referenced files before using it.

- Use [implement](.agents/skills/implement/SKILL.md) for a task, [code-review](.agents/skills/code-review/SKILL.md) for the diff, and [qa](.agents/skills/qa/SKILL.md) for the running app.
- Use [grill-me](.agents/skills/grill-me/SKILL.md) to settle open decisions and [to-spec](.agents/skills/to-spec/SKILL.md) to write the PRD.
- Use [to-tasks](.agents/skills/to-tasks/SKILL.md) to revise the backlog and [handoff](.agents/skills/handoff/SKILL.md) when switching sessions.
- Use [setup-agent-workflow](.agents/skills/setup-agent-workflow/SKILL.md) once the app has real build, test, and lint commands.

## Code conventions

- Use lowercase kebab-case for source filenames, including component files. Use PascalCase for React component names and camelCase for functions and variables. Keep Next.js route filenames and segment syntax as defined by the framework.
- Use `import type` for type-only imports and braces for control flow. Handle returned promises explicitly.
- Use Oxfmt for formatting, import ordering, and Tailwind class sorting. Run `pnpm lint:filenames` to check filenames independently.

## Verification

- Run `pnpm verify` from the root for type-aware Oxlint, TypeScript, Knip, Oxfmt, tests, and builds.
- For web-only checks, use `pnpm --filter @review/web lint`, `pnpm --filter @review/web typings`, and `pnpm --filter @review/web knip`. Web typings generate the Next.js route types before checking TypeScript.
- Run `pnpm format:fix` to apply the shared Oxfmt style.

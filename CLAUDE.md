# Project conventions

TypeScript MCP server for the Apple Business / School Manager API (package `abm-mcp`). Reference material: `docs/apple-api-reference.md`, plan in `docs/plans/`.

## Workflow

- TDD: write the failing test first, then the implementation. No live Apple calls in tests; inject a fake `fetch` (`test/helpers/fakeFetch.ts`) and use the in-memory MCP client (`test/helpers/mcp.ts`).
- Run tests with a single `npm test` (vitest), never in parallel.
- Before finishing: `npm test && npm run lint && npm run typecheck && npm run build && npx prettier --check .`.
- Code comments in English. Conventional Commits.
- Never commit secrets, keys (`*.pem`, `*.p8`), `.env` files or real ids/serials.

## Architecture

`config` (env to typed config) then `auth` (assertion and token cache), `client` (HTTP, pagination, errors), `tools/*` (declarative defs), `server` (registration), `index` (stdio bin).

- Token POST goes to `https://account.apple.com/auth/oauth2/token`, but the JWT `aud` must be `https://account.apple.com/auth/oauth2/v2/token`.
- `loadRuntimeOptions` never throws; `loadCredentials` is lazy and throws `ABMConfigError`.

## ToolDef pattern

Each tool is a `ToolDef` (`src/tools/types.ts`): `name`, `description`, `kind` (`read`, `write`, `destructive`), `scopes`, zod `inputSchema`, plus `handler` (reads) or `buildRequest` (writes). Mixed tools set `isDestructive(args)`. `registerTools` adds `dry_run` and `confirm`, validates input and maps errors, so tool files hold only endpoint specifics. Reuse helpers in `src/tools/read/filters.ts` and `src/tools/read/helpers.ts`. Tool names are snake_case and must stay identical to the Python version for the ported reads.

## Gating

- Writes registered only with `ABM_ALLOW_WRITES`; destructive ones also need `ABM_ALLOW_DESTRUCTIVE` plus `confirm: true` per call; `dry_run` always previews without HTTP or auth. ALLOW_* flags come from the process env only.
- Tool counts: business 39 / 63 / 67 (reads / writes / destructive), school 10 / 11 / 11. `test/acceptance.test.ts` guards this; update it when adding tools.
- Redact secrets in previews via `src/redact.ts`.

## Commands

- `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm run format` (prettier write), `npx prettier --check .`
- `npm run smoke:live` is manual and needs `ABM_KEY_ID`.

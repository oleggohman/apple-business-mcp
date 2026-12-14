# Project conventions

TypeScript MCP server for the Apple Business / School Manager API (package `abm-mcp`). Reference material: `docs/apple-api-reference.md`, plan in `docs/plans/`.

## Workflow

- TDD: write the failing test first, then the implementation. No live Apple calls in tests; inject a fake `fetch` (`test/helpers/fakeFetch.ts`) and use the in-memory MCP client (`test/helpers/mcp.ts`).
- Run tests with a single `npm test` (vitest), never in parallel.
- Before finishing: `npm test && npm run lint && npm run typecheck && npm run build && npx prettier --check .`.
- Code comments in English. Conventional Commits.
- Never commit secrets, keys (`*.pem`, `*.p8`), `.env` files or real ids/serials.

## Architecture

`config` (env to typed config) then `auth` (assertion and token cache), `http` (`fetchWithTimeout`, `parseDetails` shared by auth and client), `client` (HTTP, pagination, errors), `tools/*` (declarative defs), `server` (registration), `index` (stdio bin).

- Token POST goes to `https://account.apple.com/auth/oauth2/token`, but the JWT `aud` must be `https://account.apple.com/auth/oauth2/v2/token`.
- `loadRuntimeOptions` throws `ABMConfigError` only for an unknown `ABM_SCOPE`; an unreadable `ABM_ENV_FILE` goes into `envFileError`. `loadCredentials` is lazy and throws `ABMConfigError`.

## ToolDef pattern

Each tool is a `ToolDef` (`src/tools/types.ts`), a discriminated union on `kind`: `name`, `description`, `scopes`, zod `inputSchema`, plus `handler` (reads) or `buildRequest` (writes). Destructive tools and tools with `isDestructive(args)` (mixed writes) also need `describeEffect`. Derive the args type with `z.infer<typeof schema>`, no hand-written Args interfaces or casts. Tool files hold only endpoint specifics; reuse helpers in `src/tools/read/filters.ts` and `src/tools/read/helpers.ts`. Tool names are snake_case and must stay identical to the Python version for the ported reads.

- `registerTools` uses the low-level `tools/list` and `tools/call` handlers, not `McpServer.registerTool`, so every failure uses one JSON error format.
- `inputSchema` must be a plain `z.object`. Arguments are strict: unknown keys and non-boolean `dry_run` / `confirm` give `validation_error`.
- `dry_run` / `confirm` are injected into the public schema and stripped before callbacks run.
- Cross-field checks live in `buildRequest` and throw `ToolValidationError`.
- Scope-specific variants are one `ToolDef` per scope with the same name (e.g. `create_device_activity`).
- File arguments go through `resolveFileInput` (`src/tools/write/fileInput.ts`).
- The API client is built by `createClient` in `src/server.ts` via `requireHost`.

## Gating

- Writes registered only with `ABM_ALLOW_WRITES`; destructive ones also need `ABM_ALLOW_DESTRUCTIVE` plus `confirm: true` per call; `dry_run` always previews without HTTP or auth. ALLOW_* flags come from the process env only.
- Tool counts are cumulative: business 39 / 63 / 67 and school 10 / 11 / 11 = reads only / + `ABM_ALLOW_WRITES` / + `ABM_ALLOW_DESTRUCTIVE`. `test/acceptance.test.ts` guards this; update it when adding tools, along with the 39 / 63 counts in `test/bundle.test.ts` and `test/mcpb.test.ts` (built and packed server).
- Redact secrets in previews via `src/redact.ts`.

## Gotchas

- `src/index.ts` starts stdio on import; import `NAME` / `VERSION` from `src/server.ts` instead.
- An unknown `ABM_SCOPE` (not `business.api` / `school.api`) makes `createServer` throw `ABMConfigError`; `index.ts` exits non-zero.
- `scripts/live-smoke.ts` and `scripts/pack-mcpb.ts` run `main()` only when executed directly; tests import `runSmoke` / `packMcpb`.
- Timeouts go through `fetchWithTimeout` in `src/http.ts` (`AbortController` + `setTimeout`, test with fake timers).
- `tsconfig.build.json` builds `src` only; `tsconfig.json` typechecks tests and scripts.
- `test/tools/read-devices.test.ts` and `test/tools/enum-doc-sync.test.ts` parse `docs/apple-api-reference.md`.

## Claude Code skill

- `skills/apple-business/SKILL.md` ships with the plugin (`skills` is in package.json `files`). `test/skill.test.ts` checks the frontmatter (name, "Use when" description, version equals package.json), that every backticked tool name exists in `ALL_TOOLS`, that every write/destructive tool is listed, and that exactly the destructive tools and the destructive `create_device_activity` / `execute_mdm_command` types are bold in its tables (derived from the tool defs). Update SKILL.md whenever tools or destructive types change.

## Desktop bundle (.mcpb)

- `mcpb/manifest.json` (manifest_version 0.3) is the Claude Desktop bundle manifest. Its name, version, license, author, homepage, repository, node runtime, user_config and env keys mirror `package.json`, `.claude-plugin/plugin.json` and `.mcp.json` (whose env keys `test/plugin.test.ts` ties to `src/config.ts`); `test/mcpb.test.ts` keeps them in sync. At release bump `package.json` (and the lockfile), `.claude-plugin/plugin.json`, `mcpb/manifest.json`, `src/server.ts` `VERSION` (tied to package.json by `test/server.test.ts`) and the `version:` line of `skills/apple-business/SKILL.md` together: a `.mcpb` built before the bump keeps the old version, so Desktop cannot tell it from a later build.
- `npm run pack:mcpb` builds and packs `dist/abm-mcp-<version>.mcpb` from an allow-list (manifest, `dist/index.js`, LICENSE, THIRD_PARTY_NOTICES, README.md) via `scripts/pack-mcpb.ts`, plus a generated `package.json` with `"type": "module"` (dist/index.js is ESM). The .mcpb is not committed.
- In a sandbox the `tsx` CLI can fail with `listen EPERM` (its IPC socket); `npm run build && node --import tsx scripts/pack-mcpb.ts` works.

## Commands

- `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm run format` (prettier write), `npx prettier --check .`
- `npm run pack:mcpb` builds the Claude Desktop bundle into `dist/`.
- `npm run smoke:live` is manual and needs `ABM_KEY_ID`.

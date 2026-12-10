# Claude Desktop .mcpb bundle

## Overview
- Package abm-mcp as an MCP Bundle (`.mcpb`) so it installs in Claude Desktop chat (Settings > Extensions, drag and drop) with a credentials form.
- Claude Desktop chat ignores local stdio servers that come from a plugin marketplace, so the existing Claude Code plugin (`.claude-plugin/`, `.mcp.json`) does not reach Desktop chat. A `.mcpb` does.
- Reuses the self-contained `dist/index.js` bundle; no runtime dependencies to ship.
- **Acceptance**: valid manifest_version 0.3 manifest; `npm run pack:mcpb` writes `dist/abm-mcp-<version>.mcpb` holding exactly 6 files (5 allow-listed plus a generated `package.json`); the bundle installs in Desktop and lists read tools only by default.

## Context (from discovery)
- `dist/index.js`: committed esbuild bundle (`scripts/build.mjs`, guarded by `scripts/check-dist.mjs`).
- `.claude-plugin/plugin.json` userConfig: client_id, key_id, private_key_path, scope, allow_writes, allow_destructive; `.mcp.json` maps them to `ABM_*` env vars.
- `test/plugin.test.ts`: sync tests between package.json, plugin.json, .mcp.json and `src/config.ts`. New tests follow the same style.
- `scripts/live-smoke.ts` + `test/live-smoke-args.test.ts`: pattern for a TypeScript script run with `tsx`, `main()` only when executed directly, imported by a test.
- `tsconfig.json` is strict without `allowJs` and typechecks `test/` and `scripts/`, so tests cannot import an untyped `.mjs`.
- README already has `### Claude Desktop` (manual `claude_desktop_config.json` with npx).
- `@anthropic-ai/mcpb` 2.1.2 (checked in the unpacked package):
  - manifest 0.3 schema: user_config fields need `type`, `title`, `description` (types string/number/boolean/directory/file, no extra keys); `repository` is an object `{ type, url }`.
  - exports `packExtension({ extensionPath, outputPath, silent })`: returns `false` on failure instead of throwing; `outputPath` must be a full file path; a missing `manifest.json` triggers an interactive prompt.
  - exports `unpackExtension`, `validateManifest` / `MANIFEST_SCHEMAS`, `getMcpConfigForManifest` (boolean user_config becomes `"true"` / `"false"`; returns `undefined` if a required field is missing).

## Development Approach
- **testing approach**: TDD (project rule): failing test first, then the implementation.
- complete each task fully before moving to the next; small focused changes.
- **CRITICAL: every task MUST include new/updated tests**; all tests must pass before the next task.
- **CRITICAL: update this plan file when scope changes during implementation**.
- single `npm test` run, never in parallel; no live Apple calls.

## Testing Strategy
- unit tests (vitest) in `test/mcpb.test.ts`: manifest schema validity, field sync, user_config shape, end-to-end env substitution into `loadRuntimeOptions`.
- pack test: packs into a temp dir, unpacks with `unpackExtension`, checks the exact file list; 30 s timeout as in `test/bundle.test.ts`.
- no UI e2e tests in this project.

## Progress Tracking
- mark completed items with `[x]` immediately; new tasks with ➕; blockers with ⚠️.

## Solution Overview
- `mcpb/manifest.json` (manifest_version `0.3`), in its own directory so nothing from the repo root is packed by accident.
- `scripts/pack-mcpb.ts` (run with `tsx`): exported `packMcpb({ outDir, root = ROOT })`:
  1. checks every allow-listed source exists, else throws a clear error naming it (the `npm run build` hint only for `dist/index.js`); the output version is read from `mcpb/manifest.json` (a test keeps it equal to package.json);
  2. copies manifest.json, dist/index.js, LICENSE, THIRD_PARTY_NOTICES, README.md into a staging dir `mkdtemp(os.tmpdir()/abm-mcpb-)` and writes a generated `package.json` `{ "type": "module" }` there (dist/index.js is ESM; without it Node needs module-syntax detection, 20.19+ / 22.7+); creates `outDir` if missing;
  3. calls `packExtension({ extensionPath: stage, outputPath: join(outDir, \`abm-mcp-${version}.mcpb\`), silent: true })` and throws if it returns `false`;
  4. removes the staging dir in `finally`; returns the output path.
  The manifest is copied as is; its version is kept equal to package.json by a test, not rewritten at pack time.
- Staging allow-list over `.mcpbignore`: nothing leaks (`.env`, keys, `.claude/`, `src/`, node_modules).
- `packExtension` API over hand-zipping: same validation and format as the official CLI.

## Technical Details
- manifest fields and their sources:
  - `manifest_version: "0.3"`
  - `name` = package.json `name` (`abm-mcp`), `version` = package.json `version`
  - `display_name: "Apple Business Manager"`, `description` (one line), `license: "MIT"` (= package.json and plugin.json)
  - `author` = plugin.json `author`, `homepage` = plugin.json `homepage`
  - `repository: { "type": "git", "url": <plugin.json repository> }`
  - `compatibility: { "runtimes": { "node": ">=20" } }` (= package.json engines)
- `server`: `{ type: "node", entry_point: "dist/index.js", mcp_config: { command: "node", args: ["${__dirname}/dist/index.js"], env: {...} } }`.
- user_config (title/description copied from plugin.json; boolean descriptions reworded as toggles):
  - `client_id`: string, required
  - `key_id`: string, required
  - `private_key_path`: file, required
  - `scope`: string, default `business.api`
  - `allow_writes`: boolean, default false
  - `allow_destructive`: boolean, default false
- env: `ABM_CLIENT_ID`, `ABM_KEY_ID`, `ABM_PRIVATE_KEY_PATH`, `ABM_SCOPE`, `ABM_ALLOW_WRITES`, `ABM_ALLOW_DESTRUCTIVE`, each `${user_config.<field>}`; same key set as `.mcp.json`.
- npm script: `"pack:mcpb": "npm run build && tsx scripts/pack-mcpb.ts"` (default outDir `dist/`, ignored by git through `dist/*`).
- devDependency: `@anthropic-ai/mcpb@2.1.2` (exact pin, like esbuild).

## What Goes Where
- Implementation Steps: manifest, pack script, tests, README/CLAUDE.md/CHANGELOG.
- Post-Completion: manual install in Claude Desktop and a live read call.

## Implementation Steps

### Task 1: MCPB manifest with sync tests

**Files:**
- Modify: `package.json`, `package-lock.json` (devDependency `@anthropic-ai/mcpb@2.1.2`)
- Create: `test/mcpb.test.ts`
- Create: `mcpb/manifest.json`

- [x] add the devDependency (needed by the tests)
- [x] write tests: manifest passes mcpb's 0.3 schema (`MANIFEST_SCHEMAS['0.3'].safeParse`, assert `success`); each field matches its source listed in Technical Details; server entry/args; env keys equal `.mcp.json` env keys and each appears in `src/config.ts`; every env value references a declared user_config field and every field is used
- [x] write tests for user_config: types/required/defaults (private_key_path `file`, allow_* boolean default false, scope default business.api), every field has title and description, no `ABM_PRIVATE_KEY_PEM` / inline key
- [x] write the end-to-end test: `await getMcpConfigForManifest` (with `extensionPath: tmp`, `systemDirs: {}`, `pathSeparator: '/'`) with sample values for all required fields, then its `env` into `loadRuntimeOptions`: writes and destructive off by default, writes on when `allow_writes: true`, scope `business.api`
- [x] run tests, confirm they fail; create `mcpb/manifest.json`
- [x] run tests - must pass before task 2

### Task 2: Pack script and npm script

**Files:**
- Create: `scripts/pack-mcpb.ts`
- Modify: `package.json` (script `pack:mcpb`)
- Modify: `test/mcpb.test.ts`

- [x] write the pack test (30 s timeout): `packMcpb({ outDir: tmp })` returns `<tmp>/abm-mcp-<version>.mcpb`; `unpackExtension` (assert it resolves `true`) into another temp dir lists exactly manifest.json, dist/index.js, LICENSE, THIRD_PARTY_NOTICES, README.md; unpacked manifest equals `mcpb/manifest.json`
- [x] write the error test: `packMcpb({ outDir: tmp, root: <temp root with manifest but no dist/index.js> })` rejects with a message naming `dist/index.js`
- [x] run tests, confirm they fail
- [x] implement `scripts/pack-mcpb.ts` as in Solution Overview, `main()` only when executed directly (like `scripts/live-smoke.ts`)
- [x] add the `pack:mcpb` npm script
- [x] run tests - must pass before task 3

### Task 3: Verify acceptance criteria
- [x] `npm run pack:mcpb` writes `dist/abm-mcp-<version>.mcpb`; `npx mcpb info` on it shows the size (mcpb 2.1.2 `info` prints only size and signature; the file list is checked with `unzip -l`)
- [x] `git status` shows no tracked .mcpb artifact
- [x] full check: `npm test && npm run lint && npm run typecheck && npm run build && npx prettier --check . && npm run check:dist`

### Task 4: [Final] Update documentation
- [x] README: new "Install in Claude Desktop (.mcpb)" section next to "Install as Claude Code plugin" (run `npm run pack:mcpb`, Settings > Extensions, drag in, fill the form, writes stay off unless toggled; reuse the settings table); rename the existing `### Claude Desktop` to "Claude Desktop (manual JSON config)"
- [x] CLAUDE.md: manifest location, `pack:mcpb`, field sources kept in sync by `test/mcpb.test.ts`
- [x] CHANGELOG: entry under an `Unreleased` heading (version bump decided at release)
- [x] move this plan to `docs/plans/completed/` (deferred: the harness moves the plan after all phases)

## Post-Completion
**Manual verification**
- Install `dist/abm-mcp-<version>.mcpb` in Claude Desktop, fill the form with real credentials, restart, run a read tool (e.g. list devices), confirm write tools are absent with the toggles off.

**External**
- Optional: attach the `.mcpb` as a GitHub release asset on the next release.

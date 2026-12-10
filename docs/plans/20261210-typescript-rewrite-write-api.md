# TypeScript Rewrite of Apple Business Manager MCP with Write API

## Overview
- Rewrite the read-only Python FastMCP server [o-sokhan/abm-mcp](https://github.com/o-sokhan/abm-mcp) (`server.py` + `abm_client.py`, 34 GET tools) as a TypeScript MCP server in this repo.
- Add the full Apple Business API 2.9 write surface (device activities, MDM commands, blueprints, configurations, MDM servers, webhooks) plus the new 2.9 reads the Python version lacks.
- Writes are safe by default: off unless `ABM_ALLOW_WRITES=true`; destructive ops also need `ABM_ALLOW_DESTRUCTIVE=true` and `confirm: true` per call; every write supports `dry_run`.
- Ship as an npm package runnable with `npx` over stdio.

## Context (from discovery)
- Source (reference only, not copied into repo): `/private/tmp/claude-501/s/381506231785/scratchpad/abm-src` — `abm_client.py` (ES256 JWT client assertion -> OAuth client_credentials token -> JSON:API GET with `links.next` pagination), `server.py` (34 tools, `_handle` maps errors to `{error, message, status_code, details}`), `test_smoke.py` (offline JWT roundtrip, host resolution, tool registration).
- API reference snapshot: `docs/apple-api-reference.md` (all endpoints, params, write body schemas, enums, examples).
- Auth gotcha (from source): token POST goes to `https://account.apple.com/auth/oauth2/token` but JWT `aud` must be `https://account.apple.com/auth/oauth2/v2/token`.
- Apple School Manager API (`school.api`) supports only orgDevices/mdmServers/orgDeviceActivities/AppleCare/activation-lock endpoints.
- Env vars kept compatible with Python version: `ABM_CLIENT_ID`, `ABM_KEY_ID`, `ABM_PRIVATE_KEY_PATH` | `ABM_PRIVATE_KEY_PEM`, `ABM_SCOPE`, `ABM_API_HOST`. New: `ABM_ALLOW_WRITES`, `ABM_ALLOW_DESTRUCTIVE`.
- Live creds exist locally (outside repo, never committed): `~/.apple/apple_bussiness/.env` (`CLIENT_ID`) and `MCP.pem`. Key ID not present yet — needed only for live smoke test.
- Toolchain: Node v26 locally; target `engines.node >= 20`.
- Behaviour change vs Python (intended, documented in CHANGELOG/README): error results carry `isError: true`.

## Development Approach
- **testing approach**: TDD (tests first) — user's standing rule
- complete each task fully before moving to the next
- make small, focused changes
- **CRITICAL: every task MUST include new/updated tests** for code changes in that task
- **CRITICAL: all tests must pass before starting next task** - no exceptions
- **CRITICAL: update this plan file when scope changes during implementation**
- run `npm test`, `npm run lint`, `npm run build` after each task
- tool names stay identical to the Python version (snake_case) for drop-in compatibility
- no live Apple calls in unit tests: inject a fake `fetch`

## Testing Strategy
- **unit tests** (vitest): config parsing, JWT signing (verify with generated P-256 key via `jose`), token caching/refresh, request/pagination/error mapping with a fake fetch, every tool's HTTP method/path/query/body, write guards.
- **server tests**: use `@modelcontextprotocol/sdk` in-memory transport (`InMemoryTransport.createLinkedPair`) + `Client` to list tools and call them end to end against a fake fetch.
- **live smoke** (manual, not CI): read-only script against real Apple API using local creds.
- no UI → no e2e.

## Progress Tracking
- mark completed items with `[x]` immediately when done
- add newly discovered tasks with ➕ prefix
- document issues/blockers with ⚠️ prefix
- keep plan in sync with actual work done

## Solution Overview
- **Layers**: `config` (env -> typed config) → `auth` (assertion + token cache) → `client` (HTTP, JSON:API pagination, errors) → `tools/*` (declarative tool defs) → `server` (registers tools on `McpServer`, applies guards) → `index` (stdio bin).
- **Declarative tool definitions** rather than 70 hand-wired handlers: each tool = `{name, description, inputSchema (zod), kind: 'read'|'write'|'destructive', scopes, handler(args, client)}`. One `registerTools` applies gating, `dry_run`, `confirm`, error mapping uniformly. Keeps per-tool code to the endpoint-specific bits; guard logic tested once.
- **Gating** — destructive set:
  - pure-destructive tools: delete_blueprint, delete_configuration, delete_mdm_server, delete_webhook
  - `create_device_activity` types: UNASSIGN_DEVICES, RELEASE_DEVICES, CANCEL_MDM_MIGRATION
  - `execute_mdm_command` types: ERASE_DEVICE, CLEAR_PASSCODE, SET_FIRMWARE_PASSWORD, SET_RECOVERY_LOCK, DEVICE_LOCK, ENABLE_LOST_MODE, ROTATE_FILE_VAULT_KEY (Lost Mode blocks other commands — error 12078; noted in description)
  - remove_blueprint_* linkage tools are plain writes (reversible via add_*)

  Decision table (ALLOW_WRITES, ALLOW_DESTRUCTIVE, call args → outcome):

  | writes | destructive | tool / call | dry_run | confirm | outcome |
  |---|---|---|---|---|---|
  | off | any | any write tool | — | — | tool not registered (not listed) |
  | on | any | non-destructive write | false | — | executes |
  | on | any | any registered write | true | any | returns preview, no HTTP, no auth |
  | on | off | pure-destructive tool | — | — | tool not registered |
  | on | off | mixed tool, destructive type | false | any | `destructive_disabled` error |
  | on | on | destructive (pure or mixed type) | false | false/absent | `confirmation_required` error (describes effect) |
  | on | on | destructive (pure or mixed type) | false | true | executes |

  `confirm` param exists on all pure-destructive tools and both mixed tools.
- **dry_run**: every write tool accepts `dry_run` (default false); when true returns `{dry_run: true, method, path, body}` (redacted) without calling Apple and without needing credentials.
- **Scope filtering**: tools declare supported scopes; with `ABM_SCOPE=school.api` only school-supported tools are registered.
- **Errors**: tool results with `isError: true` and JSON text `{error: 'configuration_error'|'api_error'|'validation_error'|'confirmation_required'|'destructive_disabled', message, status_code?, details?}` — same keys as Python; `isError` is new. `registerTools` validates input itself with the zod schema (tool registered with a permissive/raw shape for listing) so schema failures also return `validation_error` JSON — one error format; handler-level cross-field checks (e.g. missing deadline) return `validation_error`.
- **Config split**: `loadRuntimeOptions(env)` never throws → `{scope, host | hostError, allowWrites, allowDestructive}` (used at startup to choose tools). `loadCredentials(env)` is lazy, throws `ABMConfigError`, used only by the client factory on first real call.
- **Env file**: no implicit cwd `.env`. If `ABM_ENV_FILE` is set, it is parsed and merged into env for credential/scope vars only; `ABM_ALLOW_WRITES`/`ABM_ALLOW_DESTRUCTIVE` are honoured only from the real process env, never from the file.
- **Secrets**: PEM, webhook secrets, passwords in MDM command params never logged; dry_run output redacts `secret`, `newPassword`, `currentPassword`, `password`, certificate/profile base64 (shown as `<redacted N bytes>`).

## Technical Details
- Deps: `@modelcontextprotocol/sdk`, `zod`, `jose`. Dev: `typescript`, `vitest`, `@types/node`, `eslint` + `typescript-eslint`, `prettier`. ESM, `"type": "module"`, `tsc` build to `dist/`, `bin: { "abm-mcp": "dist/index.js" }` with shebang.
- `client.request(method, path, {query?, body?})`: 30 s timeout via `AbortSignal.timeout(30_000)`; Bearer token, `Content-Type: application/json` when body; 204 → `{}`; ≥400 → `ABMAPIError(status, message, body)`; 401 once → drop cached token and retry once.
- `client.getPaginated(path, query, limit)`: follows `links.next`; the next URL is always rebuilt as configured host + path + query (token never sent to a foreign origin); caps at `limit` (0 = all). Does NOT send a page-size `limit` query param (matches Python).
- Token cache: assertion valid 1h, refreshed 5 min early; access token refreshed 60s before `expires_in`. Concurrent calls share one in-flight token request.
- File inputs: `create/update_configuration` accepts `profile_path` (read & base64) or `profile_base64` + `filename`; `create/update_mdm_server` accepts `certificate_path` or `certificate_base64` + `certificate_name`.
- Linkage tools take `ids: string[]` (min 1; no invented max — Apple validates) and build `{data:[{type, id}]}`. Only documented cap enforced client-side: MDM command targets ≤ 100.
- Private key loaded with `crypto.createPrivateKey(pem)` (accepts PKCS#8 and SEC1 `EC PRIVATE KEY`), passed to jose `SignJWT`.
- Configurations: `type` accepts the full `ConfigurationType` enum; `profile_*` + `filename` required when type is `CUSTOM_SETTING` or `CUSTOM_PROFILE`, optional otherwise (Apple's create schema has no other settings payload). ⚠️ verify live which types Apple accepts.

### Tool inventory
Reads ported (34, = Python `READ_TOOLS`): list_mdm_servers, get_mdm_server, list_devices_for_mdm_server, list_org_devices, get_org_device, get_device_assigned_server, get_device_assigned_server_id, get_device_applecare_coverage, get_device_activity, list_mdm_enrolled_devices, get_mdm_enrolled_device_details, list_blueprints, get_blueprint, list_blueprint_{device,app,configuration,package,user_group,user}_ids, list_configurations, get_configuration, list_apps, get_app, list_packages, get_package, list_users, get_user, list_user_groups, get_user_group, list_user_group_user_ids, list_organizational_units, get_organizational_unit, list_organizational_unit_user_ids, get_audit_events.

Reads new: get_device_activation_lock_status, get_mdm_command_execution, list_webhooks, get_webhook, list_webhook_deliveries; filters added to list_org_devices (serial_number, product_family, purchase_source_type, order_number, status, added/order date ranges) and list_mdm_enrolled_devices (serial_number, device_name, platform, os_version + range, model, enrollment_type, is_supervised, bundle_id, app_name, last_check_in range, etc.). Allowed filter keys are a constant copied verbatim from `docs/apple-api-reference.md`: orgDevices — `serialNumber, productFamily, purchaseSourceType, orderNumber, status, addedToOrgDateTime, orderDateTime` (+ `[GT|GTE|LT|LTE]` suffixes on the two date keys); mdmDevices — every `filter[...]` key listed for `GET /v1/mdmDevices` incl. `[GT|GTE|LT|LTE]` variants; webhook deliveries — `deliveryState, createdDateTimeAtOrAfter, createdDateTimeAtBefore` (verbatim names); audit — `startTimestamp*, endTimestamp*, actorId, subjectId, type`. Tool input: `filters: Record<allowedKey, string>` mapped to `filter[key]`.

Writes (kind):
- create_device_activity (write; destructive per activity type) — ASSIGN_DEVICES, UNASSIGN_DEVICES, ASSIGN_DEVICES_WITH_MDM_MIGRATION_DEADLINE, UPDATE_MDM_MIGRATION_DEADLINE, CANCEL_MDM_MIGRATION, RELEASE_DEVICES; serials min 1; mdm_server_id required for ASSIGN*, optional (accepted, not rejected) for other types; deadline required for *_DEADLINE (≤90 days, validated). [business + school; school: ASSIGN/UNASSIGN only]
- execute_mdm_command (write; destructive per command type) — 9 command types, ≤100 serials, `channel` default `DEVICE`, per-type param validation (ENABLE_LOST_MODE needs message or phone_number, etc.).
- create_blueprint, update_blueprint (write; update exposes only name/description — linkage changes go through add_/remove_ tools); delete_blueprint (destructive)
- add_blueprint_{apps,configurations,devices,packages,user_groups,users} (write); remove_blueprint_* (write — reversible)
- create_configuration, update_configuration (write); delete_configuration (destructive)
- create_mdm_server, update_mdm_server (write); delete_mdm_server (destructive)
- create_webhook, update_webhook (write); delete_webhook (destructive); ping_webhook, redeliver_webhook_delivery (write)

## What Goes Where
- **Implementation Steps**: code, tests, docs in this repo.
- **Post-Completion**: live checks with real Apple account, publishing.

## Implementation Steps

### Task 1: Scaffold TypeScript project
**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `eslint.config.js`, `.prettierrc`, `.gitignore`, `LICENSE`, `.env.example`, `src/index.ts`, `test/sanity.test.ts`

- [x] init npm package (ESM, bin `abm-mcp`, `"files": ["dist"]`, engines node>=20, scripts: build, test, lint, format, typecheck); devDep `tsx` for scripts
- [x] add deps/devDeps listed in Technical Details
- [x] LICENSE: MIT keeping "Copyright (c) 2026 Oleh Sokhan" and adding the rewrite's copyright line
- [x] `.gitignore` covers node_modules, dist, .env, *.pem, *.p8
- [x] `.env.example` with all env vars (no values)
- [x] write sanity test
- [x] run tests - must pass before next task (`npm test && npm run lint && npm run build`)

### Task 2: Config loading
**Files:**
- Create: `src/config.ts`, `test/config.test.ts`

- [x] write tests: required vars, PEM inline vs path (with `~` expansion), scope default `business.api`, host resolution for both scopes + override (trailing slash trimmed), unknown scope without host → error, boolean parsing of ALLOW_WRITES/ALLOW_DESTRUCTIVE (`true`/`1`/`yes`), missing vars listed together in one `ABMConfigError`
- [x] write test: runtime options parse with no credentials set; ALLOW_* coming from ABM_ENV_FILE are ignored
- [x] implement `loadRuntimeOptions(env)`, `loadCredentials(env)`, `readEnvFile(path)` (pure parser, not Node's `process.loadEnvFile`) and `ABMConfigError`
- [x] run tests - must pass before next task

### Task 3: OAuth client assertion and token cache
**Files:**
- Create: `src/auth.ts`, `test/auth.test.ts`

- [x] write tests: assertion header (alg ES256, kid, typ JWT) and claims (sub=iss=client_id, aud=v2 URL, exp>now, jti) verified with generated P-256 key; assertion caching; token request form fields + URL; token cached until expiry-60s; refresh after expiry (fake clock); concurrent callers share one request; non-200 → ABMAPIError; invalid PEM → ABMConfigError
- [x] write test: SEC1 (`BEGIN EC PRIVATE KEY`) PEM also signs
- [x] implement with `crypto.createPrivateKey` + jose `SignJWT`, injectable `fetch` and `now`
- [x] run tests - must pass before next task

### Task 4: HTTP client, pagination, errors
**Files:**
- Create: `src/client.ts`, `src/errors.ts`, `test/client.test.ts`

- [x] write tests: GET with query encoding of `filter[x]` keys; POST/PATCH/DELETE with JSON body; DELETE with body (linkage removal); 204 → `{}`; 404/4xx/5xx → ABMAPIError with parsed or truncated body; 401 retry-once with fresh token; pagination follows `links.next`, a `links.next` on another host is relativized to the configured host and the token is never sent to a foreign origin, stops at limit, limit 0 = all; no page-size query param sent; timeout aborts after 30 s (fake timers)
- [x] implement `ABMClient.request`, `getPaginated`
- [x] run tests - must pass before next task

### Task 5: Tool framework and guards
**Files:**
- Create: `src/tools/types.ts`, `src/tools/register.ts`, `src/redact.ts`, `test/register.test.ts`, `test/redact.test.ts`, `test/helpers/fakeFetch.ts`, `test/helpers/mcp.ts`

- [x] write tests (in-memory MCP client) for every row of the gating decision table, incl. "mixed destructive type, flag off, confirm:true → destructive_disabled" and "mixed destructive type, flag off, dry_run → preview"
- [x] write tests: dry_run works with no credentials configured and makes no fetch call; scope filtering; error mapping (`isError` + JSON keys incl. validation_error); lazy client creation (missing creds → configuration_error on call, not at startup)
- [x] write tests for redaction (secret, passwords, base64 blobs)
- [x] implement `ToolDef` (incl. optional `isDestructive(args)` for mixed tools and `buildRequest(args)` separate from execution), `registerTools(server, defs, runtimeOptions, clientFactory)`, redaction helper
- [x] run tests - must pass before next task

### Task 6: Server and stdio entry point
**Files:**
- Create: `src/server.ts`, `test/server.test.ts`
- Modify: `src/index.ts`

- [x] write test: `createServer(env, fetch)` exposes instructions text and the expected tool set per flags (in-memory client)
- [x] implement `server.ts` (McpServer + instructions describing read/write modes and safety) and `index.ts` (shebang, optional `ABM_ENV_FILE`, stdio transport)
- [x] run tests - must pass before next task

### Task 7: Read tools — devices, MDM servers, activities, commands
**Files:**
- Create: `src/tools/read/devices.ts`, `test/tools/read-devices.test.ts`

- [x] write table-driven tests asserting method/path/query/output key for: list_mdm_servers, get_mdm_server, list_devices_for_mdm_server, list_org_devices (+ filters), get_org_device, get_device_assigned_server(_id), get_device_applecare_coverage, get_device_activity, get_device_activation_lock_status, list_mdm_enrolled_devices (+ filters, unknown filter key rejected), get_mdm_enrolled_device_details, get_mdm_command_execution
- [x] implement; output keys and defaults (limit 100/200/0) match Python version; ids URL-encoded
- [x] run tests - must pass before next task

### Task 8: Read tools — blueprints, configurations, apps, packages, users, groups, OUs, audit
**Files:**
- Create: `src/tools/read/blueprints.ts`, `src/tools/read/catalog.ts`, `src/tools/read/identity.ts`, `test/tools/read-other.test.ts`

- [x] write table-driven tests for the remaining 23 ported reads; audit events require start/end and map optional filters
- [x] implement
- [x] write test asserting the full set of 34 ported tool names (literal copy of Python `READ_TOOLS`) is registered; school-scope registration test
- [x] run tests - must pass before next task

### Task 9: Read tools — webhooks
**Files:**
- Create: `src/tools/read/webhooks.ts`, `test/tools/read-webhooks.test.ts`

- [x] write tests for list_webhooks, get_webhook, list_webhook_deliveries (delivery_state + created date filters, include)
- [x] implement (business scope only); test that webhook tools are absent under school scope
- [x] run tests - must pass before next task

### Task 10: Write — device activities
**Files:**
- Create: `src/tools/write/deviceActivities.ts`, `test/tools/write-device-activities.test.ts`

- [x] write tests: body shape for each activity type (matches Apple example in api reference); mdm_server_id required for ASSIGN*; deadline required, ISO, ≤90 days for *_DEADLINE; serial count bounds; destructive types: destructive_disabled when flag off, confirmation_required without confirm, executes with confirm; dry_run always previews; school scope allows only ASSIGN/UNASSIGN
- [x] implement `create_device_activity`
- [x] run tests - must pass before next task

### Task 11: Write — MDM commands
**Files:**
- Create: `src/tools/write/mdmCommands.ts`, `test/tools/write-mdm-commands.test.ts`

- [x] write tests: body shape; ≤100 targets; per-type param validation; each destructive command type (ERASE_DEVICE, CLEAR_PASSCODE, SET_FIRMWARE_PASSWORD, SET_RECOVERY_LOCK, DEVICE_LOCK, ENABLE_LOST_MODE, ROTATE_FILE_VAULT_KEY) follows the gating table; non-destructive types (DISABLE_LOST_MODE, PLAY_LOST_MODE_SOUND) execute with writes on; passwords redacted in dry_run
- [x] implement `execute_mdm_command`
- [x] run tests - must pass before next task

### Task 12: Write — blueprints and blueprint linkages
**Files:**
- Create: `src/tools/write/blueprints.ts`, `test/tools/write-blueprints.test.ts`

- [x] write tests: create (name required, optional description + initial relationships), update (PATCH with id in body; only name/description), delete (destructive), add/remove for 6 relation kinds with correct resource `type` strings and DELETE-with-body
- [x] implement 15 tools
- [x] run tests - must pass before next task

### Task 13: Write — configurations
**Files:**
- Create: `src/tools/write/configurations.ts`, `test/tools/write-configurations.test.ts`

- [x] write tests: create requires name + type (enum); profile required for CUSTOM_SETTING/CUSTOM_PROFILE (validation_error otherwise), optional for other types; profile from path (temp file) or base64; platforms enum; update partial attributes; delete destructive; missing file → readable error
- [x] implement 3 tools
- [x] run tests - must pass before next task

### Task 14: Write — MDM servers
**Files:**
- Create: `src/tools/write/mdmServers.ts`, `test/tools/write-mdm-servers.test.ts`

- [x] write tests: create requires server_name + certificate (path or base64); update supports default_product_families enum, enable_mdm_disown_flag; delete destructive; certificate redacted in dry_run
- [x] implement 3 tools
- [x] run tests - must pass before next task

### Task 15: Write — webhooks
**Files:**
- Create: `src/tools/write/webhooks.ts`, `test/tools/write-webhooks.test.ts`

- [x] write tests: create requires name/enabled/event_types/secret/https url; update partial; delete destructive; ping_webhook body; redeliver_webhook_delivery body (template relationship); secret redacted in dry_run
- [x] implement 5 tools
- [x] run tests - must pass before next task

### Task 16: Live read-only smoke script
**Files:**
- Create: `scripts/live-smoke.ts`, `test/live-smoke-args.test.ts`

- [x] script run as `ABM_ENV_FILE=~/.apple/apple_bussiness/.env ABM_PRIVATE_KEY_PATH=~/.apple/apple_bussiness/MCP.pem ABM_KEY_ID=<id> npm run smoke:live`; accepts `CLIENT_ID` alias for `ABM_CLIENT_ID`; `ABM_KEY_ID` must be supplied separately; fetches token, calls list_mdm_servers, list_org_devices(limit 5), list_blueprints(limit 5), and builds one write request via the tool def's `buildRequest` (dry_run path, no registration needed); prints counts only (no device data/secrets)
- [x] never registers writes as non-dry-run; refuses to run if ABM_ALLOW_DESTRUCTIVE is set
- [x] unit-test the env alias mapping
- [x] add `npm run smoke:live` (`tsx scripts/live-smoke.ts`, not part of `npm test`)
- [x] run tests - must pass before next task

### Task 17: Verify acceptance criteria
- [x] all 34 ported + 5 new read tools + all write tools registered under the right flags (list via in-memory client test)
- [x] verify gating matrix (writes off / writes on / writes+destructive) × (business / school)
- [x] run full suite: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`
- [x] `npm pack --dry-run` contains only dist, README, LICENSE, package.json
- [x] start built server over stdio and list tools via SDK client script
- [x] run tests - must pass before next task

### Task 18: [Final] Update documentation
- [x] README: install (npx), env vars, Claude Desktop / Claude Code config snippets, read + write tool tables, safety model, school vs business, attribution to original project
- [x] CHANGELOG.md (2.0.0: TypeScript rewrite + write API; note `isError` behaviour change, no implicit `.env`), CLAUDE.md with project conventions
- [x] run tests - must pass (`npm test && npm run lint && npm run build`)
- [x] move this plan to `docs/plans/completed/` (skipped - harness moves the plan after all phases)

## Post-Completion
*Items requiring manual intervention or external systems*

**Manual verification**:
- verify live: which ConfigurationType values Apple accepts on create; whether UNASSIGN/migration activities need mdmServer
- live smoke (`npm run smoke:live`) against the real Apple Business account — needs the API key's Key ID (`ABM_KEY_ID`), not present in `~/.apple/apple_bussiness/.env`
- live write tests (e.g. create+delete a test blueprint, ping a webhook) only with explicit user approval per action
- destructive commands (erase/release/lock) never tested live without explicit approval on a dedicated test device

**External system updates**:
- npm publish, GitHub repo + release tag, optional cc-things marketplace entry — only when user asks

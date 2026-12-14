# Changelog

## 2.1.0 - 2026-12-14

- Claude Desktop bundle: `npm run pack:mcpb` writes `dist/abm-mcp-<version>.mcpb` (manifest in `mcpb/manifest.json`), installable from Settings > Extensions with a credentials form. Writes stay off unless enabled in the form.
- Bundled Claude Code skill (`skills/apple-business/SKILL.md`, shipped with the plugin): tool map, audits, write-safety order including the destructive preflight, and a release-device workflow that shows the device's details from both systems and, after approval, unassigns it in Apple Business Manager and then deletes it from the MDM connector.
- fix(deps): `tmp` overridden to ^0.2.6 (CVE-2026-44705, dev dependency).

## 2.0.0 - 2026-12-10

- Installable as a Claude Code plugin (`apple-business`, marketplace `oleggohman/cc-things`). `npm run build` now bundles `src/index.ts` with esbuild into one self-contained `dist/index.js`, which is committed; `npm run check:dist` fails when it is stale. Writes stay off unless enabled in the plugin settings.
- Rewrite in TypeScript (ESM, Node 20+), published as `abm-mcp` and run with `npx` over stdio. Based on [o-sokhan/abm-mcp](https://github.com/o-sokhan/abm-mcp).
- All 34 read tools of the Python version keep their names and output keys.
- New reads (Apple Business API 2.9): `get_device_activation_lock_status`, `get_mdm_command_execution`, `list_webhooks`, `get_webhook`, `list_webhook_deliveries`. Filters added to `list_org_devices` and `list_mdm_enrolled_devices`.
- New write tools: device activities, MDM commands, blueprints and linkages, configurations, MDM servers, webhooks. Off by default (`ABM_ALLOW_WRITES`); destructive operations also need `ABM_ALLOW_DESTRUCTIVE` and `confirm: true`; every write supports `dry_run`.
- Apple School Manager scope (`school.api`) registers only the supported subset.
- Behaviour change: error results now carry `isError: true`.
- Behaviour change: no implicit `.env` loading from the working directory. Use `ABM_ENV_FILE` (credential and scope variables only).
- Behaviour change: an unknown `ABM_SCOPE` (anything other than `business.api` or `school.api`) makes the server refuse to start with an error on stderr naming the allowed scopes. `ABM_API_HOST` still overrides the host of a known scope.
- Credentials are loaded lazily on the first API call, so the server starts without them.
- Added `npm run smoke:live`, a read-only live check (needs `ABM_KEY_ID`).
- Tool arguments are strict: unknown arguments and non-boolean `dry_run` / `confirm` values are rejected with `validation_error`.
- Token requests time out after 30 s; pagination fails instead of looping when `links.next` repeats; `profile_path` / `certificate_path` files are limited to 5 MB, and files under `~/.ssh` or holding a PEM private key are refused.
- `dry_run` previews mask credentials embedded in a URL; an unparseable private key is reported as `configuration_error` and picked up again once fixed, without a restart.

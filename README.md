# abm-mcp

MCP server for the Apple Business Manager and Apple School Manager API. It exposes read tools by default and a guarded set of write tools that you must opt into.

TypeScript rewrite of the read-only Python server [o-sokhan/abm-mcp](https://github.com/o-sokhan/abm-mcp) (MIT), extended with the Apple Business API 2.9 write surface. Tool names are unchanged from the Python version, so it is a drop-in replacement for the read tools.

Repository: https://github.com/oleggohman/apple-business-mcp

## Install

Requires Node.js 20 or newer. Run it over stdio with `npx`:

```bash
npx -y abm-mcp
```

## Install as Claude Code plugin

The plugin ships a self-contained bundle (`dist/index.js`), so it needs only Node.js 20 or newer and no `npm install`.

```
/plugin marketplace add oleggohman/cc-things
/plugin install apple-business@oleggohman-cc-things
```

Claude Code asks for these settings when you enable the plugin:

| Field               | Required | Description                                                      |
| ------------------- | -------- | ---------------------------------------------------------------- |
| `client_id`         | yes      | API client id from Apple Business Manager                        |
| `key_id`            | yes      | Key id of the API key                                            |
| `private_key_path`  | yes      | Absolute path to the `.pem` / `.p8` private key file             |
| `scope`             | no       | exactly `business.api` (default) or `school.api`                 |
| `allow_writes`      | no       | `false` by default; `true` registers the write tools             |
| `allow_destructive` | no       | `false` by default; `true` also registers destructive operations |

Writes are off by default: the plugin starts read-only, and destructive operations additionally need `confirm: true` on each call (see the safety model).

## Claude Code skill

The plugin also ships a skill (`skills/apple-business/SKILL.md`) that teaches Claude how to use these tools. It covers a map of the tools, audit recipes, the safe order for writes (preview with `dry_run`, then approval, then execution, with a preflight before destructive calls) and a release-device workflow: show the device's details from both systems and, after approval, unassign it in Apple Business Manager and then delete it from your MDM connector.

## Install in Claude Desktop (.mcpb)

Claude Desktop chat does not load local servers from a Claude Code plugin marketplace, so for Desktop build an MCP Bundle instead. It holds the same self-contained `dist/index.js` and needs only Node.js 20 or newer.

```bash
git clone https://github.com/oleggohman/apple-business-mcp && cd apple-business-mcp
npm install
npm run pack:mcpb
```

This writes `dist/abm-mcp-<version>.mcpb`. In Claude Desktop open Settings > Extensions, drag the file in and fill in the form. The fields are the ones in the plugin settings table above, with two differences: `private_key_path` is picked with a file chooser, and `allow_writes` / `allow_destructive` are on/off switches. `scope` must be exactly `business.api` or `school.api`; any other value stops the server and Desktop shows only a generic error. Writes stay off unless you turn on `allow_writes` (and `allow_destructive` for destructive operations).

To update, run `git pull` and `npm run pack:mcpb` again, then install the new `.mcpb` over the old one in Settings > Extensions.

## Configuration

| Variable                | Required | Description                                                                                                                                                    |
| ----------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ABM_CLIENT_ID`         | yes      | API client id from Apple Business Manager                                                                                                                      |
| `ABM_KEY_ID`            | yes      | Key id of the API key                                                                                                                                          |
| `ABM_PRIVATE_KEY_PATH`  | one of   | Path to the EC private key (`~` is expanded)                                                                                                                   |
| `ABM_PRIVATE_KEY_PEM`   | one of   | The private key inline, as PEM                                                                                                                                 |
| `ABM_SCOPE`             | no       | `business.api` (default) or `school.api`; any other value: the server refuses to start                                                                         |
| `ABM_API_HOST`          | no       | Override the API host (trailing slash trimmed). Defaults: `https://api-business.apple.com` for `business.api`, `https://api-school.apple.com` for `school.api` |
| `ABM_ENV_FILE`          | no       | Env file merged in for credential and scope variables only                                                                                                     |
| `ABM_ALLOW_WRITES`      | no       | `true`, `1` or `yes` registers the write tools                                                                                                                 |
| `ABM_ALLOW_DESTRUCTIVE` | no       | Also registers destructive operations (needs `ABM_ALLOW_WRITES`, see safety model)                                                                             |

There is no implicit `.env` loading from the working directory. `ABM_ALLOW_WRITES` and `ABM_ALLOW_DESTRUCTIVE` are read from the real process environment only, never from `ABM_ENV_FILE`. Credentials are loaded lazily on the first real API call, so the server starts and lists tools without them. An unreadable `ABM_ENV_FILE` does not stop the server either: every API call then returns `configuration_error` until the file is fixed and the server restarted.

Env file values are single-line `KEY=VALUE` pairs. Inside double quotes `\n` becomes a newline, so an inline key can be written as `ABM_PRIVATE_KEY_PEM="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"`.

### Claude Desktop (manual JSON config)

```json
{
  "mcpServers": {
    "abm": {
      "command": "npx",
      "args": ["-y", "abm-mcp"],
      "env": {
        "ABM_CLIENT_ID": "<client id>",
        "ABM_KEY_ID": "<key id>",
        "ABM_PRIVATE_KEY_PATH": "/path/to/private-key.pem"
      }
    }
  }
}
```

### Claude Code

```bash
claude mcp add abm \
  -e ABM_CLIENT_ID=<client id> \
  -e ABM_KEY_ID=<key id> \
  -e ABM_PRIVATE_KEY_PATH=/path/to/private-key.pem \
  -- npx -y abm-mcp
```

To enable writes add `"ABM_ALLOW_WRITES": "true"` to the env block (or `-e ABM_ALLOW_WRITES=true`).

## Tools

### Read tools (always registered)

Business scope has 39 read tools, school scope has 10 (marked below).

| Area                     | Tools                                                                                                                                                                                                           |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MDM servers (school too) | `list_mdm_servers`, `get_mdm_server`, `list_devices_for_mdm_server`                                                                                                                                             |
| Org devices (school too) | `list_org_devices` (with filters), `get_org_device`, `get_device_assigned_server`, `get_device_assigned_server_id`, `get_device_applecare_coverage`, `get_device_activation_lock_status`, `get_device_activity` |
| Enrolled devices         | `list_mdm_enrolled_devices` (with filters), `get_mdm_enrolled_device_details`, `get_mdm_command_execution`                                                                                                      |
| Blueprints               | `list_blueprints`, `get_blueprint`, `list_blueprint_{device,app,configuration,package,user_group,user}_ids`                                                                                                     |
| Configurations, apps     | `list_configurations`, `get_configuration`, `list_apps`, `get_app`, `list_packages`, `get_package`                                                                                                              |
| Users and org            | `list_users`, `get_user`, `list_user_groups`, `get_user_group`, `list_user_group_user_ids`, `list_organizational_units`, `get_organizational_unit`, `list_organizational_unit_user_ids`                         |
| Audit                    | `get_audit_events`                                                                                                                                                                                              |
| Webhooks                 | `list_webhooks`, `get_webhook`, `list_webhook_deliveries`                                                                                                                                                       |

### Write tools (need `ABM_ALLOW_WRITES=true`)

| Area              | Tools                                                                                                                                            | Destructive                                                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| Device activities | `create_device_activity` (school: ASSIGN and UNASSIGN only)                                                                                      | UNASSIGN_DEVICES, RELEASE_DEVICES, CANCEL_MDM_MIGRATION                                                                      |
| MDM commands      | `execute_mdm_command` (up to 100 devices)                                                                                                        | ERASE_DEVICE, CLEAR_PASSCODE, SET_FIRMWARE_PASSWORD, SET_RECOVERY_LOCK, DEVICE_LOCK, ENABLE_LOST_MODE, ROTATE_FILE_VAULT_KEY |
| Blueprints        | `create_blueprint`, `update_blueprint`, `add_blueprint_*` and `remove_blueprint_*` (apps, configurations, devices, packages, user_groups, users) | `delete_blueprint`                                                                                                           |
| Configurations    | `create_configuration`, `update_configuration`                                                                                                   | `delete_configuration`                                                                                                       |
| MDM servers       | `create_mdm_server`, `update_mdm_server`                                                                                                         | `delete_mdm_server`                                                                                                          |
| Webhooks          | `create_webhook`, `update_webhook`, `ping_webhook`, `redeliver_webhook_delivery`                                                                 | `delete_webhook`                                                                                                             |

Tool counts by scope and flags:

| Scope          | Reads only | `ABM_ALLOW_WRITES` | Writes + `ABM_ALLOW_DESTRUCTIVE` |
| -------------- | ---------- | ------------------ | -------------------------------- |
| `business.api` | 39         | 63                 | 67                               |
| `school.api`   | 10         | 11                 | 11                               |

Note: `create_device_activity` and `execute_mdm_command` count as write tools even though some of their types are destructive, so they are present from the writes tier.

## Safety model

- Writes are off by default. Without `ABM_ALLOW_WRITES` no write tool is listed at all.
- Destructive operations need `ABM_ALLOW_DESTRUCTIVE=true` and `confirm: true` on each call.
- Every write tool accepts `dry_run: true`. It returns `{dry_run, method, path, body}` without calling Apple and without needing credentials. Secrets and passwords are shown as `<redacted>`, base64 certificate or profile payloads as `<redacted N bytes>`, and credentials embedded in a URL (`https://user:pass@host/...`) as `https://<redacted>@host/...`.
- Arguments are strict: an unknown or misspelt argument, or a `dry_run` / `confirm` that is not a real boolean (for example `"true"`), is a `validation_error` and nothing is sent.
- `profile_path` (configurations) and `certificate_path` (MDM servers) make the server read that file from its own host and upload it base64-encoded to Apple. The file is read during `dry_run` too (the preview shows only its size). Files under `~/.ssh` and files that contain a PEM private key (such as the ABM API key) are refused. Any other regular file the server process can read is accepted, with a 5 MB limit and no file-type check, so a model that can call these tools can send local files to your Apple organisation. If that is a concern, leave writes off or pass the content yourself with `profile_base64` + `filename` / `certificate_base64` + `certificate_name`.
- Secrets are never logged.

Gating decision table:

| Writes | Destructive | Tool / call                      | dry_run | confirm      | Outcome                           |
| ------ | ----------- | -------------------------------- | ------- | ------------ | --------------------------------- |
| off    | any         | any write tool                   | -       | -            | tool not registered (not listed)  |
| on     | any         | non-destructive write            | false   | -            | executes                          |
| on     | any         | any registered write             | true    | any          | returns preview, no HTTP, no auth |
| on     | off         | pure-destructive tool            | -       | -            | tool not registered               |
| on     | off         | mixed tool, destructive type     | false   | any          | `destructive_disabled` error      |
| on     | on          | destructive (pure or mixed type) | false   | false/absent | `confirmation_required` error     |
| on     | on          | destructive (pure or mixed type) | false   | true         | executes                          |

Pure-destructive tools are the four `delete_*` tools. Mixed tools are `create_device_activity` and `execute_mdm_command`, where only certain types are destructive. Lost Mode blocks other MDM commands on the device (Apple error 12078).

## Errors

Failures are returned as tool results with `isError: true` and JSON text `{error, message, status_code?, details?}`. `error` is one of `configuration_error`, `api_error`, `validation_error`, `confirmation_required`, `destructive_disabled`. The `isError` flag is a behaviour change from the Python version.

- Calling a tool that is not registered (unknown name, or disabled by the flags or scope) returns `validation_error` with the message `Unknown or disabled tool: <name>`.
- A request or token request that times out (30 s) returns `api_error` with `status_code: 0`.
- A network failure without an HTTP response returns `api_error` without `status_code`.

## School vs business

`ABM_SCOPE=school.api` registers only what the Apple School Manager API supports: org devices, MDM servers, device activities (ASSIGN and UNASSIGN), AppleCare coverage and activation lock status. Blueprints, users, webhooks and the rest are business-only.

## Development

```bash
npm install
npm test            # vitest, no live Apple calls
npm run lint
npm run typecheck
npm run build       # bundles dist/index.js (committed)
npm run check:dist  # fails when the committed bundle is stale
npm run pack:mcpb   # builds the Claude Desktop bundle dist/abm-mcp-<version>.mcpb
npx prettier --check .
```

### Live smoke test

`npm run smoke:live` runs `tsx scripts/live-smoke.ts`, a read-only check against the real API (counts only, no device data). It is not part of `npm test`. It needs `ABM_KEY_ID` in the environment in addition to the client id and private key, because the key id is not stored in the env file:

```bash
ABM_ENV_FILE=/path/to/.env ABM_PRIVATE_KEY_PATH=/path/to/private-key.pem ABM_KEY_ID=<key id> npm run smoke:live
```

`CLIENT_ID` is accepted as an alias for `ABM_CLIENT_ID`, from the environment or from the env file. The script refuses to run when `ABM_ALLOW_DESTRUCTIVE` has any non-empty value, even `false`; unset it first.

## Attribution and license

Based on [o-sokhan/abm-mcp](https://github.com/o-sokhan/abm-mcp) (MIT). Released under the MIT license, see `LICENSE`.

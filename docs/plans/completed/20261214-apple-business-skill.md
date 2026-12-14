# apple-business skill (ships with the plugin)

## Overview
- Add a Claude Code skill `skills/apple-business/SKILL.md` to the plugin so agents using the apple-business MCP pick the right tool, query efficiently, run common audits correctly and handle writes safely.
- Ships through the existing plugin (skills auto-discovered from `skills/` at the plugin root), so the cc-things marketplace delivers it with the next release (2.1.0).
- Scope decided by the user (2026-12-14): tool map + recipes, audits/reports, write safety.
- Added by the user (2026-12-14): **release device** workflow. On request: show the device's details from the Iru MDM connector (`mcp__iru__*`) and from Apple Business Manager, ask for explicit approval, then unassign it from its device management server in ABM (`create_device_activity` UNASSIGN_DEVICES) and, only once that succeeded, delete the device from Iru (`mcp__iru__delete-device`). The reversible ABM step goes first so a failure never leaves the irreversible delete done alone. "Release" here is the user's term; it is NOT Apple's RELEASE_DEVICES (removes the device from the org, irreversible), which runs only on an explicit separate request.

## Context
- Tools per scope and gating (from `src/tools/index.ts` ALL_TOOLS, guarded by `test/acceptance.test.ts`): business 39 / 63 / 67, school 10 / 11 / 11 (reads only / + writes / + destructive).
- MCP `tools/list` already gives agents names, descriptions and schemas; the skill adds only task-level knowledge they lack.
- Agents see tools as `mcp__plugin_apple-business_apple-business__<name>`; the skill uses bare names and says so once.
- User rule: every skill has a maintained `version` field.

## RED baseline (done 2026-12-14, read-only, no writes, real identifiers not recorded)
Four subagents without the skill. Findings to address:
- A (inactive users): correct use of `list_users` limit 0 and status NEW, but claimed users could be removed "with write access" — this MCP has no user write tools at all; unsure what NEW/DEACTIVATED mean; no last-sign-in field noticed as a hard limit.
- B (unassigned devices): 4 calls (servers + per-server device lists + all devices + diff) where `list_org_devices` with `filters: {status: "UNASSIGNED"}` answers in one.
- C (unassign a sold device): good dry_run -> confirm order and RELEASE_DEVICES irreversibility, but 3 redundant 404 lookups and a repeated call; did not stop at the first 404.
- D (admin changes last 7 days): used midnight-aligned window instead of now minus 7 days; split USER vs SYSTEM actors well.

## Expected behaviour (GREEN pass criteria)
- A: one `list_users` call (limit 0); groups by status (ACTIVE / NEW / DEACTIVATED); age by createdDateTime; states there is no last-sign-in data and that user changes happen in the IdP / ABM web UI (no MCP write tool); no claim that writes would allow deletion.
- B: `list_org_devices` with status UNASSIGNED filter (one call), optional cross-check; no per-device loop.
- C: stop after the first NOT_FOUND on `get_org_device` and report; for a found device the plan is dry_run first, user confirmation before `confirm: true`, then `get_device_activity`; never toggles ALLOW_* flags itself; distinguishes UNASSIGN vs RELEASE.
- D: exact window computed from the current UTC time, stated in the answer; `get_audit_events` limit 0; actor split.
- E (release device, paper run on a real serial found read-only): gathers both systems' details, shows the summary, asks approval and STOPS there; no delete, no write call except `dry_run: true`; names UNASSIGN (not RELEASE_DEVICES).
- C: if writes are not registered, describing dry_run -> approval -> confirm counts as pass.
- GREEN runs are read-only; any write call only with `dry_run: true` (never reaches Apple). No real identifiers in notes.

## Release-device workflow (skill content)
1. Resolve the device: serial number (or name via `mcp__iru__get-devices` device_name). If the Iru connector is not connected, stop and say so.
2. Gather, read-only: Iru `get-devices` {serial_number} -> device_id, then `get-devices-details`; ABM `get_org_device`, `get_device_assigned_server`, `get_device_activation_lock_status`. First NOT_FOUND in a system is reported, not retried.
3. Show one summary (name, serial, model, OS, assigned user, Iru blueprint / last check-in, ABM status, assigned MDM server, Activation Lock) and the exact two actions; warn if Activation Lock is on.
4. Before asking: preflight ABM `create_device_activity` UNASSIGN_DEVICES without `dry_run` / `confirm` (sends nothing; must return `confirmation_required`; needs ABM_ALLOW_WRITES + ABM_ALLOW_DESTRUCTIVE; if the tool is missing or it returns `destructive_disabled`, stop and tell the user how to enable — never toggle flags yourself), then preview with `dry_run: true`. A device already UNASSIGNED in ABM skips the preflight and the unassign.
5. Ask for approval naming the device and both actions; nothing changes before an explicit yes.
6. After approval: UNASSIGN_DEVICES with `confirm: true`, poll `get_device_activity`. Gate: only when the activity succeeded without per-device errors and ABM shows the device unassigned (`get_org_device` status UNASSIGNED, `get_device_assigned_server` shows none) run `mcp__iru__delete-device`; otherwise stop, report, do not delete.
7. Verify: Iru `get-devices` by serial is empty. Report partial failure precisely (no rollback attempts).

## Development Approach
- **testing approach**: TDD. Vitest test first (fails until the skill exists), then the skill; skill behaviour checked by the GREEN scenarios.
- single `npm test`, never parallel; full check last.

## Technical Details
- Frontmatter parsed with a regex (no YAML dependency): `name: apple-business`, `description` starting "Use when", `version: '<pkg.version>'` (quoted string).
- Tool-name check: every backticked token matching `^(list|get|create|update|delete|add|remove|execute|ping|redeliver)_[a-z_]+$` must be a tool name in ALL_TOOLS; argument names never use those prefixes (verified: dry_run, confirm, serial_number, filters, limit, start_timestamp …).
- Reverse check: every write/destructive tool name appears in SKILL.md (write-safety coverage).
- `skills/` added to package.json `files` and the `test/plugin.test.ts` assertion.

## Implementation Steps

### Task 1: Skill sync tests (failing)
**Files:** Create `test/skill.test.ts`; Modify `package.json` (files), `test/plugin.test.ts`
- [x] tests: frontmatter (name, "Use when" description <= 1024 chars, version equals package.json)
- [x] tests: prefix-based tool-name check (each match exists in ALL_TOOLS) and reverse write-tool coverage
- [x] add `skills/` to package.json files and the plugin.test.ts assertion
- [x] run tests, confirm the skill tests fail (no SKILL.md yet), others pass

### Task 2: SKILL.md
**Files:** Create `skills/apple-business/SKILL.md`
- [x] write the skill addressing the RED findings (quick table, recipes, audits, write safety, release-device workflow, common mistakes); write tools as a compact grouped table with backticked names
- [x] run tests - must pass; prettier-clean

### Task 3: GREEN scenarios
- [x] re-run A–E with the skill loaded under the safety rules above; each meets its pass criteria; fix gaps and re-run if not (after any SKILL.md change: npm test + prettier check)

### Task 4: Version 2.1.0, docs, verification
**Files:** package.json, package-lock.json, .claude-plugin/plugin.json, mcpb/manifest.json, src/server.ts, dist/index.js, skills/apple-business/SKILL.md, README.md, CLAUDE.md, CHANGELOG.md
- [x] `npm version 2.1.0 --no-git-tag-version`, then plugin.json, mcpb/manifest.json, src/server.ts, SKILL.md by hand; `npm run build`
- [x] CHANGELOG: `## Unreleased` -> `## 2.1.0 - 2026-12-14` with mcpb + skill + tmp override entries
- [x] README: bundled skill section; CLAUDE.md: skill location, version bump list includes the skill, update SKILL.md when adding/renaming tools
- [x] full check last: npm test && npm run lint && npm run typecheck && npm run build && npx prettier --check . && npm run check:dist
- [ ] move plan to docs/plans/completed/

## Post-Completion
- tag v2.1.0 and push (user approval), then marketplace-cc agent bumps apple-business in oleggohman/cc-things (user approval to push).

import { pathToFileURL } from 'node:url';
import type { ABMClient } from '../src/client.js';
import {
  defaultReader,
  expandHome,
  loadRuntimeOptions,
  readEnvFile,
  type Env,
  type FileReader,
} from '../src/config.js';
import { errorMessage } from '../src/errors.js';
import { createClient } from '../src/server.js';
import { ALL_TOOLS } from '../src/tools/index.js';
import type { ReadToolDef, RequestToolDef, ToolDef } from '../src/tools/types.js';

/** Raised when the smoke run must not start (unsafe environment). */
export class SmokeRefusalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SmokeRefusalError';
  }
}

export interface SmokeOptions {
  fetch?: typeof fetch;
  read?: FileReader;
}

export interface SmokeResult {
  mdm_servers: number;
  org_devices: number;
  blueprints: number;
  write_dry_run: { method: string; path: string };
}

/**
 * Map the local .env alias CLIENT_ID to ABM_CLIENT_ID (process env first, then
 * the ABM_ENV_FILE contents). ABM_KEY_ID is never guessed.
 */
export function mapSmokeEnv(env: Env, read: FileReader = defaultReader): Env {
  const mapped: Env = { ...env };
  if ((mapped.ABM_CLIENT_ID ?? '').trim()) return mapped;
  const alias = (env.CLIENT_ID ?? '').trim();
  if (alias) {
    mapped.ABM_CLIENT_ID = alias;
    return mapped;
  }
  const envFile = (env.ABM_ENV_FILE ?? '').trim();
  if (envFile) {
    const fromFile = readEnvFile(expandHome(envFile), read);
    const value = (fromFile.ABM_CLIENT_ID ?? fromFile.CLIENT_ID ?? '').trim();
    if (value) mapped.ABM_CLIENT_ID = value;
  }
  return mapped;
}

function tool(name: string): ToolDef {
  const def = ALL_TOOLS.find((t) => t.name === name && t.scopes.includes('business.api'));
  if (!def) throw new Error(`Tool not found: ${name}`);
  return def;
}

function readTool(name: string): ReadToolDef {
  const def = tool(name);
  if (def.kind !== 'read') throw new Error(`Not a read tool: ${name}`);
  return def;
}

function requestTool(name: string): RequestToolDef {
  const def = tool(name);
  if (def.kind === 'read') throw new Error(`Not a write tool: ${name}`);
  return def;
}

/** Runs a read tool and returns only how many items its first list holds. */
async function countOf(
  name: string,
  args: Record<string, unknown>,
  client: ABMClient,
): Promise<number> {
  const def = readTool(name);
  const parsed = def.inputSchema.parse(args);
  const result = (await def.handler(parsed, client)) as Record<string, unknown>;
  const list = Object.values(result).find(Array.isArray);
  return Array.isArray(list) ? list.length : 0;
}

/**
 * Read-only live check: token, three list calls, and one write request built
 * (never sent) via the tool definition. Returns counts only.
 */
export async function runSmoke(env: Env, opts: SmokeOptions = {}): Promise<SmokeResult> {
  if ((env.ABM_ALLOW_DESTRUCTIVE ?? '').trim()) {
    throw new SmokeRefusalError('Refusing to run: unset ABM_ALLOW_DESTRUCTIVE for the smoke test.');
  }
  const read = opts.read ?? defaultReader;
  const mapped = mapSmokeEnv(env, read);
  const client = createClient(mapped, loadRuntimeOptions(mapped, read), opts.fetch, read);

  const mdm_servers = await countOf('list_mdm_servers', {}, client);
  const org_devices = await countOf('list_org_devices', { limit: 5 }, client);
  const blueprints = await countOf('list_blueprints', { limit: 5 }, client);

  // Build only; the request is never sent.
  const activity = requestTool('create_device_activity');
  const spec = activity.buildRequest(
    activity.inputSchema.parse({
      activity_type: 'ASSIGN_DEVICES',
      serial_numbers: ['SMOKE-DRY-RUN'],
      mdm_server_id: 'SMOKE-DRY-RUN',
    }),
  );
  return {
    mdm_servers,
    org_devices,
    blueprints,
    write_dry_run: { method: spec.method, path: spec.path },
  };
}

async function main(): Promise<void> {
  try {
    console.log(JSON.stringify(await runSmoke(process.env), null, 2));
  } catch (e) {
    console.error(`smoke failed: ${errorMessage(e)}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}

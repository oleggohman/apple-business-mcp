import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ABMTokenProvider, parsePrivateKey } from './auth.js';
import { ABMClient } from './client.js';
import {
  loadCredentials,
  loadRuntimeOptions,
  requireHost,
  type Env,
  type FileReader,
  type RuntimeOptions,
} from './config.js';
import { ALL_TOOLS } from './tools/index.js';
import { registerTools } from './tools/register.js';
import type { ToolDef } from './tools/types.js';

export const NAME = 'abm-mcp';
export const VERSION = '2.0.0';

export const INSTRUCTIONS = [
  'Apple Business Manager / Apple School Manager API.',
  'Read tools are always available. Write tools are registered only when the server runs with ABM_ALLOW_WRITES=true.',
  'Destructive operations (deletes, erase/lock/unassign style actions) additionally need ABM_ALLOW_DESTRUCTIVE=true, and each call must pass confirm: true.',
  'Every write tool accepts dry_run: true, which returns the request that would be sent (secrets redacted) without calling Apple.',
  'Errors come back as tool results with isError: true and JSON {error, message, status_code?, details?}.',
].join('\n');

export interface CreateServerOptions {
  /** Tool definitions to register (defaults to every tool). */
  defs?: ToolDef[];
  /** File reader used for ABM_ENV_FILE and the private key (injectable for tests). */
  read?: FileReader;
}

/** Builds the API client for the resolved options; throws ABMConfigError when misconfigured. */
export function createClient(
  env: Env,
  options: RuntimeOptions,
  fetchFn: typeof fetch = fetch,
  read?: FileReader,
): ABMClient {
  const host = requireHost(options);
  const credentials = loadCredentials(env, read);
  // Checked here so a bad key fails creation instead of living on in a cached client.
  parsePrivateKey(credentials.privateKeyPem);
  const tokens = new ABMTokenProvider({ credentials, scope: options.scope, fetch: fetchFn });
  return new ABMClient({ host, tokens, fetch: fetchFn });
}

/**
 * Builds the MCP server. Tools are chosen from env flags and scope at startup;
 * credentials are only loaded lazily, on the first real API call.
 */
export function createServer(
  env: Env,
  fetchFn: typeof fetch = fetch,
  opts: CreateServerOptions = {},
): McpServer {
  const options = loadRuntimeOptions(env, opts.read);
  const server = new McpServer({ name: NAME, version: VERSION }, { instructions: INSTRUCTIONS });

  // One client (and token provider) per server. A failed creation, such as a
  // config error, is not cached so a later call can succeed once it is fixed.
  let cached: ABMClient | undefined;
  const clientFactory = (): ABMClient => {
    cached ??= createClient(env, options, fetchFn, opts.read);
    return cached;
  };

  registerTools(server, opts.defs ?? ALL_TOOLS, options, clientFactory);
  return server;
}

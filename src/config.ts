import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export type Env = Record<string, string | undefined>;
export type FileReader = (path: string) => string;

/** Raised when required configuration is missing or invalid. */
export class ABMConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ABMConfigError';
  }
}

export const SCOPE_HOSTS: Record<string, string> = {
  'business.api': 'https://api-business.apple.com',
  'school.api': 'https://api-school.apple.com',
};

export const DEFAULT_SCOPE = 'business.api';

export interface RuntimeOptions {
  scope: string;
  /** Resolved API host (no trailing slash); undefined when hostError is set. */
  host?: string;
  hostError?: string;
  /** Set when ABM_ENV_FILE could not be read at startup; reported on the first API call. */
  envFileError?: string;
  allowWrites: boolean;
  allowDestructive: boolean;
}

export interface Credentials {
  clientId: string;
  keyId: string;
  privateKeyPem: string;
}

// Variables that may come from ABM_ENV_FILE. The write-safety switches are
// deliberately absent: they are honoured only from the real process env.
const ENV_FILE_KEYS = new Set([
  'ABM_CLIENT_ID',
  'ABM_KEY_ID',
  'ABM_PRIVATE_KEY_PATH',
  'ABM_PRIVATE_KEY_PEM',
  'ABM_SCOPE',
  'ABM_API_HOST',
]);

export const defaultReader: FileReader = (path) => readFileSync(path, 'utf8');

/**
 * Pure KEY=VALUE parser (comments, export prefix, single/double quotes). Values
 * are single-line; \n inside double quotes becomes a newline (inline PEM).
 */
export function readEnvFile(
  path: string,
  read: FileReader = defaultReader,
): Record<string, string> {
  let text: string;
  try {
    text = read(path);
  } catch (e) {
    throw new ABMConfigError(`Cannot read env file ${path}: ${(e as Error).message}`);
  }
  const out: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1] as string;
    let value = (m[2] as string).trim();
    const quote = value[0];
    if ((quote === '"' || quote === "'") && value.indexOf(quote, 1) > 0) {
      value = value.slice(1, value.indexOf(quote, 1));
      if (quote === '"') value = value.replace(/\\n/g, '\n');
    } else {
      value = value.replace(/\s+#.*$/, '').trim();
    }
    out[key] = value;
  }
  return out;
}

/** Merge ABM_ENV_FILE (credential/scope vars only) under the real env. */
function mergeEnvFile(env: Env, read: FileReader): Env {
  const path = env.ABM_ENV_FILE?.trim();
  if (!path) return env;
  const merged: Env = { ...env };
  for (const [key, value] of Object.entries(readEnvFile(expandHome(path), read))) {
    if (ENV_FILE_KEYS.has(key) && !(env[key] ?? '').trim()) merged[key] = value;
  }
  return merged;
}

export function expandHome(path: string): string {
  if (path === '~') return homedir();
  if (path.startsWith('~/')) return join(homedir(), path.slice(2));
  return path;
}

function parseBool(value: string | undefined): boolean {
  return ['true', '1', 'yes'].includes((value ?? '').trim().toLowerCase());
}

/** Never throws; used at startup to choose tools. */
export function loadRuntimeOptions(env: Env, read: FileReader = defaultReader): RuntimeOptions {
  let merged = env;
  let envFileError: string | undefined;
  try {
    merged = mergeEnvFile(env, read);
  } catch (e) {
    // Keep the server starting on the real env; requireHost reports this later.
    envFileError = (e as Error).message;
  }
  const scope = (merged.ABM_SCOPE ?? '').trim() || DEFAULT_SCOPE;
  const override = (merged.ABM_API_HOST ?? '').trim().replace(/\/+$/, '');
  const options: RuntimeOptions = {
    scope,
    allowWrites: parseBool(env.ABM_ALLOW_WRITES),
    allowDestructive: parseBool(env.ABM_ALLOW_DESTRUCTIVE),
  };
  if (envFileError) options.envFileError = envFileError;
  const host = override || SCOPE_HOSTS[scope];
  if (host) {
    options.host = host;
  } else {
    options.hostError = `Unknown scope '${scope}'; set ABM_API_HOST explicitly or use one of: ${Object.keys(SCOPE_HOSTS).join(', ')}`;
  }
  return options;
}

/** Returns the resolved API host or throws the configuration problem found at startup. */
export function requireHost(options: RuntimeOptions): string {
  if (options.envFileError) {
    // Scope and host may live in that file, so the startup choice cannot be trusted.
    throw new ABMConfigError(`${options.envFileError} (fix ABM_ENV_FILE and restart the server)`);
  }
  if (!options.host) throw new ABMConfigError(options.hostError ?? 'Unresolved API host');
  return options.host;
}

/** Lazy: called on the first real API call. Lists all missing vars at once. */
export function loadCredentials(env: Env, read: FileReader = defaultReader): Credentials {
  const merged = mergeEnvFile(env, read);
  const clientId = (merged.ABM_CLIENT_ID ?? '').trim();
  const keyId = (merged.ABM_KEY_ID ?? '').trim();
  let pem = merged.ABM_PRIVATE_KEY_PEM ?? '';
  const pemPath = (merged.ABM_PRIVATE_KEY_PATH ?? '').trim();
  if (!pem.trim() && pemPath) {
    try {
      pem = read(expandHome(pemPath));
    } catch (e) {
      throw new ABMConfigError(
        `Cannot read ABM_PRIVATE_KEY_PATH ${pemPath}: ${(e as Error).message}`,
      );
    }
  }
  const missing: string[] = [];
  if (!clientId) missing.push('ABM_CLIENT_ID');
  if (!keyId) missing.push('ABM_KEY_ID');
  if (!pem.trim()) missing.push('ABM_PRIVATE_KEY_PATH or ABM_PRIVATE_KEY_PEM');
  if (missing.length) {
    throw new ABMConfigError(`Missing required configuration: ${missing.join(', ')}`);
  }
  return { clientId, keyId, privateKeyPem: pem };
}

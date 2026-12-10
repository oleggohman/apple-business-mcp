import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Repository root. */
export const ROOT = join(import.meta.dirname, '../..');

/** Parses a JSON file given relative to the repository root. */
export const readJson = (rel: string) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));

/** A userConfig / user_config field of plugin.json or the mcpb manifest. */
export interface UserConfigField {
  type: string;
  title: string;
  description: string;
  required?: boolean;
  default?: string | boolean;
}

export const pkg = readJson('package.json');
export const plugin = readJson('.claude-plugin/plugin.json');
export const mcp = readJson('.mcp.json');

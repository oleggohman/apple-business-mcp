import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');
interface UserConfigField {
  type: string;
  title: string;
  description: string;
  required?: boolean;
  default?: string;
}
const readJson = (rel: string) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));

const pkg = readJson('package.json');
const plugin = readJson('.claude-plugin/plugin.json');
const mcp = readJson('.mcp.json');
const server = mcp.mcpServers['apple-business'];

describe('plugin.json', () => {
  it('matches package.json and the marketplace identity', () => {
    expect(plugin.name).toBe('apple-business');
    expect(plugin.version).toBe(pkg.version);
    expect(plugin.author).toEqual({ name: 'oleggohman' });
    expect(plugin.homepage).toBe('https://github.com/oleggohman/apple-business-mcp');
    expect(plugin.repository).toBe('https://github.com/oleggohman/apple-business-mcp');
    expect(plugin.license).toBe('MIT');
    expect(plugin.description).toEqual(expect.any(String));
  });

  it('declares the user config fields as strings', () => {
    const cfg = plugin.userConfig;
    expect(Object.keys(cfg).sort()).toEqual(
      [
        'allow_destructive',
        'allow_writes',
        'client_id',
        'key_id',
        'private_key_path',
        'scope',
      ].sort(),
    );
    for (const f of Object.values<UserConfigField>(cfg)) {
      expect(f.type).toBe('string');
      expect(f.title).toEqual(expect.any(String));
      expect(f.description).toEqual(expect.any(String));
    }
    for (const k of ['client_id', 'key_id', 'private_key_path']) expect(cfg[k].required).toBe(true);
    expect(cfg.scope.default).toBe('business.api');
    expect(cfg.scope.description).toMatch(/business\.api.*school\.api/);
    expect(cfg.allow_writes.default).toBe('false');
    expect(cfg.allow_destructive.default).toBe('false');
    expect(cfg.private_key_path.description).toMatch(/absolute path/i);
  });
});

describe('.mcp.json', () => {
  it('starts the bundled server from the plugin root', () => {
    expect(server.command).toBe('node');
    expect(server.args).toEqual(['${CLAUDE_PLUGIN_ROOT}/dist/index.js']);
  });

  it('maps every env var to a variable config.ts reads', () => {
    const config = readFileSync(join(ROOT, 'src/config.ts'), 'utf8');
    expect(Object.keys(server.env).sort()).toEqual(
      [
        'ABM_ALLOW_DESTRUCTIVE',
        'ABM_ALLOW_WRITES',
        'ABM_CLIENT_ID',
        'ABM_KEY_ID',
        'ABM_PRIVATE_KEY_PATH',
        'ABM_SCOPE',
      ].sort(),
    );
    for (const name of Object.keys(server.env)) expect(config).toContain(name);
  });

  it('references only declared userConfig fields', () => {
    const refs = Object.values<string>(server.env).map(
      (v) => /^\$\{user_config\.([a-z_]+)\}$/.exec(v)?.[1],
    );
    for (const ref of refs) {
      expect(ref).toBeDefined();
      expect(plugin.userConfig).toHaveProperty(ref as string);
    }
    expect(new Set(refs).size).toBe(Object.keys(plugin.userConfig).length);
  });
});

describe('package.json files', () => {
  it('ships the bundle, plugin manifests and notices', () => {
    expect(pkg.files).toEqual(
      expect.arrayContaining([
        'dist/index.js',
        '.claude-plugin/',
        '.mcp.json',
        'README.md',
        'LICENSE',
        'THIRD_PARTY_NOTICES',
      ]),
    );
  });
});

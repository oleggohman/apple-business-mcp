import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getMcpConfigForManifest, MANIFEST_SCHEMAS, unpackExtension } from '@anthropic-ai/mcpb';
import type { McpbManifestAny } from '@anthropic-ai/mcpb';
import { afterAll, describe, expect, it } from 'vitest';
import { packMcpb } from '../scripts/pack-mcpb.js';
import { loadRuntimeOptions } from '../src/config.js';

const ROOT = join(import.meta.dirname, '..');
const readJson = (rel: string) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));

interface UserConfigField {
  type: string;
  title: string;
  description: string;
  required?: boolean;
  default?: string | boolean;
}

const pkg = readJson('package.json');
const plugin = readJson('.claude-plugin/plugin.json');
const mcp = readJson('.mcp.json');
const manifest = readJson('mcpb/manifest.json');
const pluginEnv: Record<string, string> = mcp.mcpServers['apple-business'].env;

const FIELDS = [
  'allow_destructive',
  'allow_writes',
  'client_id',
  'key_id',
  'private_key_path',
  'scope',
];

describe('mcpb/manifest.json', () => {
  it('passes the mcpb 0.3 manifest schema', () => {
    expect(manifest.manifest_version).toBe('0.3');
    const result = MANIFEST_SCHEMAS['0.3'].safeParse(manifest);
    expect(result.error).toBeUndefined();
    expect(result.success).toBe(true);
  });

  it('matches package.json and plugin.json', () => {
    expect(manifest.name).toBe(pkg.name);
    expect(manifest.version).toBe(pkg.version);
    expect(manifest.display_name).toBe('Apple Business Manager');
    expect(manifest.description).toEqual(expect.any(String));
    expect(manifest.description).not.toContain('\n');
    expect(manifest.license).toBe(pkg.license);
    expect(manifest.license).toBe(plugin.license);
    expect(manifest.author).toEqual(plugin.author);
    expect(manifest.homepage).toBe(plugin.homepage);
    expect(manifest.repository).toEqual({ type: 'git', url: plugin.repository });
    expect(manifest.compatibility).toEqual({ runtimes: { node: pkg.engines.node } });
  });

  it('starts the bundled server with node', () => {
    expect(manifest.server.type).toBe('node');
    expect(manifest.server.entry_point).toBe('dist/index.js');
    expect(manifest.server.mcp_config.command).toBe('node');
    expect(manifest.server.mcp_config.args).toEqual(['${__dirname}/dist/index.js']);
  });

  it('uses the same env vars as .mcp.json, each read by config.ts', () => {
    const env: Record<string, string> = manifest.server.mcp_config.env;
    expect(Object.keys(env).sort()).toEqual(Object.keys(pluginEnv).sort());
    const config = readFileSync(join(ROOT, 'src/config.ts'), 'utf8');
    for (const name of Object.keys(env)) expect(config).toContain(name);
    // Same variable fed from the same field as in the Claude Code plugin.
    expect(env).toEqual(pluginEnv);
  });

  it('references only declared user_config fields and uses every field', () => {
    const refs = Object.values<string>(manifest.server.mcp_config.env).map(
      (v) => /^\$\{user_config\.([a-z_]+)\}$/.exec(v)?.[1],
    );
    for (const ref of refs) {
      expect(ref).toBeDefined();
      expect(manifest.user_config).toHaveProperty(ref as string);
    }
    expect(new Set(refs).size).toBe(Object.keys(manifest.user_config).length);
  });
});

describe('mcpb user_config', () => {
  const cfg: Record<string, UserConfigField> = manifest.user_config;

  it('declares the same fields as plugin.json', () => {
    expect(Object.keys(cfg).sort()).toEqual(FIELDS);
    expect(Object.keys(plugin.userConfig).sort()).toEqual(FIELDS);
  });

  it('has types, required flags and defaults', () => {
    expect(cfg.client_id).toMatchObject({ type: 'string', required: true });
    expect(cfg.key_id).toMatchObject({ type: 'string', required: true });
    expect(cfg.private_key_path).toMatchObject({ type: 'file', required: true });
    expect(cfg.scope).toMatchObject({ type: 'string', default: 'business.api' });
    expect(cfg.scope?.description).toMatch(/business\.api.*school\.api/);
    expect(cfg.allow_writes).toMatchObject({ type: 'boolean', default: false });
    expect(cfg.allow_destructive).toMatchObject({ type: 'boolean', default: false });
  });

  it('gives every field a title and a description copied from plugin.json', () => {
    for (const [key, f] of Object.entries(cfg)) {
      expect(f.title).toEqual(expect.any(String));
      expect(f.description).toEqual(expect.any(String));
      expect(f.title).toBe(plugin.userConfig[key].title);
      // Boolean descriptions are reworded as toggles; the rest are copied as is.
      if (f.type !== 'boolean') expect(f.description).toBe(plugin.userConfig[key].description);
    }
  });

  it('never asks for an inline private key', () => {
    const text = JSON.stringify(manifest);
    expect(text).not.toContain('ABM_PRIVATE_KEY_PEM');
    expect(Object.keys(cfg).some((k) => /pem/i.test(k))).toBe(false);
  });
});

describe('mcpb env substitution', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'abm-mcpb-test-'));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  const required = {
    client_id: 'BUSINESSAPI.test-client',
    key_id: 'test-key',
    private_key_path: '/keys/test.pem',
  };

  const resolve = async (extra: Record<string, string | boolean> = {}) => {
    const config = await getMcpConfigForManifest({
      manifest: manifest as McpbManifestAny,
      extensionPath: tmp,
      systemDirs: {},
      userConfig: { ...required, ...extra },
      pathSeparator: '/',
    });
    expect(config).toBeDefined();
    return config as NonNullable<typeof config>;
  };

  it('fills args and env from the form values', async () => {
    const config = await resolve();
    expect(config.args).toEqual([`${tmp}/dist/index.js`]);
    expect(config.env).toMatchObject({
      ABM_CLIENT_ID: required.client_id,
      ABM_KEY_ID: required.key_id,
      ABM_PRIVATE_KEY_PATH: required.private_key_path,
    });
  });

  it('keeps writes and destructive operations off by default', async () => {
    const opts = loadRuntimeOptions((await resolve()).env ?? {});
    expect(opts.scope).toBe('business.api');
    expect(opts.allowWrites).toBe(false);
    expect(opts.allowDestructive).toBe(false);
  });

  it('turns writes on when allow_writes is toggled', async () => {
    const opts = loadRuntimeOptions((await resolve({ allow_writes: true })).env ?? {});
    expect(opts.allowWrites).toBe(true);
    expect(opts.allowDestructive).toBe(false);
  });
});

describe('packMcpb', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'abm-mcpb-pack-test-'));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it('packs exactly the allow-listed files', async () => {
    const outDir = join(tmp, 'out');
    mkdirSync(outDir);
    const out = await packMcpb({ outDir });
    expect(out).toBe(join(outDir, `abm-mcp-${pkg.version}.mcpb`));

    const unpacked = join(tmp, 'unpacked');
    expect(await unpackExtension({ mcpbPath: out, outputDir: unpacked, silent: true })).toBe(true);
    const files = readdirSync(unpacked, { recursive: true, withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => join(d.parentPath, d.name).slice(unpacked.length + 1))
      .sort();
    expect(files).toEqual([
      'LICENSE',
      'README.md',
      'THIRD_PARTY_NOTICES',
      'dist/index.js',
      'manifest.json',
    ]);
    expect(JSON.parse(readFileSync(join(unpacked, 'manifest.json'), 'utf8'))).toEqual(manifest);
  }, 30_000);

  it('fails clearly when dist/index.js is missing', async () => {
    const root = join(tmp, 'root');
    mkdirSync(join(root, 'mcpb'), { recursive: true });
    writeFileSync(join(root, 'mcpb/manifest.json'), JSON.stringify(manifest));
    await expect(packMcpb({ outDir: tmp, root })).rejects.toThrow('dist/index.js');
  });
});

import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  getMcpConfigForManifest,
  MANIFEST_SCHEMAS,
  packExtension,
  unpackExtension,
} from '@anthropic-ai/mcpb';
import type { McpbManifestAny } from '@anthropic-ai/mcpb';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  BUNDLE_FILES,
  BUNDLE_PACKAGE_JSON,
  ENTRY_SRC,
  packMcpb,
  STAGING_PREFIX,
} from '../scripts/pack-mcpb.js';
import { loadRuntimeOptions } from '../src/config.js';
import { mcp, plugin, pkg, readJson, ROOT } from './helpers/manifests.js';
import type { UserConfigField } from './helpers/manifests.js';

// Wrap packExtension so one test can make it report failure; the rest use the real one.
vi.mock('@anthropic-ai/mcpb', async (importOriginal) => {
  const real = await importOriginal<typeof import('@anthropic-ai/mcpb')>();
  return { ...real, packExtension: vi.fn(real.packExtension) };
});

const manifest = readJson('mcpb/manifest.json');
const pluginEnv: Record<string, string> = mcp.mcpServers['apple-business'].env;

const required = {
  client_id: 'BUSINESSAPI.test-client',
  key_id: 'test-key',
  private_key_path: '/keys/test.pem',
};

/** Resolves the manifest's mcp_config the way Claude Desktop does. */
async function resolveConfig(extensionPath: string, extra: Record<string, string | boolean> = {}) {
  const config = await getMcpConfigForManifest({
    manifest: manifest as McpbManifestAny,
    extensionPath,
    systemDirs: {},
    userConfig: { ...required, ...extra },
    pathSeparator: '/',
  });
  expect(config).toBeDefined();
  return config as NonNullable<typeof config>;
}

/** Staging dirs packMcpb creates (mkdtemp adds 6 alphanumeric characters). */
const stagingRe = new RegExp(`^${STAGING_PREFIX}[A-Za-z0-9]{6}$`);
const stagingDirs = () => readdirSync(tmpdir()).filter((n) => stagingRe.test(n));

describe('mcpb/manifest.json', () => {
  it('passes the mcpb 0.3 manifest schema', () => {
    expect(manifest.manifest_version).toBe('0.3');
    expect(MANIFEST_SCHEMAS['0.3'].safeParse(manifest).error).toBeUndefined();
  });

  it('matches package.json and plugin.json', () => {
    expect(manifest.name).toBe(pkg.name);
    expect(manifest.version).toBe(pkg.version);
    expect(manifest.display_name).toBe('Apple Business Manager');
    expect(manifest.description).not.toContain('\n');
    expect(plugin.description.endsWith(manifest.description)).toBe(true);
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

  it('feeds the same env vars from the same fields as .mcp.json', () => {
    expect(manifest.server.mcp_config.env).toEqual(pluginEnv);
  });
});

describe('mcpb user_config', () => {
  const cfg: Record<string, UserConfigField> = manifest.user_config;

  it('declares the same fields as plugin.json', () => {
    expect(Object.keys(cfg).sort()).toEqual(Object.keys(plugin.userConfig).sort());
  });

  it('has types, required flags and defaults', () => {
    expect(cfg.client_id).toMatchObject({ type: 'string', required: true });
    expect(cfg.key_id).toMatchObject({ type: 'string', required: true });
    expect(cfg.private_key_path).toMatchObject({ type: 'file', required: true });
    expect(cfg.scope).toMatchObject({ type: 'string', default: 'business.api' });
    expect(cfg.scope?.description).toMatch(/exactly business\.api.*school\.api/i);
    expect(cfg.allow_writes).toMatchObject({ type: 'boolean', default: false });
    expect(cfg.allow_destructive).toMatchObject({ type: 'boolean', default: false });
  });

  it('copies every title and description from plugin.json', () => {
    for (const [key, f] of Object.entries(cfg)) {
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
  const tmp = mkdtempSync(join(tmpdir(), 'abm-mcpbtest-'));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it('fills args and env from the form values', async () => {
    const config = await resolveConfig(tmp);
    expect(config.args).toEqual([`${tmp}/dist/index.js`]);
    expect(config.env).toMatchObject({
      ABM_CLIENT_ID: required.client_id,
      ABM_KEY_ID: required.key_id,
      ABM_PRIVATE_KEY_PATH: required.private_key_path,
    });
  });

  it('keeps writes and destructive operations off by default', async () => {
    const env = (await resolveConfig(tmp)).env ?? {};
    expect(env).toMatchObject({
      ABM_SCOPE: 'business.api',
      ABM_ALLOW_WRITES: 'false',
      ABM_ALLOW_DESTRUCTIVE: 'false',
    });
    const opts = loadRuntimeOptions(env);
    expect(opts.scope).toBe('business.api');
    expect(opts.allowWrites).toBe(false);
    expect(opts.allowDestructive).toBe(false);
  });

  it('turns writes on when allow_writes is toggled', async () => {
    const opts = loadRuntimeOptions((await resolveConfig(tmp, { allow_writes: true })).env ?? {});
    expect(opts.allowWrites).toBe(true);
    expect(opts.allowDestructive).toBe(false);
  });

  it('passes the school scope and destructive toggle through', async () => {
    const config = await resolveConfig(tmp, {
      allow_writes: true,
      allow_destructive: true,
      scope: 'school.api',
    });
    const opts = loadRuntimeOptions(config.env ?? {});
    expect(opts.scope).toBe('school.api');
    expect(opts.allowWrites).toBe(true);
    expect(opts.allowDestructive).toBe(true);
  });
});

describe('packMcpb', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'abm-mcpbtest-'));
  const unpacked = join(tmp, 'unpacked');
  const outDir = join(tmp, 'a/b'); // does not exist yet: packMcpb creates it
  let out: string;
  let stagingBefore: string[];

  beforeAll(async () => {
    stagingBefore = stagingDirs();
    out = await packMcpb({ outDir });
    expect(await unpackExtension({ mcpbPath: out, outputDir: unpacked, silent: true })).toBe(true);
  }, 30_000);
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  /** A root holding every allow-listed source except `missing`. */
  const rootWithout = (missing: string) => {
    const root = mkdtempSync(join(tmp, 'root-'));
    for (const [src] of BUNDLE_FILES) {
      if (src === missing) continue;
      mkdirSync(dirname(join(root, src)), { recursive: true });
      copyFileSync(join(ROOT, src), join(root, src));
    }
    return root;
  };

  it('writes <name>-<version>.mcpb into a newly created outDir', () => {
    expect(out).toBe(join(outDir, `${pkg.name}-${pkg.version}.mcpb`));
  });

  it('packs exactly the allow-listed files plus a generated package.json', () => {
    const files = readdirSync(unpacked, { recursive: true, withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => join(d.parentPath, d.name).slice(unpacked.length + 1))
      .sort();
    expect(files).toEqual([...BUNDLE_FILES.map(([, dest]) => dest), 'package.json'].sort());
    for (const [src, dest] of BUNDLE_FILES) {
      expect(readFileSync(join(unpacked, dest)).equals(readFileSync(join(ROOT, src)))).toBe(true);
    }
    expect(readFileSync(join(unpacked, 'package.json'), 'utf8')).toBe(BUNDLE_PACKAGE_JSON);
    expect(JSON.parse(BUNDLE_PACKAGE_JSON)).toEqual({ type: 'module' });
  });

  it('removes its staging dir', () => {
    expect(stagingDirs()).toEqual(stagingBefore);
  });

  // Module-syntax detection off: the bundle must load as ESM through its own package.json.
  const startPacked = async (extra: Record<string, string | boolean> = {}) => {
    const config = await resolveConfig(unpacked, extra);
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['--no-experimental-detect-module', ...(config.args ?? [])],
      cwd: unpacked,
      env: { PATH: process.env.PATH ?? '', ...config.env },
      stderr: 'pipe',
    });
    const client = new Client({ name: 'mcpb-test', version: '0.0.0' });
    await client.connect(transport);
    return client;
  };

  it.each([
    [{}, 39],
    [{ allow_writes: true }, 63],
  ])(
    'runs the packed server with %j and lists %i tools',
    async (extra, count) => {
      const client = await startPacked(extra);
      try {
        expect(client.getServerVersion()?.version).toBe(pkg.version);
        expect((await client.listTools()).tools).toHaveLength(count);
      } finally {
        await client.close();
      }
    },
    30_000,
  );

  it.each(BUNDLE_FILES.map(([src]) => src))('fails clearly when %s is missing', async (src) => {
    const before = stagingDirs();
    await expect(packMcpb({ outDir: join(tmp, 'never'), root: rootWithout(src) })).rejects.toThrow(
      `${src} is missing`,
    );
    expect(stagingDirs()).toEqual(before);
  });

  it('hints at npm run build only for a missing dist/index.js', async () => {
    await expect(
      packMcpb({ outDir: join(tmp, 'never'), root: rootWithout(ENTRY_SRC) }),
    ).rejects.toThrow('run npm run build first');
    await expect(
      packMcpb({ outDir: join(tmp, 'never'), root: rootWithout('LICENSE') }),
    ).rejects.not.toThrow('npm run build');
  });

  it('throws and cleans up when packExtension reports failure', async () => {
    vi.mocked(packExtension).mockResolvedValueOnce(false);
    const before = stagingDirs();
    await expect(packMcpb({ outDir: join(tmp, 'failed') })).rejects.toThrow('Failed to pack');
    expect(stagingDirs()).toEqual(before);
  });

  it('exits 1 with a one-line message when run as a CLI on a broken root', () => {
    const root = mkdtempSync(join(tmp, 'empty-'));
    const res = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/pack-mcpb.ts', root], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(res.status).toBe(1);
    expect(res.stderr.trim()).toBe('Cannot pack the .mcpb bundle: mcpb/manifest.json is missing');
  }, 30_000);
});

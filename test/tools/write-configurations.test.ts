import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { RuntimeOptions } from '../../src/config.js';
import { configurationWriteTools } from '../../src/tools/write/configurations.js';
import { fakeApi } from '../helpers/fakeFetch.js';
import { connect, runtimeOptions } from '../helpers/mcp.js';

async function run(
  name: string,
  args: Record<string, unknown>,
  opts: Partial<RuntimeOptions> = { allowWrites: true },
) {
  const api = fakeApi(() => ({ data: { id: 'c1' } }));
  const mcp = await connect(configurationWriteTools, runtimeOptions(opts), () => api.client);
  const result = await mcp.call(name, args);
  await mcp.close();
  return { result, calls: api.calls };
}

const path = (url: string) => new URL(url).pathname;
const PLIST = '<?xml version="1.0"?><plist></plist>';
const B64 = Buffer.from(PLIST).toString('base64');

const tempDirs: string[] = [];
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

function tempProfile(content = PLIST, file = 'Settings.mobileconfig'): string {
  const dir = mkdtempSync(join(tmpdir(), 'abm-cfg-'));
  tempDirs.push(dir);
  const full = join(dir, file);
  writeFileSync(full, content);
  return full;
}

describe('configuration write tools', () => {
  it('registers create/update with writes on and delete only with destructive', async () => {
    const list = async (opts: Partial<RuntimeOptions>) => {
      const mcp = await connect(
        configurationWriteTools,
        runtimeOptions(opts),
        () => fakeApi().client,
      );
      const names = await mcp.names();
      await mcp.close();
      return names;
    };
    expect(await list({})).toEqual([]);
    expect(await list({ allowWrites: true })).toEqual([
      'create_configuration',
      'update_configuration',
    ]);
    expect(await list({ allowWrites: true, allowDestructive: true })).toEqual([
      'create_configuration',
      'delete_configuration',
      'update_configuration',
    ]);
  });

  it('is not registered under school scope', async () => {
    const mcp = await connect(
      configurationWriteTools,
      runtimeOptions({ scope: 'school.api', allowWrites: true, allowDestructive: true }),
      () => fakeApi().client,
    );
    expect(await mcp.names()).toEqual([]);
    await mcp.close();
  });

  describe('create_configuration', () => {
    it('posts a type without profile when not custom', async () => {
      const r = await run('create_configuration', { name: 'Wifi', type: 'WIFI' });
      expect(r.result.isError).toBe(false);
      expect(r.calls[0]?.method).toBe('POST');
      expect(path(r.calls[0]!.url)).toBe('/v1/configurations');
      expect(r.calls[0]?.body).toEqual({
        data: { type: 'configurations', attributes: { name: 'Wifi', type: 'WIFI' } },
      });
    });

    it('sends platforms', async () => {
      const r = await run('create_configuration', {
        name: 'x',
        type: 'VPN',
        platforms: ['PLATFORM_MACOS', 'PLATFORM_IOS'],
      });
      expect(r.calls[0]?.body).toMatchObject({
        data: { attributes: { configuredForPlatforms: ['PLATFORM_MACOS', 'PLATFORM_IOS'] } },
      });
    });

    it('rejects unknown type and platform', async () => {
      expect(
        (await run('create_configuration', { name: 'x', type: 'NOPE' })).result.json.error,
      ).toBe('validation_error');
      const r = await run('create_configuration', {
        name: 'x',
        type: 'WIFI',
        platforms: ['PLATFORM_LINUX'],
      });
      expect(r.result.json.error).toBe('validation_error');
      expect(r.calls).toHaveLength(0);
    });

    it('requires name and type', async () => {
      expect((await run('create_configuration', { type: 'WIFI' })).result.json.error).toBe(
        'validation_error',
      );
      expect((await run('create_configuration', { name: 'x' })).result.json.error).toBe(
        'validation_error',
      );
    });

    it.each(['CUSTOM_SETTING', 'CUSTOM_PROFILE'])('requires a profile for %s', async (type) => {
      const r = await run('create_configuration', { name: 'x', type });
      expect(r.result.json.error).toBe('validation_error');
      expect(r.calls).toHaveLength(0);
    });

    it('reads the profile from a path and base64-encodes it', async () => {
      const file = tempProfile();
      const r = await run('create_configuration', {
        name: 'x',
        type: 'CUSTOM_PROFILE',
        profile_path: file,
      });
      expect(r.result.isError).toBe(false);
      expect(r.calls[0]?.body).toEqual({
        data: {
          type: 'configurations',
          attributes: {
            name: 'x',
            type: 'CUSTOM_PROFILE',
            customSettingsValues: { configurationProfile: B64, filename: 'Settings.mobileconfig' },
          },
        },
      });
    });

    it('accepts profile_base64 with filename; filename is required then', async () => {
      const ok = await run('create_configuration', {
        name: 'x',
        type: 'CUSTOM_SETTING',
        profile_base64: B64,
        filename: 'a.mobileconfig',
      });
      expect(ok.calls[0]?.body).toMatchObject({
        data: {
          attributes: {
            customSettingsValues: { configurationProfile: B64, filename: 'a.mobileconfig' },
          },
        },
      });
      const bad = await run('create_configuration', {
        name: 'x',
        type: 'CUSTOM_SETTING',
        profile_base64: B64,
      });
      expect(bad.result.json.error).toBe('validation_error');
    });

    it('profile is optional but allowed for other types', async () => {
      const r = await run('create_configuration', {
        name: 'x',
        type: 'WIFI',
        profile_base64: B64,
        filename: 'w.mobileconfig',
      });
      expect(r.calls[0]?.body).toMatchObject({
        data: { attributes: { customSettingsValues: { filename: 'w.mobileconfig' } } },
      });
    });

    it('rejects both profile_path and profile_base64', async () => {
      const r = await run('create_configuration', {
        name: 'x',
        type: 'CUSTOM_PROFILE',
        profile_path: tempProfile(),
        profile_base64: B64,
        filename: 'a',
      });
      expect(r.result.json.error).toBe('validation_error');
    });

    it('reports a missing file readably', async () => {
      const r = await run('create_configuration', {
        name: 'x',
        type: 'CUSTOM_PROFILE',
        profile_path: '/nonexistent/dir/missing.mobileconfig',
      });
      expect(r.result.isError).toBe(true);
      expect(r.result.json.error).toBe('validation_error');
      expect(r.result.json.message).toContain('missing.mobileconfig');
      expect(r.calls).toHaveLength(0);
    });

    it('dry_run previews with the profile redacted and no HTTP', async () => {
      const big = Buffer.from('x'.repeat(600)).toString('base64');
      const r = await run('create_configuration', {
        name: 'x',
        type: 'CUSTOM_PROFILE',
        profile_base64: big,
        filename: 'a.mobileconfig',
        dry_run: true,
      });
      expect(r.result.json).toMatchObject({
        dry_run: true,
        method: 'POST',
        path: '/v1/configurations',
      });
      expect(JSON.stringify(r.result.json)).not.toContain(big);
      expect(JSON.stringify(r.result.json)).toContain('<redacted 600 bytes>');
      expect(r.calls).toHaveLength(0);
    });
  });

  describe('update_configuration', () => {
    it('PATCHes only given attributes with id in body', async () => {
      const r = await run('update_configuration', {
        configuration_id: 'c/1',
        name: 'new',
        platforms: ['PLATFORM_TVOS'],
      });
      expect(r.calls[0]?.method).toBe('PATCH');
      expect(path(r.calls[0]!.url)).toBe('/v1/configurations/c%2F1');
      expect(r.calls[0]?.body).toEqual({
        data: {
          type: 'configurations',
          id: 'c/1',
          attributes: { name: 'new', configuredForPlatforms: ['PLATFORM_TVOS'] },
        },
      });
    });

    it('updates the profile from a path', async () => {
      const r = await run('update_configuration', {
        configuration_id: 'c1',
        profile_path: tempProfile(),
      });
      expect(r.calls[0]?.body).toMatchObject({
        data: {
          attributes: {
            customSettingsValues: { configurationProfile: B64, filename: 'Settings.mobileconfig' },
          },
        },
      });
    });

    it('needs at least one attribute', async () => {
      const r = await run('update_configuration', { configuration_id: 'c1' });
      expect(r.result.json.error).toBe('validation_error');
      expect(r.calls).toHaveLength(0);
    });

    it('rejects profile_base64 without filename', async () => {
      const r = await run('update_configuration', { configuration_id: 'c1', profile_base64: B64 });
      expect(r.result.json.error).toBe('validation_error');
    });

    it('reports a missing file readably', async () => {
      const r = await run('update_configuration', {
        configuration_id: 'c1',
        profile_path: '/nonexistent/x.mobileconfig',
      });
      expect(r.result.json.error).toBe('validation_error');
      expect(r.result.json.message).toContain('x.mobileconfig');
    });
  });

  describe('delete_configuration', () => {
    const on = { allowWrites: true, allowDestructive: true };

    it('requires confirm', async () => {
      const r = await run('delete_configuration', { configuration_id: 'c1' }, on);
      expect(r.result.json.error).toBe('confirmation_required');
      expect(r.calls).toHaveLength(0);
    });

    it('deletes with confirm', async () => {
      const r = await run('delete_configuration', { configuration_id: 'c/1', confirm: true }, on);
      expect(r.result.isError).toBe(false);
      expect(r.calls[0]?.method).toBe('DELETE');
      expect(path(r.calls[0]!.url)).toBe('/v1/configurations/c%2F1');
    });

    it('dry_run previews', async () => {
      const r = await run('delete_configuration', { configuration_id: 'c1', dry_run: true }, on);
      expect(r.result.json).toMatchObject({ dry_run: true, method: 'DELETE' });
      expect(r.calls).toHaveLength(0);
    });
  });
});

describe('configuration write tools: profile argument rules', () => {
  it('rejects filename without a profile', async () => {
    for (const [name, args] of [
      ['create_configuration', { name: 'x', type: 'WIFI', filename: 'a.mobileconfig' }],
      ['update_configuration', { configuration_id: 'c1', name: 'n', filename: 'a.mobileconfig' }],
    ] as const) {
      const r = await run(name, args);
      expect(r.result.json.error).toBe('validation_error');
      expect(r.result.json.message).toBe('filename needs profile_path or profile_base64');
      expect(r.calls).toHaveLength(0);
    }
  });

  it('an explicit filename overrides the file name of profile_path', async () => {
    const r = await run('create_configuration', {
      name: 'x',
      type: 'CUSTOM_PROFILE',
      profile_path: tempProfile(),
      filename: 'Renamed.mobileconfig',
    });
    expect(r.calls[0]?.body).toMatchObject({
      data: {
        attributes: {
          customSettingsValues: { configurationProfile: B64, filename: 'Renamed.mobileconfig' },
        },
      },
    });
  });

  it('rejects a profile_path file larger than 5 MB, also in dry_run', async () => {
    const big = tempProfile('x'.repeat(5 * 1024 * 1024 + 1), 'Big.mobileconfig');
    for (const extra of [{}, { dry_run: true }]) {
      const r = await run('create_configuration', {
        name: 'x',
        type: 'CUSTOM_PROFILE',
        profile_path: big,
        ...extra,
      });
      expect(r.result.json.error).toBe('validation_error');
      expect(r.result.json.message).toMatch(/profile_path .*larger than 5 MB/);
      expect(r.calls).toHaveLength(0);
    }
  });

  it.each(['/dev/null', tmpdir()])('rejects %s (not a regular file)', async (path) => {
    const r = await run('create_configuration', {
      name: 'x',
      type: 'CUSTOM_PROFILE',
      profile_path: path,
      dry_run: true,
    });
    expect(r.result.json.error).toBe('validation_error');
    expect(r.result.json.message).toMatch(/not a regular file/);
    expect(r.calls).toHaveLength(0);
  });

  it('rejects a misspelt key and sends nothing', async () => {
    const r = await run('create_configuration', {
      name: 'x',
      type: 'WIFI',
      platform: ['PLATFORM_IOS'],
    });
    expect(r.result.json.error).toBe('validation_error');
    expect(r.result.json.message).toContain('platform');
    expect(r.calls).toHaveLength(0);
  });
});

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  ABMConfigError,
  loadCredentials,
  loadRuntimeOptions,
  readEnvFile,
  requireHost,
} from '../src/config.js';

const PEM = '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n';

const tempDirs: string[] = [];
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

function tmpFile(name: string, content: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'abm-config-'));
  tempDirs.push(dir);
  const file = join(dir, name);
  writeFileSync(file, content);
  return file;
}

describe('loadCredentials', () => {
  it('reads inline PEM', () => {
    const c = loadCredentials({
      ABM_CLIENT_ID: ' cid ',
      ABM_KEY_ID: 'kid',
      ABM_PRIVATE_KEY_PEM: PEM,
    });
    expect(c).toEqual({ clientId: 'cid', keyId: 'kid', privateKeyPem: PEM });
  });

  it('reads PEM from path', () => {
    const file = tmpFile('k.pem', PEM);
    const c = loadCredentials({
      ABM_CLIENT_ID: 'cid',
      ABM_KEY_ID: 'kid',
      ABM_PRIVATE_KEY_PATH: file,
    });
    expect(c.privateKeyPem).toBe(PEM);
  });

  it('expands ~ in the key path', () => {
    const reads: string[] = [];
    const c = loadCredentials(
      { ABM_CLIENT_ID: 'c', ABM_KEY_ID: 'k', ABM_PRIVATE_KEY_PATH: '~/keys/a.pem' },
      (path) => {
        reads.push(path);
        return PEM;
      },
    );
    expect(reads).toEqual([join(homedir(), 'keys/a.pem')]);
    expect(c.privateKeyPem).toBe(PEM);
  });

  it('lists all missing variables in one error', () => {
    try {
      loadCredentials({});
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ABMConfigError);
      const msg = (e as Error).message;
      expect(msg).toContain('ABM_CLIENT_ID');
      expect(msg).toContain('ABM_KEY_ID');
      expect(msg).toContain('ABM_PRIVATE_KEY_PATH or ABM_PRIVATE_KEY_PEM');
    }
  });

  it('reports an unreadable key file as a config error', () => {
    expect(() =>
      loadCredentials({
        ABM_CLIENT_ID: 'c',
        ABM_KEY_ID: 'k',
        ABM_PRIVATE_KEY_PATH: '/nonexistent/abm/key.pem',
      }),
    ).toThrow(ABMConfigError);
  });

  it('takes credentials from ABM_ENV_FILE, real env wins', () => {
    const file = tmpFile(
      '.env',
      'ABM_CLIENT_ID=from-file\nABM_KEY_ID="file-kid"\nABM_PRIVATE_KEY_PEM=ignored\n',
    );
    const c = loadCredentials({
      ABM_ENV_FILE: file,
      ABM_KEY_ID: 'env-kid',
      ABM_PRIVATE_KEY_PEM: PEM,
    });
    expect(c.clientId).toBe('from-file');
    expect(c.keyId).toBe('env-kid');
  });
});

describe('loadRuntimeOptions', () => {
  it('parses with no credentials set; defaults', () => {
    const o = loadRuntimeOptions({});
    expect(o).toEqual({
      scope: 'business.api',
      host: 'https://api-business.apple.com',
      allowWrites: false,
      allowDestructive: false,
    });
  });

  it('resolves the school host', () => {
    expect(loadRuntimeOptions({ ABM_SCOPE: 'school.api' })).toMatchObject({
      scope: 'school.api',
      host: 'https://api-school.apple.com',
    });
  });

  it('host override wins and trailing slashes are trimmed', () => {
    expect(loadRuntimeOptions({ ABM_API_HOST: 'https://x.test//' })).toMatchObject({
      host: 'https://x.test',
    });
  });

  it('unknown scope throws ABMConfigError naming the allowed scopes', () => {
    const run = () => loadRuntimeOptions({ ABM_SCOPE: 'weird.api' });
    expect(run).toThrow(ABMConfigError);
    expect(run).toThrow(/weird\.api/);
    expect(run).toThrow(/business\.api, school\.api/);
  });

  it('unknown scope is rejected even with a host override', () => {
    expect(() =>
      loadRuntimeOptions({ ABM_SCOPE: 'weird.api', ABM_API_HOST: 'https://h.test' }),
    ).toThrow(ABMConfigError);
  });

  it('rejects an unknown scope that comes from ABM_ENV_FILE', () => {
    const file = tmpFile('.env', 'ABM_SCOPE=weird.api\n');
    expect(() => loadRuntimeOptions({ ABM_ENV_FILE: file })).toThrow(/weird\.api/);
  });

  it('host override applies to a known scope', () => {
    expect(
      loadRuntimeOptions({ ABM_SCOPE: 'school.api', ABM_API_HOST: 'https://h.test/' }),
    ).toMatchObject({ scope: 'school.api', host: 'https://h.test' });
  });

  it.each(['true', '1', 'yes', 'TRUE', ' Yes '])('parses %j as true', (v) => {
    const o = loadRuntimeOptions({ ABM_ALLOW_WRITES: v, ABM_ALLOW_DESTRUCTIVE: v });
    expect(o.allowWrites).toBe(true);
    expect(o.allowDestructive).toBe(true);
  });

  it.each(['false', '0', 'no', '', 'maybe'])('parses %j as false', (v) => {
    const o = loadRuntimeOptions({ ABM_ALLOW_WRITES: v, ABM_ALLOW_DESTRUCTIVE: v });
    expect(o.allowWrites).toBe(false);
    expect(o.allowDestructive).toBe(false);
  });

  it('ignores ALLOW_* from ABM_ENV_FILE but honours scope/host', () => {
    const file = tmpFile(
      '.env',
      'ABM_ALLOW_WRITES=true\nABM_ALLOW_DESTRUCTIVE=true\nABM_SCOPE=school.api\n',
    );
    const o = loadRuntimeOptions({ ABM_ENV_FILE: file });
    expect(o.allowWrites).toBe(false);
    expect(o.allowDestructive).toBe(false);
    expect(o.scope).toBe('school.api');
  });

  it('keeps ALLOW_* from the real env even when ABM_ENV_FILE is set', () => {
    const file = tmpFile('.env', 'ABM_ALLOW_WRITES=false\n');
    expect(loadRuntimeOptions({ ABM_ENV_FILE: file, ABM_ALLOW_WRITES: 'true' }).allowWrites).toBe(
      true,
    );
  });

  it('never throws for an unreadable ABM_ENV_FILE; records envFileError instead', () => {
    const o = loadRuntimeOptions({
      ABM_ENV_FILE: '/nonexistent/abm/.env',
      ABM_SCOPE: 'school.api',
      ABM_ALLOW_WRITES: 'true',
    });
    expect(o.envFileError).toContain('/nonexistent/abm/.env');
    expect(o).toMatchObject({
      scope: 'school.api',
      host: 'https://api-school.apple.com',
      allowWrites: true,
    });
    expect(() => requireHost(o)).toThrow(ABMConfigError);
    expect(() => requireHost(o)).toThrow(/\/nonexistent\/abm\/\.env/);
  });

  it('requireHost returns the resolved host', () => {
    expect(requireHost(loadRuntimeOptions({}))).toBe('https://api-business.apple.com');
  });

  it('loadCredentials still reports an unreadable ABM_ENV_FILE', () => {
    expect(() => loadCredentials({ ABM_ENV_FILE: '/nonexistent/abm/.env' })).toThrow(
      ABMConfigError,
    );
  });
});

describe('readEnvFile', () => {
  it('parses comments, export, quotes and blank lines', () => {
    const file = tmpFile(
      '.env',
      [
        '# comment',
        '',
        'A=1',
        'export B = two ',
        'C="quoted # not comment"',
        "D='single'",
        'E=val # trailing',
        'bad line',
        'F=',
      ].join('\n'),
    );
    expect(readEnvFile(file)).toEqual({
      A: '1',
      B: 'two',
      C: 'quoted # not comment',
      D: 'single',
      E: 'val',
      F: '',
    });
  });

  it('unescapes \\n in double-quoted values only (inline PEM)', () => {
    const file = tmpFile(
      '.env',
      [
        'ABM_PRIVATE_KEY_PEM="-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----\\n"',
        "SINGLE='a\\nb'",
        'BARE=a\\nb',
      ].join('\n'),
    );
    const parsed = readEnvFile(file);
    expect(parsed.ABM_PRIVATE_KEY_PEM).toBe(PEM);
    expect(parsed.SINGLE).toBe('a\\nb');
    expect(parsed.BARE).toBe('a\\nb');
    expect(
      loadCredentials({ ABM_ENV_FILE: file, ABM_CLIENT_ID: 'c', ABM_KEY_ID: 'k' }).privateKeyPem,
    ).toBe(PEM);
  });
});

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { ToolValidationError } from '../../src/errors.js';
import { resolveFileInput } from '../../src/tools/write/fileInput.js';

const keys = { pathKey: 'file_path', b64Key: 'file_base64', nameKey: 'file_name' } as const;
const PRIVATE_KEY =
  '-----BEGIN PRIVATE KEY-----\nMIGHAgEAMBMGByqGSM49\n-----END PRIVATE KEY-----\n';

const home = mkdtempSync(join(tmpdir(), 'abm-file-input-'));
afterAll(() => rmSync(home, { recursive: true, force: true }));
afterEach(() => vi.unstubAllEnvs());

function tempFile(name: string, content: string, dir = home): string {
  mkdirSync(dir, { recursive: true });
  const full = join(dir, name);
  writeFileSync(full, content);
  return full;
}

const resolve = (path: string) => resolveFileInput({ file_path: path }, keys);

describe('resolveFileInput: files that must never be uploaded', () => {
  it('reads an ordinary file', () => {
    const file = tempFile(
      'cert.pem',
      '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n',
    );
    expect(resolve(file)?.name).toBe('cert.pem');
  });

  it.each([
    ['PKCS#8', PRIVATE_KEY],
    ['EC', PRIVATE_KEY.replaceAll('PRIVATE KEY', 'EC PRIVATE KEY')],
    ['OpenSSH', PRIVATE_KEY.replaceAll('PRIVATE KEY', 'OPENSSH PRIVATE KEY')],
    ['inline in an env file', 'ABM_PRIVATE_KEY_PEM="-----BEGIN PRIVATE KEY-----\\nMIGH"\n'],
  ])('refuses a file holding a %s private key', (_label, content) => {
    const file = tempFile('key-file', content);
    expect(() => resolve(file)).toThrow(ToolValidationError);
    expect(() => resolve(file)).toThrow(/file_path .*private key/);
  });

  it('refuses files under ~/.ssh, also through a symlink', () => {
    vi.stubEnv('HOME', home);
    const config = tempFile('config', 'Host example\n', join(home, '.ssh'));
    expect(() => resolve(config)).toThrow(/file_path .*\.ssh/);
    expect(() => resolve('~/.ssh/config')).toThrow(ToolValidationError);
    const link = join(home, 'link-to-config');
    symlinkSync(config, link);
    expect(() => resolve(link)).toThrow(/\.ssh/);
  });
});

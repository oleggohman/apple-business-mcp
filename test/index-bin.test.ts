import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');

describe('abm-mcp bin', () => {
  it('refuses to start on an unknown ABM_SCOPE and names the allowed scopes on stderr', () => {
    const res = spawnSync(process.execPath, ['--import', 'tsx', join(ROOT, 'src/index.ts')], {
      cwd: ROOT,
      env: {
        PATH: process.env.PATH ?? '',
        TMPDIR: tmpdir(), // tsx writes a cache under the temp dir
        ABM_SCOPE: 'weird.api',
      },
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(res.status).toBe(1);
    expect(res.stderr).toMatch(/weird\.api/);
    expect(res.stderr).toMatch(/business\.api, school\.api/);
    expect(res.stdout).toBe('');
  });
});

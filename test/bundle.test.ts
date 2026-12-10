import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');

describe('bundled dist/index.js', () => {
  let dir: string;
  beforeAll(() => {
    // A copy outside the repo has no node_modules to resolve from.
    dir = mkdtempSync(join(tmpdir(), 'abm-bundle-'));
    copyFileSync(join(ROOT, 'dist/index.js'), join(dir, 'index.js'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('lists 39 tools over stdio without credentials or node_modules', async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [join(dir, 'index.js')],
      cwd: dir,
      // Only PATH: no ABM_* variables, so writes are off and no credentials exist.
      env: { PATH: process.env.PATH ?? '' },
      stderr: 'pipe',
    });
    const client = new Client({ name: 'bundle-test', version: '0.0.0' });
    try {
      await client.connect(transport);
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(39);
    } finally {
      await client.close();
    }
  }, 30_000);

  it('keeps the node shebang', () => {
    expect(readFileSync(join(dir, 'index.js'), 'utf8').startsWith('#!/usr/bin/env node\n')).toBe(
      true,
    );
  });
});

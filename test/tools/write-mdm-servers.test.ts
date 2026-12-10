import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { RuntimeOptions } from '../../src/config.js';
import { mdmServerWriteTools } from '../../src/tools/write/mdmServers.js';
import { fakeApi } from '../helpers/fakeFetch.js';
import { connect, runtimeOptions } from '../helpers/mcp.js';

async function run(
  name: string,
  args: Record<string, unknown>,
  opts: Partial<RuntimeOptions> = { allowWrites: true },
) {
  const api = fakeApi(() => ({ data: { id: 's1' } }));
  const mcp = await connect(mdmServerWriteTools, runtimeOptions(opts), () => api.client);
  const result = await mcp.call(name, args);
  await mcp.close();
  return { result, calls: api.calls };
}

const path = (url: string) => new URL(url).pathname;
const CERT = 'MIIB-fake-certificate-bytes';
const B64 = Buffer.from(CERT).toString('base64');

const tempDirs: string[] = [];
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

function tempCert(content = CERT, file = 'token.pem'): string {
  const dir = mkdtempSync(join(tmpdir(), 'abm-mdm-'));
  tempDirs.push(dir);
  const full = join(dir, file);
  writeFileSync(full, content);
  return full;
}

describe('mdm server write tools', () => {
  it('registers create/update with writes on and delete only with destructive', async () => {
    const list = async (opts: Partial<RuntimeOptions>) => {
      const mcp = await connect(mdmServerWriteTools, runtimeOptions(opts), () => fakeApi().client);
      const names = await mcp.names();
      await mcp.close();
      return names;
    };
    expect(await list({})).toEqual([]);
    expect(await list({ allowWrites: true })).toEqual(['create_mdm_server', 'update_mdm_server']);
    expect(await list({ allowWrites: true, allowDestructive: true })).toEqual([
      'create_mdm_server',
      'delete_mdm_server',
      'update_mdm_server',
    ]);
  });

  it('is not registered under school scope', async () => {
    const mcp = await connect(
      mdmServerWriteTools,
      runtimeOptions({ scope: 'school.api', allowWrites: true, allowDestructive: true }),
      () => fakeApi().client,
    );
    expect(await mcp.names()).toEqual([]);
    await mcp.close();
  });

  describe('create_mdm_server', () => {
    it('posts name and certificate read from a path', async () => {
      const file = tempCert();
      const r = await run('create_mdm_server', { server_name: 'MDM', certificate_path: file });
      expect(r.result.isError).toBe(false);
      expect(r.calls[0]?.method).toBe('POST');
      expect(path(r.calls[0]!.url)).toBe('/v1/mdmServers');
      expect(r.calls[0]?.body).toEqual({
        data: {
          type: 'mdmServers',
          attributes: { serverName: 'MDM', serverCertificate: { name: 'token.pem', data: B64 } },
        },
      });
    });

    it('accepts certificate_base64 with certificate_name and enable_mdm_disown_flag', async () => {
      const r = await run('create_mdm_server', {
        server_name: 'MDM',
        certificate_base64: B64,
        certificate_name: 'c.pem',
        enable_mdm_disown_flag: true,
      });
      expect(r.calls[0]?.body).toEqual({
        data: {
          type: 'mdmServers',
          attributes: {
            serverName: 'MDM',
            enableMdmDisownFlag: true,
            serverCertificate: { name: 'c.pem', data: B64 },
          },
        },
      });
    });

    it('requires server_name and a certificate', async () => {
      const file = tempCert();
      for (const args of [
        { certificate_path: file },
        { server_name: 'x' },
        { server_name: 'x', certificate_base64: B64 },
        {
          server_name: 'x',
          certificate_path: file,
          certificate_base64: B64,
          certificate_name: 'a',
        },
      ]) {
        const r = await run('create_mdm_server', args);
        expect(r.result.json.error).toBe('validation_error');
        expect(r.calls).toHaveLength(0);
      }
    });

    it('reports a missing certificate file readably', async () => {
      const r = await run('create_mdm_server', {
        server_name: 'x',
        certificate_path: '/nonexistent/abm/cert.pem',
      });
      expect(r.result.json.error).toBe('validation_error');
      expect(r.result.json.message).toContain('certificate_path');
      expect(r.calls).toHaveLength(0);
    });

    it('dry_run redacts the certificate and makes no HTTP call', async () => {
      const r = await run('create_mdm_server', {
        server_name: 'MDM',
        certificate_base64: B64,
        certificate_name: 'c.pem',
        dry_run: true,
      });
      expect(r.calls).toHaveLength(0);
      const text = JSON.stringify(r.result.json);
      expect(text).toContain(`<redacted ${CERT.length} bytes>`);
      expect(text).not.toContain(B64);
    });
  });

  describe('update_mdm_server', () => {
    it('patches name, product families and disown flag', async () => {
      const r = await run('update_mdm_server', {
        mdm_server_id: 's/1',
        server_name: 'New',
        default_product_families: ['MAC', 'IPAD'],
        enable_mdm_disown_flag: false,
      });
      expect(r.calls[0]?.method).toBe('PATCH');
      expect(path(r.calls[0]!.url)).toBe('/v1/mdmServers/s%2F1');
      expect(r.calls[0]?.body).toEqual({
        data: {
          type: 'mdmServers',
          id: 's/1',
          attributes: {
            serverName: 'New',
            defaultProductFamilies: ['MAC', 'IPAD'],
            enableMdmDisownFlag: false,
          },
        },
      });
    });

    it('replaces the certificate from a path', async () => {
      const r = await run('update_mdm_server', {
        mdm_server_id: 's1',
        certificate_path: tempCert(),
      });
      expect(r.calls[0]?.body).toMatchObject({
        data: { attributes: { serverCertificate: { name: 'token.pem', data: B64 } } },
      });
    });

    it('rejects unknown product family, empty updates and unnamed base64', async () => {
      for (const args of [
        { mdm_server_id: 's1', default_product_families: ['TOASTER'] },
        { mdm_server_id: 's1' },
        { mdm_server_id: 's1', certificate_base64: B64 },
      ]) {
        const r = await run('update_mdm_server', args);
        expect(r.result.json.error).toBe('validation_error');
        expect(r.calls).toHaveLength(0);
      }
    });

    it('dry_run redacts the certificate', async () => {
      const r = await run('update_mdm_server', {
        mdm_server_id: 's1',
        certificate_base64: B64,
        certificate_name: 'c.pem',
        dry_run: true,
      });
      expect(r.calls).toHaveLength(0);
      expect(JSON.stringify(r.result.json)).not.toContain(B64);
    });
  });

  describe('delete_mdm_server', () => {
    const on = { allowWrites: true, allowDestructive: true };

    it('requires confirm', async () => {
      const r = await run('delete_mdm_server', { mdm_server_id: 's1' }, on);
      expect(r.result.json.error).toBe('confirmation_required');
      expect(r.calls).toHaveLength(0);
    });

    it('deletes with confirm', async () => {
      const r = await run('delete_mdm_server', { mdm_server_id: 's/1', confirm: true }, on);
      expect(r.calls[0]?.method).toBe('DELETE');
      expect(path(r.calls[0]!.url)).toBe('/v1/mdmServers/s%2F1');
    });

    it('dry_run previews', async () => {
      const r = await run('delete_mdm_server', { mdm_server_id: 's1', dry_run: true }, on);
      expect(r.result.json.dry_run).toBe(true);
      expect(r.calls).toHaveLength(0);
    });
  });
});

describe('mdm server write tools: certificate argument rules', () => {
  it('rejects certificate_name without a certificate', async () => {
    const r = await run('update_mdm_server', {
      mdm_server_id: 's1',
      server_name: 'n',
      certificate_name: 'c.pem',
    });
    expect(r.result.json.error).toBe('validation_error');
    expect(r.result.json.message).toBe(
      'certificate_name needs certificate_path or certificate_base64',
    );
    expect(r.calls).toHaveLength(0);
  });

  it('an explicit certificate_name overrides the file name of certificate_path', async () => {
    const r = await run('create_mdm_server', {
      server_name: 'MDM',
      certificate_path: tempCert(),
      certificate_name: 'renamed.pem',
    });
    expect(r.calls[0]?.body).toMatchObject({
      data: { attributes: { serverCertificate: { name: 'renamed.pem', data: B64 } } },
    });
  });

  it('rejects a certificate_path file larger than 5 MB', async () => {
    const r = await run('create_mdm_server', {
      server_name: 'MDM',
      certificate_path: tempCert('x'.repeat(5 * 1024 * 1024 + 1), 'big.pem'),
    });
    expect(r.result.json.error).toBe('validation_error');
    expect(r.result.json.message).toMatch(/certificate_path .*larger than 5 MB/);
    expect(r.calls).toHaveLength(0);
  });

  it('rejects a misspelt key and sends nothing', async () => {
    const r = await run('update_mdm_server', {
      mdm_server_id: 's1',
      server_name: 'y',
      serverName: 'x',
    });
    expect(r.result.json.error).toBe('validation_error');
    expect(r.result.json.message).toContain('serverName');
    expect(r.calls).toHaveLength(0);
  });
});

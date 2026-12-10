import { describe, expect, it } from 'vitest';
import type { RuntimeOptions } from '../../src/config.js';
import { blueprintWriteTools } from '../../src/tools/write/blueprints.js';
import { fakeApi } from '../helpers/fakeFetch.js';
import { connect, runtimeOptions } from '../helpers/mcp.js';

async function run(
  name: string,
  args: Record<string, unknown>,
  opts: Partial<RuntimeOptions> = { allowWrites: true },
) {
  const api = fakeApi(() => ({ data: { id: 'bp1' } }));
  const mcp = await connect(blueprintWriteTools, runtimeOptions(opts), () => api.client);
  const result = await mcp.call(name, args);
  await mcp.close();
  return { result, calls: api.calls };
}

const path = (url: string) => new URL(url).pathname;

const RELATIONS = [
  { kind: 'apps', rel: 'apps', type: 'apps' },
  { kind: 'configurations', rel: 'configurations', type: 'configurations' },
  { kind: 'devices', rel: 'orgDevices', type: 'orgDevices' },
  { kind: 'packages', rel: 'packages', type: 'packages' },
  { kind: 'user_groups', rel: 'userGroups', type: 'userGroups' },
  { kind: 'users', rel: 'users', type: 'users' },
];

describe('blueprint write tools', () => {
  it('registers 14 tools with writes on and delete_blueprint only with destructive', async () => {
    const list = async (opts: Partial<RuntimeOptions>) => {
      const mcp = await connect(blueprintWriteTools, runtimeOptions(opts), () => fakeApi().client);
      const names = await mcp.names();
      await mcp.close();
      return names;
    };
    expect(await list({})).toEqual([]);
    const writes = await list({ allowWrites: true });
    expect(writes).toHaveLength(14);
    expect(writes).not.toContain('delete_blueprint');
    const all = await list({ allowWrites: true, allowDestructive: true });
    expect(all).toHaveLength(15);
    expect(all).toContain('delete_blueprint');
  });

  it('is not registered under school scope', async () => {
    const mcp = await connect(
      blueprintWriteTools,
      runtimeOptions({ scope: 'school.api', allowWrites: true, allowDestructive: true }),
      () => fakeApi().client,
    );
    expect(await mcp.names()).toEqual([]);
    await mcp.close();
  });

  describe('create_blueprint', () => {
    it('posts name only', async () => {
      const r = await run('create_blueprint', { name: 'BP' });
      expect(r.result.isError).toBe(false);
      expect(r.calls[0]?.method).toBe('POST');
      expect(path(r.calls[0]!.url)).toBe('/v1/blueprints');
      expect(r.calls[0]?.body).toEqual({
        data: { type: 'blueprints', attributes: { name: 'BP' } },
      });
    });

    it('posts description and initial relationships', async () => {
      const r = await run('create_blueprint', {
        name: 'BP',
        description: 'd',
        app_ids: ['a1'],
        device_ids: ['C1', 'C2'],
        user_group_ids: ['g1'],
      });
      expect(r.calls[0]?.body).toEqual({
        data: {
          type: 'blueprints',
          attributes: { name: 'BP', description: 'd' },
          relationships: {
            apps: { data: [{ type: 'apps', id: 'a1' }] },
            orgDevices: {
              data: [
                { type: 'orgDevices', id: 'C1' },
                { type: 'orgDevices', id: 'C2' },
              ],
            },
            userGroups: { data: [{ type: 'userGroups', id: 'g1' }] },
          },
        },
      });
    });

    it('requires a non-empty name', async () => {
      expect((await run('create_blueprint', {})).result.json.error).toBe('validation_error');
      const r = await run('create_blueprint', { name: '' });
      expect(r.result.json.error).toBe('validation_error');
      expect(r.calls).toHaveLength(0);
    });

    it('dry_run previews without HTTP', async () => {
      const r = await run('create_blueprint', { name: 'BP', dry_run: true });
      expect(r.result.json).toMatchObject({
        dry_run: true,
        method: 'POST',
        path: '/v1/blueprints',
      });
      expect(r.calls).toHaveLength(0);
    });
  });

  describe('update_blueprint', () => {
    it('PATCHes with id in body and only given attributes', async () => {
      const r = await run('update_blueprint', { blueprint_id: 'b/1', description: 'new' });
      expect(r.calls[0]?.method).toBe('PATCH');
      expect(path(r.calls[0]!.url)).toBe('/v1/blueprints/b%2F1');
      expect(r.calls[0]?.body).toEqual({
        data: { type: 'blueprints', id: 'b/1', attributes: { description: 'new' } },
      });
    });

    it('needs at least one of name/description', async () => {
      for (const extra of [{}, { dry_run: true }]) {
        const r = await run('update_blueprint', { blueprint_id: 'b1', ...extra });
        expect(r.result.json).toEqual({
          error: 'validation_error',
          message: 'Provide at least one of name or description',
        });
        expect(r.calls).toHaveLength(0);
      }
    });

    it('does not expose relationship arguments', async () => {
      const mcp = await connect(
        blueprintWriteTools,
        runtimeOptions({ allowWrites: true }),
        () => fakeApi().client,
      );
      const tool = (await mcp.client.listTools()).tools.find((t) => t.name === 'update_blueprint');
      await mcp.close();
      expect(Object.keys(tool?.inputSchema.properties ?? {}).sort()).toEqual([
        'blueprint_id',
        'description',
        'dry_run',
        'name',
      ]);
    });
  });

  describe('delete_blueprint', () => {
    const on = { allowWrites: true, allowDestructive: true };
    it('needs confirm', async () => {
      const r = await run('delete_blueprint', { blueprint_id: 'b1' }, on);
      expect(r.result.json.error).toBe('confirmation_required');
      expect(r.result.json.message).toMatch(/b1/);
      expect(r.calls).toHaveLength(0);
    });
    it('deletes with confirm', async () => {
      const r = await run('delete_blueprint', { blueprint_id: 'b1', confirm: true }, on);
      expect(r.result.isError).toBe(false);
      expect(r.calls[0]?.method).toBe('DELETE');
      expect(path(r.calls[0]!.url)).toBe('/v1/blueprints/b1');
      expect(r.calls[0]?.body).toBeUndefined();
    });
    it('dry_run previews', async () => {
      const r = await run('delete_blueprint', { blueprint_id: 'b1', dry_run: true }, on);
      expect(r.result.json).toMatchObject({ dry_run: true, method: 'DELETE' });
      expect(r.calls).toHaveLength(0);
    });
  });

  describe.each(RELATIONS)('$kind linkage', ({ kind, rel, type }) => {
    it(`add_blueprint_${kind} POSTs linkage`, async () => {
      const r = await run(`add_blueprint_${kind}`, { blueprint_id: 'b1', ids: ['x1', 'x2'] });
      expect(r.result.isError).toBe(false);
      expect(r.calls[0]?.method).toBe('POST');
      expect(path(r.calls[0]!.url)).toBe(`/v1/blueprints/b1/relationships/${rel}`);
      expect(r.calls[0]?.body).toEqual({
        data: [
          { type, id: 'x1' },
          { type, id: 'x2' },
        ],
      });
    });

    it(`remove_blueprint_${kind} DELETEs with a body, no destructive gate`, async () => {
      const r = await run(`remove_blueprint_${kind}`, { blueprint_id: 'b1', ids: ['x1'] });
      expect(r.result.isError).toBe(false);
      expect(r.calls[0]?.method).toBe('DELETE');
      expect(path(r.calls[0]!.url)).toBe(`/v1/blueprints/b1/relationships/${rel}`);
      expect(r.calls[0]?.body).toEqual({ data: [{ type, id: 'x1' }] });
    });

    it('requires at least one id', async () => {
      const r = await run(`add_blueprint_${kind}`, { blueprint_id: 'b1', ids: [] });
      expect(r.result.json.error).toBe('validation_error');
      expect(r.calls).toHaveLength(0);
    });
  });
});

describe('blueprint write tools: unknown arguments', () => {
  it.each([
    ['create_blueprint', { name: 'BP', app_id: ['a1'] }, 'app_id'],
    ['remove_blueprint_users', { blueprint_id: 'b1', ids: ['u1'], dryRun: true }, 'dryRun'],
    ['remove_blueprint_users', { blueprint_id: 'b1', ids: ['u1'], dry_run: 'true' }, 'dry_run'],
    ['update_blueprint', { blueprint_id: 'b1', name: 'n', desc: 'd' }, 'desc'],
  ])('%s %j is a validation_error, nothing sent', async (name, args, key) => {
    const r = await run(name, args);
    expect(r.result.json.error).toBe('validation_error');
    expect(r.result.json.message).toContain(key);
    expect(r.calls).toHaveLength(0);
  });

  it('delete_blueprint {dry_run: "true", confirm: true} sends nothing', async () => {
    const r = await run(
      'delete_blueprint',
      { blueprint_id: 'b1', dry_run: 'true', confirm: true },
      { allowWrites: true, allowDestructive: true },
    );
    expect(r.result.json.error).toBe('validation_error');
    expect(r.calls).toHaveLength(0);
  });

  it.each(['.', '..'])('rejects the path-traversal id %j', async (id) => {
    const r = await run('update_blueprint', { blueprint_id: id, name: 'n' });
    expect(r.result.json.error).toBe('validation_error');
    expect(r.calls).toHaveLength(0);
  });
});

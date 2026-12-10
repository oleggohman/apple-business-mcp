import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ABMConfigError } from '../src/config.js';
import { ABMAPIError, ToolValidationError } from '../src/errors.js';
import type { ReadToolDef, ToolDef, WriteToolDef } from '../src/tools/types.js';
import { fakeApi } from './helpers/fakeFetch.js';
import { connect, runtimeOptions } from './helpers/mcp.js';

const readTool: ReadToolDef<{ id: string }> = {
  name: 'get_thing',
  description: 'read a thing',
  kind: 'read',
  scopes: ['business.api', 'school.api'],
  inputSchema: z.object({ id: z.string() }),
  async handler(args, client) {
    return client.request('GET', `/v1/things/${args.id}`);
  },
};

const writeTool: WriteToolDef<{ name: string }> = {
  name: 'create_thing',
  description: 'create a thing',
  kind: 'write',
  scopes: ['business.api'],
  inputSchema: z.object({ name: z.string().min(1) }),
  buildRequest: (args) => ({
    method: 'POST',
    path: '/v1/things',
    body: { data: { type: 'things', attributes: { name: args.name, secret: 'hush' } } },
  }),
};

const destructiveTool: ToolDef<{ id: string }> = {
  name: 'delete_thing',
  description: 'delete a thing',
  kind: 'destructive',
  scopes: ['business.api'],
  inputSchema: z.object({ id: z.string() }),
  describeEffect: (args) => `Permanently deletes thing ${args.id}`,
  buildRequest: (args) => ({ method: 'DELETE', path: `/v1/things/${args.id}` }),
};

const mixedTool: ToolDef<{ type: 'SAFE' | 'ERASE' }> = {
  name: 'run_thing',
  description: 'mixed tool',
  kind: 'write',
  scopes: ['business.api', 'school.api'],
  inputSchema: z.object({ type: z.enum(['SAFE', 'ERASE']) }),
  isDestructive: (args) => args.type === 'ERASE',
  describeEffect: () => 'Erases the device',
  buildRequest: (args) => ({ method: 'POST', path: '/v1/run', body: { type: args.type } }),
};

const businessOnlyRead: ToolDef = {
  name: 'list_webhooks',
  description: 'business only',
  kind: 'read',
  scopes: ['business.api'],
  inputSchema: z.object({}),
  async handler(_args, client) {
    return client.request('GET', '/v1/webhooks');
  },
};

const defs = [
  readTool,
  writeTool,
  destructiveTool,
  mixedTool,
  businessOnlyRead,
] as unknown as ToolDef[];

const open: { close(): Promise<void> }[] = [];
const connectTracked: typeof connect = async (...args) => {
  const mcp = await connect(...args);
  open.push(mcp);
  return mcp;
};

afterEach(async () => {
  await Promise.all(open.splice(0).map((m) => m.close()));
});

async function setup(
  over: Parameters<typeof runtimeOptions>[0] = {},
  respond?: Parameters<typeof fakeApi>[0],
) {
  const api = fakeApi(respond);
  const factory = vi.fn(() => api.client);
  const mcp = await connectTracked(defs, runtimeOptions(over), factory);
  return { ...api, factory, mcp };
}

describe('registration by flags and scope', () => {
  it('lists only reads when writes are off', async () => {
    const { mcp } = await setup();
    expect(await mcp.names()).toEqual(['get_thing', 'list_webhooks']);
  });

  it('lists writes (but not pure-destructive tools) when only writes are on', async () => {
    const { mcp } = await setup({ allowWrites: true });
    expect(await mcp.names()).toEqual(['create_thing', 'get_thing', 'list_webhooks', 'run_thing']);
  });

  it('lists everything when writes and destructive are on', async () => {
    const { mcp } = await setup({ allowWrites: true, allowDestructive: true });
    expect(await mcp.names()).toHaveLength(5);
  });

  it('destructive flag alone does not enable writes', async () => {
    const { mcp } = await setup({ allowDestructive: true });
    expect(await mcp.names()).toEqual(['get_thing', 'list_webhooks']);
  });

  it('filters by scope', async () => {
    const { mcp } = await setup({
      scope: 'school.api',
      host: 'https://api-school.apple.com',
      allowWrites: true,
      allowDestructive: true,
    });
    expect(await mcp.names()).toEqual(['get_thing', 'run_thing']);
  });

  it('adds dry_run to writes and confirm to destructive tools only', async () => {
    const { mcp } = await setup({ allowWrites: true, allowDestructive: true });
    const tools = (await mcp.client.listTools()).tools;
    const props = (n: string) =>
      Object.keys((tools.find((t) => t.name === n)?.inputSchema.properties ?? {}) as object);
    expect(props('get_thing')).toEqual(['id']);
    expect(props('create_thing')).toEqual(['name', 'dry_run']);
    expect(props('delete_thing')).toEqual(['id', 'dry_run', 'confirm']);
    expect(props('run_thing')).toEqual(['type', 'dry_run', 'confirm']);
    expect(tools.every((t) => t.inputSchema.type === 'object')).toBe(true);
  });
});

describe('gating decision table', () => {
  it('non-destructive write executes', async () => {
    const { mcp, calls } = await setup({ allowWrites: true });
    const res = await mcp.call('create_thing', { name: 'a' });
    expect(res.isError).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: 'POST', body: { data: { type: 'things' } } });
  });

  it('dry_run returns a redacted preview with no HTTP call', async () => {
    const { mcp, calls, factory } = await setup({ allowWrites: true });
    const res = await mcp.call('create_thing', { name: 'a', dry_run: true });
    expect(res.isError).toBe(false);
    expect(res.json).toEqual({
      dry_run: true,
      method: 'POST',
      path: '/v1/things',
      body: { data: { type: 'things', attributes: { name: 'a', secret: '<redacted>' } } },
    });
    expect(calls).toHaveLength(0);
    expect(factory).not.toHaveBeenCalled();
  });

  it('mixed tool, safe type, executes without confirm', async () => {
    const { mcp, calls } = await setup({ allowWrites: true });
    const res = await mcp.call('run_thing', { type: 'SAFE' });
    expect(res.isError).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it('mixed destructive type, destructive off, confirm true -> destructive_disabled', async () => {
    const { mcp, calls } = await setup({ allowWrites: true });
    const res = await mcp.call('run_thing', { type: 'ERASE', confirm: true });
    expect(res.isError).toBe(true);
    expect(res.json.error).toBe('destructive_disabled');
    expect(calls).toHaveLength(0);
  });

  it('mixed destructive type, destructive off, dry_run -> preview', async () => {
    const { mcp, calls } = await setup({ allowWrites: true });
    const res = await mcp.call('run_thing', { type: 'ERASE', dry_run: true });
    expect(res.isError).toBe(false);
    expect(res.json).toMatchObject({ dry_run: true, path: '/v1/run', body: { type: 'ERASE' } });
    expect(calls).toHaveLength(0);
  });

  it.each([
    ['run_thing', { type: 'ERASE' }, 'Erases the device'],
    ['delete_thing', { id: '7' }, 'Permanently deletes thing 7'],
  ])('%s destructive on, no confirm -> confirmation_required', async (name, args, effect) => {
    const { mcp, calls } = await setup({ allowWrites: true, allowDestructive: true });
    for (const extra of [{}, { confirm: false }]) {
      const res = await mcp.call(name, { ...args, ...extra });
      expect(res.isError).toBe(true);
      expect(res.json.error).toBe('confirmation_required');
      expect(res.json.message).toContain(effect);
    }
    expect(calls).toHaveLength(0);
  });

  it.each([
    ['run_thing', { type: 'ERASE' }, 'POST'],
    ['delete_thing', { id: '7' }, 'DELETE'],
  ])('%s destructive on, confirm true -> executes', async (name, args, method) => {
    const { mcp, calls } = await setup({ allowWrites: true, allowDestructive: true });
    const res = await mcp.call(name, { ...args, confirm: true });
    expect(res.isError).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe(method);
  });

  it('dry_run on a destructive tool previews even without confirm', async () => {
    const { mcp, calls } = await setup({ allowWrites: true, allowDestructive: true });
    const res = await mcp.call('delete_thing', { id: '7', dry_run: true });
    expect(res.json).toMatchObject({ dry_run: true, method: 'DELETE', path: '/v1/things/7' });
    expect(calls).toHaveLength(0);
  });

  it('a pure-destructive tool is not callable when disabled', async () => {
    const { mcp, calls } = await setup({ allowWrites: true });
    const res = await mcp.call('delete_thing', { id: '7', confirm: true });
    expect(res.isError).toBe(true);
    expect(res.json).toEqual({
      error: 'validation_error',
      message: 'Unknown or disabled tool: delete_thing',
    });
    expect(calls).toHaveLength(0);
  });
});

describe('dry_run without credentials', () => {
  it('works when the client factory would throw', async () => {
    const factory = vi.fn(() => {
      throw new ABMConfigError('Missing required configuration: ABM_CLIENT_ID');
    });
    const mcp = await connectTracked(defs, runtimeOptions({ allowWrites: true }), factory);
    const res = await mcp.call('create_thing', { name: 'a', dry_run: true });
    expect(res.isError).toBe(false);
    expect(factory).not.toHaveBeenCalled();
  });
});

describe('error mapping and lazy client', () => {
  it('does not create the client at startup or listing; missing creds -> configuration_error', async () => {
    const factory = vi.fn(() => {
      throw new ABMConfigError('Missing required configuration: ABM_CLIENT_ID');
    });
    const mcp = await connectTracked(defs, runtimeOptions(), factory);
    await mcp.names();
    expect(factory).not.toHaveBeenCalled();
    const res = await mcp.call('get_thing', { id: '1' });
    expect(res.isError).toBe(true);
    expect(res.json).toMatchObject({
      error: 'configuration_error',
      message: 'Missing required configuration: ABM_CLIENT_ID',
    });
  });

  it('maps ABMAPIError to api_error with status_code and details', async () => {
    const failing: ReadToolDef = {
      ...(readTool as unknown as ReadToolDef),
      async handler() {
        throw new ABMAPIError(404, 'Not found: /v1/things/1', { errors: [{ code: 'X' }] });
      },
    };
    const mcp = await connectTracked([failing], runtimeOptions(), () => fakeApi().client);
    const res = await mcp.call('get_thing', { id: '1' });
    expect(res.isError).toBe(true);
    expect(res.json).toEqual({
      error: 'api_error',
      message: 'Not found: /v1/things/1',
      status_code: 404,
      details: { errors: [{ code: 'X' }] },
    });
  });

  it('schema failures return validation_error JSON', async () => {
    const { mcp, calls } = await setup({ allowWrites: true });
    const res = await mcp.call('create_thing', { name: '' });
    expect(res.isError).toBe(true);
    expect(res.json.error).toBe('validation_error');
    expect(res.json.message).toContain('name');
    expect(calls).toHaveLength(0);
    expect((await mcp.call('get_thing', {})).json.error).toBe('validation_error');
  });

  it('handler-level ToolValidationError is a validation_error, also in dry_run', async () => {
    const picky: WriteToolDef<{ name: string }> = {
      ...writeTool,
      buildRequest: () => {
        throw new ToolValidationError('deadline is required');
      },
    };
    const mcp = await connectTracked(
      [picky],
      runtimeOptions({ allowWrites: true }),
      () => fakeApi().client,
    );
    for (const extra of [{}, { dry_run: true }]) {
      const res = await mcp.call('create_thing', { name: 'a', ...extra });
      expect(res.isError).toBe(true);
      expect(res.json).toMatchObject({
        error: 'validation_error',
        message: 'deadline is required',
      });
    }
  });

  it('unknown tool name is an error result', async () => {
    const { mcp } = await setup();
    const res = await mcp.call('nope');
    expect(res.isError).toBe(true);
    expect(res.json).toEqual({
      error: 'validation_error',
      message: 'Unknown or disabled tool: nope',
    });
  });

  it('read tool output is returned as JSON text', async () => {
    const { mcp, calls } = await setup({}, () => ({ data: { id: '1' } }));
    const res = await mcp.call('get_thing', { id: '1' });
    expect(res.json).toEqual({ data: { id: '1' } });
    expect(calls[0]?.url).toBe('https://api-business.apple.com/v1/things/1');
  });
});

describe('strict arguments', () => {
  const on = { allowWrites: true, allowDestructive: true };
  const targets: [string, Record<string, unknown>][] = [
    ['create_thing', { name: 'a' }],
    ['delete_thing', { id: '7' }],
    ['run_thing', { type: 'ERASE' }],
    ['run_thing', { type: 'SAFE' }],
  ];
  const notBoolean: unknown[] = ['true', 1, null, 'false', 0];

  it.each(targets)(
    '%s %j rejects a non-boolean dry_run without any HTTP call',
    async (name, args) => {
      const { mcp, calls, factory } = await setup(on);
      for (const value of notBoolean) {
        for (const extra of [{}, { confirm: true }]) {
          if ('confirm' in extra && name === 'create_thing') continue;
          const res = await mcp.call(name, { ...args, ...extra, dry_run: value });
          expect(res.isError).toBe(true);
          expect(res.json.error).toBe('validation_error');
          expect(res.json.message).toContain('dry_run');
        }
      }
      expect(calls).toHaveLength(0);
      expect(factory).not.toHaveBeenCalled();
    },
  );

  it.each(targets.slice(1))('%s %j rejects a non-boolean confirm', async (name, args) => {
    const { mcp, calls } = await setup(on);
    for (const value of notBoolean) {
      const res = await mcp.call(name, { ...args, confirm: value });
      expect(res.isError).toBe(true);
      expect(res.json.error).toBe('validation_error');
      expect(res.json.message).toContain('confirm');
    }
    expect(calls).toHaveLength(0);
  });

  it('delete_thing {dry_run: "true", confirm: true} sends nothing', async () => {
    const { mcp, calls } = await setup(on);
    const res = await mcp.call('delete_thing', { id: '7', dry_run: 'true', confirm: true });
    expect(res.json.error).toBe('validation_error');
    expect(calls).toHaveLength(0);
  });

  it.each([
    ['create_thing', { name: 'a', dryRun: true }, 'dryRun'],
    ['delete_thing', { id: '7', confirm: true, dryrun: true }, 'dryrun'],
    ['run_thing', { type: 'ERASE', confirm: true, Type: 'SAFE' }, 'Type'],
    ['create_thing', { name: 'a', confirm: true }, 'confirm'],
    ['get_thing', { id: '1', dry_run: true }, 'dry_run'],
    ['get_thing', { id: '1', ID: '2' }, 'ID'],
  ])('%s %j rejects the unknown argument', async (name, args, key) => {
    const { mcp, calls } = await setup(on);
    const res = await mcp.call(name, args);
    expect(res.isError).toBe(true);
    expect(res.json.error).toBe('validation_error');
    expect(res.json.message).toContain(`Unknown argument(s): ${key}`);
    expect(calls).toHaveLength(0);
  });

  it('advertises additionalProperties: false', async () => {
    const { mcp } = await setup(on);
    const tools = (await mcp.client.listTools()).tools;
    expect(tools.every((t) => t.inputSchema.additionalProperties === false)).toBe(true);
  });

  it('fails closed for a tool whose inputSchema is not an object schema', async () => {
    const api = fakeApi();
    const odd = { ...(writeTool as unknown as ToolDef), inputSchema: z.any() } as ToolDef;
    const mcp = await connectTracked([odd], runtimeOptions(on), () => api.client);
    const res = await mcp.call('create_thing', { name: 'a' });
    expect(res.isError).toBe(true);
    expect(res.json.message).toContain('z.object');
    expect(api.calls).toHaveLength(0);
  });

  it('maps a non-API failure (e.g. network error) to api_error without status_code', async () => {
    const failing: ReadToolDef = {
      ...(readTool as unknown as ReadToolDef),
      async handler() {
        throw new TypeError('fetch failed');
      },
    };
    const mcp = await connectTracked([failing], runtimeOptions(), () => fakeApi().client);
    const res = await mcp.call('get_thing', { id: '1' });
    expect(res.json).toEqual({ error: 'api_error', message: 'fetch failed' });
  });
});

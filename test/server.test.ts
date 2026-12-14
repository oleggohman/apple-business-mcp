import { generateKeyPairSync } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ABMConfigError, type Env } from '../src/config.js';
import { createServer, VERSION } from '../src/server.js';
import type { ToolDef } from '../src/tools/types.js';
import { pkg } from './helpers/manifests.js';

const readTool: ToolDef = {
  name: 'get_thing',
  description: 'read',
  kind: 'read',
  scopes: ['business.api'],
  inputSchema: z.object({}),
  handler: (_args, client) => client.request('GET', '/v1/things'),
};
const writeTool: ToolDef = {
  name: 'create_thing',
  description: 'write',
  kind: 'write',
  scopes: ['business.api'],
  inputSchema: z.object({}),
  buildRequest: () => ({ method: 'POST', path: '/v1/things', body: {} }),
};
const destructiveTool: ToolDef = {
  name: 'delete_thing',
  description: 'destroy',
  kind: 'destructive',
  scopes: ['business.api'],
  inputSchema: z.object({}),
  describeEffect: () => 'Deletes the thing',
  buildRequest: () => ({ method: 'DELETE', path: '/v1/things/1' }),
};
const defs = [readTool, writeTool, destructiveTool];

const PEM = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  .privateKey.export({ type: 'pkcs8', format: 'pem' })
  .toString();
const CREDS: Env = { ABM_CLIENT_ID: 'client', ABM_KEY_ID: 'kid', ABM_PRIVATE_KEY_PEM: PEM };

async function connectServer(
  env: Env,
  fetchFn: typeof fetch = (async () => new Response('{}')) as typeof fetch,
  opts: Parameters<typeof createServer>[2] = {},
) {
  const server = createServer(env, fetchFn, { defs, ...opts });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(st), client.connect(ct)]);
  const names = async () => (await client.listTools()).tools.map((t) => t.name).sort();
  const call = async (name: string) => {
    const res = (await client.callTool({ name, arguments: {} })) as {
      isError?: boolean;
      content: { text: string }[];
    };
    return { isError: res.isError === true, json: JSON.parse(res.content[0]?.text ?? 'null') };
  };
  open.push(async () => {
    await client.close();
    await server.close();
  });
  return { client, names, call };
}

const open: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((close) => close()));
});

describe('VERSION', () => {
  it('equals the package.json version', () => {
    expect(VERSION).toBe(pkg.version);
  });
});

describe('createServer', () => {
  it('exposes instructions describing read/write modes and safety', async () => {
    const { client } = await connectServer({});
    const text = client.getInstructions() ?? '';
    expect(text).toContain('ABM_ALLOW_WRITES');
    expect(text).toContain('ABM_ALLOW_DESTRUCTIVE');
    expect(text).toContain('dry_run');
    expect(text).toContain('confirm');
  });

  it('registers only reads by default', async () => {
    expect(await (await connectServer({})).names()).toEqual(['get_thing']);
  });

  it('adds writes with ABM_ALLOW_WRITES', async () => {
    const s = await connectServer({ ABM_ALLOW_WRITES: 'true' });
    expect(await s.names()).toEqual(['create_thing', 'get_thing']);
  });

  it('adds destructive tools with both flags', async () => {
    const s = await connectServer({ ABM_ALLOW_WRITES: 'true', ABM_ALLOW_DESTRUCTIVE: 'true' });
    expect(await s.names()).toEqual(['create_thing', 'delete_thing', 'get_thing']);
  });

  it('starts without credentials and reports configuration_error on call', async () => {
    const s = await connectServer({});
    const res = await s.call('get_thing');
    expect(res.isError).toBe(true);
    expect(res.json.error).toBe('configuration_error');
  });

  it('memoizes the client: one token request across several calls', async () => {
    let tokenPosts = 0;
    let apiGets = 0;
    const fetchFn = (async (url: string | URL | Request) => {
      if (String(url).includes('/oauth2/token')) {
        tokenPosts++;
        return new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }));
      }
      apiGets++;
      return new Response('{"data":[]}');
    }) as typeof fetch;
    const s = await connectServer(CREDS, fetchFn);
    expect((await s.call('get_thing')).isError).toBe(false);
    expect((await s.call('get_thing')).isError).toBe(false);
    expect(apiGets).toBe(2);
    expect(tokenPosts).toBe(1);
  });

  it('does not cache a configuration failure', async () => {
    let reads = 0;
    const read = () => {
      reads++;
      if (reads === 1) throw new Error('not mounted yet');
      return PEM;
    };
    const fetchFn = (async (url: string | URL | Request) =>
      String(url).includes('/oauth2/token')
        ? new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }))
        : new Response('{"data":[]}')) as typeof fetch;
    const env: Env = { ABM_CLIENT_ID: 'c', ABM_KEY_ID: 'k', ABM_PRIVATE_KEY_PATH: '/key.pem' };
    const s = await connectServer(env, fetchFn, { read });
    const first = await s.call('get_thing');
    expect(first.isError).toBe(true);
    expect(first.json.error).toBe('configuration_error');
    expect((await s.call('get_thing')).isError).toBe(false);
    expect(reads).toBe(2);
  });

  it('does not cache a client built from an unparseable private key', async () => {
    let reads = 0;
    const read = () => (++reads === 1 ? 'not a pem' : PEM);
    const fetchFn = (async (url: string | URL | Request) =>
      String(url).includes('/oauth2/token')
        ? new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }))
        : new Response('{"data":[]}')) as typeof fetch;
    const env: Env = { ABM_CLIENT_ID: 'c', ABM_KEY_ID: 'k', ABM_PRIVATE_KEY_PATH: '/key.pem' };
    const s = await connectServer(env, fetchFn, { read });
    const first = await s.call('get_thing');
    expect(first.json).toMatchObject({ error: 'configuration_error' });
    expect(first.json.message).toContain('Invalid private key PEM');
    expect((await s.call('get_thing')).isError).toBe(false);
    expect(reads).toBe(2);
  });

  it('unknown scope: createServer throws ABMConfigError naming the allowed scopes', () => {
    const create = () => createServer({ ...CREDS, ABM_SCOPE: 'weird.api' });
    expect(create).toThrow(ABMConfigError);
    expect(create).toThrow(/weird\.api.*business\.api, school\.api/);
  });

  it('starts with an unreadable ABM_ENV_FILE and reports it as configuration_error on call', async () => {
    let fetched = 0;
    const fetchFn = (async () => {
      fetched++;
      return new Response('{}');
    }) as typeof fetch;
    const s = await connectServer({ ...CREDS, ABM_ENV_FILE: '/nonexistent/abm/.env' }, fetchFn);
    expect(await s.names()).toEqual(['get_thing']);
    const res = await s.call('get_thing');
    expect(res.isError).toBe(true);
    expect(res.json.error).toBe('configuration_error');
    expect(res.json.message).toContain('/nonexistent/abm/.env');
    expect(fetched).toBe(0);
  });
});

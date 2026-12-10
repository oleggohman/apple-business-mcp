import { afterEach, describe, expect, it, vi } from 'vitest';
import { ABMClient } from '../src/client.js';
import { ABMAPIError } from '../src/errors.js';

const HOST = 'https://api-business.apple.com';

interface Call {
  url: string;
  init: RequestInit;
}

type Responder = (n: number, call: Call) => Response | Promise<Response>;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function setup(respond: Responder, host = HOST) {
  const calls: Call[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(url), init: init ?? {} };
    calls.push(call);
    return respond(calls.length, call);
  }) as typeof fetch;
  let tokenN = 0;
  const tokens = {
    getToken: vi.fn(async () => `tok${++tokenN}`),
    invalidate: vi.fn(),
  };
  const client = new ABMClient({ host, tokens, fetch: fetchFn });
  return { client, calls, tokens };
}

function headerOf(call: Call, name: string): string | null {
  return new Headers(call.init.headers).get(name);
}

afterEach(() => {
  vi.useRealTimers();
});

describe('request', () => {
  it('GETs with bearer token and encodes filter[x] query keys', async () => {
    const { client, calls } = setup(() => json({ data: [] }));
    await client.request('GET', '/v1/orgDevices', {
      query: { 'filter[serialNumber]': 'A B', fields: 'x', skip: undefined },
    });
    const url = new URL(calls[0]!.url);
    expect(url.origin).toBe(HOST);
    expect(url.pathname).toBe('/v1/orgDevices');
    expect(url.searchParams.get('filter[serialNumber]')).toBe('A B');
    expect(url.searchParams.get('fields')).toBe('x');
    expect(url.searchParams.has('skip')).toBe(false);
    expect(calls[0]!.init.method).toBe('GET');
    expect(headerOf(calls[0]!, 'authorization')).toBe('Bearer tok1');
    expect(headerOf(calls[0]!, 'content-type')).toBeNull();
    expect(calls[0]!.init.body).toBeUndefined();
  });

  it.each(['POST', 'PATCH', 'DELETE'] as const)('sends a JSON body on %s', async (method) => {
    const { client, calls } = setup(() => json({ ok: 1 }));
    const body = { data: [{ type: 'devices', id: 'x' }] };
    const res = await client.request(method, '/v1/blueprints/b/relationships/devices', { body });
    expect(res).toEqual({ ok: 1 });
    expect(calls[0]!.init.method).toBe(method);
    expect(headerOf(calls[0]!, 'content-type')).toBe('application/json');
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual(body);
  });

  it('maps 204 to an empty object', async () => {
    const { client } = setup(() => new Response(null, { status: 204 }));
    expect(await client.request('DELETE', '/v1/blueprints/b')).toEqual({});
  });

  it('maps 404 to ABMAPIError with parsed body', async () => {
    const { client } = setup(() => json({ errors: [{ code: 'NOT_FOUND' }] }, 404));
    const err = await client.request('GET', '/v1/x').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ABMAPIError);
    expect((err as ABMAPIError).statusCode).toBe(404);
    expect((err as ABMAPIError).message).toContain('/v1/x');
    expect((err as ABMAPIError).details).toEqual({ errors: [{ code: 'NOT_FOUND' }] });
  });

  it('maps 5xx with a non-JSON body to a truncated text detail', async () => {
    const { client } = setup(() => new Response('x'.repeat(2000), { status: 503 }));
    const err = (await client.request('GET', '/v1/x').catch((e: unknown) => e)) as ABMAPIError;
    expect(err.statusCode).toBe(503);
    expect(typeof err.details).toBe('string');
    expect((err.details as string).length).toBe(500);
  });

  it('retries once with a fresh token on 401', async () => {
    const { client, calls, tokens } = setup((n) =>
      n === 1 ? json({ errors: [] }, 401) : json({ data: 'ok' }),
    );
    expect(await client.request('GET', '/v1/x')).toEqual({ data: 'ok' });
    expect(calls).toHaveLength(2);
    expect(tokens.invalidate).toHaveBeenCalledTimes(1);
    expect(headerOf(calls[0]!, 'authorization')).toBe('Bearer tok1');
    expect(headerOf(calls[1]!, 'authorization')).toBe('Bearer tok2');
  });

  it('does not retry a second 401', async () => {
    const { client, calls } = setup(() => json({ errors: [] }, 401));
    const err = (await client.request('GET', '/v1/x').catch((e: unknown) => e)) as ABMAPIError;
    expect(err.statusCode).toBe(401);
    expect(calls).toHaveLength(2);
  });

  it('aborts after the timeout (30 s by default)', async () => {
    vi.useFakeTimers();
    const { client } = setup(
      (_n, call) =>
        new Promise<Response>((_resolve, reject) => {
          call.init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const pending = client.request('GET', '/v1/x').catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(29_999);
    let settled = false;
    void pending.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    const err = (await pending) as ABMAPIError;
    expect(err).toBeInstanceOf(ABMAPIError);
    expect(err.message).toMatch(/timed out/i);
  });

  it('aborts when the body stalls after the headers arrived', async () => {
    vi.useFakeTimers();
    const { client } = setup(
      (_n, call) =>
        ({
          status: 200,
          text: () =>
            new Promise<string>((_resolve, reject) => {
              call.init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
            }),
        }) as unknown as Response,
    );
    const pending = client.request('GET', '/v1/x').catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(30_001);
    const err = (await pending) as ABMAPIError;
    expect(err).toBeInstanceOf(ABMAPIError);
    expect(err.statusCode).toBe(0);
    expect(err.message).toMatch(/timed out/i);
  });

  it('maps a 2xx non-JSON body to ABMAPIError with a truncated text detail', async () => {
    const { client } = setup(() => new Response('<html>' + 'x'.repeat(2000), { status: 200 }));
    const err = (await client.request('GET', '/v1/x').catch((e: unknown) => e)) as ABMAPIError;
    expect(err).toBeInstanceOf(ABMAPIError);
    expect(err.statusCode).toBe(200);
    expect(err.message).toMatch(/invalid JSON/);
    expect((err.details as string).length).toBe(500);
  });

  it('lets a network failure from fetch propagate unchanged', async () => {
    const boom = new TypeError('fetch failed');
    const { client, calls } = setup(() => Promise.reject(boom));
    await expect(client.request('GET', '/v1/x')).rejects.toBe(boom);
    expect(calls).toHaveLength(1);
  });
});

describe('getPaginated', () => {
  const page = (ids: string[], next?: string) =>
    json({ data: ids.map((id) => ({ id })), links: next ? { next } : {} });

  it('follows links.next and collects data', async () => {
    const { client, calls } = setup((n) =>
      n === 1 ? page(['1', '2'], `${HOST}/v1/orgDevices?cursor=abc`) : page(['3']),
    );
    const items = await client.getPaginated('/v1/orgDevices', { 'filter[status]': 'ASSIGNED' }, 0);
    expect(items.map((i) => (i as { id: string }).id)).toEqual(['1', '2', '3']);
    expect(calls).toHaveLength(2);
    expect(new URL(calls[0]!.url).searchParams.get('filter[status]')).toBe('ASSIGNED');
    expect(new URL(calls[1]!.url).searchParams.get('cursor')).toBe('abc');
  });

  it('relativizes a foreign-host next link and never sends the token there', async () => {
    const { client, calls } = setup((n) =>
      n === 1 ? page(['1'], 'https://evil.example/v1/orgDevices?cursor=zzz') : page(['2']),
    );
    await client.getPaginated('/v1/orgDevices', {}, 0);
    const second = new URL(calls[1]!.url);
    expect(second.origin).toBe(HOST);
    expect(second.pathname).toBe('/v1/orgDevices');
    expect(second.searchParams.get('cursor')).toBe('zzz');
    expect(calls.every((c) => new URL(c.url).origin === HOST)).toBe(true);
  });

  it('stops at limit without fetching more pages', async () => {
    const { client, calls } = setup(() => page(['1', '2', '3'], `${HOST}/v1/x?cursor=n`));
    const items = await client.getPaginated('/v1/x', {}, 2);
    expect(items).toHaveLength(2);
    expect(calls).toHaveLength(1);
  });

  it('limit 0 returns everything', async () => {
    const { client, calls } = setup((n) =>
      n < 3 ? page(['a', 'b'], `${HOST}/v1/x?cursor=${n}`) : page(['c']),
    );
    expect(await client.getPaginated('/v1/x', {}, 0)).toHaveLength(5);
    expect(calls).toHaveLength(3);
  });

  it('fails instead of looping when links.next repeats', async () => {
    const { client, calls } = setup(() => page(['a'], `${HOST}/v1/x?cursor=same`));
    const err = await client.getPaginated('/v1/x', {}, 0).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ABMAPIError);
    expect((err as ABMAPIError).message).toMatch(/repeat/i);
    expect(calls).toHaveLength(2);
  });

  it('fails when links.next cycles back to the first page', async () => {
    const { client, calls } = setup((n) =>
      page(['a'], n % 2 === 1 ? `${HOST}/v1/x?cursor=b` : `${HOST}/v1/x`),
    );
    await expect(client.getPaginated('/v1/x', {}, 0)).rejects.toBeInstanceOf(ABMAPIError);
    expect(calls).toHaveLength(2);
  });

  it('does not double a path prefix of the configured host on later pages', async () => {
    const proxy = 'https://proxy.test/abm/';
    const { client, calls } = setup(
      (n) => (n === 1 ? page(['1'], 'https://proxy.test/abm/v1/x?cursor=abc') : page(['2'])),
      proxy,
    );
    expect(await client.getPaginated('/v1/x', {}, 0)).toHaveLength(2);
    expect(calls.map((c) => c.url)).toEqual([
      'https://proxy.test/abm/v1/x',
      'https://proxy.test/abm/v1/x?cursor=abc',
    ]);
  });

  it('sends no page-size query param', async () => {
    const { client, calls } = setup(() => page(['1']));
    await client.getPaginated('/v1/x', { fields: 'a' }, 100);
    const params = [...new URL(calls[0]!.url).searchParams.keys()];
    expect(params).toEqual(['fields']);
  });

  it('tolerates a response without data', async () => {
    const { client } = setup(() => json({}));
    expect(await client.getPaginated('/v1/x', {}, 0)).toEqual([]);
  });
});

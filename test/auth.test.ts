import { generateKeyPairSync } from 'node:crypto';
import { decodeJwt, decodeProtectedHeader, importSPKI, jwtVerify } from 'jose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ABMTokenProvider, ASSERTION_AUDIENCE, TOKEN_URL } from '../src/auth.js';
import { ABMConfigError } from '../src/config.js';
import { ABMAPIError } from '../src/errors.js';

const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const pkcs8 = ec.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
const sec1 = ec.privateKey.export({ type: 'sec1', format: 'pem' }) as string;
const spki = ec.publicKey.export({ type: 'spki', format: 'pem' }) as string;

interface Call {
  url: string;
  init: RequestInit;
}

function makeFetch(
  respond: (n: number) => { status?: number; body: unknown } = (n) => ({
    body: { access_token: `tok${n}`, expires_in: 3600 },
  }),
) {
  const calls: Call[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const r = respond(calls.length);
    return new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), {
      status: r.status ?? 200,
    });
  }) as typeof fetch;
  return { calls, fetchFn };
}

function provider(opts: { pem?: string; fetchFn: typeof fetch; now?: () => number }) {
  return new ABMTokenProvider({
    credentials: { clientId: 'cid', keyId: 'kid', privateKeyPem: opts.pem ?? pkcs8 },
    scope: 'business.api',
    fetch: opts.fetchFn,
    now: opts.now,
  });
}

describe('client assertion', () => {
  it('signs ES256 with kid, typ and expected claims', async () => {
    const { fetchFn } = makeFetch();
    const p = provider({ fetchFn, now: () => 1_700_000_000_000 });
    const jwt = await p.getAssertion();
    const header = decodeProtectedHeader(jwt);
    expect(header).toMatchObject({ alg: 'ES256', kid: 'kid', typ: 'JWT' });
    const { payload } = await jwtVerify(jwt, await importSPKI(spki, 'ES256'), {
      currentDate: new Date(1_700_000_000_000),
    });
    expect(payload.sub).toBe('cid');
    expect(payload.iss).toBe('cid');
    expect(payload.aud).toBe(ASSERTION_AUDIENCE);
    expect(ASSERTION_AUDIENCE).toBe('https://account.apple.com/auth/oauth2/v2/token');
    expect(payload.exp).toBeGreaterThan(1_700_000_000);
    expect(typeof payload.jti).toBe('string');
  });

  it('signs with a SEC1 (EC PRIVATE KEY) PEM', async () => {
    expect(sec1).toContain('BEGIN EC PRIVATE KEY');
    const { fetchFn } = makeFetch();
    const jwt = await provider({ pem: sec1, fetchFn }).getAssertion();
    await jwtVerify(jwt, await importSPKI(spki, 'ES256'));
  });

  it('caches the assertion and refreshes it 5 minutes before expiry', async () => {
    let now = 1_700_000_000_000;
    const { fetchFn } = makeFetch();
    const p = provider({ fetchFn, now: () => now });
    const a = await p.getAssertion();
    now += 10 * 60_000;
    expect(await p.getAssertion()).toBe(a);
    now += 46 * 60_000; // inside the 5 minute early-refresh window of the 1h lifetime
    const b = await p.getAssertion();
    expect(b).not.toBe(a);
    expect(decodeJwt(b).exp).toBeGreaterThan(Math.floor(now / 1000));
  });

  it('rejects an invalid PEM with ABMConfigError', async () => {
    const { fetchFn } = makeFetch();
    const p = provider({ pem: 'not a pem', fetchFn });
    await expect(p.getAssertion()).rejects.toBeInstanceOf(ABMConfigError);
    await expect(p.getToken()).rejects.toBeInstanceOf(ABMConfigError);
  });
});

describe('access token', () => {
  it('posts the client_credentials form to the token URL', async () => {
    const { calls, fetchFn } = makeFetch();
    const token = await provider({ fetchFn }).getToken();
    expect(token).toBe('tok1');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(TOKEN_URL);
    expect(TOKEN_URL).toBe('https://account.apple.com/auth/oauth2/token');
    expect(calls[0]?.init.method).toBe('POST');
    const headers = calls[0]?.init.headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    const form = new URLSearchParams(String(calls[0]?.init.body));
    expect(form.get('grant_type')).toBe('client_credentials');
    expect(form.get('client_id')).toBe('cid');
    expect(form.get('client_assertion_type')).toBe(
      'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    );
    expect(form.get('scope')).toBe('business.api');
    expect(decodeJwt(form.get('client_assertion') ?? '').iss).toBe('cid');
  });

  it('caches the token until 60s before expiry, then refreshes', async () => {
    let now = 1_700_000_000_000;
    const { calls, fetchFn } = makeFetch();
    const p = provider({ fetchFn, now: () => now });
    expect(await p.getToken()).toBe('tok1');
    now += 3500_000;
    expect(await p.getToken()).toBe('tok1');
    expect(calls).toHaveLength(1);
    now += 50_000; // 3550s elapsed: inside the 60s margin
    expect(await p.getToken()).toBe('tok2');
    expect(calls).toHaveLength(2);
  });

  it('shares one in-flight request between concurrent callers', async () => {
    const { calls, fetchFn } = makeFetch();
    const p = provider({ fetchFn });
    const tokens = await Promise.all([p.getToken(), p.getToken(), p.getToken()]);
    expect(tokens).toEqual(['tok1', 'tok1', 'tok1']);
    expect(calls).toHaveLength(1);
  });

  it('invalidate() forces a new token', async () => {
    const { fetchFn } = makeFetch();
    const p = provider({ fetchFn });
    await p.getToken();
    p.invalidate();
    expect(await p.getToken()).toBe('tok2');
  });

  it('maps a non-200 response to ABMAPIError and allows a retry', async () => {
    const { fetchFn } = makeFetch((n) =>
      n === 1
        ? { status: 400, body: { error: 'invalid_client' } }
        : { body: { access_token: 'ok', expires_in: 3600 } },
    );
    const p = provider({ fetchFn });
    const err = await p.getToken().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ABMAPIError);
    expect((err as ABMAPIError).statusCode).toBe(400);
    expect((err as ABMAPIError).details).toEqual({ error: 'invalid_client' });
    expect(await p.getToken()).toBe('ok');
  });

  it('rejects a 200 response without access_token', async () => {
    const { fetchFn } = makeFetch(() => ({ body: { nope: true } }));
    await expect(provider({ fetchFn }).getToken()).rejects.toBeInstanceOf(ABMAPIError);
  });

  it.each([
    ['missing', { access_token: 'tok' }],
    ['a string', { access_token: 'tok', expires_in: '7200' }],
  ])('falls back to a 1 h lifetime when expires_in is %s', async (_label, body) => {
    let now = 1_700_000_000_000;
    const { calls, fetchFn } = makeFetch(() => ({ body }));
    const p = provider({ fetchFn, now: () => now });
    await p.getToken();
    now += 3500_000;
    await p.getToken();
    expect(calls).toHaveLength(1);
    now += 50_000; // 3550 s elapsed: inside the 60 s margin of the default 3600 s
    await p.getToken();
    expect(calls).toHaveLength(2);
  });

  it('rejects every concurrent caller when the shared request fails, then recovers', async () => {
    const { calls, fetchFn } = makeFetch((n) =>
      n === 1
        ? { status: 500, body: 'upstream down' }
        : { body: { access_token: 'ok', expires_in: 3600 } },
    );
    const p = provider({ fetchFn });
    const results = await Promise.allSettled([p.getToken(), p.getToken(), p.getToken()]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected', 'rejected']);
    for (const r of results) {
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(ABMAPIError);
    }
    expect(calls).toHaveLength(1);
    expect(await p.getToken()).toBe('ok');
    expect(calls).toHaveLength(2);
  });
});

describe('token request timeout', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('aborts a stalled token request after 30 s and does not block later callers', async () => {
    let n = 0;
    const fetchFn = ((_url: string | URL | Request, init?: RequestInit) => {
      n++;
      if (n > 1) {
        return Promise.resolve(
          new Response(JSON.stringify({ access_token: 'late', expires_in: 3600 })),
        );
      }
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    }) as typeof fetch;
    const p = provider({ fetchFn, now: () => 1_700_000_000_000 });
    await p.getAssertion(); // sign with real timers; the token request reuses the cached assertion
    vi.useFakeTimers();
    const first = p.getToken().catch((e: unknown) => e);
    const second = p.getToken().catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(29_999);
    let settled = false;
    void first.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    for (const err of [await first, await second]) {
      expect(err).toBeInstanceOf(ABMAPIError);
      expect((err as ABMAPIError).statusCode).toBe(0);
      expect((err as ABMAPIError).message).toMatch(/Token request timed out/);
    }
    expect(await p.getToken()).toBe('late');
    expect(n).toBe(2);
  });
});

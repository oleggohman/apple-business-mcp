import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { mapSmokeEnv, runSmoke, SmokeRefusalError } from '../scripts/live-smoke.js';

const pem = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  .privateKey.export({ type: 'pkcs8', format: 'pem' })
  .toString();

const baseEnv = { ABM_CLIENT_ID: 'cid', ABM_KEY_ID: 'kid', ABM_PRIVATE_KEY_PEM: pem };

function fakeApple(items = 2) {
  const calls: { method: string; url: string }[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    calls.push({ method: init?.method ?? 'GET', url: u });
    if (u.includes('/oauth2/token')) {
      return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }), {
        status: 200,
      });
    }
    const data = Array.from({ length: items }, (_, i) => ({ id: `SERIAL-SECRET-${i + 1}` }));
    return new Response(JSON.stringify({ data }), { status: 200 });
  }) as typeof fetch;
  return { fetchFn, calls };
}

describe('mapSmokeEnv', () => {
  it('maps the CLIENT_ID alias to ABM_CLIENT_ID', () => {
    const env = mapSmokeEnv({ CLIENT_ID: 'abc' });
    expect(env.ABM_CLIENT_ID).toBe('abc');
  });

  it('keeps an explicit ABM_CLIENT_ID over the alias', () => {
    const env = mapSmokeEnv({ ABM_CLIENT_ID: 'real', CLIENT_ID: 'alias' });
    expect(env.ABM_CLIENT_ID).toBe('real');
  });

  it('reads the alias from ABM_ENV_FILE via the injected reader', () => {
    const env = mapSmokeEnv(
      { ABM_ENV_FILE: '/x/.env' },
      () => '# comment\nCLIENT_ID="from-file"\n',
    );
    expect(env.ABM_CLIENT_ID).toBe('from-file');
  });

  it('does not invent ABM_KEY_ID', () => {
    expect(mapSmokeEnv({ CLIENT_ID: 'abc' }).ABM_KEY_ID).toBeUndefined();
  });
});

describe('runSmoke', () => {
  it('refuses to run when ABM_ALLOW_DESTRUCTIVE is set', async () => {
    const api = fakeApple();
    await expect(
      runSmoke({ ...baseEnv, ABM_ALLOW_DESTRUCTIVE: 'true' }, { fetch: api.fetchFn }),
    ).rejects.toThrow(SmokeRefusalError);
    expect(api.calls).toHaveLength(0);
  });

  it('reports a missing key id', async () => {
    const api = fakeApple();
    const env = { ABM_CLIENT_ID: 'cid', ABM_PRIVATE_KEY_PEM: pem };
    await expect(runSmoke(env, { fetch: api.fetchFn })).rejects.toThrow(/ABM_KEY_ID/);
    expect(api.calls).toHaveLength(0);
  });

  it('prints counts only and never sends a write', async () => {
    const api = fakeApple();
    const out = await runSmoke(baseEnv, { fetch: api.fetchFn });
    expect(out.mdm_servers).toBe(2);
    expect(out.org_devices).toBe(2);
    expect(out.blueprints).toBe(2);
    expect(out.write_dry_run).toEqual({ method: 'POST', path: '/v1/orgDeviceActivities' });
    const text = JSON.stringify(out);
    expect(text).not.toContain('SERIAL-SECRET');
    expect(text).not.toContain('tok');
    expect(text).not.toContain('PRIVATE KEY');
    const apiCalls = api.calls.filter((c) => !c.url.includes('/oauth2/token'));
    expect(apiCalls.length).toBeGreaterThan(0);
    expect(apiCalls.every((c) => c.method === 'GET')).toBe(true);
  });

  it('caps the device and blueprint lists at 5 items', async () => {
    const api = fakeApple(7);
    const out = await runSmoke(baseEnv, { fetch: api.fetchFn });
    expect(out.mdm_servers).toBe(7);
    expect(out.org_devices).toBe(5);
    expect(out.blueprints).toBe(5);
  });

  it('takes the client id alias and key path from ABM_ENV_FILE via the injected reader', async () => {
    const api = fakeApple();
    const reads: string[] = [];
    const read = (path: string) => {
      reads.push(path);
      if (path === '/x/.env') return 'CLIENT_ID=cid\nABM_PRIVATE_KEY_PATH=/x/key.pem\n';
      if (path === '/x/key.pem') return pem;
      throw new Error(`unexpected read: ${path}`);
    };
    const out = await runSmoke(
      { ABM_ENV_FILE: '/x/.env', ABM_KEY_ID: 'kid' },
      { fetch: api.fetchFn, read },
    );
    expect(out.mdm_servers).toBe(2);
    expect(reads).toContain('/x/key.pem');
    const token = api.calls.find((c) => c.url.includes('/oauth2/token'));
    expect(token?.method).toBe('POST');
  });
});

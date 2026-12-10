import { ABMClient } from '../../src/client.js';

export interface FakeCall {
  method: string;
  url: string;
  body: unknown;
}

export const FAKE_HOST = 'https://api-business.apple.com';

/** ABMClient wired to a fake fetch; records every request. */
export function fakeApi(respond: (call: FakeCall) => unknown = () => ({ data: [] })) {
  const calls: FakeCall[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    const call: FakeCall = {
      method: init?.method ?? 'GET',
      url: String(url),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    return new Response(JSON.stringify(respond(call)), { status: 200 });
  }) as typeof fetch;
  const client = new ABMClient({
    host: FAKE_HOST,
    tokens: { getToken: async () => 'test-token', invalidate: () => {} },
    fetch: fetchFn,
  });
  return { client, calls };
}

import { describe, expect, it } from 'vitest';
import { ALL_TOOLS } from '../../src/tools/index.js';
import { webhookReadTools } from '../../src/tools/read/webhooks.js';
import { fakeApi } from '../helpers/fakeFetch.js';
import { connect, runtimeOptions } from '../helpers/mcp.js';

async function run(name: string, args: Record<string, unknown>, respond?: () => unknown) {
  const api = fakeApi(() => (respond ?? (() => ({ data: [{ id: 'x' }] })))());
  const mcp = await connect(webhookReadTools, runtimeOptions(), () => api.client);
  const result = await mcp.call(name, args);
  await mcp.close();
  const first = api.calls[0] ? new URL(api.calls[0].url) : undefined;
  return {
    result,
    calls: api.calls,
    path: first?.pathname,
    query: first ? Object.fromEntries(first.searchParams) : undefined,
  };
}

describe('webhook read tools', () => {
  it('list_webhooks paginates /v1/webhooks with default limit 100', async () => {
    const many = () => ({ data: Array.from({ length: 250 }, (_, i) => ({ id: String(i) })) });
    const r = await run('list_webhooks', {}, many);
    expect(r.result.isError).toBe(false);
    expect(r.calls[0]?.method).toBe('GET');
    expect(r.path).toBe('/v1/webhooks');
    expect(r.result.json.webhooks).toHaveLength(100);
  });

  it('get_webhook url-encodes the id', async () => {
    const r = await run('get_webhook', { webhook_id: 'w/1' });
    expect(r.path).toBe('/v1/webhooks/w%2F1');
    expect(r.result.json).toEqual({ data: [{ id: 'x' }] });
    expect((await run('get_webhook', {})).result.json.error).toBe('validation_error');
  });

  it('list_webhook_deliveries without filters', async () => {
    const r = await run('list_webhook_deliveries', { webhook_id: 'w1' });
    expect(r.path).toBe('/v1/webhooks/w1/deliveries');
    expect(r.query).toEqual({});
    expect(r.result.json.webhookId).toBe('w1');
    expect(r.result.json.deliveries).toEqual([{ id: 'x' }]);
  });

  it('list_webhook_deliveries maps delivery_state, created range and include', async () => {
    const r = await run('list_webhook_deliveries', {
      webhook_id: 'w1',
      delivery_state: 'FAILED',
      created_at_or_after: '2026-07-01T00:00:00Z',
      created_before: '2026-07-02T00:00:00Z',
      include: 'event',
      limit: 5,
    });
    expect(r.query).toEqual({
      'filter[deliveryState]': 'FAILED',
      'filter[createdDateTimeAtOrAfter]': '2026-07-01T00:00:00Z',
      'filter[createdDateTimeAtBefore]': '2026-07-02T00:00:00Z',
      include: 'event',
    });
  });

  it('list_webhook_deliveries honours limit', async () => {
    const many = () => ({ data: Array.from({ length: 30 }, (_, i) => ({ id: String(i) })) });
    const r = await run('list_webhook_deliveries', { webhook_id: 'w1', limit: 7 }, many);
    expect(r.result.json.deliveries).toHaveLength(7);
  });

  it('is business-scope only', async () => {
    const names = ['get_webhook', 'list_webhook_deliveries', 'list_webhooks'];
    const api = fakeApi();
    const biz = await connect(ALL_TOOLS, runtimeOptions(), () => api.client);
    const bizNames = await biz.names();
    await biz.close();
    for (const n of names) expect(bizNames).toContain(n);
    const school = await connect(
      ALL_TOOLS,
      runtimeOptions({ scope: 'school.api', host: 'https://api-school.apple.com' }),
      () => api.client,
    );
    const schoolNames = await school.names();
    await school.close();
    for (const n of names) expect(schoolNames).not.toContain(n);
  });
});
